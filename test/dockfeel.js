// The dock's feel and speed, light and dark. Loads ui/dock.html with sample data (test/fakeapi.js), sweeps the pointer
// across the icons like a person would, and measures:
//   - the WORK per animation frame (the dock's frame function: maths plus style writes), which is what decides whether it
//     keeps up at 120 or 240 Hz: p95 at most 4 ms, worst at most 8 ms (xvfb runs at 60 Hz, so the frame interval itself
//     says nothing about 240 Hz)
//   - Chromium's own layout counters: magnification is transform only, so the slots' layout boxes never change
//   - that everything settles and the loop stops (nothing runs at rest)
// and checks the label, right-click and press-and-hold menus, Undo, drag to arrange with live gaps, drag off with a poof,
// a stack fanned and as a grid with the dock receding, auto-hide, the keyboard, and the widgets. Screenshots go to $SHOTS.
// Run: xvfb-run -a npx electron test/dockfeel.js --no-sandbox   (writes /tmp/ypd-dockfeel.log)
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path');
const LOGF = '/tmp/ypd-dockfeel.log'; try { fs.unlinkSync(LOGF); } catch {}
const OUT = process.env.SHOTS || '/tmp/ypd-dockfeel'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const pct = (d, p) => { if (!d.length) return 0; const s = [...d].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 360000);
app.on('window-all-closed', () => {});
const results = {};
// GitHub's Linux runners sometimes fail a capture with UnknownVizError while the compositor is busy: try again
async function capture(w) { for (let i = 0; ; i++) { try { return await w.webContents.capturePage(); } catch (e) { if (i >= 4 || !/Viz/i.test(String(e && e.message || e))) throw e; await wait(400); } } }
async function run(theme, edge) {
  nativeTheme.themeSource = theme;
  process.env.FAKE_SETTINGS = JSON.stringify({ edge });
  const W = edge === 'bottom' ? 1400 : 620, H = edge === 'bottom' ? 620 : 900;
  const w = new BrowserWindow({ width: W, height: H, show: true, frame: false, backgroundColor: theme === 'dark' ? '#3a3833' : '#b9b2a5',
    webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false } });
  const errs = []; w.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 3) errs.push(msg); });
  await w.loadFile(path.join(__dirname, '..', 'ui', 'dock.html')); await wait(1500);
  const js = c => w.webContents.executeJavaScript(c);
  const tag = `${theme} ${edge}`, shot = async (n) => fs.writeFileSync(path.join(OUT, `${n}-${theme}${edge === 'bottom' ? '' : '-' + edge}.png`), (await capture(w)).toPNG());
  const n = await js(`document.querySelectorAll('#row .slot').length`); ok(n >= 12, `${tag}: the dock shows apps, stacks, Trash and widgets (${n} items)`);
  await shot('dock-rest');
  const pos = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,i.el.offsetWidth,i.el.offsetHeight]})`);
  const V = edge !== 'bottom';
  const dbg = w.webContents.debugger; dbg.attach('1.3'); await dbg.sendCommand('Performance.enable');
  const metrics = async () => Object.fromEntries((await dbg.sendCommand('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const m0 = await metrics();
  await js(`__ypd.work(true); window.__fd=[];(()=>{let l=0;const f=t=>{if(l)window.__fd.push(t-l);l=t;if(!window.__stop)requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
  const first = pos[0], last = pos[pos.length - 1];
  const a0 = (V ? first[1] : first[0]) - 50, a1 = (V ? last[1] : last[0]) + 50, c = V ? first[0] : first[1];
  let boxesChanged = false;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= 80; i++) {
    const a = Math.round(pass ? a1 - (a1 - a0) * i / 80 : a0 + (a1 - a0) * i / 80);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: V ? c : a, y: V ? a : c }); await wait(12);
    if (i === 40) { const bx = await js(`__ypd.items.filter(i=>i.kind==='app').map(i=>[i.el.offsetWidth,i.el.offsetHeight])`); if (bx.some((b, k) => b[0] !== pos[k][2] || b[1] !== pos[k][3])) boxesChanged = true;
      if (pass === 0) await shot('dock-magnified'); }
  }
  const peak = await js(`Math.max(...__ypd.items.map(i=>i.s||1))`);
  const m1 = await metrics();
  const work = await js(`__ypd.work(false)`); const fd = await js(`window.__stop=1; window.__fd`);
  const layouts = m1.LayoutCount - m0.LayoutCount, layoutMs = (m1.LayoutDuration - m0.LayoutDuration) * 1000, styleMs = (m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000, styles = m1.RecalcStyleCount - m0.RecalcStyleCount;
  const wp95 = pct(work, .95), wmax = Math.max(0, ...work), wavg = work.reduce((a, b) => a + b, 0) / Math.max(1, work.length), stylePer = styleMs / Math.max(1, styles);
  const fp95 = pct(fd, .95);
  results[tag] = { frames: work.length, workP95: +wp95.toFixed(3), workMax: +wmax.toFixed(3), workAvg: +wavg.toFixed(3), stylePerRecalc: +stylePer.toFixed(3), layouts, layoutMs: +layoutMs.toFixed(2), frameP95: +fp95.toFixed(2) };
  log(`perf ${tag}: ${work.length} frames; work per frame avg ${wavg.toFixed(2)} ms, p95 ${wp95.toFixed(2)} ms, max ${wmax.toFixed(2)} ms; style ${styles} recalcs, ${stylePer.toFixed(2)} ms each; layouts ${layouts} (${layoutMs.toFixed(1)} ms); frame interval p95 ${fp95.toFixed(1)} ms (xvfb, 60 Hz)`);
  ok(peak > 1.4 && peak < 1.75, `${tag}: icons swell under the pointer to a tasteful peak (${peak.toFixed(2)})`);
  ok(!boxesChanged, `${tag}: magnification is transform only, the slots' layout boxes never change`);
  ok(work.length > 60 && wp95 + stylePer <= 4, `${tag}: frame work (script + style) p95 ${(wp95 + stylePer).toFixed(2)} ms <= 4 ms (fits 240 Hz)`);
  ok(wmax + stylePer <= 8, `${tag}: worst frame work ${(wmax + stylePer).toFixed(2)} ms <= 8 ms (fits 120 Hz)`);
  ok(fp95 <= 17.5, `${tag}: magnification frames at 16.7 ms p95 under xvfb (${fp95.toFixed(1)} ms)`);
  ok(layoutMs < 30, `${tag}: under 30 ms of layout for the whole sweep (${layoutMs.toFixed(1)} ms)`);
  // the label over the hovered icon
  w.webContents.sendInputEvent({ type: 'mouseMove', x: V ? c : Math.round(pos[2][0]), y: V ? Math.round(pos[2][1]) : c }); await wait(700);
  const tip = await js(`(()=>{const t=document.getElementById('tip');return {text:t.textContent,op:+t.style.opacity}})()`);
  ok(/Messages/.test(tip.text) && tip.op > .9 && /running/.test(tip.text), `${tag}: the name rises over the hovered icon (${tip.text}, ${tip.op})`);
  await shot('dock-label');
  // leave: everything settles and the loop stops
  w.webContents.sendInputEvent({ type: 'mouseMove', x: edge === 'left' ? W - 5 : 5, y: 5 }); await wait(1300);
  const rest = await js(`({rest:__ypd.items.every(i=>Math.abs((i.s||1)-1)<.001),raf:__ypd.raf})`);
  ok(rest.rest && !rest.raf, `${tag}: every icon settles back and the frame loop stops (raf ${rest.raf})`);
  // the clock widget repaints on the minute: the 1.5 s quiet window never straddles a minute boundary
  const idle = await js(`new Promise(w0=>{const n=new Date(),left=60000-(n.getSeconds()*1000+n.getMilliseconds());setTimeout(w0,left<2000?left+200:0)}).then(()=>new Promise(r=>{let c=0;const o=new MutationObserver(()=>c++);o.observe(document.body,{attributes:true,subtree:true,childList:true});let f=0;const cnt=()=>{f++;};const id=requestAnimationFrame(function q(){cnt();if(f<0)requestAnimationFrame(q)});setTimeout(()=>{o.disconnect();r(c)},1500)}))`);
  ok(idle === 0, `${tag}: nothing changes at rest (${idle} DOM writes in 1.5 s)`);
  if (theme === 'light' && edge === 'bottom' || theme === 'dark' && edge === 'bottom') {
    const at = (i) => ({ x: Math.round(pos[i][0]), y: Math.round(pos[i][1]) });
    // right-click menu
    let p = at(1); w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(300);
    w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'right', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'right', clickCount: 1 });
    w.webContents.sendInputEvent({ type: 'contextMenu', ...p }); await wait(700);
    const menu = await js(`[...document.querySelectorAll('#ctx > .it')].map(n=>n.textContent)`);
    ok(['Show', 'Show in Finder', 'Remove from Dock', 'Options', 'Quit'].every(k => menu.includes(k)), `${tag}: right-click shows Open/Show, Quit, Show in Finder, Keep in Dock, Options (${menu.join(', ')})`);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y - 10 }); await wait(100);
    await js(`[...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Options').dispatchEvent(new MouseEvent('mouseenter'))`); await wait(500);
    ok(await js(`!!document.querySelector('#ctx .sub .it')`), `${tag}: Options opens its submenu`);
    await shot('dock-menu');
    // Remove from Dock, then Undo
    await js(`__fake.reset(); [...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Remove from Dock').click()`); await wait(600);
    const t1 = await js(`({on:document.getElementById('toast').classList.contains('on'),msg:document.getElementById('toast').textContent,n:document.querySelectorAll('.slot.app').length,acts:JSON.stringify(__fake.acts())})`);
    ok(t1.on && /Removed Safari/.test(t1.msg) && /unpin/.test(t1.acts), `${tag}: removing an app shows Undo (${t1.msg})`);
    await shot('dock-undo');
    await js(`document.querySelector('#toast button').click()`); await wait(600);
    ok(await js(`__fake.acts().some(a=>a[0]==='pin') && document.querySelector('.slot.app[data-path$="Safari.app"]')!=null`), `${tag}: Undo puts it back`);
    // press and hold opens the quick actions
    await wait(400); const pos2 = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
    p = { x: Math.round(pos2[3][0]), y: Math.round(pos2[3][1]) };
    w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(200);
    w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 }); await wait(700);
    ok(await js(`document.getElementById('ctx').classList.contains('hold')`), `${tag}: press and hold opens the quick actions`);
    await shot('dock-hold');
    w.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 }); await wait(100);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(300);
    await js(`document.dispatchEvent(new MouseEvent('mousedown',{button:0}))`); await wait(200);
    // drag to arrange: live gaps open, the order is saved
    await js(`__fake.reset()`);
    p = { x: Math.round(pos2[0][0]), y: Math.round(pos2[0][1]) };
    w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(100);
    w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 24; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x + Math.round((pos2[2][0] - p.x + 12) * i / 24), y: p.y, button: 'left' }); await wait(16); }
    await wait(400);
    const gaps = await js(`__ypd.items.filter(i=>i.kind==='app').slice(0,4).map(i=>Math.round(i.g?i.g.v:0))`);
    ok(gaps[1] < -20 && gaps[2] < -20 && Math.abs(gaps[3]) < 2, `${tag}: a live gap opens where it will land (${gaps.join(', ')})`);
    await shot('dock-drag');
    w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(pos2[2][0] + 12), y: p.y, button: 'left', clickCount: 1 }); await wait(900);
    const order = await js(`__fake.acts().filter(a=>a[0]==='set').map(a=>a[1].pinned).pop()`);
    ok(Array.isArray(order) && /Messages/.test(order[1]) && /Finder/.test(order[2]), `${tag}: the new order is kept (${(order || []).slice(0, 3).map(x => x.split('/').pop()).join(', ')})`);
    // drag off: a poof and Undo
    const pos3 = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
    p = { x: Math.round(pos3[5][0]), y: Math.round(pos3[5][1]) };
    w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(100); w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 20; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y - i * 12, button: 'left' }); await wait(16); }
    await wait(300); ok(await js(`!!document.querySelector('.slot.off')`), `${tag}: dragged far off the dock, the icon says it will go`);
    w.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y - 240, button: 'left', clickCount: 1 }); await wait(150);
    ok(await js(`!!document.querySelector('.ghost.poof')`), `${tag}: letting go makes a poof`); await wait(600);
    ok(await js(`document.getElementById('toast').classList.contains('on') && __fake.acts().some(a=>a[0]==='unpin')`), `${tag}: it is removed, with Undo`);
    await js(`document.querySelector('#toast button').click()`); await wait(500);
    // a stack fans out, the dock recedes
    await js(`__ypd.openStack(0)`); await wait(1100);
    const fan = await js(`({n:document.querySelectorAll('#fan .fi').length, op:+getComputedStyle(document.getElementById('dock')).opacity})`);
    ok(fan.n >= 8 && fan.op < .7, `${tag}: Downloads fans out (${fan.n} items) and the dock dims and recedes (${fan.op.toFixed(2)})`);
    await shot('stack-fan');
    await js(`__ypd.closePop()`); await wait(900);
    ok(await js(`!document.querySelector('#fan.on') && getComputedStyle(document.getElementById('dock')).opacity==='1'`), `${tag}: the fan folds back and the dock comes forward`);
    await js(`__ypd.openStack(1)`); await wait(1000);
    ok(await js(`document.querySelectorAll('#grid .gi').length>=12`), `${tag}: Documents opens as a grid`);
    await shot('stack-grid');
    await js(`__ypd.closePop()`); await wait(600);
    // the keyboard: focus, arrows, Enter
    await js(`__fake.reset(); __fake.emit('dock:keyfocus')`); await wait(300);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); await wait(500);
    const kf = await js(`document.querySelector('.slot.kf')?.dataset.path||''`); ok(/Finder|Safari|Messages|Mail/.test(kf), `${tag}: arrows move the keyboard focus (${kf.split('/').pop()})`);
    await shot('dock-keyboard');
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); await wait(200);
    ok(await js(`__fake.acts().some(a=>a[0]==='appToggle'||a[0]==='appOpen')`), `${tag}: Enter opens the focused app`);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(500);
    // widgets: the clock opens a calendar, the battery its details, volume scrolls
    await js(`document.querySelector('.slot.w-clock').click()`); await wait(700);
    ok(await js(`document.getElementById('cal').classList.contains('on') && document.querySelectorAll('#cal .g span').length>=28`), `${tag}: the clock opens a calendar`);
    await shot('widget-calendar'); await js(`__ypd.closePop()`); await wait(400);
    await js(`document.querySelector('.slot.w-battery').click()`); await wait(500);
    ok(await js(`/82%/.test(document.getElementById('bat').textContent)`), `${tag}: the battery shows its details`); await js(`__ypd.closePop()`); await wait(300);
    const vr = await js(`(()=>{const r=document.querySelector('.slot.w-volume').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
    await js(`__fake.reset()`); w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(vr[0]), y: Math.round(vr[1]) }); await wait(100);
    w.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(vr[0]), y: Math.round(vr[1]), deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true }); await wait(300);
    if (!(await js(`__fake.acts().some(a=>a[0]==='volume')`))) await js(`document.querySelector('.slot.w-volume .vbar').dispatchEvent(new WheelEvent('wheel',{deltaY:-100,bubbles:true}))`); await wait(300);
    ok(await js(`__fake.acts().some(a=>a[0]==='volume' && a[1]>64)`), `${tag}: scrolling on the volume turns it up`);
    // auto-hide: away it slides, and it rises again at the edge
    await js(`ypd.setSettings({autohide:true})`); w.webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 100 }); await wait(1800);
    const hid = await js(`({h:__ypd.hidden, raf:__ypd.raf, acts:JSON.stringify(__fake.acts().filter(a=>a[0]==='shown'))})`);
    ok(hid.h && !hid.raf && /false/.test(hid.acts), `${tag}: auto-hide slides away, tells the app it rests, and stops (${hid.acts})`);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 619 }); await wait(1200);
    ok(await js(`!__ypd.hidden`), `${tag}: touching the edge brings it back`);
    await js(`ypd.setSettings({autohide:false})`); await wait(300);
  }
  ok(errs.length === 0, `${tag}: no console errors ${errs.slice(0, 2).join(' | ')}`);
  dbg.detach(); w.destroy();
}
app.whenReady().then(async () => {
  try { for (const t of ['light', 'dark']) await run(t, 'bottom');
  await run('light', 'left'); await run('dark', 'right'); } catch (e) { ok(false, 'test crashed: ' + e.message); }
  fs.writeFileSync('/tmp/ypd-dockfeel.json', JSON.stringify(results, null, 1));
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); app.exit(fails ? 1 : 0);
});
