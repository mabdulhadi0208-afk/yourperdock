/* YourperDock, the dock's renderer.
   One requestAnimationFrame loop drives everything that moves (magnification, live drag gaps, the label, the launch
   hop, the auto-hide slide, stacks receding the dock), integrated on the real time between frames (ui/magnify.js), so it
   runs at the display's own refresh rate (60 to 240 Hz) and looks the same at every rate. The loop starts on an event
   and stops the moment every spring has settled: at rest nothing runs. Geometry is read once when the pointer arrives
   (or the items change), never inside a frame; a frame writes one style per slot. */
(() => {
'use strict';
const api = window.ypd, M = window.Mag, Y = window.YPD;
const $ = (s, r = document) => r.querySelector(s);
const EDGE = () => S.edge || 'bottom', VERT = () => EDGE() !== 'bottom';
let S = {}, RUN = [], RECENT = [], W = {}, SP = { ok: false, list: [] };   // SP: the desktops (1.1)
let ITEMS = [];                    // {key, kind, path, name, run, front, pid, badge, pinned, recent, el, sp, s, g}
const iconCache = new Map(), stackCache = new Map();
let trashN = 0;

/* ---------------------------------------------------------------- springs as compositor easings (menus, entrances) */
function springEasing(cfg) {
  const r = M.simulate(cfg, 0, 1, 120, 2000), end = (r.settleMs || 1000) / 1000, pts = [];
  for (let i = 0; i <= 40; i++) { const t = end * i / 40; const p = r.path.find(q => q[0] >= t) || r.path[r.path.length - 1]; pts.push(i === 40 ? 1 : p[1]); }
  return { easing: `linear(${pts.map(x => +x.toFixed(4)).join(', ')})`, dur: end };
}
{ const e = springEasing(M.SPRINGS.pop); document.documentElement.style.setProperty('--sp', e.easing); document.documentElement.style.setProperty('--sp-dur', e.dur.toFixed(3) + 's'); }

/* ---------------------------------------------------------------- items */
const nameOf = p => p.split('/').pop().replace(/\.app$/i, '');
function model() {
  const pins = S.pinned || [], out = [];
  const byPath = new Map(RUN.map(a => [a.path, a]));
  for (const p of pins) { const r = byPath.get(p); out.push({ key: 'a:' + p, kind: 'app', path: p, name: r ? r.name : nameOf(p), run: !!r, front: !!r?.front, pid: r?.pid, badge: r?.badge, pinned: true }); }
  const extra = RUN.filter(a => !pins.includes(a.path));
  const recent = S.recents === false ? [] : RECENT.filter(p => !pins.includes(p) && !byPath.has(p));
  if (extra.length || recent.length) out.push({ key: 'sep1', kind: 'sep' });
  for (const r of extra) out.push({ key: 'a:' + r.path, kind: 'app', path: r.path, name: r.name, run: true, front: !!r.front, pid: r.pid, badge: r.badge, pinned: false });
  for (const p of recent) out.push({ key: 'a:' + p, kind: 'app', path: p, name: nameOf(p), run: false, recent: true, pinned: false });
  const stacks = S.stacks || [];
  if (stacks.length || S.trash !== false) out.push({ key: 'sep2', kind: 'sep' });
  stacks.forEach((st, i) => out.push({ key: 's:' + st.path, kind: 'stack', path: st.path, view: st.view, i, name: st.path.split('/').pop() || st.path }));
  if (S.trash !== false) out.push({ key: 'trash', kind: 'trash', name: 'Trash' });
  if (S.spaces && SP.ok && SP.list.length) { out.push({ key: 'sep4', kind: 'sep' }); out.push({ key: 'spaces', kind: 'sp', name: 'Desktops' }); }
  const w = S.widgets || {}, ws = ['clock', 'battery', 'volume', 'media'].filter(k => w[k]);
  if (ws.length) { out.push({ key: 'sep3', kind: 'sep' }); for (const k of ws) out.push({ key: 'w:' + k, kind: 'w', wk: k, name: k }); }
  return out;
}
function iconFor(path, el) {
  const v = iconCache.get(path);
  if (v) { el.innerHTML = `<img alt="" src="${v}">`; return; }
  el.innerHTML = `<div class="ph">${Y.esc(nameOf(path)[0] || '?')}</div>`;
  if (v === undefined) { iconCache.set(path, null); api?.appIcon(path).then(src => { if (!src) return; iconCache.set(path, src); document.querySelectorAll(`.slot[data-path="${CSS.escape(path)}"] .lift`).forEach(l => { if (!l.querySelector('img')) l.innerHTML = `<img alt="" src="${src}">`; }); }); }
}
const TRASH_SVG = (full) => `<svg viewBox="0 0 64 64" width="100%" height="100%"><rect x="2" y="2" width="60" height="60" rx="14" fill="var(--m-bg3)"/><path d="M17 20h30M27 20v-4h10v4M20 20l2.4 29h19.2L44 20" fill="none" stroke="var(--m-fg)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${full ? '<path d="M24 27l16 0M25 33h14M26 39h12" stroke="var(--m-acc-ink)" stroke-width="2.6" stroke-linecap="round"/>' : '<path d="M28 27v16M36 27v16" stroke="var(--m-fg3)" stroke-width="2" stroke-linecap="round"/>'}</svg>`;
function fillSlot(it) {
  const el = it.el;
  if (it.kind === 'sep') return;
  const lift = $('.lift', el) || el;
  if (it.kind === 'app') { if (lift.dataset.p !== it.path) { lift.dataset.p = it.path; iconFor(it.path, lift); } }
  else if (it.kind === 'stack') paintStack(it);
  else if (it.kind === 'trash') { const k = trashN > 0 ? 'f' : 'e'; if (lift.dataset.k !== k) { lift.dataset.k = k; lift.innerHTML = TRASH_SVG(trashN > 0); } }
  else if (it.kind === 'w') paintWidget(it);
  else if (it.kind === 'sp') paintSpaces(it);
  if (it.run && !el.classList.contains('run') && built && S.motion !== 'off') { el.classList.add('breathe'); setTimeout(() => el.classList.remove('breathe'), 1300); }
  el.classList.toggle('run', !!it.run); el.classList.toggle('front', !!it.front); el.classList.toggle('recent', !!it.recent);
  let b = $('.badge', el); if (it.badge) { if (!b) { b = document.createElement('i'); b.className = 'badge'; $('.ic', el).appendChild(b); } if (b.textContent !== it.badge) b.textContent = it.badge; } else if (b) b.remove();
}
function makeSlot(it) {
  const el = document.createElement('div');
  if (it.kind === 'sep') { el.className = 'sep'; it.el = el; return el; }
  el.className = 'slot ' + it.kind + (it.kind === 'w' ? ' w w-' + it.wk : it.kind === 'sp' ? ' w' : '');
  if (it.path) el.dataset.path = it.path;
  const flat = it.kind === 'w' || it.kind === 'sp';
  el.innerHTML = flat ? '<div class="ic"></div>' : '<div class="ic"><div class="lift"></div></div><i class="dot"></i>';
  if (flat) el.firstChild.classList.add('lift');
  it.el = el; return el;
}
let lastKey = '', built = false;
function build(force) {
  const next = model(), key = next.map(i => i.key + (i.run ? 'r' : '') + (i.front ? 'f' : '') + (i.badge || '') + (i.pid || '') + (i.kind === 'sp' ? spKey() : '')).join('|') + EDGE() + S.size;
  if (key === lastKey && !force) return; lastKey = key;
  if (drag) return;                       // never under a drag: it rebuilds when the drag ends
  const row = $('#row'), old = new Map(ITEMS.map(i => [i.key, i]));
  const frag = [];
  for (const it of next) {
    const o = old.get(it.key);
    if (o && o.el) { it.el = o.el; it.sp = o.sp; it.s = o.s; it.g = o.g; it.hop = o.hop; old.delete(it.key); }
    else { makeSlot(it); if (built && it.kind !== 'sep') { it.el.classList.add('fresh'); setTimeout(() => it.el.classList.remove('fresh'), 900); } }
    frag.push(it.el); fillSlot(it);
  }
  for (const o of old.values()) o.el?.remove();
  // reorder the DOM only where it differs
  let ref = row.firstChild; for (const el of frag) { if (el !== ref) row.insertBefore(el, ref); else ref = ref.nextSibling; }
  ITEMS = next; built = true; G = null; fit();
  for (const it of ITEMS) { it.el.style.transform = ''; it.ic = it.kind === 'app' || it.kind === 'stack' || it.kind === 'trash' ? it.el.querySelector(':scope > .ic') : null; it.tx = it.ts = ''; if (it.ic) it.ic.style.transform = ''; }
  requestAnimationFrame(() => { measure(); report(); kick(); });
}

/* ---------------------------------------------------------------- 1.5.3: the dock always fits its screen
   With many apps (or a small screen) the row used to run past both ends of the window, centred, so the first and last
   icons were cut off and could not be reached. Like Apple's Dock, the icons now shrink until the dock fits (never under
   20 px, gaps with them), and grow back to the size you chose when there is room again. Runs when the items change, never in a frame. */
let SZ = 48;
function fit() {
  const want = S.size || 48, row = $('#row'); if (!row) return;
  // room for the magnified ends too: the row grows to both sides by about (peak - 1) x 1.55 icons under the pointer
  const peak = S.magnify === false ? 1 : (S.magnification || 1.7), avail = (VERT() ? innerHeight : innerWidth) - 24 - want * (peak - 1) * 1.55, len = () => (VERT() ? row.offsetHeight : row.offsetWidth);
  setSize(want, want); if (len() <= avail || want <= 20) return;
  let lo = 20, hi = want - 1;   // the largest size that fits, found in a few layouts (only when it does not fit as chosen)
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); setSize(mid, want); if (len() <= avail) lo = mid; else hi = mid - 1; }
  setSize(lo, want);
}
// the gaps shrink with the icons (the body's own --gap, so the shelf styles keep theirs at full size)
function setSize(sz, want) { SZ = sz; const r = document.documentElement.style, b = document.body.style, gap = sz < want ? Math.max(3, Math.round(8 * sz / want)) + 'px' : '';
  if (r.getPropertyValue('--size') !== sz + 'px') r.setProperty('--size', sz + 'px'); if (b.getPropertyValue('--gap') !== gap) { if (gap) b.setProperty('--gap', gap); else b.removeProperty('--gap'); } }

