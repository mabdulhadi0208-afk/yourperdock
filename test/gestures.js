// 1.1 in the dock's renderer, light and dark, with sample data (test/fakeapi.js):
//   - the Desktops strip: hidden while off and when Spaces cannot be read, the current desktop marked, a click switches,
//     and without Accessibility a click explains what to turn on instead
//   - stack gestures: drag a stack to reorder it, drag it off to remove it (with Undo); a file drag over a stack swells it,
//     rings it and says "Move to" (or "Copy to" with Option), and the drop moves or copies with Undo
//   - the other drop targets say what they will do, and everything settles and stops after a drag
//   - Options, Open at Login, per app
//   - frame work with the strip on stays within 4 ms p95, and nothing runs at rest
// Run: xvfb-run -a npx electron test/gestures.js --no-sandbox   (writes /tmp/ypd-gestures.log; SHOTS=<dir> for pictures)
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path');
const LOGF = '/tmp/ypd-gestures.log'; try { fs.unlinkSync(LOGF); } catch {}
const OUT = process.env.SHOTS || '/tmp/ypd-gestures'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const pct = (d, p) => { if (!d.length) return 0; const s = [...d].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 300000);
app.on('window-all-closed', () => {});
async function open(theme, settings, env = {}) {
  nativeTheme.themeSource = theme;
  process.env.FAKE_SETTINGS = JSON.stringify(settings || {});
  for (const k of ['FAKE_SPACES', 'FAKE_SPACES_SWITCH']) { if (env[k]) process.env[k] = env[k]; else delete process.env[k]; }
  const w = new BrowserWindow({ width: 1500, height: 620, show: true, frame: false, backgroundColor: theme === 'dark' ? '#3a3833' : '#b9b2a5',
    webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false } });
  const errs = []; w.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 3) errs.push(msg); });
  await w.loadFile(path.join(__dirname, '..', 'ui', 'dock.html')); await wait(1400);
  const js = c => w.webContents.executeJavaScript(c);
  return { w, js, errs, shot: async (n) => fs.writeFileSync(path.join(OUT, `${n}-${theme}.png`), (await w.webContents.capturePage()).toPNG()) };
}
const center = (sel) => `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`;
// a file drag from Finder, as Chromium delivers it to the page
const dragJs = (sel, type, alt, name = 'Report.pdf') => `(()=>{const el=document.querySelector(${JSON.stringify(sel)}); const r=el.getBoundingClientRect(); const dt=new DataTransfer(); dt.items.add(new File(['x'], ${JSON.stringify(name)}));
  const t=el.querySelector('.ic')||el; t.dispatchEvent(new DragEvent(${JSON.stringify(type)},{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,dataTransfer:dt,altKey:${!!alt}})); return true})()`;
