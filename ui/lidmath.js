/* YourperDock 1.2: the lid fold's maths. Pure, shared by the overlay (window.LidMath), the main process and the tests.
   The hinge angle (degrees, from the native helper) becomes the fold's progress p: 0 with the lid at OPEN degrees or more,
   1 at CLOSED degrees (shut), eased so the fold starts gently, moves with the lid through the middle, and lands softly.
   The overlay window exists only while the angle is under SHOW (a little under OPEN, so a lid resting near the edge never
   makes it flicker in and out). */
(function (root) {
  'use strict';
  const OPEN = 100, CLOSED = 15, SHOW = 98;
  const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
  // smoothstep: slow at both ends, so the first and last few degrees feel like a hinge settling
  const ease = x => x * x * (3 - 2 * x);
  function progress(angle) {
    if (typeof angle !== 'number' || !Number.isFinite(angle)) return 0;
    return ease(clamp01((OPEN - angle) / (OPEN - CLOSED)));
  }
  // the panels start a beat after the dim, and meet exactly at p = 1
  const panels = p => ease(clamp01((p - 0.06) / 0.94));
  // the words fade in on the ink only in the last stretch
  const words = p => clamp01((p - 0.86) / 0.14);
  const wantsOverlay = angle => typeof angle === 'number' && Number.isFinite(angle) && angle < SHOW;
  // the fake sweep the Preview button plays: down from 118 to 8 degrees, a beat closed, then back up (ms -> degrees)
  const PREVIEW_MS = 4200;
  function previewAngle(ms) {
    const t = Math.max(0, ms);
    if (t < 1700) return 118 - 110 * ease(t / 1700);
    if (t < 2500) return 8;
    if (t < PREVIEW_MS) return 8 + 110 * ease((t - 2500) / (PREVIEW_MS - 2500));
    return 118;
  }
  const api = { OPEN, CLOSED, SHOW, progress, panels, words, wantsOverlay, previewAngle, PREVIEW_MS, ease };
  root.LidMath = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