/* ---------------------------------------------------------------- geometry: read once, never in a frame */
let G = null;
function measure() {
  const row = $('#row'); if (!row) return null;
  const v = VERT(), dockR = $('#dock').getBoundingClientRect(), rr = row.getBoundingClientRect();
  if (Math.abs(hideSp.v) > .001 || Math.abs(recSp.v) > .001) { G = null; return null; }   // only at rest, so transforms do not skew it
  const items = [];
  for (const it of ITEMS) {
    const el = it.el, a = v ? el.offsetTop : el.offsetLeft, w = v ? el.offsetHeight : el.offsetWidth;
    it.cx = (v ? rr.top : rr.left) + a + w / 2; it.w = w + (it.kind === 'sep' ? 0 : 0); it.mag = it.kind === 'app' || it.kind === 'stack' || it.kind === 'trash';
    it.base = (v ? rr.left : rr.top) + (v ? el.offsetLeft : el.offsetTop); it.thick = v ? el.offsetWidth : el.offsetHeight;
    if (!it.sp) it.sp = { v: 1, vel: 0 }; if (!it.g) it.g = { v: 0, vel: 0, t: 0 };
    items.push(it);
  }
  G = { rect: dockR, row: rr, v, size: SZ, items };
  return G;
}
// 1.5.3: the shelf's place at rest, from layout (offsets ignore transforms). It used to be read with getBoundingClientRect,
// which counts the auto-hide slide, the recede and the magnification stretch: an app switch while the dock was tucked away
// rebuilt it and sent the helper a pill below the screen, so file drags over the dock and keep-clear missed it.
let lastRect = '';
function restRect() { const sh = $('#shelf'), d = $('#dock'); return { l: d.offsetLeft + sh.offsetLeft, t: d.offsetTop + sh.offsetTop, w: sh.offsetWidth, h: sh.offsetHeight }; }
function report() { const r = restRect(), k = [r.l, r.t, r.w, r.h].join(); if (k === lastRect) return; lastRect = k; api?.rect(r); }

/* ---------------------------------------------------------------- the frame loop */
let raf = 0, lastTs = 0, ptr = null, ptrCross = null, kIdx = -1;
const hideSp = { v: 0, vel: 0 }, recSp = { v: 0, vel: 0 }, tipSp = { v: 0, vel: 0 }, tipX = { v: 0, vel: 0, t: 0, on: false };
let hideT = 0, recT = 0, tipT = 0, tipItem = null, hidSaid = false;
window.__ypdWork = []; let workOn = false;   // per-frame work time, recorded by the tests
function kick() { if (!raf) { raf = requestAnimationFrame(frame); lastTs = 0; } }
function frame(ts) {
  raf = 0; const t0 = performance.now();
  const dt = lastTs ? Math.max(0, (ts - lastTs) / 1000) : 1 / 120; lastTs = ts;
  let moving = false;
  const motionOff = S.motion === 'off';
  const cfgMag = motionOff ? null : (S.motion === 'calm' ? M.SPRINGS.calm : M.SPRINGS.mag);
  // the dock itself: auto-hide slide and the recede behind an open stack
  const hMoved = stepSp(hideSp, hideT, dt, hideT ? M.SPRINGS.leave : M.SPRINGS.rise, motionOff), rMoved = stepSp(recSp, recT, dt, M.SPRINGS.calm, motionOff);
  if (hMoved || rMoved) { writeDock(); moving = true; }
  if (hideT === 1 && hideSp.v === 1 && !hideSp.vel && !hidSaid) { hidSaid = true; onHidden(); }
  if (G) {
    const peak = S.magnify === false || drag || openPop ? 1 : (S.magnification || 1.7), reach = SZ * 3.1;
    const p = drag ? null : (kIdx >= 0 && ITEMS[kIdx] ? ITEMS[kIdx].cx : ptr);
    for (const it of G.items) {
      let tS = it.mag ? M.targetScale(p == null ? null : p - it.cx, peak, reach) : 1;
      if (it === dropIt) tS = Math.max(tS, Math.min(peak, 1.32));        // the icon a file drag is over swells to say "here"

      if (it.sp.v !== tS || it.sp.vel) { if (cfgMag ? M.step(it.sp, tS, dt, cfgMag) : (it.sp.v = tS, it.sp.vel = 0, false)) moving = true; }
      it.s = it.sp.v;
      if (it.g.v !== it.g.t || it.g.vel) { if (cfgMag ? M.step(it.g, it.g.t, dt, M.SPRINGS.mag) : (it.g.v = it.g.t, it.g.vel = 0, false)) moving = true; }
      if (it.hop) { const h = it.hop; if (M.step(h.sp, 0, dt, M.SPRINGS.pop)) moving = true; else if (h.left > 0 && !it.run) { h.left--; h.sp.vel = -h.kick; moving = true; } else { it.hop = null; it.el.querySelector('.lift').style.transform = ''; }
        if (it.hop) it.el.querySelector('.lift').style.transform = VERT() ? `translate3d(${(EDGE() === 'left' ? -1 : 1) * h.sp.v}px,0,0)` : `translate3d(0,${h.sp.v}px,0)`; }
    }
    const L = M.layout(G.items), vert = G.v, lift = !vert;
    for (let i = 0; i < G.items.length; i++) {
      const it = G.items[i]; let x = L.off[i] + it.g.v; if (drag && drag.it === it) x = drag.x;
      // 1.5.3: transforms written straight onto the slot and its picture. Custom properties (--x, --s) are inherited, so
      // every write made Chromium restyle the whole slot subtree (2 to 3 ms a frame); a transform restyles one element.
      const tx = Math.abs(x) < .01 ? '' : vert ? `translate3d(0,${x.toFixed(2)}px,0)` : `translate3d(${x.toFixed(2)}px,0,0)`;
      if (it.tx !== tx) { it.tx = tx; it.el.style.transform = tx; }
      if (it.ic) { const s = it.s, ts = s === 1 ? '' : lift ? `translate3d(0,${((1 - s) * 5).toFixed(2)}px,0) scale(${s.toFixed(4)})` : `scale(${s.toFixed(4)})`;
        if (it.ts !== ts) { it.ts = ts; it.ic.style.transform = ts; } }
      it.off = x;
    }
    const k = 1 + L.E / Math.max(1, (VERT() ? G.row.height : G.row.width));
    const sh = Math.abs(k - 1) < .0004 ? '' : (VERT() ? `scaleY(${k.toFixed(4)})` : `scaleX(${k.toFixed(4)})`);
    if (G.shelfCss !== sh) { G.shelfCss = sh; $('#shelf').style.transform = sh; }
  }
  // the label rises on a spring over the item it names
  if (stepSp(tipSp, tipT, dt, M.SPRINGS.jelly, motionOff) || tipT) { moving = moving || tipSp.vel !== 0 || tipSp.v !== tipT; placeTip(dt, motionOff); if (tipX.vel || tipX.v !== tipX.t) moving = true; }
  if (workOn) window.__ypdWork.push(performance.now() - t0);
  const fm = fanMoving(dt);
  if (moving || fm) raf = requestAnimationFrame(frame); else lastTs = 0;
}
function stepSp(sp, t, dt, cfg, off) { if (sp.v === t && !sp.vel) return false; if (off) { sp.v = t; sp.vel = 0; return true; } return M.step(sp, t, dt, cfg) || true; }
function crossHidePx() { return (G ? G.items[0]?.thick || 60 : 80) + 40 + SZ * 0.3; }
function writeDock() {
  const d = $('#dock'), h = hideSp.v * crossHidePx(), r = recSp.v, e = EDGE();
  const tr = e === 'left' ? `translate3d(${-h}px,0,0)` : e === 'right' ? `translate3d(${h}px,0,0)` : `translate3d(0,${h}px,0)`;
  d.style.transform = (h || r) ? `${tr} scale(${(1 - .035 * r).toFixed(4)})` : '';
  d.style.opacity = r ? (1 - .45 * r).toFixed(3) : '';
}

