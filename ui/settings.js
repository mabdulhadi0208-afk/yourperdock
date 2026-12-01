/* YourperDock Settings. Every change applies at once (the dock repaints live). The sidebar selection and every segmented
   control's selection slide on springs (ui/magnify.js, real elapsed time, so they glide at the display's own rate), the
   section title rises in word by word, and the preview at the top of the Dock section magnifies like the real dock. */
(() => {
'use strict';
const api = window.ypd, M = window.Mag, Y = window.YPD, $ = (s, r = document) => r.querySelector(s);
let S = {}, INFO = { version: '1.0.0', fps: 60, displays: [] }, LIVE = { n: 0, live: false, builtIn: false };
{ const r = M.simulate(M.SPRINGS.pop, 0, 1, 120, 2000), end = (r.settleMs || 900) / 1000, pts = []; for (let i = 0; i <= 32; i++) { const t = end * i / 32, p = r.path.find(q => q[0] >= t) || r.path[r.path.length - 1]; pts.push(i === 32 ? 1 : p[1]); } document.documentElement.style.setProperty('--sp', `linear(${pts.map(x => +x.toFixed(4)).join(', ')})`); }

/* ---------------------------------------------------------------- springs on one rAF loop that stops when settled */
const live = new Set(); let raf = 0, last = 0;
function loop(ts) { raf = 0; const dt = last ? (ts - last) / 1000 : 1 / 120; last = ts; for (const a of [...live]) { let m = false; for (const sp of a.sps) if (M.step(sp, sp.t, dt, a.cfg || M.SPRINGS.jelly)) m = true; a.draw(); if (!m) live.delete(a); } if (live.size) raf = requestAnimationFrame(loop); else last = 0; }
function animate(a) { if (S.motion === 'off') { for (const sp of a.sps) { sp.v = sp.t; sp.vel = 0; } a.draw(); return; } live.add(a); if (!raf) raf = requestAnimationFrame(loop); }
const slider = (el) => { const a = { sps: [{ v: 0, vel: 0, t: 0 }, { v: 1, vel: 0, t: 1 }], draw: () => { el.style.transform = `translate3d(${a.sps[0].v.toFixed(2)}px,0,0) scaleX(${a.sps[1].v.toFixed(4)})`; } }; return a; };

/* ---------------------------------------------------------------- the sections */
const SECTIONS = [
  ['dock', 'Dock', 'dock', 'Where it sits, how big it is and how it swells.'],
  ['apps', 'Apps and stacks', 'stack', 'What lives on the shelf: recent apps, folders you keep close, and the Trash.'],
  ['widgets', 'Widgets', 'clock', 'Small live things at the end of the dock. They rest whenever the dock is hidden.'],
  ['look', 'Look and motion', 'paint', 'Paper, ink, or whatever your Mac is wearing, and how it says good night.'],
  ['keys', 'Shortcuts', 'keyboard', 'Reach the dock from anywhere.'],
  ['updates', 'Updates', 'refresh', 'New versions arrive on their own, and you choose when to restart.'],
  ['about', 'About', 'info', 'Your settings, the intro and what is new.'],
];
const row = (label, hint, ctl) => `<div class="row"><div class="lab"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="ctl">${ctl}</div></div>`;
const tg = (k) => `<button class="tg" role="switch" data-k="${k}" aria-label="${k}"></button>`;
const seg = (k, opts) => `<div class="seg" data-k="${k}"><i class="sel"></i>${opts.map(([v, l]) => `<button class="flow" data-v="${v}">${l}</button>`).join('')}</div>`;
const range = (k, min, max, step, fmt) => `<div class="sl"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" data-fmt="${fmt}"><output></output></div>`;
function pages() {
  const disp = `<select data-k="display"><option value="primary">Main display</option><option value="all">All displays</option>${INFO.displays.map(d => `<option value="${d.id}">${Y.esc(d.label)}</option>`).join('')}</select>`;
  return {
    dock: `<div class="sec"><div class="preview" id="preview"><span class="hint">Live preview <b>move over it</b></span><div class="pv" id="pv"><i class="sh"></i></div></div>
      ${row('Position on screen', '', seg('edge', [['left', 'Left'], ['bottom', 'Bottom'], ['right', 'Right']]))}
      ${row('Display', 'Show the dock on one display, or on every display at once.', disp)}
      ${row('Size', '', range('size', 32, 80, 1, 'px'))}
      ${row('Magnification', 'Icons swell under the pointer and their neighbours slide aside.', tg('magnify'))}
      ${row('Magnification amount', '', range('magnification', 1.2, 2.2, .05, 'x'))}</div>
      <div class="sec"><h2>Behaviour</h2>
      ${row('Hide and show automatically', 'The dock slides away when you leave it, and rises the moment you touch the screen edge. On by default since 1.3.', tg('autohide'))}
      ${row('Hide delay', 'How long the dock waits after your pointer leaves it before it slides away.', seg('hideDelay', [['0', 'None'], ['200', '0.2 s'], ['500', '0.5 s'], ['1000', '1 s']]))}
      ${row('Hide the macOS Dock while YourperDock runs', 'Your own Dock settings are saved first and always come back: when you turn this off, quit YourperDock, or even if it crashes.', tg('hideMacDock'))}
      ${row('Keep windows clear of the dock', 'Zoomed windows stop just above the dock, like they do for Apple\'s. Uses Accessibility.', tg('keepClear'))}
      ${row('Open at login', '', tg('launchAtLogin'))}</div>`,
    apps: `<div class="sec"><h2>Apps</h2>
      ${row('Show recent apps', 'Up to three apps you used lately sit after the running ones.', tg('recents'))}
      ${row('Kept apps', 'Drag icons on the dock to arrange them, drag one off to remove it, or drop an app from Finder onto the dock.', `<span class="hz" id="npins"></span>`)}</div>
      <div class="sec"><h2>Stacks</h2><div id="stacks"></div>
      <div class="row"><div class="lab"><b>Add a folder</b><small>Any folder becomes a stack. Click it to fan it out, scroll on it to browse, drag it to reorder. Drop files on a stack to move them into its folder, or hold Option to copy them.</small></div><div class="ctl"><button class="btn flow" id="addStack">Choose a folder...</button></div></div>
      ${row('Trash', 'Drop files on it to move them to the Trash. Right-click to empty it.', tg('trash'))}</div>`,
    widgets: `<div class="sec"><h2>On the dock</h2>
      ${row('Clock', 'Click it for a calendar.', tg('widgets.clock'))}
      ${row('Battery', 'Click it for the details.', tg('widgets.battery'))}
      ${row('Volume', 'Scroll on it to change the volume, click the speaker to mute.', tg('widgets.volume'))}
      ${row('Now playing', 'Music or Spotify: play, pause and skip.', tg('widgets.media'))}</div>
      <div class="sec"><h2>Desktops</h2>
      ${row('Show your desktops', 'A small strip of your Spaces with the one you are on marked. Click one to go there: YourperDock presses your Mission Control shortcut for it, which needs Accessibility. Hidden when macOS does not say which Spaces you have.', tg('spaces'))}</div>`,
    look: `<div class="sec"><h2>Theme</h2>
      ${row('Theme', 'Paper is warm and light, ink is deep and dark, automatic follows your Mac.', seg('theme', [['paper', 'Paper'], ['ink', 'Ink'], ['auto', 'Automatic']]))}
      ${row('Shelf', 'Floating lifts the dock off the screen edge on a glass paper shelf with a soft shadow beneath. Classic sits flush on the edge.', seg('shelfStyle', [['floating', 'Floating'], ['classic', 'Classic']]))}</div>
      <div class="sec"><h2>Motion</h2>
      ${row('Springs', 'Jelly is lively, calm barely overshoots, off is instant.', seg('motion', [['jelly', 'Jelly'], ['calm', 'Calm'], ['off', 'Off']]))}
      ${row('Frame rate', `Runs at your display's refresh rate (up to 240 Hz).`, `<span class="hz" id="hz">${INFO.fps} Hz</span>`)}
      ${row('Interface sounds', 'Soft ticks on hover, press, drop and remove.', tg('sounds'))}
      ${row('Haptic feedback', 'A light tap as the dock settles on each icon, a firmer one when you open an app, and one when a drag crosses into or out of the dock or a stack and when it lands. macOS plays these only while your finger is on a Force Touch trackpad.', tg('haptics'))}</div>
      <div class="sec lidsec" id="lidsec"><h2>Lid</h2>
      <div class="row lidrow"><div class="lab"><b>Lid animation</b><small id="lidhint">As you close your MacBook your desktop seems to stay where it was while the glass tilts away over it, frosting and darkening, and it is gone the moment you open the lid again. Nothing is saved anywhere.</small><span class="mode" id="lidmode"></span><span class="na" id="lidna">Not available on this Mac</span>
        <div class="grant" id="lidgrantrow"><p>The glass fold needs Screen Recording, to take one picture of your screen as the lid starts to close (it never leaves memory). Until then the ink fold plays.</p><button class="btn pri flow" id="lidgrant">Grant Screen Recording</button></div></div><div class="ctl actions"><button class="btn flow" id="lidpv">${Y.ic('lid')}Preview</button>${tg('lidAnimation')}</div></div></div>`,
    keys: `<div class="sec"><h2>Shortcuts</h2>
      ${row('Show or hide the dock', '', `<button class="key flow" data-sc="toggle"></button>`)}
      ${row('Focus the dock', 'Then use the arrow keys, Return to open, Escape to leave.', `<button class="key flow" data-sc="focus"></button>`)}
      ${row('Open Settings', '', `<button class="key flow" data-sc="settings"></button>`)}</div>`,
    updates: `<div class="sec"><h2>Updates</h2>
      ${row('Download updates automatically', 'New versions download in the background. You choose when to restart.', tg('updater.auto'))}
      ${row('Show the update card', 'A small card at the top of the screen when an update is ready.', tg('updater.popup'))}
      ${row('YourperDock ' + Y.esc(INFO.version), '', `<button class="btn flow" id="checkNow">Check for updates</button>`)}</div>`,
    about: `<div class="sec"><div class="about"><img src="../build/icon.png" alt=""><div><h3>YourperDock</h3><p>Version ${Y.esc(INFO.version)}. The perfect dock, in Lumen's look and motion.</p></div></div>
      <div class="row"><div class="lab"><b>Watch again</b></div><div class="ctl actions"><button class="btn flow" id="intro">The intro</button><button class="btn flow" id="wn">What's new</button></div></div>
      ${liveRow()}</div>
      <div class="sec"><h2>Your settings</h2>
      <div class="row"><div class="lab"><b>Export and import</b><small>Everything here as one small file, to keep or to bring to another Mac.</small></div><div class="ctl actions"><button class="btn flow" id="exp">Export...</button><button class="btn flow" id="imp">Import...</button></div></div>
      <div class="row"><div class="lab"><b>Start over</b><small>Every setting back to how it came. Your kept apps go back to the defaults.</small></div><div class="ctl"><button class="btn flow dg" id="reset">Reset</button></div></div></div>`,
  };
}
// 1.5: live UI updates. Which interface runs, and the way back to the one that came with the app.
function liveRow() {
  const label = LIVE.live ? `Interface ${LIVE.n} (live)` : LIVE.builtIn && LIVE.available ? 'Built-in interface (chosen)' : 'Built-in interface';
  const hint = 'Small fixes to these screens can arrive between releases. Every few hours YourperDock asks GitHub whether a new interface is out; it sends nothing about you or your Mac. If a new interface ever misbehaves, the built-in one comes back on its own.';
  const ctl = LIVE.live ? `<button class="btn flow" id="liveBuiltIn">Use the built-in interface</button>` : LIVE.builtIn ? `<button class="btn flow" id="liveOn">Use live interface updates</button>` : '';
  return `<div class="row" id="liverow"><div class="lab"><b>${Y.esc(label)}</b><small>${hint}</small></div><div class="ctl actions">${ctl}</div></div>`;
}
function build() {
  const nav = $('#nav'); nav.querySelectorAll('button').forEach(b => b.remove());
  for (const [id, name, icon] of SECTIONS) { const b = document.createElement('button'); b.className = 'flow'; b.dataset.s = id; b.innerHTML = Y.ic(icon) + `<span>${name}</span>`; b.onclick = () => go(id); nav.appendChild(b); }
  const P = pages(); $('#pages').innerHTML = SECTIONS.map(([id, name, , lede]) => `<section class="page" data-s="${id}"><h1>${name.split(' ').map(w => `<span class="w">${w}</span>`).join(' ')}</h1><p class="lede">${lede}</p>${P[id]}</section>`).join('');
  wire(); paint();
}
let cur = null; const navSel = slider($('#ind'));
navSel.draw = () => { $('#ind').style.transform = `translate3d(0,${navSel.sps[0].v.toFixed(2)}px,0)`; };
function go(id, instant) {
  if (!SECTIONS.some(s => s[0] === id)) id = 'dock';
  const was = cur; cur = id;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.s === id));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.dataset.s === id));
  const b = $(`nav button[data-s="${id}"]`); navSel.sps[0].t = b.offsetTop; if (instant || !was) { navSel.sps[0].v = b.offsetTop; navSel.draw(); } else animate(navSel);
  const pg = $(`.page[data-s="${id}"]`), dir = was && SECTIONS.findIndex(s => s[0] === id) < SECTIONS.findIndex(s => s[0] === was) ? -1 : 1;
  $('#main').scrollTop = 0;
  if (S.motion !== 'off') {
    pg.querySelectorAll('h1 .w').forEach((w, i) => w.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 600, delay: i * 70, easing: getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out', fill: 'forwards' }));
    pg.querySelectorAll('.sec').forEach((s, i) => s.animate([{ opacity: 0, transform: `translateY(${12 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 60 + i * 50, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  } else pg.querySelectorAll('h1 .w').forEach(w => { w.style.opacity = 1; w.style.transform = 'none'; });
  requestAnimationFrame(() => document.querySelectorAll(`.page[data-s="${id}"] .seg`).forEach(s => placeSeg(s, true)));
  if (id === 'dock') buildPreview();
}

/* ---------------------------------------------------------------- controls */
const get = (k) => k.split('.').reduce((o, x) => (o == null ? o : o[x]), S);
const set = async (k, v) => { const [a, b] = k.split('.'); const p = b ? { [a]: { ...(S[a] || {}), [b]: v } } : { [a]: v }; Object.assign(S, p); S = await api?.setSettings(p) || S; paint(); };
const segAnims = new WeakMap();
function placeSeg(s, instant) {
  const on = s.querySelector('button.on'), sel = s.querySelector('.sel'); if (!on) return;
  let a = segAnims.get(s); if (!a) { a = slider(sel); a.cfg = M.SPRINGS.jelly; a.base = 0; a.draw = () => { sel.style.width = a.w0 + 'px'; sel.style.transform = `translate3d(${a.sps[0].v.toFixed(2)}px,0,0) scaleX(${(a.sps[1].v / a.w0).toFixed(4)})`; }; segAnims.set(s, a); }
  if (!a.w0) a.w0 = on.offsetWidth || 1;
  a.sps[0].t = on.offsetLeft; a.sps[1].t = on.offsetWidth;
  if (instant || !a.shown) { a.shown = true; a.sps[0].v = a.sps[0].t; a.sps[1].v = a.sps[1].t; a.draw(); } else animate(a);
}
function wire() {
  document.querySelectorAll('.tg').forEach(t => t.onclick = async () => { const k = t.dataset.k, v = !get(k);
    if (k === 'hideMacDock' && v) { t.classList.add('on'); const ok = await api?.confirmMacDock(); S = await api?.getSettings() || S; paint(); if (ok) toast('The macOS Dock is hidden while YourperDock runs'); return; }
    window.UISounds?.toggle(v); await set(k, v); });
  document.querySelectorAll('.seg').forEach(s => s.querySelectorAll('button').forEach(b => b.onclick = () => { const v = b.dataset.v; set(s.dataset.k, v); }));
  document.querySelectorAll('input[type=range]').forEach(r => { r.oninput = () => { const v = +r.value; paintRange(r); const k = r.dataset.k; S[k] = v; buildPreview(true); clearTimeout(r._t); r._t = setTimeout(() => set(k, v), 40); }; });
  const d = $('select[data-k="display"]'); if (d) d.onchange = () => set('display', /^\d+$/.test(d.value) ? +d.value : d.value);
  document.querySelectorAll('.key').forEach(k => k.onclick = () => record(k));
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('addStack', async () => { const p = await api?.pickFolder?.(); if (p && !S.stacks.some(s => s.path === p)) { await set('stacks', [...S.stacks, { path: p, view: 'fan' }]); toast('Added to the dock'); } });
  on('checkNow', async () => { await api?.updater('check'); toast('Checking for updates'); });
  on('lidpv', async () => { await api?.lidPreview?.(); toast('Previewing the lid animation'); });
  on('lidgrant', async () => { await api?.lidGrant?.(); toast('Turn on YourperDock in Screen Recording, then reopen YourperDock'); });
  on('intro', () => api?.playIntro()); on('wn', () => api?.playWhatsNew());
  on('liveBuiltIn', async () => { const r = await api?.liveUIBuiltIn?.(true); if (r && !r.changed) { LIVE = r; build(); go('about', true); } });
  on('liveOn', async () => { const r = await api?.liveUIBuiltIn?.(false); if (r && !r.changed) { LIVE = r; build(); go('about', true); toast('Live interface updates are on'); } });
  on('exp', async () => { const r = await api?.exportSettings(); if (r?.ok) toast(r.file ? 'Settings exported' : 'Settings ready to export'); });
  on('imp', async () => { const r = await api?.importSettings(); if (r?.ok) { S = r.settings; paint(); toast('Settings imported'); } else if (r?.error) toast(r.error); });
  on('reset', async () => { S = await api?.resetSettings() || S; paint(); toast('Every setting is back to how it came'); });
  $('#quit').onclick = () => api?.quit();
}
function paintRange(r) { const min = +r.min, max = +r.max, v = +r.value; r.style.setProperty('--p', ((v - min) / (max - min) * 100) + '%'); const o = r.parentElement.querySelector('output'); o.textContent = r.dataset.fmt === 'x' ? v.toFixed(2) + 'x' : v + ' px'; }
function paint() {
  document.querySelectorAll('.tg').forEach(t => { const v = !!get(t.dataset.k); t.classList.toggle('on', v); t.setAttribute('aria-checked', v); });
  document.querySelectorAll('.seg').forEach(s => { const v = String(get(s.dataset.k)); s.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); if (s.offsetParent) placeSeg(s); });
  document.querySelectorAll('input[type=range]').forEach(r => { if (document.activeElement !== r) r.value = get(r.dataset.k); paintRange(r); });
  const d = $('select[data-k="display"]'); if (d) d.value = String(S.display);
  document.querySelectorAll('.key').forEach(k => { if (!k.classList.contains('rec')) k.textContent = pretty(S.shortcuts?.[k.dataset.sc]); });
  // 1.4: which fold plays here, and the Grant button when only Screen Recording is missing
  const fx = INFO.lidfx || {}, glassPossible = !!fx.native || fx.why === 'permission';
  const lm = $('#lidmode'); if (lm) { lm.textContent = INFO.lid === true ? 'Follows your lid' : INFO.lid === false && glassPossible ? 'Plays when you open the lid (this Mac has no lid sensor)' : ''; lm.style.display = lm.textContent ? '' : 'none'; }
  const gr = $('#lidgrantrow'); if (gr) gr.classList.toggle('show', fx.why === 'permission');
  const ls = $('#lidsec'); if (ls) { const na = INFO.lid === false && !glassPossible; ls.classList.toggle('off', na); const t = ls.querySelector('.tg'); if (t) { t.disabled = na; if (na) { t.classList.remove('on'); t.setAttribute('aria-checked', 'false'); } } }
  const np = $('#npins'); if (np) np.textContent = `${(S.pinned || []).length} kept`;
  const st = $('#stacks'); if (st) st.innerHTML = (S.stacks || []).map((s, i) => `<div class="stk">${Y.ic(/download/i.test(s.path) ? 'down' : 'folder')}<div class="p">${Y.esc(s.path.split('/').pop() || s.path)}<small>${Y.esc(s.path)}</small></div>${seg('stack.' + i, [['fan', 'Fan'], ['grid', 'Grid']]).replace('data-k="stack.', 'data-i="' + i + '" data-k="stack.')}<button class="btn flow" data-rm="${i}">Remove</button></div>`).join('') || '<div class="stk"><div class="p">No stacks yet</div></div>';
  document.querySelectorAll('#stacks .seg').forEach(s => { const i = +s.dataset.i; s.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === S.stacks[i].view); b.onclick = () => set('stacks', S.stacks.map((x, j) => j === i ? { ...x, view: b.dataset.v } : x)); }); requestAnimationFrame(() => placeSeg(s, true)); });
  document.querySelectorAll('#stacks [data-rm]').forEach(b => b.onclick = () => set('stacks', S.stacks.filter((_, j) => j !== +b.dataset.rm)));
  Y.setSounds(S.sounds !== false);
  buildPreview(true);
}
const pretty = (a) => !a ? 'Not set' : a.replace(/CommandOrControl|Command|Cmd/g, 'Cmd').replace(/Alt|Option/g, 'Option').replace(/\+/g, ' ');
function record(k) {
  document.querySelectorAll('.key.rec').forEach(x => x.classList.remove('rec'));
  k.classList.add('rec'); k.textContent = 'Type a shortcut';
  const h = async (e) => { e.preventDefault(); if (e.key === 'Escape') { done(); return; } if (['Meta', 'Alt', 'Shift', 'Control'].includes(e.key)) return;
    const mods = [e.metaKey && 'Command', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean); if (!mods.length) return;
    const key = e.key === ',' ? ',' : e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const acc = [...mods, key].join('+'); done(); await set('shortcuts', { ...S.shortcuts, [k.dataset.sc]: acc }); toast('Shortcut saved'); };
  const done = () => { removeEventListener('keydown', h, true); k.classList.remove('rec'); paint(); };
  addEventListener('keydown', h, true);
}
/* ---------------------------------------------------------------- the live preview */
let PV = null;
function buildPreview(keep) {
  const pv = $('#pv'); if (!pv) return; const size = Math.round((S.size || 48) * .82);
  if (!keep || !PV || PV.size !== size) {
    pv.querySelectorAll('.pi').forEach(n => n.remove());
    for (let i = 0; i < 8; i++) { const n = document.createElement('div'); n.className = 'pi'; n.innerHTML = `<i>${'FSMMNCTP'[i]}</i>`; pv.appendChild(n); }
    pv.style.setProperty('--ps', size + 'px'); PV = { size, items: [...pv.querySelectorAll('.pi')].map(el => ({ el, sp: { v: 1, vel: 0 }, s: 1, mag: true })) };
    requestAnimationFrame(() => { const r = pv.getBoundingClientRect(); for (const it of PV.items) { it.cx = r.left + it.el.offsetLeft + it.el.offsetWidth / 2; it.w = it.el.offsetWidth; } });
  }
}
let pvPtr = null, pvRaf = 0, pvLast = 0;
function pvFrame(ts) { pvRaf = 0; if (!PV) return; const dt = pvLast ? (ts - pvLast) / 1000 : 1 / 120; pvLast = ts;
  const r = M.frame(PV.items, pvPtr, dt, { peak: S.magnify === false ? 1 : (S.magnification || 1.7), reach: PV.size * 3.1, cfg: S.motion === 'calm' ? M.SPRINGS.calm : M.SPRINGS.mag });
  PV.items.forEach((it, i) => { it.el.style.cssText = `--x:${r.off[i].toFixed(2)};--s:${it.s.toFixed(4)}`; });
  if (r.moving) pvRaf = requestAnimationFrame(pvFrame); else pvLast = 0; }
