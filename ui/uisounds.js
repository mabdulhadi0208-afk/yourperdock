/* Interface sounds (the owner, 2026-11-28: "also add hover and click sounds to every site and app").
   The same file in Drop, Surge, Grab and YourperDock, so every app sounds the same (YourperDock adds drop, poof, open and close). Synthesised with Web Audio, no audio files:
   a very soft short tick when the pointer comes onto a control with the flow hover, and a soft warm tock when a
   button, chip, tab, menu item or toggle is pressed. One AudioContext, made on the first real pointer or key gesture,
   never at load. Hover ticks are throttled to one per 45 ms across the whole page, never play while the page scrolls,
   on text fields or on programmatic focus. Nodes are made per sound and let go when it ends: no timers, no loops, and
   nothing runs while it is quiet.
   UISounds.init({ hover, press, enabled, volume }): hover and press are CSS selectors; enabled() and volume() are read
   on every sound, so a setting change applies at once. */
(function (root) {
  'use strict';
  const st = { ctx: null, armed: false, last: -1e9, scrollAt: -1e9, played: [], noise: null, opts: null };
  const now = () => (root.performance ? performance.now() : Date.now());
  const isField = (el) => !!(el && el.closest && el.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]'));
  const on = () => { const o = st.opts; try { return !!(o && (!o.enabled || o.enabled())); } catch { return false; } };
  const vol = () => { const o = st.opts; let v = 1; try { if (o && o.volume) v = Number(o.volume()); } catch {} return isFinite(v) ? Math.max(0, Math.min(1, v)) : 1; };
  function ctx() {
    if (st.ctx) { if (st.ctx.state === 'suspended' && st.ctx.resume) st.ctx.resume().catch(() => {}); return st.ctx; }
    if (!st.armed) return null; // never before a real gesture
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return null;
    try { st.ctx = new AC(); } catch { return null; }
    return st.ctx;
  }
  // Surge 3.1.3: a running AudioContext keeps an audio thread awake for as long as the page lives (the popover lives for
  // ever), so it is suspended 2 s after the last sound and woken by the next one
  let hushT = 0;
  function hush(c) { clearTimeout(hushT); hushT = setTimeout(() => { try { if (c.state === 'running' && c.suspend) c.suspend().catch(() => {}); } catch {} }, 2000); }
  function noiseBuf(c) {
    if (st.noise) return st.noise;
    const n = Math.round(c.sampleRate * 0.012), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    return (st.noise = b);
  }
  // one voice: an oscillator through its own gain envelope; it stops itself, so nothing is left running
  function voice(c, type, f0, f1, peak, decay, at) {
    const o = c.createOscillator(), g = c.createGain(), t = at || c.currentTime;
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.002 + decay);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + decay + 0.02);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch {} };
  }
  function play(kind, size) {
    if (!on()) return false;
    const v = vol(); if (v <= 0) return false;
    const c = ctx(); if (!c) return false;
    st.played.push(kind); if (st.played.length > 50) st.played.shift();
    try {
      if (kind === 'hover') {
        // small controls tick a little higher
        const f = 2400 - Math.max(0, Math.min(1, ((size || 120) - 24) / 300)) * 600;
        voice(c, 'sine', f, f * 0.97, 0.03 * v, 0.035);
      } else if (kind === 'click') {
        voice(c, 'triangle', 640, 512, 0.06 * v, 0.07);
        const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
        s.buffer = noiseBuf(c); fl.type = 'bandpass'; fl.frequency.value = 3200; fl.Q.value = 0.8;
        g.gain.setValueAtTime(0.025 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
        s.connect(fl); fl.connect(g); g.connect(c.destination); s.start(t); s.stop(t + 0.012);
        s.onended = () => { try { s.disconnect(); fl.disconnect(); g.disconnect(); } catch {} };
      } else if (kind === 'drop') {
        // YourperDock: something lands in the dock, a soft low tock with a little lift
        voice(c, 'sine', 330, 440, 0.07 * v, 0.09); voice(c, 'triangle', 660, 660, 0.025 * v, 0.05, c.currentTime + 0.03);
      } else if (kind === 'poof') {
        // YourperDock: dragged off the dock, a short soft breath of noise falling away
        const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
        s.buffer = noiseBuf(c); s.loop = false; s.playbackRate.value = 0.35; fl.type = 'lowpass'; fl.frequency.setValueAtTime(2400, t); fl.frequency.exponentialRampToValueAtTime(300, t + 0.03);
        g.gain.setValueAtTime(0.05 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.034);
        s.connect(fl); fl.connect(g); g.connect(c.destination); s.start(t); s.stop(t + 0.036);
        s.onended = () => { try { s.disconnect(); fl.disconnect(); g.disconnect(); } catch {} };
      } else if (kind === 'open' || kind === 'close') {
        const a = kind === 'open' ? [520, 780] : [780, 520];
        voice(c, 'sine', a[0], a[1], 0.035 * v, 0.09);
      } else if (kind === 'on' || kind === 'off') {
        const a = kind === 'on' ? [880, 1320] : [1320, 880], t = c.currentTime;
        voice(c, 'triangle', a[0], a[0], 0.04 * v, 0.06, t); voice(c, 'triangle', a[1], a[1], 0.04 * v, 0.08, t + 0.06);
      }
    } catch { return false; }
    hush(c);
    return true;
  }
  function hover(el) {
    const t = now();
    if (t - st.last < 45 || t - st.scrollAt < 160) return false;
    if (!st.armed || !on()) return false; // browsers block audio before the first gesture; no tick, no error
    st.last = t;
    let size = 120; try { const r = el.getBoundingClientRect(); size = Math.max(r.width, r.height); } catch {}
    return play('hover', size);
  }
  function init(opts) {
    st.opts = opts || {};
    if (st.inited || !root.document) return api; st.inited = true;
    const d = root.document, H = () => st.opts.hover || 'button', P = () => st.opts.press || st.opts.hover || 'button';
    const arm = (e) => { if (e.isTrusted !== false) st.armed = true; };
    d.addEventListener('pointerdown', (e) => {
      arm(e); if (e.button !== 0) return;
      const el = e.target && e.target.closest && e.target.closest(P());
      if (!el || isField(el) || el.disabled) return;
      play('click');
    }, { capture: true, passive: true });
    d.addEventListener('keydown', (e) => {
      arm(e); if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      const el = d.activeElement; if (!el || isField(el) || !el.matches || !el.matches(P()) || el.disabled) return;
      play('click');
    }, { capture: true, passive: true });
    d.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const el = e.target && e.target.closest && e.target.closest(H());
      if (!el || isField(el) || el.disabled || (e.relatedTarget && el.contains(e.relatedTarget))) return;
      hover(el);
    }, { passive: true });
    const sc = () => { st.scrollAt = now(); };
    d.addEventListener('scroll', sc, { capture: true, passive: true });
    d.addEventListener('wheel', sc, { capture: true, passive: true });
    return api;
  }
  // a switch turning on rings a short rising pair, turning off a falling one
  const toggle = (onNow) => play(onNow ? 'on' : 'off');
  const api = { init, play, hover, toggle, _st: st };
  root.UISounds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