/* ---------------------------------------------------------------- the label */
function setTip(it) {
  const t = $('#tip');
  if (!it || it.kind === 'sep' || it.kind === 'w' || it.kind === 'sp' || drag || openPop || ctxOpen) { if (tipItem) { tipItem = null; tipT = 0; kick(); } return; }
  if (tipItem !== it) { if (it.mag && !dropIt) haptic('alignment'); tipItem = it; const sub = it.kind === 'app' && it.run ? (it.front ? 'in front' : 'running') : it.recent ? 'recent' : it.kind === 'trash' && trashN > 0 ? `${trashN} item${trashN === 1 ? '' : 's'}` : '';
    t.innerHTML = `<b>${Y.esc(it.name)}</b>` + (sub ? `<small>${sub}</small>` : ''); tipW = t.offsetWidth; tipH = t.offsetHeight; if (tipT === 0) tipSp.v = Math.min(tipSp.v, .0); }
  tipT = 1; kick();
}
let tipW = 60, tipH = 24;
// 1.3: the label is ONE layer that glides from icon to icon on a spring along the dock (never re-created, never jumps)
function placeTip(dt, off) {
  const t = $('#tip'), it = tipItem || t._last; if (!it || !G) { t.style.opacity = '0'; return; }
  t._last = it; const s = it.s || 1, size = SZ, e = EDGE(), rise = (1 - tipSp.v) * 10;
  const along = it.cx + (it.off || 0);
  tipX.t = along; if (!tipX.on || tipSp.v < .05 || off) { tipX.v = along; tipX.vel = 0; tipX.on = true; } else M.step(tipX, along, dt || 0, M.SPRINGS.glide);
  let x, y;
  if (e === 'bottom') { x = tipX.v - tipW / 2; y = it.base + size - size * s - tipH - 12 - (s - 1) * 4 + rise; }
  else if (e === 'left') { x = it.base + size * s + 14 - rise; y = tipX.v - tipH / 2; }
  else { x = it.base + size - size * s - tipW - 14 + rise; y = tipX.v - tipH / 2; }
  const want = x; x = Math.max(6, Math.min(innerWidth - tipW - 6, x));
  if (e === 'bottom') { const tx = Math.max(-tipW / 2 + 12, Math.min(tipW / 2 - 12, want - x)).toFixed(1); if (t._tx !== tx) { t._tx = tx; t.style.setProperty('--tx', tx + 'px'); } }
  t.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; t.style.opacity = Math.max(0, Math.min(1, tipSp.v)).toFixed(3);
}

/* ---------------------------------------------------------------- pointer: magnification follows it continuously */
let overNow = false, lastMove = 0;
function setOver(v) { if (v === overNow) return; overNow = v; api?.hover(v); }
function inZone(e) {
  if (!G) return false;
  const v = G.v, a = v ? e.clientY : e.clientX, c = v ? e.clientX : e.clientY, first = G.items[0], last = G.items[G.items.length - 1];
  if (!first) return false;
  const lo = first.cx - first.w, hi = last.cx + last.w, size = SZ, peak = S.magnification || 1.7;
  const span = size * peak + 30, ed = EDGE();
  const crossOk = ed === 'bottom' ? c > innerHeight - span - 30 : ed === 'left' ? c < span + 30 : c > innerWidth - span - 30;
  return a > lo - G.items.length * 2 && a < hi + 20 && crossOk;
}
const cl = (e, sel) => !!(e.target && e.target.closest && e.target.closest(sel));
function itemAt(e) { const el = e.target && e.target.closest && e.target.closest('.slot'); return el ? ITEMS.find(i => i.el === el) : null; }
addEventListener('mousemove', e => {
  // hidden: the edge brings it back at once; so does coming back to it while it is still on its way out
  if (hidden) { if (atEdge(e) || (hideSp.v < .5 && G && inZone(e))) reveal(); return; }
  if (!G) measure();
  if (drag) { dragMove(e); return; }
  const z = inZone(e), nptr = z ? (G.v ? e.clientY : e.clientX) : null;
  if (kIdx >= 0 && z) setKFocus(-1);
  if (nptr !== ptr) { ptr = nptr; kick(); }
  const over = cl(e, '#dock') || cl(e, '#ctx.on,.pop.on,#toast.on') || ctxOpen || !!openPop;
  setOver(over || z);
  setTip(z ? itemAt(e) : null);
  autoHideCheck(over || z || atEdge(e));   // resting on the edge holds it: no flicker
  if (holdT && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { clearTimeout(holdT); holdT = 0; }
  if (down && !drag && down.it && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) startDrag(e);
}, { passive: true });
// 1.5.3: Chromium sends mouseleave to the document (never to window), so the old window listener never ran: a pointer that
// left the window from the dock (onto another display, or fast past the top) left the dock magnified, its label up, and
// auto-hide waiting for good.
function pointerLeft() { if (drag) return; ptr = null; setTip(null); kick(); if (!ctxOpen && !openPop) setOver(false); autoHideCheck(false); }
document.addEventListener('mouseleave', pointerLeft);
addEventListener('resize', () => { G = null; lastKey = ''; build(true); });

/* ---------------------------------------------------------------- auto-hide: a calm slide away, a rise with a gentle overshoot */
let hidden = false, fsNow = false, leaveT = 0, leaveAt = 0;
// the clock auto-hide runs on (test/hide13.js swaps in a fake one to step time exactly)
let CLK = { now: () => performance.now(), set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) };
const hideDelay = () => { const d = Number(S.hideDelay); return [0, 200, 500, 1000].includes(d) ? d : 200; };
const autoOn = () => !!(S.autohide || fsNow);
function atEdge(e) { const ed = EDGE(); return ed === 'bottom' ? e.clientY >= innerHeight - 4 : ed === 'left' ? e.clientX <= 3 : e.clientX >= innerWidth - 4; }
function autoHideCheck(onDock) {
  if (!autoOn()) return;
  if (onDock || ctxOpen || openPop || drag) { if (leaveT) { CLK.clear(leaveT); leaveT = 0; } leaveAt = 0; return; }
  if (leaveT) return;                       // already counting from the moment the pointer left; moving further does not restart it
  leaveAt = CLK.now(); const d = hideDelay();
  if (!d) { hide(); return; }
  leaveT = CLK.set(() => { leaveT = 0; hide(); }, d);
}
function hide() { if (leaveT) { CLK.clear(leaveT); leaveT = 0; } if (hidden || !autoOn()) return; hidden = true; hideT = 1; hiddenAt = CLK.now(); ptr = null; setTip(null); closeAll(); setOver(false); kick(); }
function onHidden() { api?.shown(false); clockStop(); }
let hiddenAt = 0;
function reveal() { if (leaveT) { CLK.clear(leaveT); leaveT = 0; } if (!hidden) return; hidden = false; hidSaid = false; hideT = 0; api?.shown(true); clockStart(); kick(); }
function applyAuto() { if (!autoOn()) { if (leaveT) { CLK.clear(leaveT); leaveT = 0; } if (hidden) reveal(); } else if (!overNow && !hidden && !leaveT) { leaveT = CLK.set(() => { leaveT = 0; if (!overNow) hide(); }, Math.max(900, hideDelay())); } }

