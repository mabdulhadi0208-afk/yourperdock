// Smoke and self test: boots the real app (test/boot.js) like a fresh install, then checks the dock window, the intro on
// first launch, Settings, the update card, the IPC the pages use, and the log; then runs the release gate's own self test
// (YPD_SELFTEST=1) in a separate process, exactly as CI does on the Mac.
// Run: xvfb-run -a npx electron test/smoke.js --no-sandbox   (writes /tmp/ypd-smoke.log)
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const LOGF = '/tmp/ypd-smoke.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
process.env.YPD_FAKE_RUNNING = JSON.stringify([{ path: '/Applications/Safari.app', name: 'Safari', pid: 4242, front: true }]);
const T = require('./boot.js'); const { app, DIR, main } = T;
const { BrowserWindow } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(100); } return null; };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  try {
    const dock = await until(() => find(/dock\.html/)); ok(!!dock, 'a dock window opens');
    ok(!!(await until(() => dock.webContents.executeJavaScript('document.querySelectorAll("#row .slot").length >= 8'))), 'the dock draws its apps, stacks and Trash');
    ok(!!(await until(() => dock.webContents.executeJavaScript('!!document.querySelector(\'.slot.run[data-path="/Applications/Safari.app"].front\')'))), 'running apps from the main process get a dot and the front one its bar');
    const b = dock.getBounds(); ok(b.height <= 620 && b.width > 600, `the dock window sits along the bottom edge (${b.width} x ${b.height})`);
    const intro = await until(() => find(/intro\.html/), 6000); ok(!!intro, 'the intro plays on first launch');
    if (intro) { await until(() => intro.webContents.executeJavaScript('!!window.__intro')); await intro.webContents.executeJavaScript('__intro.end()'); }
    ok(!!(await until(() => !find(/intro\.html/) && main.S.introSeen, 5000)), 'skipping the intro closes it and it is not shown again');
    main.openSettings('look'); const sw = await until(() => find(/settings\.html/)); ok(!!sw, 'Settings opens');
    const hz = await until(() => sw.webContents.executeJavaScript('(document.querySelector(".page.on .hz")||{}).textContent||""'));
    ok(/Hz/.test(hz || '') && /refresh rate \(up to 240 Hz\)/.test(await sw.webContents.executeJavaScript('document.body.textContent')), `Settings, Motion shows the display's refresh rate (${hz})`);
    await sw.webContents.executeJavaScript('document.querySelector(\'.seg[data-k="theme"] button[data-v="ink"]\').click()'); await wait(400);
    ok(main.S.theme === 'ink' && require('electron').nativeTheme.themeSource === 'dark', 'choosing Ink switches every window to dark');
    await sw.webContents.executeJavaScript('document.querySelector(\'.seg[data-k="theme"] button[data-v="auto"]\').click()'); await wait(300);
    const exp = await sw.webContents.executeJavaScript('ypd.exportSettings()'); ok(exp.ok && JSON.parse(exp.data).app === 'YourperDock', 'export works');
    const imp = await sw.webContents.executeJavaScript(`ypd.importSettings(${JSON.stringify(JSON.stringify({ ...JSON.parse(exp.data), settings: { ...JSON.parse(exp.data).settings, size: 60 } }))})`);
    ok(imp.ok && main.S.size === 60, 'import applies at once');
    ok(!!(await until(() => dock.webContents.executeJavaScript('getComputedStyle(document.documentElement).getPropertyValue("--size").trim()==="60px"'))), 'the dock repaints live from Settings');
    sw.destroy();
    // the updater's own first check runs 3 s after boot and settles the card's state; let it finish first, so it cannot
    // overwrite the test state while the card is checked (a race that depended on how fast the steps above ran)
    await until(() => process.uptime() > 4.5 && main.Updater.actions.state().status !== 'checking', 15000); await wait(300);
    main.Updater._test('ready'); const card = await until(() => find(/update\.html/)); ok(!!card, 'the update card opens');
    ok(!!(await until(() => card.webContents.executeJavaScript('document.getElementById("go").textContent==="Restart now"'))), 'the update card offers Restart now when an update is ready');
    main.Updater.actions.close();
    const stats = await dock.webContents.executeJavaScript('ypd.lagStats()'); ok(stats && stats.ipc && Object.keys(stats.ipc).length > 3, 'the lag watch times every IPC handler');
    const logTxt = fs.readFileSync(path.join(DIR, 'logs', 'yourperdock.log'), 'utf8');
    ok(/boot 1\.\d+\.\d+/.test(logTxt) && !/UNCAUGHT|UNHANDLED/.test(logTxt), 'the log has the boot line and no errors');
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  // the release gate's self test, in its own process
  const DIR2 = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ypd-self-'));
  fs.writeFileSync(path.join(DIR2, 'settings.json'), JSON.stringify({ introSeen: true }));
  const env = { ...process.env, YPD_SELFTEST: '1', YPD_TEST_DIR: DIR2 }; delete env.ELECTRON_RUN_AS_NODE;
  const r = await new Promise(res => { const c = spawn(process.execPath, [path.join(__dirname, 'boot.js'), '--no-sandbox'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', () => {}); const k = setTimeout(() => c.kill('SIGKILL'), 40000); c.on('exit', code => { clearTimeout(k); res({ code, out }); }); });
  for (const l of r.out.split('\n').filter(l => /^(PASS|FAIL)/.test(l))) log('  selftest ' + l);
  ok(r.code === 0 && /SELFTEST PASS/.test(r.out), `the release gate's self test passes (exit ${r.code})`);
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); app.exit(fails ? 1 : 0);
});
