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
function loop(ts) { raf = 0; const dt = last ? (ts - last) / 1000 : 1 / 120; last = ts; for (const a of [...live]) { let m = false; for (const sp of a.sps) if (M.step(sp, sp.t, dt, a.cfg || M.SPRINGS.jelly)) m = true; a.draw(); if (!m) { live.delete(a); if (a.done) { const d = a.done; a.done = null; d(); } } } if (live.size) raf = requestAnimationFrame(loop); else last = 0; }
function animate(a) { if (S.motion === 'off') { for (const sp of a.sps) { sp.v = sp.t; sp.vel = 0; } a.draw(); if (a.done) { const d = a.done; a.done = null; d(); } return; } live.add(a); if (!raf) raf = requestAnimationFrame(loop); }
const slider = (el) => { const a = { sps: [{ v: 0, vel: 0, t: 0 }, { v: 1, vel: 0, t: 1 }], draw: () => { el.style.transform = `translate3d(${a.sps[0].v.toFixed(2)}px,0,0) scaleX(${a.sps[1].v.toFixed(4)})`; } }; return a; };

/* ---------------------------------------------------------------- the sections */
const SECTIONS = [
  ['dock', 'Dock', 'dock', 'Where it sits, how big it is and how it swells.'],
  ['apps', 'Apps and stacks', 'stack', 'Choose the apps on your dock and their order, then the folders you keep close and the Trash.'],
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
    apps: `<div class="sec appsec" id="appsec"><h2>Apps in the dock</h2>
      <div class="row apphead"><div class="lab"><b>Your apps</b><small>The apps your dock keeps, in this order. Drag a row to move it, or use Option and the arrow keys. Apps you open that are not here still show up while they run.</small></div><div class="ctl"><span class="hz" id="npins"></span><button class="btn pri flow" id="addApps">${Y.ic('apps')}Add apps</button></div></div>
      <div class="pins" id="pins" role="list" aria-label="Apps in the dock"></div>
      <div class="row"><div class="lab"><b>Start from your Mac's Dock</b><small>Copies the apps in the macOS Dock, with Finder first. YourperDock only reads it: your Mac's Dock itself never changes.</small></div><div class="ctl"><button class="btn flow" id="resetMac">${Y.ic('refresh')}Reset to my Mac's Dock</button></div></div></div>
      <div class="sec"><h2>While apps run</h2>
      ${row('Show recent apps', 'Up to three apps you used lately sit after the running ones.', tg('recents'))}</div>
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
        <div class="grant" id="lidinputrow"><p>The lid animation needs Input Monitoring to read the hinge angle. macOS asks once; turn on YourperDock in the list and it starts on its own.</p><button class="btn pri flow" id="lidinput">Allow Input Monitoring</button></div>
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
  on('lidinput', async () => { await api?.lidGrantInput?.(); toast('Turn on YourperDock in Input Monitoring'); });
  on('addApps', () => openPicker());
  on('resetMac', async () => { const r = await api?.resetToMacDock?.(); if (!r) return; S.pinned = r.pinned; paint(); Y.sound('drop');
    toast(r.ok ? 'Your dock now has the apps in your Mac\'s Dock' : 'Your Mac\'s Dock could not be read, so the standard apps are back', 'Undo', () => set('pinned', r.before)); });
  on('intro', () => api?.playIntro()); on('wn', () => api?.playWhatsNew());
  on('liveBuiltIn', async () => { const r = await api?.liveUIBuiltIn?.(true); if (r && !r.changed) { LIVE = r; build(); go('about', true); } });
  on('liveOn', async () => { const r = await api?.liveUIBuiltIn?.(false); if (r && !r.changed) { LIVE = r; build(); go('about', true); toast('Live interface updates are on'); } });
  on('exp', async () => { const r = await api?.exportSettings(); if (r?.ok) toast(r.file ? 'Settings exported' : 'Settings ready to export'); });
  on('imp', async () => { const r = await api?.importSettings(); if (r?.ok) { S = r.settings; paint(); toast('Settings imported'); } else if (r?.error) toast(r.error); });
  on('reset', async () => { S = await api?.resetSettings() || S; paint(); toast('Every setting is back to how it came'); });
  $('#quit').onclick = () => api?.quit();
  pinsKey = ''; wirePins();
}
function paintRange(r) { const min = +r.min, max = +r.max, v = +r.value; r.style.setProperty('--p', ((v - min) / (max - min) * 100) + '%'); const o = r.parentElement.querySelector('output'); o.textContent = r.dataset.fmt === 'x' ? v.toFixed(2) + 'x' : v + ' px'; }
function paint() {
  document.querySelectorAll('.tg').forEach(t => { const v = !!get(t.dataset.k); t.classList.toggle('on', v); t.setAttribute('aria-checked', v); });
  document.querySelectorAll('.seg').forEach(s => { const v = String(get(s.dataset.k)); s.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); if (s.offsetParent) placeSeg(s); });
  document.querySelectorAll('input[type=range]').forEach(r => { if (document.activeElement !== r) r.value = get(r.dataset.k); paintRange(r); });
  const d = $('select[data-k="display"]'); if (d) d.value = String(S.display);
  document.querySelectorAll('.key').forEach(k => { if (!k.classList.contains('rec')) k.textContent = pretty(S.shortcuts?.[k.dataset.sc]); });
  // 1.4: which fold plays here, and the Grant button when only Screen Recording is missing
  // 1.5.1: when the sensor is there but Input Monitoring is missing, say so and offer it (never "Not available")
  const fx = INFO.lidfx || {}, glassPossible = !!fx.native || fx.why === 'permission', needInput = INFO.lid !== true && fx.lidWhy === 'permission';
  const lm = $('#lidmode'); if (lm) { lm.textContent = INFO.lid === true ? 'Follows your lid' : needInput ? 'Waiting for Input Monitoring' : INFO.lid === false && glassPossible ? 'Plays when you open the lid (this Mac has no lid sensor)' : ''; lm.style.display = lm.textContent ? '' : 'none'; }
  const ir = $('#lidinputrow'); if (ir) ir.classList.toggle('show', needInput);
  const gr = $('#lidgrantrow'); if (gr) gr.classList.toggle('show', fx.why === 'permission');
  const ls = $('#lidsec'); if (ls) { const na = INFO.lid === false && !glassPossible && !needInput; ls.classList.toggle('off', na); const t = ls.querySelector('.tg'); if (t) { t.disabled = na; if (na) { t.classList.remove('on'); t.setAttribute('aria-checked', 'false'); } } }
  const np = $('#npins'); if (np) { const n = (S.pinned || []).length; np.textContent = n === 1 ? '1 app' : `${n} apps`; }
  paintPins();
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
/* ---------------------------------------------------------------- 1.5.1: the apps in the dock
   YourperDock's own list (settings.pinned): drag a row to move it (the row follows the pointer, the others make room on
   springs), Remove, Option and the arrow keys, Add apps (a sheet with every installed app and a search), and Reset to my
   Mac's Dock (main reads Apple's list once; the macOS Dock itself is never edited). Only transform and opacity animate. */
const ICON = new Map();
const appName = (p) => String(p).split('/').pop().replace(/\.app$/i, '');
const appDir = (p) => { const d = String(p).split('/').slice(0, -1).join('/'); return d.replace(/^\/Users\/[^/]+/, '~') || '/'; };
const moveIn = (l, from, to) => { l = [...l]; const [x] = l.splice(from, 1); l.splice(Math.max(0, Math.min(l.length, to)), 0, x); return l; };
const fallbackIcon = (p) => `<i class="ph">${Y.esc(appName(p).slice(0, 1).toUpperCase() || 'A')}</i>`;
function iconInto(span, p) {
  const put = (src) => { if (!span.isConnected) return; span.innerHTML = src ? `<img alt="" src="${Y.esc(src)}">` : fallbackIcon(p); };
  if (ICON.has(p)) return put(ICON.get(p));
  span.innerHTML = fallbackIcon(p);
  Promise.resolve(api?.appIcon?.(p)).then(src => { ICON.set(p, src || null); put(src || null); }, () => {});
}
let pinsKey = '', drag = null;
function paintPins(force) {
  const box = $('#pins'); if (!box || (drag && !force)) return;
  const list = S.pinned || [], key = list.join('\n'); if (key === pinsKey && box.childElementCount && !force) return; pinsKey = key;
  if (!list.length) { box.innerHTML = `<div class="pins-empty"><b class="serif">An empty shelf</b><small>Add the apps you want close at hand. Running apps still appear while they run.</small></div>`; return; }
  box.innerHTML = list.map((p, i) => `<div class="pin" role="listitem" tabindex="0" data-i="${i}" aria-label="${Y.esc(appName(p))}, ${i + 1} of ${list.length}">
    <span class="grip" aria-hidden="true"><i></i><i></i><i></i></span><span class="ico"></span>
    <div class="p">${Y.esc(appName(p))}<small>${Y.esc(appDir(p))}</small></div>
    <button class="btn flow rm" data-rm="${i}" aria-label="Remove ${Y.esc(appName(p))} from the dock">${Y.ic('x')}Remove</button></div>`).join('');
  box.querySelectorAll('.pin').forEach(r => iconInto(r.querySelector('.ico'), list[+r.dataset.i]));
  box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => removePin(+b.dataset.rm));
}
// 1.5.3: removes by path from the list as it is when the row has gone, not from a copy taken at the click: two Removes
// pressed within the row's 220 ms exit used to write two stale lists, and the second brought the first app back
async function removePin(i) {
  const p = (S.pinned || [])[i]; if (p == null) return;
  const row = $(`#pins .pin[data-i="${i}"]`);
  if (row) row.style.pointerEvents = 'none';
  if (row && S.motion !== 'off') await row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(18px,0,0) scale(.97)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished.catch(() => {});
  Y.sound('poof'); await set('pinned', (S.pinned || []).filter(x => x !== p));
  toast(`Removed ${appName(p)}`, 'Undo', () => { const l = (S.pinned || []).filter(x => x !== p); l.splice(Math.min(i, l.length), 0, p); set('pinned', l); });
}
async function movePin(from, to, focus) {
  const l = S.pinned || []; if (to < 0 || to >= l.length || from === to) return;
  await set('pinned', moveIn(l, from, to)); Y.sound('drop');
  if (focus) $(`#pins .pin[data-i="${to}"]`)?.focus();
}
function wirePins() {
  const box = $('#pins'); if (!box || box.dataset.wired) return; box.dataset.wired = '1';
  box.addEventListener('pointerdown', e => {
    const r = e.target.closest('.pin'); if (!r || e.button !== 0 || e.target.closest('button') || drag) return;
    const rows = [...box.querySelectorAll('.pin')], from = rows.indexOf(r);
    const h = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : r.offsetHeight;
    drag = { el: r, rows, from, to: from, y0: e.clientY, h, dy: 0, moved: false, id: e.pointerId,
      anims: rows.map(el => { const a = { el, sps: [{ v: 0, vel: 0, t: 0 }], cfg: M.SPRINGS.jelly }; a.draw = () => { el.style.transform = a.sps[0].v ? `translate3d(0,${a.sps[0].v.toFixed(2)}px,0)` : ''; }; return a; }) };
    try { r.setPointerCapture(e.pointerId); } catch {}
  });
  box.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const n = drag.rows.length, raw = e.clientY - drag.y0;
    if (!drag.moved) { if (Math.abs(raw) < 4) return; drag.moved = true; drag.el.classList.add('lift'); box.classList.add('dragging'); live.delete(drag.anims[drag.from]); }
    const dy = Math.max(-drag.from * drag.h - 8, Math.min((n - 1 - drag.from) * drag.h + 8, raw)); drag.dy = dy;
    drag.el.style.transform = `translate3d(0,${dy.toFixed(2)}px,0)`;
    const to = Math.max(0, Math.min(n - 1, Math.round(drag.from + dy / drag.h)));
    if (to !== drag.to) { drag.to = to; Y.sound('hover'); }
    drag.anims.forEach((a, i) => { if (i === drag.from) return; const t = drag.from < i && i <= to ? -drag.h : to <= i && i < drag.from ? drag.h : 0; if (a.sps[0].t !== t) { a.sps[0].t = t; animate(a); } });
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return; const d = drag;
    if (!d.moved) { drag = null; return; }
    if (e.type === 'pointercancel') d.to = d.from;
    const a = d.anims[d.from]; a.sps[0].v = d.dy; a.sps[0].vel = 0; a.sps[0].t = (d.to - d.from) * d.h;
    if (e.type === 'pointercancel') d.anims.forEach((x, i) => { if (i !== d.from) { x.sps[0].t = 0; animate(x); } });
    a.done = async () => { d.el.classList.remove('lift'); box.classList.remove('dragging'); drag = null;
      if (d.to !== d.from) { d.anims.forEach(x => live.delete(x)); await set('pinned', moveIn(S.pinned || [], d.from, d.to)); Y.sound('drop'); }
      else { d.anims.forEach(x => { x.sps[0].v = x.sps[0].t = 0; x.draw(); }); } };
    animate(a);
  };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  box.addEventListener('keydown', e => {
    const r = e.target.closest?.('.pin'); if (!r || e.target !== r) return; const i = +r.dataset.i;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); movePin(i, i + (e.key === 'ArrowUp' ? -1 : 1), true); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); $(`#pins .pin[data-i="${i + (e.key === 'ArrowUp' ? -1 : 1)}"]`)?.focus(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); removePin(i); }
  });
}
// Add apps: a sheet over Settings with every installed app. Choosing one keeps it on the dock at once; choosing it again
// takes it off. Search narrows the list as you type; Return toggles the first match; Escape or Done closes.
const FINDER = '/System/Library/CoreServices/Finder.app';
const fold = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function openPicker() {
  if ($('#picker')) return;
  const el = document.createElement('div'); el.id = 'picker'; el.className = 'picker';
  el.innerHTML = `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pkt">
    <header><div><h2 class="serif" id="pkt">Add apps</h2><small id="pksub">Everything in Applications, in System Applications and in your own Applications folder.</small></div><button class="btn flow" id="pkdone">Done</button></header>
    <label class="search">${Y.ic('search')}<input id="pkq" type="search" placeholder="Search your apps" autocomplete="off" spellcheck="false" aria-label="Search your apps"></label>
    <div class="plist" id="plist" role="listbox" aria-multiselectable="true" aria-label="Installed apps"><div class="pempty">Looking for your apps</div></div></div>`;
  document.body.appendChild(el);
  const sheet = el.querySelector('.sheet'), scrim = el.querySelector('.scrim'), q = el.querySelector('#pkq'), listEl = el.querySelector('#plist');
  const sp = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'cubic-bezier(.2,.8,.2,1)';
  if (S.motion !== 'off') { scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }); sheet.animate([{ opacity: 0, transform: 'translate3d(0,26px,0) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 640, easing: sp }); }
  q.focus();
  const close = async () => {
    if (!el.isConnected || el.dataset.closing) return; el.dataset.closing = '1'; removeEventListener('keydown', onKey, true); io.disconnect();
    if (S.motion !== 'off') { scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }); await sheet.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,18px,0) scale(.98)' }], { duration: 220, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).finished.catch(() => {}); }
    el.remove(); $('#addApps')?.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  addEventListener('keydown', onKey, true);
  scrim.onclick = close; el.querySelector('#pkdone').onclick = close;
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { io.unobserve(x.target); iconInto(x.target.querySelector('.ico'), x.target.dataset.p); } }), { root: listEl, rootMargin: '120px' });
  let apps = []; try { apps = await api?.appsInstalled?.() || []; } catch {}
  if (!el.isConnected) return;
  const seen = new Set(), all = [];
  for (const a of [{ name: 'Finder', path: FINDER }, ...apps]) if (a && a.path && !seen.has(a.path)) { seen.add(a.path); all.push({ name: a.name || appName(a.path), path: a.path }); }
  // apps kept on the dock that live somewhere else still show (so they can be taken off here too)
  for (const p of S.pinned || []) if (!seen.has(p)) { seen.add(p); all.push({ name: appName(p), path: p }); }
  const head = all.shift(); all.sort((x, y) => x.name.localeCompare(y.name)); all.unshift(head);
  listEl.innerHTML = all.map(a => `<button class="pk flow" role="option" data-p="${Y.esc(a.path)}" data-n="${Y.esc(fold(a.name))}"><span class="ico">${fallbackIcon(a.path)}</span><span class="nm">${Y.esc(a.name)}<small>${Y.esc(appDir(a.path))}</small></span><span class="st"><b class="add">${Y.ic('plus')}Add</b><b class="in">${Y.ic('check')}In the dock</b></span></button>`).join('')
    + `<div class="pempty none" hidden>No apps match</div>`;
  const items = [...listEl.querySelectorAll('.pk')];
  const mark = () => { const set0 = new Set(S.pinned || []); for (const b of items) { const on = set0.has(b.dataset.p); b.classList.toggle('in', on); b.setAttribute('aria-selected', on); } };
  mark(); items.forEach(b => io.observe(b));
  el.querySelector('#pksub').textContent = `${all.length} apps on this Mac. Choose one to keep it on your dock, choose it again to take it off.`;
  const toggle = async (b) => { const p = b.dataset.p, l = S.pinned || [], on = l.includes(p);
    b.classList.toggle('in', !on); b.setAttribute('aria-selected', !on); Y.sound(on ? 'poof' : 'drop');
    if (!on && S.motion !== 'off') b.querySelector('.ico').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 520, easing: sp });
    await set('pinned', on ? l.filter(x => x !== p) : [...l, p]); mark(); };
  items.forEach(b => b.onclick = () => toggle(b));
  const filter = () => { const t = fold(q.value.trim()); let n = 0; for (const b of items) { const show = !t || b.dataset.n.includes(t) || fold(b.dataset.p).includes(t); b.hidden = !show; if (show) n++; } listEl.querySelector('.none').hidden = n > 0; };
  q.oninput = filter;
  q.onkeydown = (e) => { if (e.key === 'Enter') { const b = items.find(x => !x.hidden); if (b) { e.preventDefault(); toggle(b); } } else if (e.key === 'ArrowDown') { e.preventDefault(); items.find(x => !x.hidden)?.focus(); } };
  listEl.onkeydown = (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const vis = items.filter(x => !x.hidden), i = vis.indexOf(document.activeElement); if (i < 0) return; e.preventDefault(); if (e.key === 'ArrowUp' && i === 0) q.focus(); else vis[Math.max(0, Math.min(vis.length - 1, i + (e.key === 'ArrowUp' ? -1 : 1)))].focus(); };
  PICK = { el, close, items, mark };
}
let PICK = null;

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