/* ---------------------------------------------------------------- 1.3: haptics, through the helper (Force Touch trackpads) */
// alignment when magnification snaps onto a new icon (at most one per 60 ms), level on a click or launch, generic when a
// drag crosses into or out of the dock or a stack, when a drop lands and when a reorder snaps. Settings, Haptic feedback.
let hapAt = 0;
function haptic(kind) {
  if (S.haptics === false) return;
  if (kind === 'alignment') { const n = CLK.now(); if (n - hapAt < 60) return; hapAt = n; }
  api?.haptic?.(kind);
}
/* ---------------------------------------------------------------- clicks, scrolls, holds */
let down = null, holdT = 0, suppress = false;
document.addEventListener('mousedown', e => {
  if (!cl(e, '#ctx') && ctxOpen && e.button === 0) closeCtx();
  if (openPop && !cl(e, '.pop') && !cl(e, '.slot.stack,.slot.w') && !cl(e, '#fan')) closePop();
  if (e.button !== 0) return;
  const it = itemAt(e); down = { x: e.clientX, y: e.clientY, it, t: performance.now() };
  if (it && it.kind !== 'w' && it.kind !== 'sep' && it.kind !== 'sp' && S.motion !== 'off') { pressed = it.el; pressed.classList.add('press'); }
  if (it && it.kind !== 'w' && it.kind !== 'sep' && it.kind !== 'sp') holdT = setTimeout(() => { holdT = 0; if (down && !drag) { suppress = true; openCtx(it, true); } }, 480);
});
let pressed = null;
function unpress() { if (pressed) { pressed.classList.remove('press'); pressed = null; } }
document.addEventListener('mouseup', e => { unpress(); clearTimeout(holdT); holdT = 0; if (drag) endDrag(e); down = null; if (suppress) setTimeout(() => (suppress = false), 60); });
document.addEventListener('click', e => {
  if (suppress) return; const it = itemAt(e); if (!it) return;
  if (it.kind === 'app') activate(it);
  else if (it.kind === 'stack') toggleStack(it);
  else if (it.kind === 'trash') api?.trashOpen();
  else if (it.kind === 'sp') { const b = e.target.closest && e.target.closest('.spc'); if (b) goSpace(+b.dataset.id); }
});
document.addEventListener('auxclick', e => { if (e.button !== 1) return; const it = itemAt(e); if (it && it.kind === 'app') { e.preventDefault(); if (it.run) api?.appNewWindow({ pid: it.pid, path: it.path }); else activate(it); } });
document.addEventListener('contextmenu', e => { e.preventDefault(); const it = itemAt(e); if (it && it.kind !== 'sep' && it.kind !== 'w' && it.kind !== 'sp') openCtx(it, false); else if (cl(e, '#dock')) openDockMenu(e); });
let wheelAt = 0;
document.addEventListener('wheel', e => {
  const it = itemAt(e); if (!it) { if (openPop?.kind === 'fan') fanScroll(e.deltaY + e.deltaX); return; }
  const d = e.deltaY + e.deltaX; if (!d) return;
  if (it.kind === 'w' && it.wk === 'volume') { setVolume((W.volume ?? 50) - Math.sign(d) * 3); return; }
  if (it.kind === 'stack') { if (!openPop || openPop.it !== it) openStack(it); else if (openPop.kind === 'fan') fanScroll(d); return; }
  const now = performance.now(); if (now - wheelAt < 280) return; wheelAt = now;
  if (it.kind === 'app' && it.run && it.pid) api?.appCycle(it.pid, d > 0 ? 1 : -1);
}, { passive: true });
function activate(it) {
  Y.sound('click'); haptic('level');
  if (it.run) { api?.appToggle({ pid: it.pid, path: it.path }); return; }
  api?.appOpen(it.path); launchFx(it);
}
function launchFx(it) {
  const img = it.el.querySelector('img'); if (S.motion !== 'off' && img && G) {
    const g = document.createElement('div'); g.className = 'ghost launch'; const size = SZ * (it.s || 1), r = it.el.querySelector('.ic').getBoundingClientRect();
    g.style.cssText = `width:${r.width}px;height:${r.height}px;background-image:url("${img.src}");--g0:translate3d(${r.left}px,${r.top}px,0)`; g.dataset.size = size;
    document.body.appendChild(g); setTimeout(() => g.remove(), 700);
  }
  // 1.3: a soft bounce, two at most, the second smaller; calm, never a loop
  const k = SZ * 0.3; it.hop = { sp: { v: 0, vel: -k * 9 }, left: 1, kick: k * 5.5 }; it.el.classList.add('waking'); setTimeout(() => it.el.classList.remove('waking'), 1400); kick();
}

/* ---------------------------------------------------------------- right-click and press-and-hold menus */
let ctxOpen = false, ctxIt = null;
function rowsFor(it) {
  if (it.kind === 'trash') return [['h', 'Trash'], ['Open', () => api?.trashOpen(), 'folder'], ['sep'], ['Empty Trash...', () => confirmEmpty(), 'trash', 'dg']];
  if (it.kind === 'stack') return [['h', it.name], ['Open stack', () => openStack(it), 'stack'], ['View as ' + ((S.stacks[it.i]?.view || 'fan') === 'fan' ? 'Grid' : 'Fan'), () => setStackView(it), 'apps'], ['Show in Finder', () => api?.openFile(it.path), 'folder'], ['sep'], ['Remove from Dock', () => removeStack(it), 'x', 'dg']];
  const pinned = (S.pinned || []).includes(it.path);
  const rows = [['h', it.name], [it.run ? 'Show' : 'Open', () => activate(it), 'apps']];
  if (it.run) rows.push(['New window', () => api?.appNewWindow({ pid: it.pid, path: it.path }), 'spark']);
  rows.push(['Show in Finder', () => api?.reveal(it.path), 'folder']);
  rows.push([pinned ? 'Remove from Dock' : 'Keep in Dock', () => pinned ? removeApp(it) : keepApp(it), pinned ? 'x' : 'check']);
  const login = api?.loginItems ? api.loginItems().catch(() => null) : Promise.resolve(null);   // asked as the menu opens, read when Options does
  rows.push(['Options', null, 'chev', 'sub', async () => { const li = await login, rowsSub = [[pinned ? 'Kept in Dock' : 'Keep in Dock', () => pinned ? null : keepApp(it), pinned ? 'check' : 'dock']];
    if (li && li.ok) { const on = li.list.includes(it.path); rowsSub.push(['Open at Login', () => setLogin(it, !on), on ? 'check' : 'power']); }
    rowsSub.push(['Show in Finder', () => api?.reveal(it.path), 'folder'], ['Choose Apps...', () => api?.openSettings('apps'), 'apps'], ['Dock Settings...', () => api?.openSettings(), 'gear']); return rowsSub; }]);
  if (it.run) { rows.push(['sep']); rows.push(['Quit', () => api?.appQuit({ pid: it.pid, path: it.path }), 'power']); rows.push(['Force Quit', () => api?.appForceQuit(it.pid), 'x', 'dg']); }
  return rows;
}
function renderRows(c, rows) {
  c.innerHTML = rows.map((r, i) => r[0] === 'h' ? `<div class="h" style="--i:${i}">${Y.esc(r[1])}</div>` : r[0] === 'sep' ? `<div class="sepm" style="--i:${i}"></div>`
    : `<div class="it flow ${r[3] === 'dg' ? 'dg' : ''}" data-i="${i}" style="--i:${i}"><span>${Y.esc(r[0])}</span>${Y.ic(r[2] || 'spark')}</div>`).join('');
  c.querySelectorAll('.it').forEach(n => { const r = rows[+n.dataset.i];
    if (r[3] === 'sub') { n.onmouseenter = async () => { const rows = typeof r[4] === 'function' ? await r[4]() : r[4]; if (ctxOpen && n.isConnected) openSub(n, rows); }; }
    else n.onclick = () => { closeCtx(); r[1] && r[1](); }; });
}
function openSub(n, rows) {
  closeSub(); const s = document.createElement('div'); s.id = 'ctx'; s.className = 'on anim sub'; s.style.position = 'absolute';
  renderRows(s, rows); n.parentElement.appendChild(s); s.style.top = n.offsetTop + 'px';
  const r = s.getBoundingClientRect(); if (r.right > innerWidth - 4) { s.style.left = 'auto'; s.style.right = '100%'; s.style.marginRight = '6px'; }
}
function closeSub() { document.querySelectorAll('#ctx .sub').forEach(x => x.remove()); }
function openCtx(it, hold) {
  closePop(); setTip(null); const c = $('#ctx'); ctxIt = it; ctxOpen = true;
  renderRows(c, rowsFor(it)); c.className = 'on anim' + (hold ? ' hold' : '');
  c.querySelectorAll('.it:not([data-i])').forEach(() => {});
  placeNear(c, it, 16); Y.sound('open'); setOver(true);
  if (hold) c.querySelector('.it')?.classList.add('sel');
}
function openDockMenu(e) {
  closePop(); setTip(null); const c = $('#ctx'); ctxOpen = true; ctxIt = null;
  const set = (p) => api?.setSettings(p);
  renderRows(c, [['h', 'YourperDock'], [S.autohide ? 'Turn Hiding Off' : 'Turn Hiding On', () => set({ autohide: !S.autohide }), 'down'], [S.magnify === false ? 'Turn Magnification On' : 'Turn Magnification Off', () => set({ magnify: S.magnify === false }), 'spark'],
    ['Position on Screen', null, 'chev', 'sub', [['Bottom', () => set({ edge: 'bottom' }), EDGE() === 'bottom' ? 'check' : 'edge'], ['Left', () => set({ edge: 'left' }), EDGE() === 'left' ? 'check' : 'edge'], ['Right', () => set({ edge: 'right' }), EDGE() === 'right' ? 'check' : 'edge']]],
    ['sep'], ['Choose Apps...', () => api?.openSettings('apps'), 'apps'], ['Dock Settings...', () => api?.openSettings(), 'gear'], ['Quit YourperDock', () => api?.quit(), 'power']]);
  c.className = 'on anim'; c.style.left = '0px'; c.style.top = '0px';
  const w = c.offsetWidth, h = c.offsetHeight; let x = e.clientX - w / 2, y = EDGE() === 'bottom' ? e.clientY - h - 14 : e.clientY - h / 2;
  if (EDGE() === 'left') x = e.clientX + 14; if (EDGE() === 'right') x = e.clientX - w - 14;
  c.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px'; c.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + 'px'; setOver(true); Y.sound('open');
}
function closeCtx() { if (!ctxOpen) return; ctxOpen = false; ctxIt = null; const c = $('#ctx'); c.className = ''; c.innerHTML = ''; }
function placeNear(el, it, gap) {
  el.style.left = '0px'; el.style.top = '0px';
  const w = el.offsetWidth, h = el.offsetHeight, size = SZ, s = it.s || 1, e = EDGE(); let x, y;
  if (e === 'bottom') { x = it.cx + (it.off || 0) - w / 2; y = it.base + size - size * s - h - gap; }
  else if (e === 'left') { x = it.base + size * s + gap; y = it.cx + (it.off || 0) - h / 2; }
  else { x = it.base + size - size * s - w - gap; y = it.cx + (it.off || 0) - h / 2; }
  el.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px'; el.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + 'px';
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (ctxOpen) closeCtx(); else if (openPop) closePop(); else if (kIdx >= 0) setKFocus(-1, true); return; }
  if (ctxOpen) { const its = [...$('#ctx').querySelectorAll(':scope > .it')]; let i = its.findIndex(n => n.classList.contains('sel'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); its[i]?.classList.remove('sel'); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + its.length) % its.length; its[i]?.classList.add('sel'); }
    else if (e.key === 'Enter' && its[i]) { e.preventDefault(); its[i].onclick ? its[i].click() : its[i].onmouseenter?.(); } return; }
  if (kIdx < 0) return;
  const fwd = VERT() ? 'ArrowDown' : 'ArrowRight', back = VERT() ? 'ArrowUp' : 'ArrowLeft';
  const nav = ITEMS.map((it, i) => [it, i]).filter(([it]) => it.kind !== 'sep' && it.kind !== 'w' && it.kind !== 'sp').map(([, i]) => i);
  let p = nav.indexOf(kIdx);
  if (e.key === fwd) { e.preventDefault(); setKFocus(nav[Math.min(nav.length - 1, p + 1)]); }
  else if (e.key === back) { e.preventDefault(); setKFocus(nav[Math.max(0, p - 1)]); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const it = ITEMS[kIdx]; if (it.kind === 'app') activate(it); else if (it.kind === 'stack') toggleStack(it); else api?.trashOpen(); }
  else if ((e.key === 'ArrowUp' && !VERT()) || e.key === 'ContextMenu') { e.preventDefault(); openCtx(ITEMS[kIdx], true); }
});
function setKFocus(i, release) {
  if (kIdx >= 0 && ITEMS[kIdx]) ITEMS[kIdx].el.classList.remove('kf');
  kIdx = i; if (i >= 0 && ITEMS[i]) { ITEMS[i].el.classList.add('kf'); setTip(ITEMS[i]); } else setTip(null);
  if (release) api?.focusDock(false); kick();
}
addEventListener('blur', () => { closeCtx(); if (kIdx >= 0) setKFocus(-1, true); });

