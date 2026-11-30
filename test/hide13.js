// 1.3: the quick auto-hide and the haptics, in the dock itself (ui/dock.html with sample data, test/fakeapi.js).
//   - timing on a fake clock: the dock is still up at 199 ms after the pointer leaves and hidden at exactly 200 ms; the
//     slide starts on the next frame; the other delays (0, 0.5 s) work; moving around outside does not restart the wait
//   - real time: hidden no sooner than 200 ms after the pointer left and moving within about a frame of it
//   - the edge: touching it brings the dock back at once; resting on the edge (anywhere along it) never hides it again, so
//     nothing flickers; coming back while it is still sliding out brings it back; the helper's edge event brings it back
//   - haptics: alignment as magnification snaps onto each new icon, at most one per 60 ms; level on a click; generic when a
//     file drag crosses into the dock and when a drop lands on a stack, and when a reorder snaps; none with the setting off
// Run: xvfb-run -a npx electron test/hide13.js --no-sandbox   (writes /tmp/ypd-hide13.log)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const LOGF = '/tmp/ypd-hide13.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(40); } return null; };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 150000);
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    process.env.FAKE_SETTINGS = JSON.stringify({ autohide: false, hideDelay: 200, haptics: true });
    const w = new BrowserWindow({ width: 1400, height: 620, show: true, frame: false, backgroundColor: '#b9b2a5', webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false } });
    const errs = []; w.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 3) errs.push(msg); });
    await w.loadFile(path.join(__dirname, '..', 'ui', 'dock.html')); await wait(1500);
    const js = c => w.webContents.executeJavaScript(c);
    const move = (x, y) => w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    const pos = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
    const H = await js('innerHeight'), y = pos[0][1];
    // a fake clock the dock's auto-hide and haptic rate limit run on
    await js(`window.__fc = { t: 1000, q: [], id: 0 };
      __ypd.useClock({ now: () => __fc.t, set: (f, ms) => { const id = ++__fc.id; __fc.q.push({ id, at: __fc.t + ms, f }); return id; }, clear: (id) => { __fc.q = __fc.q.filter(x => x.id !== id); } });
      window.__adv = (ms) => { const end = __fc.t + ms; for (;;) { __fc.q.sort((a, b) => a.at - b.at); const n = __fc.q[0]; if (!n || n.at > end) break; __fc.q.shift(); __fc.t = n.at; n.f(); } __fc.t = end; return __ypd.hidden; }; 1`);
    await js(`ypd.setSettings({ autohide: true })`); await wait(120);
    move(pos[2][0], y); await wait(120);
    ok(!(await js('__adv(3000)')), 'with the pointer on the dock it never hides');
    // leave, and step the fake clock
    move(700, 60); await wait(80);
    const leaveAt = await js('__ypd.leaveAt');
    ok(!(await js('__adv(199)')), 'still up 199 ms after the pointer left');
    move(500, 80); move(300, 120); await wait(60);
    ok(!(await js('__adv(0)')), 'moving around away from the dock does not restart (or shorten) the wait');
    ok(await js('__adv(1)'), 'hidden at 200 ms');
    const hid = await js('__ypd.hiddenAt'); ok(hid - leaveAt === 200, `exactly 200 ms after the pointer left (${hid - leaveAt} ms)`);
    await js(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const v1 = await js('__ypd.hideSp.v'); ok(v1 > 0, `the slide starts on the next frame (${v1.toFixed(3)} of the way after one frame)`);
    const t0 = Date.now(); await js(`new Promise(r => { const f = () => (__ypd.state.raf || !__ypd.hidden ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); })`); const slideMs = Date.now() - t0;
    ok((await js('__ypd.hideSp.v')) === 1 && !(await js('__ypd.state.raf')), `it slides away calmly and stops (${slideMs} ms more, no loop left running)`);
    const sp = require('../ui/magnify.js'); const sim = sp.simulate(sp.SPRINGS.leave, 0, 1, 120, 2000); const over = Math.max(...sim.path.map(p => p[1]));
    ok(over <= 1.001 && sim.settleMs < 650, `the slide away is a quick spring with no bounce (overshoot ${(over - 1).toFixed(4)}, settles in ${Math.round(sim.settleMs)} ms)`);
    // the edge brings it back at once
    move(40, H - 1); await wait(40);
    ok(!(await js('__ypd.hidden')), 'touching the screen edge brings it back at once (even far from the icons)');
    // resting on the edge: no flicker, however long, wherever along it
    let flips = 0, last = false;
    for (let i = 0; i < 20; i++) { move(40 + i * 60, H - 1 - (i % 2)); await wait(15); const h = await js('__adv(150)'); if (h !== last) { flips++; last = h; } }
    ok(flips === 0 && !(await js('__adv(5000)')), `resting on the edge holds it up: no flicker (${flips} changes over 20 moves and 8 s)`);
    // leave the edge, it goes after 200 ms
    move(700, 60); await wait(60); ok(!(await js('__adv(150)')), 'leaving the edge starts the wait again');
    ok(await js('__adv(60)'), 'and it hides once the 200 ms are up');
    // coming back while it is still on its way out
    move(pos[3][0], y); await wait(40);
    ok(!(await js('__ypd.hidden')), 'coming back over the dock while it is still sliding out brings it back');
    await wait(700);
    // the helper's edge event (when macOS does not pass the pointer to the window)
    move(700, 60); await wait(60); await js('__adv(250)'); ok(await js('__ypd.hidden'), 'hidden again');
    await js(`__fake.emit('dock:edge', true)`); await wait(30); ok(!(await js('__ypd.hidden')), 'the helper saying the pointer touched the edge brings it back');
    // other delays
    await js(`ypd.setSettings({ hideDelay: 500 })`); await wait(120); move(pos[1][0], y); await wait(60); move(700, 60); await wait(60);
    ok(!(await js('__adv(499)')) && (await js('__adv(1)')), 'Hide delay 0.5 s: up at 499 ms, hidden at 500 ms');
    move(40, H - 1); await wait(40); await js(`ypd.setSettings({ hideDelay: 0 })`); await wait(120); move(pos[1][0], y); await wait(60); move(700, 60); await wait(60);
    ok(await js('__ypd.hidden'), 'Hide delay none: it goes the moment the pointer leaves');
    move(40, H - 1); await wait(40); await js(`ypd.setSettings({ hideDelay: 200, autohide: false })`); await wait(120);
    move(700, 60); await wait(60); ok(!(await js('__adv(3000)')), 'with auto-hide off it stays');
    // real time: no sooner than 200 ms, and moving within about a frame of it
    await js(`__ypd.useClock({ now: () => performance.now(), set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) }); ypd.setSettings({ autohide: true })`); await wait(150);
    const real = [];
    for (let k = 0; k < 3; k++) {
      move(pos[2][0], y); await wait(200);
      await js(`window.__mv = null; (() => { const f = (t) => { if (__ypd.hidden && __ypd.hideSp.v > 0) { window.__mv = performance.now(); return; } requestAnimationFrame(f); }; requestAnimationFrame(f); })(); 1`);
      move(700, 60); await wait(700);
      const r = await js(`[__ypd.leaveAt, __ypd.hiddenAt, window.__mv]`); real.push([r[1] - r[0], r[2] - r[0]]);
      move(40, H - 1); await wait(300);
    }
    log('real time (hidden at, first moving frame at), ms after leaving: ' + real.map(r => r.map(x => x.toFixed(1)).join('/')).join('  '));
    ok(real.every(r => r[0] >= 199.5), 'real time: never hidden before 200 ms');
    ok(real.filter(r => r[1] <= 200 + 40).length >= 2, 'real time: moving within about a frame of 200 ms (xvfb runs at 60 Hz; 2 of 3 under load)');
    await js(`ypd.setSettings({ autohide: false })`); await wait(150);
    await js(`window.__fc.t = performance.now() + 1e6; __ypd.useClock({ now: () => __fc.t, set: (f, ms) => { const id = ++__fc.id; __fc.q.push({ id, at: __fc.t + ms, f }); return id; }, clear: (id) => { __fc.q = __fc.q.filter(x => x.id !== id); } }); 1`);

    // ---------------------------------------------------------------- haptics
    const taps = async () => (await js('__fake.acts()')).filter(a => a[0] === 'haptic').map(a => a[1]);
    move(700, 60); await wait(300); await js('__fake.reset()');
    // a slow sweep: one alignment per icon it settles on
    // a slow sweep in small steps, like a hand: one alignment each time the label moves to a new icon, and only then
    let changes = 0, lastName = '';
    for (let i = 0; i <= 40; i++) { move(pos[0][0] + (pos[5][0] - pos[0][0]) * i / 40, y); await wait(25); await js('__adv(100)'); const nm = await js(`document.getElementById('tip').textContent`); if (nm && nm !== lastName) { changes++; lastName = nm; } }
    let t = await taps(); ok(t.length >= 5 && t.length === changes && t.every(k => k === 'alignment'), `alignment each time magnification snaps onto a new icon (${t.length} taps, ${changes} icons named along the way)`);
    // a fast sweep: rate limited to one per 60 ms
    move(700, 60); await wait(200); await js('__fake.reset(); __adv(500)');
    for (let i = 0; i < 8; i++) { move(pos[i][0], y); await wait(30); await js('__adv(10)'); }
    t = await taps(); ok(t.length >= 1 && t.length <= 2, `a fast sweep is rate limited, at most one tap per 60 ms (${t.length} taps over 8 icons in 80 ms)`);
    // a click: level. First the dock must be fully shown and settled under the pointer (on a slow runner the sweep above
    // can still be springing), then the click goes to where the icon IS now, the press is sampled over the whole press,
    // and the tap is waited for.
    await js('__fake.reset(); __adv(500)');
    move(pos[3][0], y); await wait(60);
    ok(!!(await until(() => js('!__ypd.hidden && __ypd.hideSp.v === 0 && !__ypd.state.raf'), 5000)), 'before the click the dock is shown and settled');
    const at = await js(`(() => { const el = __ypd.items.filter(i => i.kind === 'app')[3].el.querySelector('.ic'); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    move(at[0], at[1]); await wait(60);
    await js(`window.__pressMax = 0; window.__pressOn = true; (() => { const f = () => { window.__pressMax = Math.max(window.__pressMax, document.querySelectorAll('.slot.press').length); if (window.__pressOn) requestAnimationFrame(f); }; requestAnimationFrame(f); })(); 1`);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(at[0]), y: Math.round(at[1]), button: 'left', clickCount: 1 });
    await until(() => js('window.__pressMax >= 1'), 1000); await wait(40);
    w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(at[0]), y: Math.round(at[1]), button: 'left', clickCount: 1 });
    await wait(60); const pressMax = await js('window.__pressOn = false, window.__pressMax');
    ok(pressMax === 1, `the icon gives under the click (a jelly press; ${pressMax} pressed at most)`);
    t = await until(async () => { const k = await taps(); return k.includes('level') ? k : null; }, 3000) || await taps();
    ok(t.includes('level'), `a click or launch is a level change (${t})`);
    ok(!!(await until(() => js(`document.querySelectorAll('.slot.press').length === 0`), 2000)), 'and springs back on release');
    await wait(1500);
    // a file drag: generic when it crosses into the dock, when it moves onto a stack, and when the drop lands
    await js('__fake.reset(); __adv(500)');
    await js(`(()=>{const el=document.querySelector('.slot.stack .ic'); const r=el.getBoundingClientRect(); const dt=new DataTransfer(); dt.items.add(new File(['x'],'Report.pdf'));
      const at=(type)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,dataTransfer:dt}));
      at('dragover'); at('dragover'); at('drop'); })()`); await wait(300);
    t = await taps(); const g = t.filter(k => k === 'generic').length;
    ok(g >= 2, `a file drag crossing into the dock and onto a stack, and the drop landing, are generic taps (${t})`);
    const dropped = (await js('__fake.acts()')).some(a => a[0] === 'stackDrop'); ok(dropped, 'the drop still lands in the stack');
    // reorder: drag an app along the dock
    await wait(800); await js('__fake.reset(); __adv(500)'); move(700, 60); await wait(300);
    const sx = Math.round(pos[1][0]), sy = Math.round(y);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy }); await wait(60);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 }); await wait(40);
    for (let i = 1; i <= 20; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(sx + (pos[4][0] - sx) * i / 20), y: sy, modifiers: ['leftButtonDown'] }); await wait(16); await js('__adv(20)'); }
    w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(pos[4][0]), y: sy, button: 'left', clickCount: 1 }); await wait(400);
    t = await taps(); ok(t.filter(k => k === 'generic').length >= 2, `a reorder snaps with generic taps as it passes each place, and as it lands (${t.filter(k => k === 'generic').length})`);
    await wait(800);
    // the setting off: nothing at all
    await js(`ypd.setSettings({ haptics: false })`); await wait(150); await js('__fake.reset(); __adv(500)'); move(700, 60); await wait(200);
    for (let i = 0; i < 6; i++) { move(pos[i][0], y); await wait(30); await js('__adv(100)'); }
    w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(pos[3][0]), y: Math.round(y), button: 'left', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(pos[3][0]), y: Math.round(y), button: 'left', clickCount: 1 }); await wait(200);
    t = await taps(); ok(t.length === 0, `Haptic feedback off: no taps at all (${t.length})`);
    // the label is one layer that glides between icons
    await js(`ypd.setSettings({ haptics: true })`); await wait(150); move(pos[1][0], y); await wait(400);
    const tipEl = await js(`(window.__tipRef = document.getElementById('tip'), 1)`); void tipEl;
    move(pos[2][0], y); await wait(20);
    const g1 = await js(`[__ypd.tipX.v, __ypd.tipX.t, document.getElementById('tip') === window.__tipRef]`);
    ok(g1[2] && Math.abs(g1[0] - g1[1]) > 1, `the label glides to the next icon as one layer (${Math.abs(g1[1] - g1[0]).toFixed(1)} px still to go one frame in)`);
    await wait(600); const g2 = await js(`[__ypd.tipX.v, __ypd.tipX.t]`); ok(Math.abs(g2[0] - g2[1]) < .5, 'and settles on it');
    ok(errs.length === 0, 'no console errors ' + errs.join(' | '));
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); app.exit(fails ? 1 : 0);
});
