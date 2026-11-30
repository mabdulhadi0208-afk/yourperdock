/* YourperDock magnification and springs. Pure maths, shared by the dock (window.Mag) and the unit tests (require).
   Frame-rate independent: every spring integrates the real elapsed time from requestAnimationFrame timestamps, in fixed
   sub-steps of at most 1/480 s, so the motion is the same at 60, 120, 144 or 240 Hz, only smoother. Nothing here assumes
   a frame length. The no-relayout technique (from Surge 3.1): the layout boxes never change; each icon only gets
   translate + scale, and the neighbours slide apart by exactly the width the swollen icons gained. */
(function (root) {
  'use strict';
  // Lumen's jelly presets, toned down for the dock: a whisper of overshoot, lively, settles fast
  const SPRINGS = {
    mag: { k: 680, c: 50 },      // 1.3, zeta ~0.96: tuned for 120 Hz, follows the pointer closely with no wobble at all
    jelly: { k: 300, c: 22 },    // zeta 0.64: Lumen's jelly, for lifts and reveals
    calm: { k: 240, c: 25.5 },   // zeta 0.82
    pop: { k: 420, c: 24 },      // zeta 0.59: launch bounce, stack fan
    reveal: { k: 260, c: 24 },   // zeta 0.74: kept for the films
    leave: { k: 420, c: 40 },    // 1.3, zeta ~0.98: auto-hide slides away, quick and calm, no bounce
    rise: { k: 720, c: 46 },     // 1.3, zeta ~0.86: back at once from the edge, a whisper of overshoot
    glide: { k: 560, c: 46 },    // 1.3, zeta ~0.97: the label gliding from icon to icon
  };
  const H = 1 / 480;
  // advance one spring {v, vel} toward target t over dt seconds; returns true while it still moves
  function step(sp, t, dt, cfg) {
    dt = Math.min(0.1, Math.max(0, dt));
    const n = Math.max(1, Math.ceil(dt / H)), h = dt / n;
    for (let i = 0; i < n; i++) { const a = -cfg.k * (sp.v - t) - cfg.c * sp.vel; sp.vel += a * h; sp.v += sp.vel * h; }
    const eps = 0.0006 * Math.max(1, Math.abs(t));
    if (Math.abs(sp.v - t) < eps && Math.abs(sp.vel) < eps * 12) { sp.v = t; sp.vel = 0; return false; }
    return true;
  }
  // the target scale for an icon whose centre sits `d` CSS px from the pointer (cosine falloff over `reach`, like macOS)
  function targetScale(d, peak, reach) {
    if (d == null || !(peak > 1)) return 1;
    const x = Math.abs(d) / reach; if (x >= 1) return 1;
    return 1 + (peak - 1) * (0.5 + 0.5 * Math.cos(Math.PI * x));
  }
  // Given each item's base centre (cx), base length along the axis (w), whether it magnifies (mag) and its current
  // scale (s), returns the axis offset of every item and the total extra length E. The row stays centred: it grows to
  // both sides by E/2, exactly as the icons swell.
  function layout(items) {
    let E = 0; for (const it of items) E += it.w * ((it.mag ? it.s : 1) - 1);
    let run = -E / 2; const off = new Array(items.length);
    for (let i = 0; i < items.length; i++) { const it = items[i], e = it.w * ((it.mag ? it.s : 1) - 1); off[i] = run + e / 2; run += e; }
    return { off, E };
  }
  // One frame of magnification for every item. ptr is the pointer along the axis (or null when away). Mutates the
  // springs; returns { moving, off, E }.
  function frame(items, ptr, dt, opt) {
    const peak = opt.peak, reach = opt.reach, cfg = opt.cfg || SPRINGS.mag;
    let moving = false;
    for (const it of items) {
      if (!it.sp) it.sp = { v: 1, vel: 0 };
      const t = it.mag ? targetScale(ptr == null ? null : ptr - it.cx, peak, reach) : 1;
      if (it.sp.v !== t || it.sp.vel !== 0) { if (step(it.sp, t, dt, cfg)) moving = true; }
      it.s = it.sp.v;
    }
    const L = layout(items);
    return { moving, off: L.off, E: L.E };
  }
  // Simulate a spring from v0 to t with a fixed frame length; returns { end, settleMs, path } (for the tests)
  function simulate(cfg, v0, t, fps, ms) {
    const sp = { v: v0, vel: 0 }, dt = 1 / fps, out = []; let tt = 0, settle = null;
    while (tt < ms / 1000) { const m = step(sp, t, dt, cfg); tt += dt; out.push([tt, sp.v]); if (!m && settle == null) settle = tt * 1000; }
    return { end: sp.v, settleMs: settle, path: out };
  }
  const api = { SPRINGS, step, targetScale, layout, frame, simulate, H };
  root.Mag = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
