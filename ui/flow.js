/* YourperDock: the flow hover's starting point, the line icons, and the interface sounds, shared by every page.
   No timers and no loops: everything here runs on a pointer event or once when called. */
(() => {
  const ICONS = {
    lid: '<path d="M3 18.5h18l-1.2 2.2H4.2z"/><path d="M5.5 18.5 9 5.2h10.5l-3.4 13.3"/>',
    dock: '<rect x="2" y="14.5" width="20" height="6.5" rx="3.2"/><path d="M6 17.8h.01M10 17.8h.01M14 17.8h.01M18 17.8h.01M7 3.5h10M5 8h14"/>',
    apps: '<rect x="3" y="3" width="7.5" height="7.5" rx="2.2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2.2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2.2"/><circle cx="17.25" cy="17.25" r="3.75"/>',
    stack: '<path d="M4 8.5 12 4l8 4.5-8 4.5z"/><path d="m4 12.5 8 4.5 8-4.5M4 16.5 12 21l8-4.5"/>',
    move: '<path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
    edge: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 17h10M3.5 7v10"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.6 7.6 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.4 1 2-3.4z"/>',
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.3l2 2.2h8.7A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
    down: '<path d="M12 4v11M7 10.5 12 15.5l5-5M5 20h14"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    battery: '<rect x="2.5" y="7" width="17" height="10" rx="2.5"/><path d="M21.5 10.5v3"/>',
    speaker: '<path d="M11 5 6 9H2.5v6H6l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/>',
    mute: '<path d="M11 5 6 9H2.5v6H6l5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>', pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
    next: '<path d="M5 5l10 7-10 7zM17 5h2.5v14H17z" fill="currentColor"/>', prev: '<path d="M19 5 9 12l10 7zM4.5 5H7v14H4.5z" fill="currentColor"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>',
    paint: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/>',
    spark: '<path d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8h.01"/>', refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.3h.01"/>', chev: '<path d="m9 6 6 6-6 6"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', box: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>', film: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>', calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  };
  const ic = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ICONS.spark}</svg>`;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const FLOW = '.flow';
  const flowAt = e => { const el = e.target.closest?.(FLOW); if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
    const r = el.getBoundingClientRect(); if (!r.width) return; const x = e.clientX - r.left, y = e.clientY - r.top;
    el.style.setProperty('--fx', Math.round(x) + 'px'); el.style.setProperty('--fy', Math.round(y) + 'px');
    el.style.setProperty('--fd', Math.ceil(2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 2) + 'px'); };
  document.addEventListener('pointerover', flowAt, { passive: true });
  document.addEventListener('pointerout', flowAt, { passive: true });
  // interface sounds follow Settings, Interface sounds (the dock and every page read it from the settings they get)
  let soundsOn = true;
  if (window.UISounds) window.UISounds.init({ hover: FLOW + ',.slot', press: FLOW + ',button,.slot,.tg', enabled: () => soundsOn });
  const sound = k => { try { return window.UISounds && soundsOn && window.UISounds.play(k); } catch { return false; } };
  window.YPD = { ICONS, ic, esc, sound, setSounds: v => { soundsOn = !!v; } };
})();
