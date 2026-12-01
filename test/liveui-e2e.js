// Live UI updates, end to end: the real app (test/boot.js) against a local HTTP server that stands in for the ui-live
// release. A new interface is downloaded, verified and switched to (the dock at rest reloads quietly, Settings opens on
// it and says "Interface n (live)"); "Use the built-in interface" switches back; a broken bundle is marked bad and
// every window comes back on the built-in interface. Never touches the network.
// Run: xvfb-run -a npx electron test/liveui-e2e.js --no-sandbox   (writes /tmp/ypd-liveui.log)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { execFileSync } = require('child_process');
const LOGF = '/tmp/ypd-liveui.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(100); } return null; };
const ROOT = path.join(__dirname, '..');
const Live = require('../lib/liveui.js'), API = require('../lib/uiapi.js');

// bundles made the way CI makes them, then changed
const PK = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-live-pack-'));
function bundle(n, change) {
  const out = path.join(PK, String(n)); execFileSync(process.execPath, [path.join(ROOT, 'scripts/liveui-pack.js'), String(n), out], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')); const files = Live.readZip(fs.readFileSync(path.join(out, m.zip)));
  for (const [k, fn] of Object.entries(change)) files.set(k, Buffer.from(fn(files.get(k).toString('utf8'))));
  const zip = Live.writeZip([...files.entries()]); return { zip, manifest: { ...m, sha256: Live.sha256(zip), size: zip.length } };
}
let serve = {};
const srv = http.createServer((req, res) => { const m = /\/releases\/download\/ui-live\/(.+)$/.exec(req.url); const b = m && serve[m[1]]; if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200); res.end(b); });
srv.listen(0, '127.0.0.1');
process.env.YPD_LIVEUI_BASE = 'http://127.0.0.1:' + 0;   // replaced below once the port is known (main reads it at boot)
process.env.YPD_NO_FILMS = '1';
process.env.YPD_TEST_SETTINGS = JSON.stringify({ autohide: true, hideDelay: 0, introSeen: true });