async function run(theme) {
  // Desktops off (the default): no strip
  let d = await open(theme, {});
  ok(!(await d.js('!!document.querySelector(".slot.sp")')), `${theme}: no desktops strip unless it is turned on`);
  d.w.destroy();
  // on, but Spaces cannot be read: still no strip
  d = await open(theme, { spaces: true }, { FAKE_SPACES: 'none' });
  ok(!(await d.js('!!document.querySelector(".slot.sp")')) && (await d.js('document.querySelectorAll("#row .slot").length')) >= 12, `${theme}: when Spaces cannot be read the strip hides and the dock is whole`);
  d.w.destroy();
  // on
  d = await open(theme, { spaces: true }); const { js, w, shot } = d;
  const sp = await js(`[...document.querySelectorAll('.slot.sp .spc')].map(b=>[b.dataset.id,b.textContent,b.classList.contains('cur'),b.classList.contains('full')])`);
  ok(sp.length === 4 && sp[0][2] && sp[0][1] === '1' && sp[1][3] && sp[2][1] === '2', `${theme}: the strip shows the desktops, a fullscreen app as a bar, and marks the current one (${JSON.stringify(sp)})`);
  const lay = await js(`(()=>{const s=document.querySelector('.slot.sp').getBoundingClientRect(), sh=document.getElementById('shelf').getBoundingClientRect(); const b=[...document.querySelectorAll('.slot.sp .spc')].map(x=>x.getBoundingClientRect()); return {inside: s.left>=sh.left-1 && s.right<=sh.right+1 && s.top>=sh.top-1 && s.bottom<=sh.bottom+1, overlap: b.some((x,i)=>i&&x.left<b[i-1].right-0.5), h:b[0].height}})()`);
  ok(lay.inside && !lay.overlap && lay.h >= 20, `${theme}: the strip sits inside the shelf, its buttons side by side (${JSON.stringify(lay)})`);
  await shot('spaces');
  await js(`__fake.reset(); document.querySelector('.slot.sp .spc[data-id="4"]').click()`); await wait(500);
  ok(await js(`__fake.acts().some(a=>a[0]==='spaceGo'&&a[1]===4) && document.querySelector('.slot.sp .spc.cur').dataset.id==='4'`), `${theme}: clicking a desktop switches to it and the mark moves`);
  // frame work with the strip on, then rest
  const pos = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
  await js('__ypd.work(true)'); const y = Math.round(pos[0][1]);
  for (let i = 0; i <= 80; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[0][0] - 40 + (pos[pos.length - 1][0] - pos[0][0] + 600) * i / 80), y }); await wait(12); }
  const work = await js('__ypd.work(false)'); const p95 = pct(work, .95), mx = Math.max(0, ...work);
  log(`perf ${theme} with the desktops strip: ${work.length} frames, work p95 ${p95.toFixed(2)} ms, worst ${mx.toFixed(2)} ms`);
  ok(work.length > 40 && p95 <= 4 && mx <= 8, `${theme}: frame work with the strip on fits 240 Hz (p95 ${p95.toFixed(2)} ms, worst ${mx.toFixed(2)} ms)`);
  w.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); await wait(1300);
  // stacks: drag Downloads past Documents
  let st = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='stack').map(i=>{const r=i.el.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})`);
  await js('__fake.reset()');
  let p = { x: st[0][0], y: st[0][1] };
  w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(120); w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 20; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x + Math.round((st[1][0] - p.x + 16) * i / 20), y: p.y, button: 'left' }); await wait(16); }
  await wait(350);
  const g = await js(`__ypd.items.filter(i=>i.kind==='stack').map(i=>Math.round(i.g?i.g.v:0))`);
  ok(g[1] < -20, `${theme}: dragging a stack opens a live gap among the stacks (${g.join(', ')})`);
  await shot('stack-reorder');
  w.webContents.sendInputEvent({ type: 'mouseUp', x: st[1][0] + 16, y: p.y, button: 'left', clickCount: 1 }); await wait(900);
  const order = await js(`(__fake.acts().filter(a=>a[0]==='set'&&a[1].stacks).pop()||[])[1]?.stacks?.map(s=>s.path.split('/').pop())`);
  ok(Array.isArray(order) && order.join() === 'Documents,Downloads', `${theme}: the new stack order is kept (${order})`);
  ok(!(await js('__ypd.state.pop')), `${theme}: a drag is not a click (no stack opened)`);
  // drag a stack off: poof, removed, Undo
  st = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='stack').map(i=>{const r=i.el.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})`);
  await js('__fake.reset()'); p = { x: st[0][0], y: st[0][1] };
  w.webContents.sendInputEvent({ type: 'mouseMove', ...p }); await wait(120); w.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 20; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y - i * 12, button: 'left' }); await wait(16); }
  await wait(250); ok(await js(`!!document.querySelector('.slot.stack.off')`), `${theme}: a stack dragged far off says it will go`);
  w.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y - 240, button: 'left', clickCount: 1 }); await wait(700);
  ok(await js(`document.getElementById('toast').classList.contains('on') && /Removed Documents/.test(document.getElementById('toast').textContent) && __fake.acts().some(a=>a[0]==='set'&&a[1].stacks&&a[1].stacks.length===1)`), `${theme}: letting go removes it, with Undo`);
  await js(`document.querySelector('#toast button').click()`); await wait(700);
  ok(await js(`document.querySelectorAll('.slot.stack').length===2`), `${theme}: Undo brings the stack back`);
  await wait(500);
  // a file drag over a stack
  await js('__fake.reset()');
  await js(dragJs('.slot.stack', 'dragenter')); await js(dragJs('.slot.stack', 'dragover')); await wait(700);
  const hl = await js(`(()=>{const s=document.querySelector('.slot.stack');return {on:s.classList.contains('dropon'), copy:s.classList.contains('copy'), tip:document.getElementById('tip').textContent, op:+document.getElementById('tip').style.opacity, scale:__ypd.dropIt?__ypd.dropIt.s:0}})()`);
  ok(hl.on && !hl.copy && /^Move to Documents/.test(hl.tip) && hl.op > .9 && hl.scale > 1.2, `${theme}: a file drag over a stack swells it and says what will happen (${hl.tip}, scale ${hl.scale.toFixed(2)})`);
  await shot('stack-drop');
  await js(dragJs('.slot.stack', 'dragover', true)); await wait(300);
  ok(await js(`document.querySelector('.slot.stack').classList.contains('copy') && /^Copy to Documents/.test(document.getElementById('tip').textContent)`), `${theme}: holding Option says it will copy`);
  await shot('stack-drop-copy');
  await js(dragJs('.slot.stack', 'drop', true)); await wait(600);
  const dr = await js(`({a:__fake.acts().find(a=>a[0]==='stackDrop'), toast:document.getElementById('toast').textContent, on:document.querySelector('.slot.stack').classList.contains('dropon')})`);
  ok(dr.a && /Documents$/.test(dr.a[1]) && dr.a[2][0] === '/Users/you/Desktop/Report.pdf' && dr.a[3] === true && /Copied 1 item to Documents/.test(dr.toast) && !dr.on, `${theme}: the drop copies into the stack's folder, with Undo (${dr.toast})`);
  await js(`document.querySelector('#toast button').click()`); await wait(200);
  ok(await js(`__fake.acts().some(a=>a[0]==='stackUndo')`), `${theme}: Undo asks for the files back`);
  // other targets say what they do
  await js(dragJs('.slot.trash', 'dragover')); await wait(300); const t1 = await js(`document.getElementById('tip').textContent`);
  await js(dragJs('.slot.app', 'dragover')); await wait(300); const t2 = await js(`document.getElementById('tip').textContent`);
  ok(/^Move to Trash/.test(t1) && /^Open with Finder/.test(t2), `${theme}: the Trash and apps say what a drop does (${t1}; ${t2})`);
  await js(`window.dispatchEvent(new DragEvent('dragleave',{bubbles:true}))`); await wait(1400);
  const rest = await js(`({raf:__ypd.raf, dropon:!!document.querySelector('.dropon'), still:__ypd.items.every(i=>Math.abs((i.s||1)-1)<.001)})`);
  ok(!rest.raf && !rest.dropon && rest.still, `${theme}: after the drag leaves everything settles and the loop stops (${JSON.stringify(rest)})`);
  // the clock widget repaints on the minute: the 1.5 s quiet window never straddles a minute boundary
  const idle = await js(`new Promise(w0=>{const n=new Date(),left=60000-(n.getSeconds()*1000+n.getMilliseconds());setTimeout(w0,left<2000?left+200:0)}).then(()=>new Promise(r=>{let c=0;const o=new MutationObserver(()=>c++);o.observe(document.body,{attributes:true,subtree:true,childList:true});setTimeout(()=>{o.disconnect();r(c)},1500)}))`);
  ok(idle === 0, `${theme}: nothing changes at rest (${idle} DOM writes in 1.5 s)`);
  // Options, Open at Login (Mail is a login item in the sample)
  const mail = await js(center('.slot.app[data-path$="Mail.app"]')).catch(async e => { log('slots: ' + await js(`[...document.querySelectorAll('.slot')].map(s=>s.className+' '+(s.dataset.path||'')).join(' | ')`)); throw e; });
  w.webContents.sendInputEvent({ type: 'mouseMove', x: mail[0], y: mail[1] }); await wait(200);
  w.webContents.sendInputEvent({ type: 'mouseDown', x: mail[0], y: mail[1], button: 'right', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', x: mail[0], y: mail[1], button: 'right', clickCount: 1 });
  w.webContents.sendInputEvent({ type: 'contextMenu', x: mail[0], y: mail[1] }); await wait(700);
  log('menu: ' + await js(`[...document.querySelectorAll('#ctx > .it')].map(n=>n.textContent).join(', ')`));
  await js(`[...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Options').dispatchEvent(new MouseEvent('mouseenter'))`); await wait(500);
  const sub = await js(`[...document.querySelectorAll('#ctx .sub .it')].map(n=>[n.textContent, n.innerHTML.includes('M20 6')||n.querySelector('svg')?.innerHTML||''])`);
  ok(sub.some(r => r[0] === 'Open at Login'), `${theme}: Options has Open at Login (${sub.map(r => r[0]).join(', ')})`);
  await shot('menu-login');
  await js(`__fake.reset(); [...document.querySelectorAll('#ctx .sub .it')].find(n=>n.textContent==='Open at Login').click()`); await wait(500);
  ok(await js(`__fake.acts().some(a=>a[0]==='setLoginItem'&&/Mail/.test(a[1])&&a[2]===false) && /no longer opens when you log in/.test(document.getElementById('toast').textContent)`), `${theme}: choosing it for a login item turns it off, with Undo`);
  ok(d.errs.length === 0, `${theme}: no console errors ${d.errs.slice(0, 2).join(' | ')}`);
  w.destroy();
  // without Accessibility a click explains instead of failing quietly
  d = await open(theme, { spaces: true }, { FAKE_SPACES_SWITCH: 'ax' });
  await d.js(`__fake.reset(); document.querySelector('.slot.sp .spc[data-id="5"]').click()`); await wait(500);
  ok(await d.js(`!__fake.acts().some(a=>a[0]==='spaceGo') && /Accessibility/.test(document.getElementById('toast').textContent)`), `${theme}: without Accessibility a click says what to allow`);
  d.w.destroy();
  // left edge: the strip stands up
  d = await open(theme, { spaces: true, edge: 'left' });
  const v = await d.js(`(()=>{const b=[...document.querySelectorAll('.slot.sp .spc')].map(x=>x.getBoundingClientRect());return b.every((x,i)=>!i||x.top>=b[i-1].bottom-0.5)})()`);
  ok(v, `${theme}: on the left edge the desktops stack top to bottom`);
  await d.shot('spaces-left'); d.w.destroy();
}
app.whenReady().then(async () => {
  try { for (const t of ['light', 'dark']) await run(t); } catch (e) { ok(false, 'test crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); app.exit(fails ? 1 : 0);
});