/* ---------------------------------------------------------------- keep, remove, Undo */
async function keepApp(it, index) { S.pinned = await api?.pin(it.path, index) || S.pinned; Y.sound('drop'); build(true); }
async function removeApp(it, viaDrag) {
  const idx = (S.pinned || []).indexOf(it.path); S.pinned = await api?.unpin(it.path) || S.pinned.filter(p => p !== it.path);
  Y.sound('poof'); build(true);
  toast(`Removed ${it.name}`, 'Undo', async () => { S.pinned = await api?.pin(it.path, idx) || S.pinned; Y.sound('drop'); build(true); });
}
async function removeStack(it) { const before = S.stacks; const stacks = S.stacks.filter((_, i) => i !== it.i); await api?.setSettings({ stacks }); Y.sound('poof'); toast(`Removed ${it.name}`, 'Undo', () => api?.setSettings({ stacks: before })); }
async function setStackView(it) { const stacks = S.stacks.map((s, i) => i === it.i ? { ...s, view: s.view === 'fan' ? 'grid' : 'fan' } : s); await api?.setSettings({ stacks }); }
function confirmEmpty() { toast(trashN > 0 ? `Empty the Trash? ${trashN} item${trashN === 1 ? '' : 's'} go for good.` : 'Empty the Trash? This cannot be undone.', 'Empty', async () => { await api?.trashEmpty(); Y.sound('poof'); refreshTrash(); }, true); }
let toastT = 0;
const tsp = { v: 0, vel: 0 };
function toast(msg, act, fn, danger) {
  const t = $('#toast'); t.innerHTML = `<span>${Y.esc(msg)}</span><button class="flow ${danger ? 'dg' : ''}">${Y.esc(act)}</button>`;
  t.querySelector('button').onclick = () => { hideToast(); fn && fn(); };
  t.classList.add('on'); const shelf = $('#shelf').getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight, e = EDGE();
  let x = shelf.left + shelf.width / 2 - w / 2, y = shelf.top - h - 16; if (e === 'left') { x = shelf.right + 16; y = shelf.top + shelf.height / 2 - h / 2; } if (e === 'right') { x = shelf.left - w - 16; y = shelf.top + shelf.height / 2 - h / 2; }
  x = Math.max(6, Math.min(innerWidth - w - 6, x));
  t.animate([{ opacity: 0, transform: `translate3d(${x}px,${y + 10}px,0) scale(.96)` }, { opacity: 1, transform: `translate3d(${x}px,${y}px,0)` }], { duration: 520, easing: getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out', fill: 'forwards' });
  t._pos = [x, y]; clearTimeout(toastT); toastT = setTimeout(hideToast, 6000); setOver(true);
}
function hideToast() { clearTimeout(toastT); const t = $('#toast'); if (!t.classList.contains('on')) return; t.classList.remove('on'); const [x, y] = t._pos || [0, 0];
  t.animate([{ opacity: 1, transform: `translate3d(${x}px,${y}px,0)` }, { opacity: 0, transform: `translate3d(${x}px,${y + 8}px,0)` }], { duration: 220, easing: 'ease-in', fill: 'forwards' }); }

/* ---------------------------------------------------------------- drag to arrange, drag off to remove, drop from Finder */
let drag = null;
function startDrag(e) {
  const it = down.it; if (!it || !(it.kind === 'app' || it.kind === 'stack') || !G) return; clearTimeout(holdT); holdT = 0;
  const from = G.items.indexOf(it); if (from < 0) return;
  drag = { it, from, to: from, x0: G.v ? down.y : down.x, x: it.off || 0, off: false, base: it.off || 0 };
  it.el.classList.add('drag'); setTip(null); closeCtx(); closePop(); setOver(true); kick();
}
function dragMove(e) {
  const a = G.v ? e.clientY : e.clientX, c = G.v ? e.clientX : e.clientY, it = drag.it;
  drag.x = drag.base + (a - drag.x0); drag.a = a;
  const ed = EDGE(), size = SZ, edgeC = ed === 'bottom' ? innerHeight - c : ed === 'left' ? c : innerWidth - c;
  const off = edgeC > (it.thick || size) + size * 1.6 + 30;
  if (off !== drag.off) { drag.off = off; it.el.classList.toggle('off', off); if (off) Y.sound('hover'); haptic('generic'); }
  // where it would land among its own kind: an app among the kept apps, a stack among the stacks (1.1)
  const apps = groupOf(it), cur = a;
  let to = drag.from; if (!off) { to = G.items.indexOf(apps[0]); for (const x of apps) if (x !== it && cur > x.cx) to = G.items.indexOf(x) + (G.items.indexOf(x) < drag.from ? 1 : 0); if (to > drag.from) to = Math.max(to, drag.from); }
  const nto = off ? -1 : Math.min(to, G.items.indexOf(apps[apps.length - 1]));
  if (nto !== drag.to && !off && drag.to >= 0) haptic('generic');      // the reorder snaps to a new place
  drag.to = nto;
  const w = it.w + parseFloat(getComputedStyle($('#row')).gap || 6);
  for (let i = 0; i < G.items.length; i++) { const x = G.items[i]; if (x === it) continue;
    let g = 0;
    if (off) g = i > drag.from ? -w / 2 : w / 2;              // the gap closes up where it was
    else if (drag.to > drag.from && i > drag.from && i <= drag.to) g = -w;
    else if (drag.to < drag.from && i >= drag.to && i < drag.from) g = w;
    x.g.t = g; }
  kick();
}
const groupOf = (it) => G.items.filter(x => it.kind === 'stack' ? x.kind === 'stack' : x.kind === 'app' && !x.recent);
async function endDrag(e) {
  const d = drag, it = d.it; drag = null; it.el.classList.remove('drag', 'off'); suppress = true;
  for (const x of G.items) x.g.t = 0;
  if (d.off) {
    const r = it.el.querySelector('.ic').getBoundingClientRect(), img = it.el.querySelector('img');
    const g = document.createElement('div'); g.className = 'ghost poof'; g.style.cssText = `width:${r.width}px;height:${r.height}px;background-image:url("${img?.src || ''}");--g0:translate3d(${r.left}px,${r.top}px,0)`; document.body.appendChild(g); setTimeout(() => g.remove(), 500);
    it.el.style.opacity = '0';
    if (it.kind === 'stack') { await removeStack(it); return; }
    if ((S.pinned || []).includes(it.path)) await removeApp(it, true); else { it.el.style.opacity = ''; build(true); }
    return;
  }
  if (d.to === d.from || d.to < 0) { kick(); return; }
  if (it.kind === 'stack') {
    const order = G.items.filter(x => x.kind === 'stack' && x !== it); order.splice(order.filter(x => x.cx < d.a).length, 0, it);
    const stacks = order.map(x => (S.stacks || [])[x.i]).filter(Boolean), visual = it.cx + d.x;
    S.stacks = stacks; await api?.setSettings({ stacks }); lastKey = ''; build(true);
    requestAnimationFrame(() => requestAnimationFrame(() => { const n = ITEMS.find(x => x.key === it.key); if (n && G) { n.g.v = visual - n.cx; n.g.vel = 0; n.g.t = 0; kick(); } }));
    Y.sound('drop'); haptic('generic'); return;
  }
  // the new order of the kept apps: a running app dropped among them becomes kept
  const order = G.items.filter(x => x.kind === 'app' && !x.recent && x !== it);
  order.splice(order.filter(x => x.cx < d.a).length, 0, it);
  const pins = order.filter(x => x.pinned || x === it).map(x => x.path);
  // FLIP: the slot moves in the DOM, its drag offset becomes a spring back to zero from where it is now
  const visual = it.cx + d.x; S.pinned = pins; await api?.setSettings({ pinned: pins }); lastKey = ''; build(true);
  requestAnimationFrame(() => requestAnimationFrame(() => { const n = ITEMS.find(x => x.key === it.key); if (n && G) { n.g.v = visual - n.cx; n.g.vel = 0; n.g.t = 0; kick(); } }));
  Y.sound('drop'); haptic('generic');
}
// files and apps dragged in from Finder
let dropGap = -1, dropIt = null, dropCopy = false;
// 1.1: the icon a file drag is over says what will happen: it swells, wears an emerald ring, and the label reads
// "Move to Downloads" (or "Copy to", with Option), "Open with Safari", "Move to Trash". The dock magnifies under the drag.
function setDropOn(it, copy) {
  if (it === dropIt && copy === dropCopy) return;
  if (it !== dropIt && (!!it !== !!dropIt || (it && it.kind === 'stack') || (dropIt && dropIt.kind === 'stack'))) haptic('generic');
  if (dropIt && dropIt !== it) dropIt.el.classList.remove('dropon', 'copy');
  dropIt = it; dropCopy = !!copy;
  const t = $('#tip');
  if (!it) { if (tipItem) { tipItem = null; tipT = 0; } kick(); return; }
  it.el.classList.add('dropon'); it.el.classList.toggle('copy', it.kind === 'stack' && dropCopy);
  const text = it.kind === 'stack' ? `${dropCopy ? 'Copy to' : 'Move to'} ${it.name}` : it.kind === 'trash' ? 'Move to Trash' : `Open with ${it.name}`;
  const sub = it.kind === 'stack' ? (dropCopy ? 'Option held' : 'hold Option to copy') : '';
  tipItem = it; t.innerHTML = Y.esc(text) + (sub ? `<small>${sub}</small>` : ''); tipW = t.offsetWidth; tipH = t.offsetHeight; tipT = 1; kick();
}
function dropEnd() { dragIn = false; setDropOn(null); openGap(-1); if (ptr != null) { ptr = null; kick(); } }
let dragIn = false;
addEventListener('dragover', e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); if (hidden) reveal(); if (!G) measure(); if (!G) return;
  if (!dragIn) { dragIn = true; haptic('generic'); }   // a file drag crosses into the dock
  const z = inZone(e), np = z ? (G.v ? e.clientY : e.clientX) : null; if (np !== ptr) { ptr = np; kick(); }
  const it = itemAt(e);
  if (it && (it.kind === 'app' || it.kind === 'trash' || it.kind === 'stack')) { setDropOn(it, e.altKey); try { e.dataTransfer.dropEffect = it.kind === 'stack' ? (e.altKey ? 'copy' : 'move') : it.kind === 'trash' ? 'move' : 'copy'; } catch {} openGap(-1); return; }
  setDropOn(null);
  const a = G.v ? e.clientY : e.clientX, apps = G.items.filter(x => x.kind === 'app' && x.pinned); let gi = apps.length;
  for (let i = 0; i < apps.length; i++) if (a < apps[i].cx) { gi = i; break; }
  openGap(gi);
});
function openGap(gi) {
  if (gi === dropGap) return; dropGap = gi; if (!G) return;
  const apps = G.items.filter(x => x.kind === 'app' && x.pinned), w = SZ + 6, at = gi >= 0 ? G.items.indexOf(apps[gi] || apps[apps.length - 1]) + (apps[gi] ? 0 : 1) : -1;
  G.items.forEach((x, i) => { x.g.t = at < 0 ? 0 : (i < at ? -w / 2 : w / 2); }); kick();
}
addEventListener('dragleave', e => { if (e.relatedTarget) return; if (dragIn) haptic('generic'); dropEnd(); });
addEventListener('drop', async e => {
  e.preventDefault(); const files = [...(e.dataTransfer?.files || [])].map(f => api?.pathFor(f)).filter(Boolean); const it = itemAt(e), gi = dropGap, copy = e.altKey; dropEnd();
  if (!files.length) return;
  haptic(it && it.kind === 'app' ? 'level' : 'generic');   // the drop lands (opening with an app is a launch)
  if (it && it.kind === 'stack') { stackDropped(it, await api?.stackDrop(it.path, files, copy)); return; }
  if (it && it.kind === 'trash') { await api?.trashFiles(files); Y.sound('poof'); refreshTrash(); return; }
  if (it && it.kind === 'app') { api?.openWith(it.path, files); Y.sound('click'); launchFx(it); return; }
  let idx = gi < 0 ? (S.pinned || []).length : gi;
  for (const f of files) if (/\.app$/i.test(f)) { S.pinned = await api?.pin(f, idx++) || S.pinned; }
  Y.sound('drop'); build(true);
});

