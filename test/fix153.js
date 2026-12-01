// 1.5.3, the bug-fix and speed release: one regression check per bug fixed, in the real main process (test/boot.js) with
// the fake helper (test/fake-helper.js), plus the dock and Settings pages on sample data (test/fakeapi.js).
//   - the widgets start even when the dock page says it is shown before its window is visible (a start-up race), and the
//     same numbers are not sent again every 5 s
//   - the dock's pill (drop zones, keep clear) is its place at rest, also when it is rebuilt while auto-hide has it away
//   - Hide YourperDock (the menu-bar toggle) stops the helper's edge watch, and Show starts it again when needed
//   - leaving keyboard focus while the pointer is on the dock keeps the dock catching the pointer
//   - stack pictures go to the dock as file URLs, not as megabytes of base64
//   - the pointer leaving the window: magnification settles, the label goes, auto-hide counts down
//   - the dock fits its screen: with many apps the icons shrink so the first and last stay reachable
//   - frames write transforms, not inherited custom properties
//   - a fast scroll on a stack opens it once
//   - Settings, Apps in the dock: two quick Removes remove both apps
// Run: xvfb-run -a npx electron test/fix153.js --no-sandbox   (writes /tmp/ypd-fix153.log)
const fs = require('fs'), path = require('path'), os = require('os');
const { performance } = require('perf_hooks');
const LOGF = '/tmp/ypd-fix153.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const FLOG = path.join(os.tmpdir(), `ypd-fix153-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
process.env.YPD_HELPER = `${node} ${path.join(__dirname, 'fake-helper.js')}`; process.env.YPD_FAKE_LOG = FLOG; process.env.YPD_NO_FILMS = '1';
process.env.YPD_FAKE_WIDGETS = JSON.stringify({ battery: { level: 70, state: 'discharging', remaining: '3:10', source: 'Battery' }, volume: 40 });
process.env.YPD_FAKE_RUNNING = JSON.stringify([{ path: '/Applications/Safari.app', name: 'Safari', pid: 4242, front: true }]);
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version, autohide: false, widgets: { clock: true, battery: true, volume: true, media: false } });
// a Mac's cost of starting a process on the main thread (as in test/lag.js): it is what let the page's "shown" arrive
// before the window was visible, so the widgets never started
const busy = ms => { const e = performance.now() + ms; while (performance.now() < e); };
{ const cp = require('child_process'); for (const k of ['spawn', 'execFile']) { const o = cp[k]; cp[k] = function (...a) { busy(100); return o.apply(this, a); }; } }
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()) && !/fake/.test(b.__kind || ''));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(60); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
const lastOf = (cmd) => got().filter(o => o.cmd === cmd).pop();
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 170000);
const page = async (file, settings, size = [1400, 620]) => {
  process.env.FAKE_SETTINGS = JSON.stringify(settings || {});
  const w = new BrowserWindow({ width: size[0], height: size[1], show: true, frame: false, webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false } });
  w.__kind = 'fake'; const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(e.message); });
  await w.loadFile(path.join(__dirname, '..', 'ui', file)); await wait(1500); process.env.FAKE_SETTINGS = '';
  return { w, errs, js: c => w.webContents.executeJavaScript(c) };
};
app.whenReady().then(async () => {
  try {
    const dock = await until(() => BrowserWindow.getAllWindows().find(b => /dock\.html/.test(b.webContents.getURL())));
    const js = c => dock.webContents.executeJavaScript(c);
    await until(() => !dock.webContents.isLoading());
    await js(`window.__wd = 0; ypd.on('widgets:data', () => window.__wd++)`);
    ok(!!(await until(() => js(`(document.querySelector('.wbat small')||{}).textContent === '70%'`), 8000)), 'the battery widget fills in after start-up, whichever of the page and the window is ready first');
    // the race itself, step by step: the page says it is shown while its window is still hidden, then the load finishes
    { const rec0 = [...main.docks.values()][0]; rec0.win.hide(); await js('ypd.shown(true)'); await wait(200); await js('window.__wd = 0');
      rec0.win.webContents.emit('did-finish-load'); await wait(300);
      ok(!!(await until(() => js('window.__wd > 0'), 7000)), 'shown before the window was visible: the widgets still start once it is'); }
    await wait(1500); await js('window.__wd = 0'); await wait(11000);
    ok((await js('window.__wd')) === 0, `the same widget numbers are not sent again every 5 s (${await js('window.__wd')} sends in 11 s)`);
    // the pill at rest, also when the dock is rebuilt while auto-hide has it away
    const rec = [...main.docks.values()][0];
    await until(() => rec.pill); const rest = { ...rec.pill };
    main.patch({ autohide: true }); dock.webContents.sendInputEvent({ type: 'mouseMove', x: 20, y: 20 });
    ok(!!(await until(() => js('__ypd.hidden && !__ypd.state.raf'), 5000)), 'with auto-hide the dock slides away');
    await js(`(() => { const d = document.querySelector('#row .slot.app'); d.dataset.t = 1; })()`);
    main.refreshApps('load'); await js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'); await wait(300);
    dock.webContents.send('apps:update', { running: [{ path: '/Applications/Safari.app', name: 'Safari', pid: 4242, front: false }, { path: '/Applications/Notes2.app', name: 'Notes2', pid: 4243, front: true }], recent: [] }); await wait(600);
    ok(Math.abs(rec.pill.t - rest.t) < 1 && rec.pill.t + rec.pill.h <= dock.getBounds().height, `a rebuild while hidden still reports the shelf where it rests (top ${rest.t} then ${rec.pill.t}, window ${dock.getBounds().height})`);
    const dz = lastOf('dropzones'); const [wx, wy] = dock.getPosition();
    ok(!!dz && dz.rects.length === 1 && dz.rects[0].y + dz.rects[0].h <= wy + dock.getBounds().height + 1, `the helper's drop zone stays on the screen (${JSON.stringify(dz && dz.rects)})`);
    // Hide YourperDock stops the edge watch; Show brings it back
    ok(!!(await until(() => (lastOf('edges') || {}).rects?.length === 1)), 'the hidden dock has its edge watched');
    main.toggleDock(); await wait(300);
    ok((lastOf('edges') || {}).rects?.length === 0, 'Hide YourperDock stops the edge watch (no global mouse monitor while you hid it)');
    main.toggleDock(); await wait(300);
    ok((lastOf('edges') || {}).rects?.length === 1, 'Show YourperDock starts it again while auto-hide has the dock away');
    main.patch({ autohide: false }); await until(() => js('!__ypd.hidden'));
    // keyboard focus ends while the pointer is on the dock
    const calls = []; const orig = rec.win.setIgnoreMouseEvents.bind(rec.win); rec.win.setIgnoreMouseEvents = (v, o) => { calls.push(v); return orig(v, o); };
    rec.over = true; await js('ypd.focusDock(true)'); await wait(150); await js('ypd.focusDock(false)'); await wait(150);
    ok(calls.length >= 2 && calls[calls.length - 1] === false, `leaving keyboard focus over the dock keeps it catching the pointer (${JSON.stringify(calls)})`);
    rec.win.setIgnoreMouseEvents = orig; rec.over = false;
    // stack pictures: a file URL
    const pic = path.join(T.DIR, 'Big "photo" (1).png'); fs.writeFileSync(pic, Buffer.alloc(3 << 20, 1));
    const u = await main.imageThumb(pic);
    ok(typeof u === 'string' && u.startsWith('file:///') && u.length < 400 && !/["'()]/.test(u) && require('url').fileURLToPath(u) === pic, `a picture in a stack is sent as a file URL safe inside url("") (${u && u.slice(-40)})`);
    ok((await main.imageThumb(path.join(T.DIR, 'nothing.png'))) === null && (await main.imageThumb(path.join(T.DIR, 'settings.json'))) === null, 'missing files and non-pictures get none');

    // ---- the dock page on sample data
    let P = await page('dock.html', { autohide: false, hideDelay: 200 });
    let pos = await P.js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
    P.w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[3][0]), y: Math.round(pos[3][1]) }); await wait(700);
    const mag = await P.js(`({ s: Math.max(...__ypd.items.map(i => i.s || 1)), tip: +document.getElementById('tip').style.opacity, custom: __ypd.items.some(i => i.el.style.getPropertyValue('--s') || i.el.style.getPropertyValue('--x')), ic: __ypd.items.some(i => /scale/.test((i.el.querySelector('.ic')||{style:{}}).style.transform || '')) })`);
    ok(mag.s > 1.4 && mag.tip > .9, `hovered: magnified (${mag.s.toFixed(2)}) with the label up`);
    ok(!mag.custom && mag.ic, 'frames write transforms on the slot and its picture, not inherited custom properties (a restyle of one element, not a subtree)');
    await P.js(`__fake.emit('settings:update', Object.assign({}, ${JSON.stringify({ edge: 'bottom', size: 56, magnify: true, magnification: 1.7, shelfStyle: 'floating', autohide: true, hideDelay: 200, sounds: false })}, { pinned: __fake.paths.slice(0, 8), stacks: [{ path: '/Users/you/Downloads', view: 'fan' }], trash: true, widgets: { clock: true } }))`); await wait(300);
    P.w.webContents.sendInputEvent({ type: 'mouseLeave', x: Math.round(pos[3][0]), y: -4 }); await wait(1300);
    const left = await P.js(`({ s: Math.max(...__ypd.items.map(i => i.s || 1)), tip: +document.getElementById('tip').style.opacity, hidden: __ypd.hidden, raf: __ypd.state.raf })`);
    ok(left.s === 1 && left.tip === 0 && !left.raf, `the pointer leaving the window settles the magnification and drops the label (${JSON.stringify(left)})`);
    ok(left.hidden, 'and auto-hide counts down from there: the dock slides away');
    ok(P.errs.length === 0, `no console errors in the dock (${P.errs.join(' | ')})`);
    P.w.destroy();
    // fits its screen
    const many = Array.from({ length: 16 }, (_, i) => `/Applications/Many ${i}.app`);
    P = await page('dock.html', { pinned: many }, [1100, 620]);
    const fit = await P.js(`(() => { const r = document.getElementById('shelf').getBoundingClientRect(); return { l: r.left, r: r.right, W: innerWidth, size: getComputedStyle(document.documentElement).getPropertyValue('--size').trim() }; })()`);
    ok(fit.l >= 0 && fit.r <= fit.W && parseFloat(fit.size) < 56 && parseFloat(fit.size) >= 20, `22 items and four widgets on a 1100 px screen: the icons shrink to ${fit.size} and the whole dock is on screen (${Math.round(fit.l)} to ${Math.round(fit.r)} of ${fit.W})`);
    await P.js(`__fake.emit('settings:update', Object.assign({}, ${JSON.stringify({ edge: 'bottom', size: 56, magnify: true, magnification: 1.7, shelfStyle: 'floating', pinned: ['/Applications/Finder.app', '/Applications/Safari.app'], stacks: [], trash: true, widgets: {} })}))`); await wait(800);
    ok((await P.js(`getComputedStyle(document.documentElement).getPropertyValue('--size').trim()`)) === '56px', 'with room again it grows back to the size you chose');
    P.w.destroy();
    // a fast scroll on a stack opens it once
    process.env.FAKE_STACK_MS = '250'; P = await page('dock.html', {}); delete process.env.FAKE_STACK_MS;
    await P.js(`window.__fi = 0; new MutationObserver(m => m.forEach(x => { if (x.target.className.includes('on')) window.__fi++; })).observe(document.getElementById('fan'), { attributes: true, attributeFilter: ['class'] })`);
    const st = await P.js(`(() => { const r = document.querySelector('.slot.stack').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    for (let i = 0; i < 12; i++) P.w.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(st[0]), y: Math.round(st[1]), deltaX: 0, deltaY: -40 });
    await wait(1500);
    const fi = await P.js('window.__fi'), n = await P.js(`document.querySelectorAll('#fan .fi').length`);
    ok(n > 0 && fi === 1, `twelve wheel events on a stack open its fan once (${fi} openings, ${n} tiles shown)`);
    P.w.destroy();
    // Settings: two quick Removes
    P = await page('settings.html', {}, [860, 640]);
    await P.js(`__settings.go('apps', true)`); await wait(400);
    const before = await P.js('__settings.S.pinned.slice(0, 2)');
    await P.js('Promise.all([__settings.removePin(0), __settings.removePin(1)])'); await wait(400);
    const after = await P.js('__settings.S.pinned');
    ok(!after.includes(before[0]) && !after.includes(before[1]), `two Removes pressed together remove both apps (${before.map(p => path.basename(p)).join(', ')} gone: ${!after.includes(before[0])}, ${!after.includes(before[1])})`);
    P.w.destroy();
  } catch (e) { ok(false, 'crashed: ' + (e && e.stack || e)); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); app.exit(fails ? 1 : 0);
});