srv.once('listening', () => {
  process.env.YPD_LIVEUI_BASE = 'http://127.0.0.1:' + srv.address().port;
  const T = require('./boot.js'); const { app, DIR, main } = T;
  const { BrowserWindow } = require('electron');
  const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
  setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 150000);
  app.whenReady().then(async () => {
    try {
      const Lv = await until(() => main.Live); ok(!!Lv && !Lv.info().live && Lv.info().network, 'the app starts on the built-in interface, with only the fake release to ask');
      const dock = await until(() => find(/dock\.html/)); ok(!!dock && dock.webContents.getURL().includes(encodeURI(ROOT.replace(/\\/g, '/'))), 'the dock loads from the built-in ui folder');
      const r = [...main.docks.values()][0];
      ok(!!(await until(() => r.shown === false, 8000)), 'auto-hide tucks the dock away (at rest)');

      // a hash mismatch first: nothing changes
      const A = bundle(5, { 'ui/dock.html': s => s.replace('<head>', '<head><meta name="live-test" content="5">'), 'ui/settings.js': s => s + '\nwindow.__liveTest = 5;\n' });
      serve = { 'manifest.json': JSON.stringify({ ...A.manifest, sha256: '0'.repeat(64) }), 'ui-5.zip': A.zip };
      let res = await Lv.check('test'); ok(!res.ok && !Lv.info().live && !Lv.isStale(dock), `a bundle that fails its hash changes nothing (${res.why})`);

      // the real one: downloaded, verified, switched to; the dock at rest reloads quietly on it
      serve = { 'manifest.json': JSON.stringify(A.manifest), 'ui-5.zip': A.zip };
      res = await Lv.check('test'); ok(res.ok && Lv.info().n === 5 && fs.existsSync(path.join(DIR, 'ui', '5', 'ui', 'dock.html')), 'interface 5 is downloaded, verified and unpacked to userData/ui/5');
      ok(!!(await until(() => /\/ui\/5\/ui\/dock\.html/.test(dock.webContents.getURL()), 8000)), 'the dock at rest reloads quietly on interface 5');
      ok(!!(await until(() => dock.webContents.executeJavaScript('!!document.querySelector(\'meta[name="live-test"][content="5"]\') && document.querySelectorAll("#row .slot").length > 0'))), 'the new dock page runs and draws its items');
      ok(!!(await until(() => !r.quiet && r.shown === false, 8000)) && (process.platform !== 'darwin' || dock.getOpacity() === 1), 'once the new page has tucked itself away the window is shown again');
      ok(!!(await until(() => dock.webContents.executeJavaScript('document.fonts.load("16px Geist").then(l => l.length > 0 && document.fonts.check("16px Geist"))'))), 'the fonts resolve from the bundle (../fonts)');

      // Settings opens on it, and says so
      main.openSettings('about'); const sw = await until(() => find(/settings\.html/));
      ok(!!sw && /\/ui\/5\/ui\/settings\.html/.test(sw.webContents.getURL()) && await until(() => sw.webContents.executeJavaScript('window.__liveTest === 5')), 'Settings opens on interface 5');
      ok(!!(await until(() => sw.webContents.executeJavaScript('document.querySelector("#liverow b").textContent === "Interface 5 (live)" && !!document.querySelector("#liveBuiltIn")'))), 'Settings, About says "Interface 5 (live)" and offers the built-in interface');
      const icon = await sw.webContents.executeJavaScript('new Promise(r => { const i = document.querySelector(".about img"); if (i.complete) r(i.naturalWidth); else i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); })');
      ok(icon > 0, 'the icon resolves from the bundle (../build/icon.png)');

      // Use the built-in interface
      await sw.webContents.executeJavaScript('document.querySelector("#liveBuiltIn").click()');
      ok(!!(await until(() => !/\/ui\/5\//.test(sw.webContents.getURL()) && sw.webContents.getURL().includes('settings.html'))), 'Use the built-in interface reloads Settings from the app');
      ok(!!(await until(() => sw.webContents.executeJavaScript('document.querySelector("#liverow b").textContent === "Built-in interface (chosen)" && !!document.querySelector("#liveOn")'))), 'Settings then offers live interface updates again');
      ok(!!(await until(() => !/\/ui\/5\//.test(dock.webContents.getURL()))), 'the dock goes back to the built-in interface too');
      await until(() => sw.webContents.executeJavaScript('document.querySelector("#liveOn").click(), true'));
      ok(!!(await until(() => Lv.info().live && Lv.info().n === 5)), 'and live interface updates come back on');
      sw.destroy(); await wait(300);
      await until(() => r.shown === false, 8000);

      // a broken bundle: every page throws on load. Two strikes and the built-in interface is back everywhere.
      const B = bundle(6, { 'ui/dock.js': s => 'throw new Error("broken live bundle");\n' + s, 'ui/settings.js': s => 'throw new Error("broken live bundle");\n' + s });
      serve = { 'manifest.json': JSON.stringify(B.manifest), 'ui-6.zip': B.zip };
      res = await Lv.check('test'); ok(res.ok && Lv.info().n === 6, 'a broken interface 6 downloads (its hash is fine)');
      ok(!!(await until(() => /\/ui\/6\/ui\/dock\.html/.test(dock.webContents.getURL()), 8000)), 'the dock reloads on it');
      main.openSettings('about');
      ok(!!(await until(() => Lv.info().bad.includes(6), 12000)), 'its uncaught errors in the first 10 s (twice) mark it bad');
      ok(!Lv.info().live && Lv.root() === ROOT, 'the built-in interface is back');
      ok(!!(await until(() => { const u = dock.webContents.getURL(); return u.includes('dock.html') && !/\/ui\/6\//.test(u); }, 8000)), 'the dock reloads on the built-in interface at once');
      ok(!!(await until(() => dock.webContents.executeJavaScript('document.querySelectorAll("#row .slot").length > 0'))), 'and draws its items again');
      const sw2 = await until(() => find(/settings\.html/));
      ok(!!sw2 && !!(await until(() => !/\/ui\/6\//.test(sw2.webContents.getURL()) && sw2.webContents.executeJavaScript('!!document.querySelector("nav button")'))), 'Settings comes back on the built-in interface');
      const st = JSON.parse(fs.readFileSync(path.join(DIR, 'ui', 'live.json'), 'utf8'));
      ok(st.bad.includes(6) && st.active === 0, 'the bad mark is saved for the next launch');
      res = await Lv.check('again'); ok(!res.ok && res.why === 'older', 'the bad bundle is not taken again');
      const logText = fs.readFileSync(path.join(DIR, 'logs', 'yourperdock.log'), 'utf8');
      ok(/interface 6 marked bad/.test(logText) && /interface 5 is ready/.test(logText), 'the log tells the story');
    } catch (e) { ok(false, 'crashed: ' + (e.stack || e)); }
    srv.close(); try { fs.rmSync(PK, { recursive: true, force: true }); } catch {}
    log(fails ? `liveui-e2e: ${fails} failed` : 'liveui-e2e: all passed');
    main.cleanExit(); app.exit(fails ? 1 : 0);
  });
});
