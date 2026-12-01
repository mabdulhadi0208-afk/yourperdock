// Live UI updates (lib/liveui.js), without Electron: manifest validation (hash mismatch, minShell, older n, unsafe files),
// the zip reader and writer, the CI packer, and the client against a local HTTP server standing in for the ui-live
// release (download, verify, atomic unpack, keep the last 2, strikes and the bad mark, built-in choice, a relaunch).
// Never touches the network.  node test/liveui.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), crypto = require('crypto'), { execFileSync } = require('child_process');
const Live = require('../lib/liveui.js'), API = require('../lib/uiapi.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ROOT = path.join(__dirname, '..'), VERSION = require('../package.json').version;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'liveui-'));

// a bundle built the way CI builds it (scripts/liveui-pack.js), optionally changed
function bundle(n, change = {}, over = {}) {
  const out = path.join(TMP, 'pack-' + n + '-' + Math.random().toString(36).slice(2));
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/liveui-pack.js'), String(n), out], { stdio: 'ignore' });
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  let files = Live.readZip(fs.readFileSync(path.join(out, m.zip)));
  for (const [k, v] of Object.entries(change)) { if (v === null) files.delete(k); else files.set(k, Buffer.from(v)); }
  const zip = Live.writeZip([...files.entries()]);
  return { zip, manifest: { ...m, sha256: Live.sha256(zip), size: zip.length, files: [...files.keys()], ...over } };
}

(async () => {
  /* ---------------------------------------------------------------- the pure parts */
  const ctx = { current: 3, uiApi: 2, appVersion: '1.5.0', livePaths: API.LIVE_PATHS };
  const good = { n: 4, zip: 'ui-4.zip', sha256: 'a'.repeat(64), size: 1000, minShell: 2, appVersion: '1.5.0', files: ['ui/dock.html', 'fonts/geist.woff2', 'build/icon.png'] };
  ok(Live.validateManifest(good, ctx).ok, 'a good manifest is taken');
  ok(Live.validateManifest({ ...good, n: 3 }, ctx).why === 'older' && Live.validateManifest({ ...good, n: 2 }, ctx).why === 'older', 'an n that is not newer than the current one is refused (older n)');
  ok(/newer app/.test(Live.validateManifest({ ...good, minShell: 3 }, ctx).why), 'a bundle that needs a newer preload API is refused (minShell above UI_API)');
  ok(Live.validateManifest({ ...good, minShell: 1 }, ctx).ok, 'a bundle for an older API still runs on a newer app');
  ok(/older than this app/.test(Live.validateManifest({ ...good, appVersion: '1.4.9' }, ctx).why), 'a bundle built before this app\'s release is refused (the built-in interface is newer)');
  ok(Live.validateManifest({ ...good, appVersion: '1.6.0' }, ctx).ok, 'a bundle built on a newer release with a covered API is taken');
  ok(!Live.validateManifest({ ...good, sha256: 'xyz' }, ctx).ok && !Live.validateManifest({ ...good, zip: '../ui-4.zip' }, ctx).ok && !Live.validateManifest({ ...good, size: 1e12 }, ctx).ok, 'bad hash, zip name and size are refused');
  for (const bad of ['main.js', 'preload.js', 'lib/liveui.js', 'ui/../main.js', '/etc/passwd', 'ui/x.node', 'ui/a\\b.js', 'native/bin/ypd-dock', 'build/icon.icns', 'ui/.hidden.js', 'fonts'])
    ok(!Live.validateManifest({ ...good, files: [...good.files, bad] }, ctx).ok, 'never taken in a bundle: ' + bad);
  ok(!Live.validateManifest(null, ctx).ok && !Live.validateManifest([], ctx).ok && !Live.validateManifest({ ...good, n: 1.5 }, ctx).ok, 'junk is refused');
  ok(Live.cmpVer('1.10.0', '1.9.9') === 1 && Live.cmpVer('1.5.0', '1.5.0') === 0 && Live.cmpVer('v1.4.0', '1.5.0') === -1, 'versions compare as numbers');

  const z = Live.writeZip([['ui/a.html', Buffer.from('<p>hi</p>')], ['fonts/f.woff2', crypto.randomBytes(5000)]]); const back = Live.readZip(z);
  ok(back.get('ui/a.html').toString() === '<p>hi</p>' && back.get('fonts/f.woff2').length === 5000, 'the zip writer and reader agree');
  let threw = false; const dmg = Buffer.from(z); dmg[40] ^= 0xff; try { Live.readZip(dmg); } catch { threw = true; } ok(threw, 'a damaged zip entry is caught by its CRC');
  try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); fs.writeFileSync(path.join(TMP, 't.zip'), z); execFileSync('unzip', ['-tq', path.join(TMP, 't.zip')], { stdio: 'ignore' }); ok(true, 'unzip reads our zips too'); } catch (e) { ok(e.code === 'ENOENT', 'unzip reads our zips too (' + e.message + ')'); }

  // the preload API: changing preload.js without bumping UI_API would send new screens to apps that cannot run them
  ok(crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'preload.js'))).digest('hex') === API.PRELOAD_SHA256, `preload.js matches UI_API ${API.UI_API} (if you changed the preload: bump UI_API in lib/uiapi.js and update PRELOAD_SHA256)`);
  ok(/liveui:state/.test(fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8')) && API.UI_API >= 1, 'the preload offers the live UI state to Settings');

  const P = bundle(9);
  ok(P.manifest.n === 9 && P.manifest.minShell === API.UI_API && P.manifest.appVersion === VERSION && API.REQUIRED.every(f => P.manifest.files.includes(f)), `the packer writes n, minShell ${P.manifest.minShell}, appVersion ${P.manifest.appVersion} and every required file (${P.manifest.files.length} files)`);
  ok(P.manifest.files.every(f => Live.safeEntry(f, API.LIVE_PATHS)) && !P.manifest.files.some(f => /^(main|preload)\.js$|^lib\//.test(f)), 'the packer only takes interface files');
  ok(Live.validateManifest(P.manifest, { current: 0, uiApi: API.UI_API, appVersion: VERSION, livePaths: API.LIVE_PATHS }).ok, 'what the packer writes, this app takes');

  /* ---------------------------------------------------------------- the client against a fake ui-live release */
  let serve = {}; const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url); if (req.url === '/elsewhere/manifest.json') { res.writeHead(200); return res.end(serve['manifest.json']); }
    const m = /^\/[^/]+\/[^/]+\/releases\/download\/ui-live\/(.+)$/.exec(req.url);
    const body = m && serve[m[1]]; if (!body) { res.writeHead(404); return res.end(); }
    if (m[1] === 'manifest.json' && serve.redirect) { res.writeHead(302, { Location: '/elsewhere/manifest.json' }); return res.end(); }
    res.writeHead(200); res.end(body);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const userData = path.join(TMP, 'userData'); const fakeApp = { getPath: () => userData, getVersion: () => VERSION };
  const events = []; const logs = [];
  const mk = (extra = {}) => Live.create({ app: fakeApp, repo: API.REPO, bundled: ROOT, uiApi: API.UI_API, livePaths: API.LIVE_PATHS, required: API.REQUIRED, network: true, base,
    log: (...a) => logs.push(a.join(' ')), onReady: n => events.push('ready ' + n), onBad: n => events.push('bad ' + n), ...extra }).init();

  const off = Live.create({ app: fakeApp, repo: API.REPO, bundled: ROOT, uiApi: API.UI_API, livePaths: API.LIVE_PATHS, network: false }).init();
  const before = hits.length; const r0 = await off.check(); off.start(1); await new Promise(r => setTimeout(r, 30)); off.stop();
  ok(!r0.ok && hits.length === before, 'with no network allowed (tests, self tests) nothing is ever asked');

  let L = mk(); ok(L.root() === ROOT && L.UI('dock.html') === path.join(ROOT, 'ui', 'dock.html') && !L.info().live, 'it starts on the built-in interface');
  const A = bundle(5, { 'ui/dock.html': '<!doctype html><meta name="live" content="5"><p>five' });
  serve = { 'manifest.json': JSON.stringify({ ...A.manifest, sha256: 'b'.repeat(64) }), 'ui-5.zip': A.zip };
  let r = await L.check(); ok(!r.ok && /sha256/.test(r.why) && L.root() === ROOT && !fs.existsSync(path.join(userData, 'ui', '5')), `a zip that does not match its hash is refused and nothing is unpacked (${r.why})`);
  serve = { 'manifest.json': JSON.stringify({ ...A.manifest, minShell: API.UI_API + 1 }), 'ui-5.zip': A.zip }; const h1 = hits.length;
  r = await L.check(); ok(!r.ok && /newer app/.test(r.why) && !hits.slice(h1).some(u => /\.zip$/.test(u)), 'a bundle for a newer preload API is not even downloaded');
  serve = { 'manifest.json': JSON.stringify({ ...A.manifest, files: [...A.manifest.files, 'ui/extra.js'] }), 'ui-5.zip': A.zip };
  r = await L.check(); ok(!r.ok && /files the manifest lists/.test(r.why), 'a zip whose files differ from the manifest is refused');
  const T = bundle(5, { 'ui/../../evil.js': 'x' }); serve = { 'manifest.json': JSON.stringify({ ...A.manifest, sha256: T.manifest.sha256, size: T.manifest.size }), 'ui-5.zip': T.zip };
  r = await L.check(); ok(!r.ok && !fs.existsSync(path.join(userData, 'evil.js')), 'a zip with a path that climbs out is refused');
  serve = { 'manifest.json': JSON.stringify(A.manifest), 'ui-5.zip': A.zip, redirect: true };
  r = await L.check('test');
  ok(r.ok && r.n === 5 && L.root() === path.join(userData, 'ui', '5') && /content="5"/.test(fs.readFileSync(L.UI('dock.html'), 'utf8')) && events.includes('ready 5'), 'a good bundle (behind a redirect) is downloaded, verified, unpacked to userData/ui/5 and used for the next load');
  ok(!fs.readdirSync(path.join(userData, 'ui')).some(x => x.startsWith('.tmp-')), 'no temp folder is left behind');
  ok(fs.existsSync(path.join(L.root(), 'fonts', 'geist.woff2')) && fs.existsSync(path.join(L.root(), 'build', 'icon.png')), 'fonts and the icon come along (the pages find ../fonts and ../build)');
  r = await L.check(); ok(!r.ok && r.why === 'older', 'the same n again is not downloaded twice');
  const B = bundle(6), C = bundle(7);
  serve = { 'manifest.json': JSON.stringify(B.manifest), 'ui-6.zip': B.zip }; await L.check();
  serve = { 'manifest.json': JSON.stringify(C.manifest), 'ui-7.zip': C.zip }; await L.check();
  ok(L.info().n === 7 && fs.readdirSync(path.join(userData, 'ui')).filter(x => /^\d+$/.test(x)).sort().join() === '6,7', 'the last 2 bundles are kept, older ones removed');
  serve = { 'manifest.json': JSON.stringify(A.manifest), 'ui-5.zip': A.zip }; r = await L.check(); ok(!r.ok && r.why === 'older' && L.info().n === 7, 'an older n on the release never goes back');

  // a relaunch picks the bundle up again; a relaunch of a newer app version drops it
  L = mk(); ok(L.info().live && L.info().n === 7, 'after a relaunch the live bundle is used again');
  const L2 = Live.create({ app: { ...fakeApp, getVersion: () => '9.0.0' }, repo: API.REPO, bundled: ROOT, uiApi: API.UI_API, livePaths: API.LIVE_PATHS, required: API.REQUIRED, network: false }).init();
  ok(!L2.info().live && L2.root() === ROOT, 'after a full update the older live bundle steps aside for the newer built-in interface');

  // the built-in choice
  let bi = L.useBuiltIn(true); ok(bi.changed && !L.info().live && L.root() === ROOT && L.info().available === 7, 'Use the built-in interface switches at once and keeps the bundle aside');
  ok(!mk().info().live, 'and the choice survives a relaunch');
  bi = L.useBuiltIn(false); ok(bi.changed && L.info().n === 7, 'live interface updates can be turned back on');

  // the launch guard: two strikes and the bundle is bad
  L.strike(7, 'test strike'); ok(L.info().live && !L.info().bad.includes(7), 'one strike is not enough');
  L.strike(7, 'test strike'); ok(!L.info().live && L.info().bad.includes(7) && L.root() === ROOT && events.includes('bad 7'), 'a second strike marks it bad and the built-in interface comes back');
  L.strike(0, 'built-in'); ok(true, 'a strike against the built-in interface does nothing');
  ok(!mk().info().live, 'a bad bundle stays off after a relaunch');
  serve = { 'manifest.json': JSON.stringify(C.manifest), 'ui-7.zip': C.zip }; r = await mk().check(); ok(!r.ok && r.why === 'older', 'a bad bundle is never downloaded again');
  const D = bundle(8); serve = { 'manifest.json': JSON.stringify(D.manifest), 'ui-8.zip': D.zip }; L = mk(); r = await L.check(); ok(r.ok && L.info().n === 8, 'the next good bundle is taken after a bad one');

  // the window guard, with a fake window
  const EventEmitter = require('events'); const wc = new EventEmitter(); const win = { webContents: wc, loadFile: (f) => { win.file = f; return Promise.resolve(); } };
  L.load(win, 'dock.html', {}); ok(win.file === path.join(userData, 'ui', '8', 'ui', 'dock.html') && !L.isStale(win), 'load() takes the page from the live bundle');
  wc.emit('console-message', { level: 'error', message: 'Uncaught Error: boom' }); wc.emit('console-message', { level: 'error', message: 'Uncaught Error: boom again' });
  ok(!L.info().bad.includes(8), 'one load with errors is one strike, however many errors');
  L.load(win, 'dock.html', {}); wc.emit('console-message', {}, 3, 'Uncaught TypeError: x');
  ok(L.info().bad.includes(8) && L.isStale(win), 'a second load that throws in its first 10 s marks it bad (old and new console-message forms)');
  const P2 = bundle(10); serve = { 'manifest.json': JSON.stringify(P2.manifest), 'ui-10.zip': P2.zip }; await L.check();
  L.load(win, 'dock.html', {}); win.__live.at -= 11000; wc.emit('console-message', { level: 'error', message: 'Uncaught late' });
  wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', '', true);
  ok(!JSON.parse(fs.readFileSync(path.join(userData, 'ui', 'live.json'), 'utf8')).strikes[10], 'errors after 10 s and aborted loads are no strikes');
  wc.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', '', true); L.load(win, 'x.html', {}); wc.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', '', true);
  ok(L.info().bad.includes(10), 'a window that fails to load twice marks the bundle bad');

  srv.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `liveui: ${fails} failed` : 'liveui: all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crashed: ' + (e.stack || e)); process.exit(1); });