let toastT = 0; function toast(m, action, fn) { const t = $('#toast'); t.textContent = m; t.classList.toggle('act', !!action);
  if (action) { const b = document.createElement('button'); b.className = 'flow'; b.textContent = action; b.onclick = () => { t.classList.remove('on'); fn && fn(); }; t.appendChild(b); }
  t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), action ? 6000 : 2400); }
(async () => {
  INFO = { ...INFO, ...(await api?.info() || {}) }; S = await api?.getSettings() || {}; LIVE = { ...LIVE, ...(await api?.liveUI?.() || {}) };
  $('#ver').textContent = 'Version ' + INFO.version; $('#mark').innerHTML = '<img src="../build/icon.png" alt="">';
  build(); go(new URLSearchParams(location.search).get('s') || 'dock', true);
  api?.on('settings:update', s => { S = s; paint(); if (PICK && PICK.el.isConnected) PICK.mark(); });
  api?.on('settings:section', s => go(s));
  api?.on('lid:support', v => { INFO.lid = v; paint(); });
  api?.on('lid:fx', v => { INFO.lidfx = v; paint(); });
  api?.lidState?.().then(v => { if (v) { INFO.lidfx = v; paint(); } });
  addEventListener('focus', () => api?.lidState?.());   // back from System Settings: ask again
})();
window.__settings = { go, get S() { return S; }, openPicker, get picker() { return PICK && PICK.el.isConnected ? PICK : null; }, movePin, removePin };
})();