document.addEventListener('mousemove', e => { if (!PV) return; const p = $('#preview'); if (!p) return; const r = p.getBoundingClientRect(); const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; const n = inside ? e.clientX : null; if (n !== pvPtr) { pvPtr = n; if (!pvRaf) pvRaf = requestAnimationFrame(pvFrame); } }, { passive: true });

let toastT = 0; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
(async () => {
  INFO = { ...INFO, ...(await api?.info() || {}) }; S = await api?.getSettings() || {}; LIVE = { ...LIVE, ...(await api?.liveUI?.() || {}) };
  $('#ver').textContent = 'Version ' + INFO.version; $('#mark').innerHTML = '<img src="../build/icon.png" alt="">';
  build(); go(new URLSearchParams(location.search).get('s') || 'dock', true);
  api?.on('settings:update', s => { S = s; paint(); });
  api?.on('settings:section', s => go(s));
  api?.on('lid:support', v => { INFO.lid = v; paint(); });
  api?.on('lid:fx', v => { INFO.lidfx = v; paint(); });
  api?.lidState?.().then(v => { if (v) { INFO.lidfx = v; paint(); } });
  addEventListener('focus', () => api?.lidState?.());   // back from System Settings: ask again
})();
window.__settings = { go, get S() { return S; } };
})();