function stackDropped(it, r) {
  if (!r || !r.ok) { Y.sound('close'); toast(r && r.error === 'perm' ? `macOS did not let YourperDock put files in ${it.name}.` : r && r.skipped && !r.failed ? `Already in ${it.name}.` : `Could not ${r && r.copy ? 'copy' : 'move'} that into ${it.name}.`, 'OK', null); return; }
  Y.sound('drop'); const k = SZ * 0.2; it.hop = { sp: { v: 0, vel: k * 9 }, left: 0, kick: 0 }; kick();   // the stack takes the files in with a small dip
  stackCache.delete(it.path); paintStack(it);
  toast(`${r.copy ? 'Copied' : 'Moved'} ${r.n} item${r.n === 1 ? '' : 's'} to ${it.name}`, 'Undo', async () => { await api?.stackUndo(); Y.sound('poof'); });
}

/* ---------------------------------------------------------------- Spaces (1.1): your desktops, the current one marked */
const spKey = () => SP.list.map(s => s.id + (s.current ? '*' : '') + (s.full ? 'f' : '')).join(',');
function paintSpaces(it) {
  const box = $('.lift', it.el), k = spKey(); if (box.dataset.k === k) return;
  const first = !box.dataset.k; box.dataset.k = k; box.className = 'ic lift wsp';
  const want = SP.list.map(s => String(s.id)).join(), have = [...box.querySelectorAll('.spc')].map(b => b.dataset.id).join();
  if (want !== have) box.innerHTML = SP.list.map(s => `<button class="spc flow${s.full ? ' full' : ''}" data-id="${s.id}" aria-label="${s.full ? 'Fullscreen app' : 'Desktop ' + s.n}"><span>${s.full ? '' : s.n}</span></button>`).join('');
  box.querySelectorAll('.spc').forEach(b => { const s = SP.list.find(x => String(x.id) === b.dataset.id), on = !!(s && s.current); if (b.classList.contains('cur') !== on) { b.classList.toggle('cur', on); if (on && !first && S.motion !== 'off') b.animate([{ transform: 'scale(.8)' }, { transform: 'none' }], { duration: 520, easing: getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out' }); } });
}
function goSpace(id) {
  const s = SP.list.find(x => x.id === id); if (!s) return;
  if (s.current) return;
  if (SP.switch === 'ax') { spaceHelp('ax'); return; }
  if (SP.switch === 'none') { spaceHelp('shortcut'); return; }
  Y.sound('click'); SP = { ...SP, list: SP.list.map(x => ({ ...x, current: x.id === id })) }; build();   // marked at once; the helper confirms
  api?.spaceGo(id);
}
function spaceHelp(why) {
  if (why === 'ax') toast('To switch desktops from the dock, allow YourperDock in Accessibility.', 'Settings', () => api?.openSettings('widgets'));
  else if (why === 'shortcut') toast('Turn on a Mission Control shortcut (Switch to Desktop, or Move left and right a space) to switch from the dock.', 'Settings', () => api?.openSettings('widgets'));
  else toast('That desktop is gone.', 'OK', null);
}
async function setLogin(it, on) {
  const r = await api?.setLoginItem(it.path, on);
  if (!r || !r.ok) { toast('macOS did not let YourperDock change your login items. Allow it in Privacy and Security, Automation.', 'OK', null); return; }
  Y.sound(on ? 'drop' : 'poof');
  toast(r.on ? `${it.name} opens when you log in` : `${it.name} no longer opens when you log in`, 'Undo', () => api?.setLoginItem(it.path, !on));
}

/* ---------------------------------------------------------------- stacks: fanned or as a grid, springing out of the icon */
let openPop = null;        // { kind: 'fan'|'grid'|'cal'|'bat', it, items }
async function loadStack(it) { const d = await api?.stack(it.path); if (d) stackCache.set(it.path, d); return d; }
function paintStack(it) {
  const lift = $('.lift', it.el), d = stackCache.get(it.path);
  if (!d) { if (!lift.dataset.k) { lift.dataset.k = 'ph'; lift.innerHTML = `<div class="ph">${Y.ic(/download/i.test(it.path) ? 'down' : 'folder')}</div>`; } loadStack(it).then(x => x && paintStack(it)); return; }
  const top = d.items.slice(0, 3).reverse(), k = 'p' + top.map(x => x.path).join('|');
  if (lift.dataset.k === k) return; lift.dataset.k = k;
  if (!top.length) { lift.innerHTML = `<div class="pile"><div class="ph">${Y.ic(/download/i.test(it.path) ? 'down' : 'folder')}</div></div>`; return; }
  lift.innerHTML = `<div class="pile">${top.map(() => "<i></i>").join("")}</div>`;
  const is = lift.querySelectorAll('.pile i'); top.forEach((x, i) => fileIcon(x.path).then(u => { if (u && is[i]) is[i].style.backgroundImage = `url("${u}")`; }));
}
const fileIcons = new Map();
// 1.2.2: a file with no icon (macOS never asks for one any more) gets a calm paper tile with its extension
function fileTile(el, p) { if (!el) return; const m = String(p).match(/\.([a-z0-9]{1,5})$/i); el.dataset.ext = m ? m[1].toUpperCase() : (/\/[^./]+$/.test(String(p)) ? 'DIR' : 'FILE'); el.classList.add('ftile'); }
function fileIcon(p) { if (fileIcons.has(p)) return fileIcons.get(p); const j = api ? api.fileIcon(p) : Promise.resolve(null); fileIcons.set(p, j); if (fileIcons.size > 300) fileIcons.delete(fileIcons.keys().next().value); return j; }   // 1.5.3: bounded
function toggleStack(it) { if (openPop && openPop.it === it) closePop(); else openStack(it); }
// 1.5.3: one opening at a time. A trackpad scroll on a stack sends dozens of wheel events while the folder is read, and
// each one used to start its own opening: the fan rebuilt, sprang and clicked over and over.
let opening = null;
async function openStack(it) {
  if (!it || opening === it) return;
  closeCtx(); setTip(null); opening = it;
  let d; try { d = await loadStack(it); } finally { opening = null; }
  d = d || stackCache.get(it.path) || { items: [], name: it.name, path: it.path };
  if (hidden || drag) return;
  paintStack(it);
  const view = (S.stacks[it.i] || {}).view || 'fan';
  closePop(true);
  if (view === 'grid' || d.items.length === 0) openGrid(it, d); else openFan(it, d);
  recT = 1; kick(); setOver(true); Y.sound('open'); veil(true);
}
// 1.3: the page behind an open stack dims a little, from the dock up (one layer, opacity only)
function veil(on) { const v = $('#veil'); if (v) v.classList.toggle('on', !!on); }
let fanEls = [], fanStart = 0;
const FAN_N = 8;
function openFan(it, d) {
  const box = $('#fan'); box.className = 'pop on' + (EDGE() === 'right' ? ' r' : EDGE() === 'left' ? ' r' : ''); box.innerHTML = '';
  openPop = { kind: 'fan', it, d, t0: performance.now() }; fanStart = 0; renderFan();
}
function renderFan() {
  const box = $('#fan'), { it, d } = openPop; box.innerHTML = '';
  const list = d.items.slice(fanStart, fanStart + FAN_N); fanEls = [];
  list.forEach((x, i) => { const n = document.createElement('div'); n.className = 'fi'; n.innerHTML = `<i class="fic"></i><span>${Y.esc(x.name)}</span>`;
    n.onclick = () => { api?.openFile(x.path); closePop(); }; box.appendChild(n); fileTile(n.firstChild, x.path); fileIcon(x.path).then(u => { if (u) n.firstChild.style.backgroundImage = `url("${u}")`; });
    fanEls.push({ el: n, sp: { v: 0, vel: 0 }, i, w: 0 }); });
  if (d.items.length > FAN_N) { const m = document.createElement('div'); m.className = 'fi more'; m.innerHTML = `<button class="btn flow">${fanStart + FAN_N < d.items.length ? 'Scroll for more, or open in Finder' : 'Open in Finder'}</button>`; m.onclick = () => { api?.openFile(d.path); closePop(); }; box.appendChild(m); fanEls.push({ el: m, sp: { v: 0, vel: 0 }, i: list.length, more: true }); }
  for (const f of fanEls) f.w = f.el.offsetWidth;
  openPop.t0 = performance.now(); kick();
}
function fanScroll(d) { if (!openPop || openPop.kind !== 'fan') return; const now = performance.now(); if (now - (openPop.sc || 0) < 160) return; openPop.sc = now; const n = openPop.d.items.length;
  const next = Math.max(0, Math.min(Math.max(0, n - FAN_N), fanStart + (d > 0 ? 3 : -3))); if (next !== fanStart) { fanStart = next; renderFan(); Y.sound('hover'); } }
// 1.5.3: the fan's springs step on the frame's own time. They used to keep their own clock, which went stale while the
// fan rested, so the first frame after a scroll or a close jumped 100 ms at once.
function fanMoving(fdt) {
  if (!openPop || openPop.kind !== 'fan' || !G) return false;
  const it = openPop.it, size = SZ, e = EDGE(), now = performance.now(); let moving = false;
  for (const f of fanEls) {
    const active = now - openPop.t0 > f.i * 28, t = openPop.closing ? 0 : active ? 1 : 0;
    if (f.sp.v !== t || f.sp.vel) { if (M.step(f.sp, t, fdt, M.SPRINGS.pop)) moving = true; }
    const p = f.sp.v, k = f.i, out = 60 + k * 50, bend = k * k * 1.5 * (e === 'right' ? -1 : 1);
    let x, y;
    const cx = it.cx + (it.off || 0);
    if (e === 'bottom') { x = cx - 22 - (f.w - 44) + bend * p; y = it.base - out * p; if (f.more) x = cx - f.w / 2; }
    else if (e === 'left') { x = it.base + size + 10 + out * p; y = cx - 22 + bend * p * .6; }
    else { x = it.base - 10 - f.w - out * p; y = cx - 22 + bend * p * .6; }
    const rot = e === 'bottom' ? -k * 1.4 * p : 0;
    f.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${rot.toFixed(2)}deg) scale(${(.6 + .4 * p).toFixed(3)})`; f.el.style.opacity = Math.min(1, p * 1.4).toFixed(3);
  }
  if (!moving && openPop.closing) { finishClose(); return false; }
  return moving || now - openPop.t0 < fanEls.length * 28 + 20;
}
function openGrid(it, d) {
  const g = $('#grid'); openPop = { kind: 'grid', it, d };
  g.innerHTML = `<h3><span>${Y.esc(d.name || it.name)}</span><small>${d.items.length ? `${d.total || d.items.length} item${(d.total || d.items.length) === 1 ? '' : 's'}` : ''}</small></h3><div class="gl">${d.items.length ? d.items.map((x, i) => `<div class="gi flow" data-i="${i}" style="--i:${i}"><i class="fic"></i><span>${Y.esc(x.name)}</span></div>`).join('') : `<div class="empty">${d.error === 'perm' ? 'macOS has not let YourperDock look in this folder yet.' : 'Nothing here yet.'}</div>`}</div><div class="foot"><span></span><button class="btn flow">Open in Finder</button></div>`;
  g.querySelector('.foot .btn').onclick = () => { api?.openFile(d.path); closePop(); };
  g.querySelectorAll('.gi').forEach(n => { const x = d.items[+n.dataset.i]; n.onclick = () => { api?.openFile(x.path); closePop(); }; fileTile(n.firstChild, x.path); fileIcon(x.path).then(u => { if (u) n.firstChild.style.backgroundImage = `url("${u}")`; }); });
  g.className = 'pop on'; placeNear(g, it, 18);
  const ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim();
  // 1.3: the grid springs out of the stack's own icon, with depth (it starts small, low and close to the icon)
  const gr = g.getBoundingClientRect(), ax = it.cx + (it.off || 0);
  const origin = EDGE() === 'bottom' ? `${Math.max(0, Math.min(gr.width, ax - gr.left)).toFixed(0)}px 100%` : EDGE() === 'left' ? `0 ${Math.max(0, Math.min(gr.height, ax - gr.top)).toFixed(0)}px` : `100% ${Math.max(0, Math.min(gr.height, ax - gr.top)).toFixed(0)}px`; g.style.transformOrigin = origin;
  g.animate([{ opacity: 0, transform: 'translate3d(0,14px,0) scale(.72)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: ease || 'ease-out' });
  g.querySelectorAll('.gi').forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateY(10px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 60 + Math.min(i, 16) * 18, easing: ease || 'ease-out', fill: 'forwards' }));
}
function closePop(instant) {
  if (!openPop) return; const p = openPop;
  if (p.kind === 'fan' && !instant && S.motion !== 'off') { p.closing = true; for (const f of fanEls) f.sp.vel = 0; recT = 0; veil(false); kick(); return; }
  finishClose();
}
function finishClose() { const p = openPop; openPop = null; recT = 0; kick(); veil(false);
  for (const id of ['#fan', '#grid', '#cal', '#bat']) { const n = $(id); n.className = 'pop'; if (id !== '#fan') n.innerHTML = ''; } $('#fan').innerHTML = ''; fanEls = [];
  if (p) Y.sound('close'); }
function closeAll() { closeCtx(); closePop(true); }

/* ---------------------------------------------------------------- widgets */
function paintWidget(it) {
  const box = $('.lift', it.el), k = it.wk;
  if (k === 'clock') { if (!box.dataset.k) { box.dataset.k = 1; box.className = 'ic lift wclk'; box.innerHTML = '<div><b class="t"></b><small class="d"></small></div>'; it.el.onclick = () => openCal(it); } paintClock(); }
  else if (k === 'battery') { if (!box.dataset.k) { box.dataset.k = 1; box.className = 'ic lift wbat'; box.innerHTML = '<div class="cell"><i></i></div><small>--</small>'; it.el.onclick = () => openBat(it); } const b = W.battery; if (b) { const c = box.querySelector('.cell'); c.style.setProperty('--lv', Math.max(.05, b.level / 100)); c.classList.toggle('chg', /charg/i.test(b.state) && !/discharg/i.test(b.state)); c.classList.toggle('low', b.level <= 20); box.querySelector('small').textContent = b.level + '%'; } }
  else if (k === 'volume') { if (!box.dataset.k) { box.dataset.k = 1; box.className = 'ic lift wvol'; box.innerHTML = `<span class="spk">${Y.ic('speaker')}</span><div class="vbar"><i></i></div><small>--</small>`; box.querySelector('.spk').onclick = (e) => { e.stopPropagation(); setVolume((W.volume ?? 0) > 0 ? (lastVol = W.volume, 0) : lastVol || 50); }; } paintVol(); }
  else if (k === 'media') { if (!box.dataset.k) { box.dataset.k = 1; box.className = 'ic lift wmed'; box.innerHTML = `<div class="art">${Y.ic('music')}</div><div class="t"><b>Nothing playing</b><small>Music or Spotify</small></div><div class="c"><button class="cb flow" data-m="prev">${Y.ic('prev')}</button><button class="cb flow" data-m="play">${Y.ic('play')}</button><button class="cb flow" data-m="next">${Y.ic('next')}</button></div>`; box.querySelectorAll('[data-m]').forEach(b => b.onclick = (e) => { e.stopPropagation(); api?.media(b.dataset.m); }); }
    const m = W.media; it.el.querySelector('.wmed').classList.toggle('playing', !!m?.playing); box.querySelector('.t b').textContent = m ? m.name : 'Nothing playing'; box.querySelector('.t small').textContent = m ? `${m.artist}` : 'Music or Spotify';
    const pb = box.querySelector('[data-m="play"]'), pk = m?.playing ? 'pause' : 'play'; if (pb.dataset.k !== pk) { pb.dataset.k = pk; pb.innerHTML = Y.ic(pk); } }
}
let lastVol = 50, volT = 0;
function setVolume(v) { v = Math.max(0, Math.min(100, Math.round(v))); W.volume = v; paintVol(); clearTimeout(volT); volT = setTimeout(() => api?.volume(v), 70); }
function paintVol() { const b = document.querySelector('.wvol'); if (!b) return; const v = W.volume; b.querySelector('.vbar').style.setProperty('--v', v == null ? .5 : v / 100); b.querySelector('small').textContent = v == null ? '--' : v; const k = v === 0 ? 'mute' : 'speaker', s = b.querySelector('.spk'); if (s.dataset.k !== k) { s.dataset.k = k; s.innerHTML = Y.ic(k); } }
let clockT = 0;
function paintClock() { const n = new Date(), b = document.querySelector('.wclk'); if (!b) return; const t = n.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, ''); if (b.dataset.t !== t) { b.dataset.t = t; b.querySelector('.t').textContent = t; b.querySelector('.d').textContent = n.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }); } }
// one wake a minute, on the minute, and only while the dock is on screen
function clockStart() { clearTimeout(clockT); if (!(S.widgets || {}).clock || hidden || document.hidden) return; paintClock(); const n = new Date(); clockT = setTimeout(clockStart, 60000 - (n.getSeconds() * 1000 + n.getMilliseconds()) + 30); }
function clockStop() { clearTimeout(clockT); clockT = 0; }
document.addEventListener('visibilitychange', () => (document.hidden ? clockStop() : clockStart()));
function openCal(it) {
  if (openPop && openPop.it === it) return closePop(); closeAll(); const c = $('#cal'), n = new Date(), y = n.getFullYear(), m = n.getMonth();
  const first = new Date(y, m, 1), start = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), prev = new Date(y, m, 0).getDate();
  let cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<b>${d}</b>`).join('');
  for (let i = 0; i < 42; i++) { const d = i - start + 1; cells += d < 1 ? `<span class="o">${prev + d}</span>` : d > days ? `<span class="o">${d - days}</span>` : `<span class="${d === n.getDate() ? 't' : ''}">${d}</span>`; if (i >= 34 && d >= days) break; }
  c.innerHTML = `<h3>${n.toLocaleDateString([], { month: 'long' })}<small>${y}</small></h3><div class="g">${cells}</div><div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn flow">Open Calendar</button></div>`;
  c.querySelector('.btn').onclick = () => { api?.calendar(); closePop(); };
  openPop = { kind: 'cal', it }; c.className = 'pop on'; placeNear(c, it, 16); popIn(c); recT = 1; kick(); setOver(true); Y.sound('open');
}
function openBat(it) {
  if (openPop && openPop.it === it) return closePop(); closeAll(); const c = $('#bat'), b = W.battery;
  c.innerHTML = b ? `<div class="big">${b.level}%</div><p>${Y.esc(b.state === 'charged' ? 'Fully charged' : b.state.replace(/^./, x => x.toUpperCase()))}${b.remaining ? `, ${Y.esc(b.remaining)} ${/discharg/i.test(b.state) ? 'left' : 'to full'}` : ''}</p><p>On ${Y.esc(b.source)}</p>` : '<div class="big">--</div><p>No battery information on this Mac.</p>';
  openPop = { kind: 'bat', it }; c.className = 'pop on'; placeNear(c, it, 16); popIn(c); recT = 1; kick(); setOver(true); Y.sound('open');
}
function popIn(el) { const ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim(); el.style.transformOrigin = EDGE() === 'bottom' ? '50% 100%' : EDGE() === 'left' ? '0 50%' : '100% 50%'; el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 520, easing: ease || 'ease-out' }); }

/* ---------------------------------------------------------------- settings and data from the main process */
function applySettings(s) {
  const was = S; S = s || {}; Y.setSounds(S.sounds !== false);
  
  document.body.className = 'e-' + EDGE() + (S.motion === 'off' ? ' still' : '') + (S.shelfStyle === 'classic' ? ' classic' : ' floating');
  if (was.shelfStyle !== S.shelfStyle) G = null;
  if (was.edge !== S.edge || was.size !== S.size) { G = null; $('#shelf').style.transform = ''; }
  build(true); applyAuto(); clockStart();
}
async function refreshTrash() { const n = await api?.trashCount(); trashN = n > 0 ? n : 0; const t = ITEMS.find(i => i.kind === 'trash'); if (t) fillSlot(t); }
(async () => {
  applySettings(await api?.getSettings() || {});
  api?.on('settings:update', s => applySettings(s));
  api?.on('apps:update', d => { RUN = d.running || []; RECENT = d.recent || []; build(); });
  api?.on('widgets:data', d => { Object.assign(W, d); for (const it of ITEMS) if (it.kind === 'w') paintWidget(it); });
  api?.on('dock:fullscreen', on => { fsNow = !!on; if (fsNow) { if (!overNow) hide(); } else if (!S.autohide) reveal(); });
  api?.on('dock:keyfocus', () => { if (hidden) reveal(); const i = ITEMS.findIndex(x => x.kind === 'app'); setKFocus(i); });
  api?.on('trash:changed', refreshTrash);
  api?.on('spaces:update', d => { SP = d && d.ok ? d : { ok: false, list: [] }; build(); });
  api?.on('spaces:result', r => { if (r && !r.ok) { spaceHelp(r.why); api?.spacesNow?.().then(d => { SP = d && d.ok ? d : { ok: false, list: [] }; build(); }); } });
  api?.on('stack:changed', p => { stackCache.delete(p); for (const it of ITEMS) if (it.kind === 'stack' && it.path === p) paintStack(it); if (openPop && openPop.it?.path === p && openPop.kind === 'grid') closePop(); });
  api?.on('dock:filedrag', on => { if (!on) dropEnd(); });
  api?.on('dock:edge', () => { if (hidden) reveal(); });   // 1.3: the helper saw the pointer touch this dock's edge
  api?.spacesNow?.().then(d => { if (d && d.ok) { SP = d; build(); } });
  refreshTrash(); api?.widgetsNow?.();
  api?.shown(true);
})();
window.__ypd = { get items() { return ITEMS; }, get G() { return G; }, measure, kick, work: (on) => { workOn = on; if (on) window.__ypdWork = []; return window.__ypdWork; }, hide, reveal, get hidden() { return hidden; }, openStack: (i) => openStack(ITEMS.filter(x => x.kind === 'stack')[i || 0]), closePop, toast, get raf() { return raf; }, setKFocus, get SP() { return SP; }, get dropIt() { return dropIt; }, useClock: (c) => { CLK = c; }, get leaveAt() { return leaveAt; }, get hiddenAt() { return hiddenAt; }, get leaving() { return !!leaveT; }, get hideSp() { return hideSp; }, get tipX() { return tipX; }, get state() { return { ctxOpen, pop: openPop && openPop.kind, drag: !!drag, hidden, raf: !!raf }; } };
})();
