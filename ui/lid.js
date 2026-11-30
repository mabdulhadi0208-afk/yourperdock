/* YourperDock 1.2: the lid fold, driven by the real hinge angle (native helper, protocol 4) or, for Preview, by a fake
   sweep. The angle maps to a target progress (ui/lidmath.js) and one spring follows it in real elapsed time
   (ui/magnify.js), so the fold is just as smooth at 60 or 120 Hz and never steps when the sensor reads arrive. One rAF loop,
   only while the spring moves; once it settles the loop stops. When the fold is fully open again the page tells the main
   process, which closes this window. Reduced motion: a plain fade to ink. */
(() => {
'use strict';
const api = window.ypd, M = window.Mag, L = window.LidMath, $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search), PREVIEW = q.get('preview') === '1';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || q.get('motion') === 'off';
if (reduce) $('#fold').classList.add('calm');
const SPRING = { k: 360, c: 36 };          // zeta ~0.95: follows the hinge closely, no wobble
const CLOSE = { k: 520, c: 46 };           // the real close: finish quickly and cleanly
const el = { dim: $('#dim'), ml: $('#ml'), mr: $('#mr'), top: $('#top'), bot: $('#bot'), hinge: $('#hinge'), gn: $('#gn') };
const sp = { v: 0, vel: 0 }; let target = 0, cfg = SPRING, raf = 0, last = 0, closing = false, pv0 = 0, told = false;
const times = []; let frames = 0;
function render(p) {
  if (reduce) { el.dim.style.opacity = p.toFixed(4); el.gn.style.opacity = L.words(p).toFixed(3); return; }
  const k = L.panels(p), w = L.words(p);
  el.dim.style.opacity = (0.34 * p).toFixed(4);
  const m = `scaleX(${p.toFixed(4)})`; el.ml.style.transform = m; el.mr.style.transform = m;
  el.top.style.transform = `translate3d(0,${(-101 * (1 - k)).toFixed(3)}%,0)`;
  el.bot.style.transform = `translate3d(0,${(101 * (1 - k)).toFixed(3)}%,0)`;
  const h = Math.max(0, (k - 0.9) / 0.1);
  el.hinge.style.opacity = (h * (1 - w * 0.6)).toFixed(3); el.hinge.style.transform = `scaleX(${h.toFixed(4)})`;
  el.gn.style.opacity = w.toFixed(3); el.gn.style.transform = `translate3d(0,${(10 * (1 - w)).toFixed(2)}px,0)`;
}
function frame(ts) {
  raf = 0; const t0 = performance.now(); const dt = last ? (ts - last) / 1000 : 1 / 120; last = ts;
  if (PREVIEW) { const ms = ts - pv0; target = L.progress(L.previewAngle(ms)); if (ms >= L.PREVIEW_MS) target = 0; }
  const moving = M.step(sp, target, dt, cfg);
  render(sp.v);
  times.push(performance.now() - t0); if (times.length > 900) times.shift(); frames++;
  const previewRunning = PREVIEW && ts - pv0 < L.PREVIEW_MS;
  if (moving || previewRunning) raf = requestAnimationFrame(frame);
  else { last = 0; if (sp.v === 0 && target === 0 && !told) { told = true; api?.lidIdle?.(); } }
}
const kick = () => { told = false; if (!raf) raf = requestAnimationFrame(frame); };
function angle(a) { if (closing || PREVIEW) return; const t = L.progress(a); if (t !== target) { target = t; cfg = SPRING; kick(); } }
function close() { closing = true; target = 1; cfg = CLOSE; kick(); }
function reopen() { closing = false; }
api?.on('lid:angle', (m) => { if (m && m.reopen) reopen(); if (m && typeof m.angle === 'number') angle(m.angle); });
api?.on('lid:close', close);
if (PREVIEW) { requestAnimationFrame(ts => { pv0 = ts; kick(); }); }
else { const a = parseFloat(q.get('a')); if (Number.isFinite(a)) angle(a); }
render(0);
const p95 = () => { const s = [...times].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : 0; };
window.__lid = { get p() { return sp.v; }, get target() { return target; }, get running() { return !!raf; }, get frames() { return frames; },
  stats: () => ({ frames, p95: p95(), max: times.length ? Math.max(...times) : 0 }), render: (p) => { sp.v = p; sp.vel = 0; target = p; render(p); }, angle, close };
})();
