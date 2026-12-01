/* YourperDock's intro: a short film, then a four-step tutorial you can try right there.
   1. The letterbox opens on ink, a hairline draws, and "YourperDock" rises letter by letter.
   2. The title lifts away and a dock assembles itself on the hairline, icon by icon, each one dropping in on a spring.
   3. An unseen pointer sweeps across it: the icons swell and part, with the name rising over each one.
   3b. (1.1) A file falls from above into the stack at the end of the dock, which swells and dips to take it in, while the
      desktops strip beside it slides its mark to the next desktop.
   3c. (1.3) The dock slides away 0.2 s after the pointer leaves, then rises from the edge; a ripple marks each haptic tap.
   3d. (1.4) The glass fold: the whole scene tilts away about its bottom edge in perspective, frosts and darkens from the
      top like the lid closing over a desktop that stays put, then rises back clear.
   3e. (1.5) Live interface updates: an emerald line sweeps along the dock and every icon it passes turns over to its
      fresh face, in place, with no restart, the way new screens now arrive between releases.
   3f. (1.5.1) Your apps, your order: the dock lifts two icons and they trade places on an arc, the way a row moves in
      Settings, Apps in the dock, then an emerald check pops on the one that landed (kept in the dock), and the hinge
      line under the dock pulses once: the lid sensor answering.
   3g. (1.5.2) Signed, and it remembers: three permission chips (Screen Recording, Input Monitoring, Accessibility) rise
      over the dock and tick on one by one, an emerald seal stamps onto the dock, then the dock updates (every icon
      turns over, as on a real update) and the chips stay lit through it: with the Apple Developer ID signature,
      macOS keeps what you granted.
   3h. (1.5.3) Lighter and steadier: a row of frame bars rises under the dock, tall and faint (the work every frame
      used to do), then each one drops to a short emerald bar as the dock swells across them, and a caption says so.
      Then the unseen pointer runs off the end of the film and the dock settles on its own, the way it now does when
      your pointer leaves for another display.
   4. Three cards: what makes it the perfect dock, and the refresh rate it runs at on this Mac.
   5. The tutorial: hover the dock to magnify it (it is live), drag to arrange, hold or right-click for more, and where
      Settings live. Skip or Escape end it at any point. Transform and opacity only; every loop stops when it settles. */
(() => {
'use strict';
const api = window.ypd, M = window.Mag, Y = window.YPD, $ = s => document.querySelector(s);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sp = (() => { const r = M.simulate(M.SPRINGS.pop, 0, 1, 120, 2000), end = (r.settleMs || 900) / 1000, pts = []; for (let i = 0; i <= 40; i++) { const t = end * i / 40, p = r.path.find(q => q[0] >= t) || r.path[r.path.length - 1]; pts.push(i === 40 ? 1 : p[1]); } return `linear(${pts.map(x => +x.toFixed(4)).join(', ')})`; })();
const timers = []; const at = (ms, fn) => timers.push(setTimeout(fn, reduce ? Math.min(ms, 50) : ms));
const anim = (el, kf, o) => el.animate(kf, { fill: 'forwards', easing: sp, duration: 700, ...o });
let ended = false;
// 1.2: the film ends the way YourperDock now says good night: the letterbox folds shut on an emerald hinge, then fades
function end() { if (ended) return; ended = true; timers.forEach(clearTimeout); const f = $('#film'); const D = reduce ? 0 : 1;
  bars.forEach(b => b.animate([{ transform: getComputedStyle(b).transform === 'none' ? 'scaleY(.13)' : getComputedStyle(b).transform }, { transform: 'scaleY(1)' }], { duration: 460 * D, easing: 'cubic-bezier(.6,0,.25,1)', fill: 'forwards' }));
  $('#fold').animate([{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1)' }], { duration: 420 * D, delay: 260 * D, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  const a = f.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.985)' }], { duration: 320, delay: 640 * D, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }); a.onfinish = () => api?.introDone(); setTimeout(() => api?.introDone(), 1400); }
$('#skip').onclick = end; addEventListener('keydown', e => { if (e.key === 'Escape') end(); else if (e.key === 'Enter' && !$('#next').classList.contains('hidden')) $('#next').click(); });

/* the title, letter by letter */
const word = 'YourperDock'; $('#title').innerHTML = [...word].map((c, i) => i >= 7 ? `<span><em>${c}</em></span>` : `<span>${c}</span>`).join('');
/* the demo dock: seven calm tiles */
const TILES = [['#e4ded2', '#15130f', 'F'], ['#15130f', '#f6f3ed', 'S'], ['#1f6b52', '#f6f3ed', 'M'], ['#c9bfae', '#15130f', 'N'], ['#a8323f', '#fcfbf8', 'C'], ['#5fae8f', '#0d0c0a', 'P'], ['#2b2925', '#e4ded2', 'T']];
const NAMES = ['Finder', 'Safari', 'Messages', 'Notes', 'Calendar', 'Photos', 'Terminal'];
const dk = $('#dk'); const items = TILES.map(([bg, fg, l], i) => { const d = document.createElement('div'); d.className = 'di' + (i === 1 ? ' front' : ''); d.innerHTML = `<i style="background:${bg};color:${fg}">${l}</i><span class="dot"></span>`; d.style.opacity = '0'; dk.appendChild(d); return { el: d, sp: { v: 1, vel: 0 }, s: 1, mag: true, name: NAMES[i] }; });
// 1.1: a stack (a small pile) and the desktops strip, at the end of the demo dock. The strip rides along but never swells.
{ const st = document.createElement('div'); st.className = 'di stk'; st.innerHTML = '<i><span class="pl"></span><span class="pl"></span><span class="pl"></span></i><span class="dot"></span>'; st.style.opacity = '0'; dk.appendChild(st); items.push({ el: st, sp: { v: 1, vel: 0 }, s: 1, mag: true, name: 'Downloads' });
  const sp2 = document.createElement('div'); sp2.className = 'di dsp'; sp2.innerHTML = '<b class="on">1</b><b>2</b><b>3</b>'; sp2.style.opacity = '0'; dk.appendChild(sp2); items.push({ el: sp2, sp: { v: 1, vel: 0 }, s: 1, mag: false, name: 'Desktops' }); }
let shelfW = 0, ptr = null, raf = 0, last = 0, geo = false, auto = null, live = false;
function measure() { const r = dk.getBoundingClientRect(); for (const it of items) { it.cx = r.left + it.el.offsetLeft + it.el.offsetWidth / 2; it.w = it.el.offsetWidth; it.top = r.top + it.el.offsetTop; } geo = true; }
function frame(ts) {
  raf = 0; const dt = last ? (ts - last) / 1000 : 1 / 120; last = ts; if (!geo) measure();
  if (auto) { const t = (ts - auto.t0) / auto.dur; if (t >= 1) { auto = null; ptr = null; } else { const a = items[0].cx - 70, b = items[items.length - 1].cx + 70; ptr = a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * t)); } }
  const r = M.frame(items, ptr, dt, { peak: 1.75, reach: 58 * 3.1 });
  items.forEach((it, i) => { it.el.style.setProperty('--x', r.off[i].toFixed(2)); it.el.style.setProperty('--s', it.s.toFixed(4)); });
  if (!shelfW) shelfW = dk.offsetWidth; $('#shelf').style.transform = `scaleX(${(1 + r.E / shelfW).toFixed(4)})`;
  // the name over the icon nearest the pointer
  const tip = $('#tipf'); if (ptr != null) { let best = items[0]; for (const it of items) if (Math.abs(it.cx - ptr) < Math.abs(best.cx - ptr)) best = it; const i = items.indexOf(best);
    if (tip.textContent !== best.name) tip.textContent = best.name; const x = best.cx + r.off[i] - tip.offsetWidth / 2, y = best.top + 58 - 58 * best.s - 40; tip.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; tip.style.opacity = '1'; }
  else tip.style.opacity = '0';
  if (r.moving || auto) raf = requestAnimationFrame(frame); else last = 0;
}
const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
addEventListener('mousemove', e => { if (!live || auto) return; const r = dk.getBoundingClientRect(); const inside = e.clientY > r.top - 90 && e.clientY < r.bottom + 20 && e.clientX > r.left - 40 && e.clientX < r.right + 40; const n = inside ? e.clientX : null; if (n !== ptr) { ptr = n; kick(); } });

/* the cards */
const CARDS = [['spark', 'Swells on springs', 'Icons lift and grow under your pointer at 120 Hz and more, their neighbours part smoothly, and the name glides along with you.'],
  ['down', 'Out of your way', 'It slides away 0.2 seconds after you leave and is back the instant you touch the edge. Choose the wait in Settings.'],
  ['lid', 'The glass fold', 'Close your MacBook and your desktop stays put while the glass tilts away over it, frosting and darkening. Nothing is saved.']];
$('#cards').innerHTML = CARDS.map(([i, h, p]) => `<div class="card">${Y.ic(i)}<h4>${h}</h4><p>${p}</p></div>`).join('');

/* the tutorial */
const STEPS = [['Hover', 'Move over the dock', 'It is live: the icons lift and swell under your pointer, and the name glides over the one you are on. The real dock hides when you leave it and comes back at the screen edge.'],
  ['Arrange', 'Drag to arrange', 'Drag an icon or a stack along the dock and a gap opens where it lands. Drag it away to remove it, with Undo. Drop files on a stack to move them in.'],
  ['More', 'Hold, or right-click', 'Hold an icon for quick actions: Show in Finder, Keep in Dock, Quit. Scroll on a running app to cycle its windows.'],
  ['Settings', 'Make it yours', 'Size, magnification, position, the hide delay, haptics, themes and shortcuts live in Settings, from the dock icon in your menu bar. Turn on Desktops there to see your Spaces on the dock.']];
let step = -1;
function showStep(i) {
  step = i; const t = $('#tut'); t.classList.remove('hidden');
  $('#tn').textContent = `${i + 1} of ${STEPS.length}`; $('#th').textContent = STEPS[i][1]; $('#tp').textContent = STEPS[i][2];
  anim(t, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 640 });
  document.querySelectorAll('#dots i').forEach((d, k) => d.classList.toggle('on', k === i));
  $('#next').textContent = i === STEPS.length - 1 ? 'Start using YourperDock' : 'Next';
  if (i === 0) { live = true; measure(); }
  if (i === 2) { const it = items[2]; it.el.animate([{ transform: 'translate3d(calc(var(--x,0) * 1px),0,0)' }, { transform: 'translate3d(calc(var(--x,0) * 1px),-14px,0)' }, { transform: 'translate3d(calc(var(--x,0) * 1px),0,0)' }], { duration: 640, easing: sp }); }
}
$('#next').onclick = () => { Y.sound('click'); if (step >= STEPS.length - 1) end(); else showStep(step + 1); };

/* the film */
const bars = [$('#bt'), $('#bb')];
(async () => {
  const d = await api?.introData?.() || { fps: 60 };
  $('#hzt').textContent = `Runs at ${d.fps || 60} Hz on this display, up to 240 Hz`;
  bars.forEach(b => anim(b, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.13)' }], { duration: 1100, easing: 'cubic-bezier(.7,0,.2,1)' }));
  at(500, () => anim($('#hair'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 1100, easing: 'cubic-bezier(.6,0,.2,1)' }));
  at(700, () => anim($('#eyebrow'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 800 }));
  at(900, () => document.querySelectorAll('#title span').forEach((s, i) => anim(s, [{ opacity: 0, transform: 'translateY(40px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 900, delay: i * 55 })));
  at(1900, () => anim($('#sub'), [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 800 }));
  // the title lifts away and the dock assembles itself on the hairline
  at(3300, () => { for (const el of [$('#title'), $('#sub'), $('#eyebrow')]) anim(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-30px) scale(.97)' }], { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)' });
    anim($('#hair'), [{ transform: 'scaleX(1)', opacity: 1 }, { transform: 'scaleX(.6)', opacity: 0 }], { duration: 700 });
    $('#shelf').style.transform = 'scaleX(1)'; anim($('#shelf'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 900, delay: 200, fill: 'backwards' }); });
  at(3700, () => items.forEach((it, i) => { setTimeout(() => { Y.sound('drop'); }, i * 110); it.el.animate([{ opacity: 0, transform: 'translate3d(0,-90px,0) scale(.6)' }, { opacity: 1, transform: 'translate3d(0,0,0)' }], { duration: 760, delay: i * 110, easing: sp, fill: 'backwards' }); it.el.style.opacity = '1'; }));
  at(4900, () => document.querySelectorAll('.dk .dot').forEach((d, i) => { if (i < 4) d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: i * 60, fill: 'forwards' }); }));
  // the sweep: the dock swells and parts under an unseen pointer
  at(5200, () => { measure(); auto = { t0: performance.now(), dur: 2600 }; kick(); });
  // 1.1: a file drops into the stack, and the desktops strip moves its mark along
  at(8300, () => { const st = items[items.length - 2], r = st.el.getBoundingClientRect(), f = document.createElement('div'); f.className = 'fly'; document.querySelector('.film').appendChild(f);
    const fr = document.querySelector('.film').getBoundingClientRect(), x = r.left - fr.left + r.width / 2 - 17, y = r.top - fr.top + 8;
    const tip = $('#tipf'); tip.textContent = 'Move to Downloads'; tip.style.transform = `translate3d(${(r.left + r.width / 2 - tip.offsetWidth / 2).toFixed(1)}px,${(r.top - 46).toFixed(1)}px,0)`; anim(tip, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    f.animate([{ opacity: 0, transform: `translate3d(${x + 90}px,${y - 170}px,0) rotate(14deg) scale(1)` }, { opacity: 1, offset: .25 }, { opacity: 1, transform: `translate3d(${x}px,${y}px,0) rotate(0) scale(.62)`, offset: .85 }, { opacity: 0, transform: `translate3d(${x}px,${y + 14}px,0) scale(.4)` }], { duration: 1000, easing: 'cubic-bezier(.3,0,.25,1)', fill: 'forwards' }).onfinish = () => f.remove();
    setTimeout(() => { Y.sound('drop'); st.el.querySelector('i').animate([{ transform: 'scale(1.18)' }, { transform: 'translateY(6px) scale(.96)' }, { transform: 'none' }], { duration: 700, easing: sp }); }, 860);
    setTimeout(() => anim(tip, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }), 1400);
    setTimeout(() => { const b = [...items[items.length - 1].el.querySelectorAll('b')]; b[0].classList.remove('on'); b[1].classList.add('on'); b[1].animate([{ transform: 'scale(.75)' }, { transform: 'none' }], { duration: 600, easing: sp }); }, 1700); });
  // 1.3: the quick hide. The dock slides away 0.2 s after the pointer leaves, then rises from the edge with a tap you feel
  at(9800, () => { const stg = document.querySelector('.stage'), film = document.querySelector('.film'), fr = film.getBoundingClientRect();
    const cap = (text, ms) => { const c = document.createElement('span'); c.className = 'cap13'; c.textContent = text; film.appendChild(c); const r = dk.getBoundingClientRect(); c.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - c.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 44).toFixed(0)}px,0)`; c.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: ms }).onfinish = () => c.remove(); };
    const ripple = (el) => { const r = el.getBoundingClientRect(), n = document.createElement('i'); n.className = 'ripple'; n.style.left = (r.left - fr.left + r.width / 2) + 'px'; n.style.top = (r.top - fr.top + r.height / 2) + 'px'; film.appendChild(n); n.animate([{ opacity: .9, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.9)' }], { duration: 720, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => n.remove(); };
    cap('Leaves after 0.2 s', 1300);
    stg.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(140px)', opacity: .2 }], { duration: 520, delay: 200, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    setTimeout(() => { stg.animate([{ transform: 'translateY(140px)', opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: sp, fill: 'forwards' }); setTimeout(() => { cap('Back the instant you touch the edge', 900); ripple(items[1].el); Y.sound('drop'); }, 300); }, 1300); });
  // 1.4: the glass fold. The scene tilts back about the hinge (its bottom edge), frosts and darkens from the top, then clears
  at(12300, () => { const film = document.querySelector('.film'), fr = film.getBoundingClientRect(), stg = document.querySelector('.stage');
    const veil = document.createElement('span'); veil.className = 'glass14'; veil.style.borderRadius = '24px'; veil.style.zIndex = '3'; dk.appendChild(veil);   // dark glass on the dock itself, tilting with it
    const cap = document.createElement('span'); cap.className = 'cap13'; cap.textContent = 'Close the lid: the glass tilts, your desktop stays'; film.appendChild(cap);
    const r = dk.getBoundingClientRect(); cap.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - cap.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 64).toFixed(0)}px,0)`;
    cap.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .85 }, { opacity: 0 }], { duration: 2000 }).onfinish = () => cap.remove();
    const tilt = [{ transform: 'perspective(700px) rotateX(0deg)' }, { transform: 'perspective(700px) rotateX(56deg)', offset: .45 }, { transform: 'perspective(700px) rotateX(56deg)', offset: .6 }, { transform: 'perspective(700px) rotateX(0deg)' }];
    stg.style.transformOrigin = '50% 100%'; stg.animate(tilt, { duration: 1900, easing: 'cubic-bezier(.45,0,.2,1)' });
    veil.animate([{ opacity: 0 }, { opacity: 1, offset: .45 }, { opacity: 1, offset: .6 }, { opacity: 0 }], { duration: 1900, easing: 'cubic-bezier(.45,0,.2,1)' }).onfinish = () => veil.remove(); });
  // 1.5: live interface updates. An emerald line sweeps along the dock and each icon it passes turns over to its fresh face
  at(14250, () => { const film = document.querySelector('.film'), fr = film.getBoundingClientRect(), r = dk.getBoundingClientRect();
    const cap = document.createElement('span'); cap.className = 'cap13'; cap.textContent = 'New screens arrive on their own, no restart'; film.appendChild(cap);
    cap.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - cap.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 64).toFixed(0)}px,0)`;
    cap.animate([{ opacity: 0 }, { opacity: 1, offset: .14 }, { opacity: 1, offset: .86 }, { opacity: 0 }], { duration: 1500 }).onfinish = () => cap.remove();
    const line = document.createElement('i'); line.className = 'live15'; dk.appendChild(line); const W = dk.offsetWidth, D = 1000;
    line.animate([{ opacity: 0, transform: 'translate3d(0,0,0)' }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .88 }, { opacity: 0, transform: `translate3d(${W}px,0,0)` }], { duration: D, easing: 'cubic-bezier(.45,0,.25,1)' }).onfinish = () => line.remove();
    items.forEach((it) => { const face = it.el.querySelector('i'); if (!face) return; const x = (it.el.offsetLeft + it.el.offsetWidth / 2) / W;
      setTimeout(() => { Y.sound('hover'); face.animate([{ transform: 'perspective(300px) rotateY(0deg)' }, { transform: 'perspective(300px) rotateY(90deg) scale(.94)', opacity: .55, offset: .45 }, { transform: 'perspective(300px) rotateY(0deg)', opacity: 1 }], { duration: 520, easing: sp }); }, Math.max(0, D * x - 120)); }); });
  // 1.5.1: your apps, your order. Two icons trade places on an arc; at the end the faces swap for real (colours, letters
  // and names), so the dock rests exactly as it now looks and the live tutorial still magnifies every icon.
  at(15800, () => { const film = document.querySelector('.film'), fr = film.getBoundingClientRect(), r = dk.getBoundingClientRect();
    const cap = document.createElement('span'); cap.className = 'cap13'; cap.textContent = 'Your apps, in your order'; film.appendChild(cap);
    cap.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - cap.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 64).toFixed(0)}px,0)`;
    cap.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .86 }, { opacity: 0 }], { duration: 1700 }).onfinish = () => cap.remove();
    const A = items[1], B = items[3], fa = A.el.querySelector('i'), fb = B.el.querySelector('i'), dx = B.el.offsetLeft - A.el.offsetLeft, o = { duration: 900, easing: sp };
    Y.sound('hover'); A.el.style.zIndex = '2';
    const k = fa.animate([{ transform: 'translate3d(0,0,0)' }, { transform: `translate3d(${(dx / 2).toFixed(1)}px,-34px,0) scale(1.12)`, offset: .5 }, { transform: `translate3d(${dx}px,0,0)` }], o);
    fb.animate([{ transform: 'translate3d(0,0,0)' }, { transform: `translate3d(${(-dx / 2).toFixed(1)}px,8px,0) scale(.94)`, offset: .5 }, { transform: `translate3d(${-dx}px,0,0)` }], o);
    k.onfinish = () => { A.el.style.zIndex = '';
      const sa = fa.getAttribute('style'), ta = fa.textContent; fa.setAttribute('style', fb.getAttribute('style')); fa.textContent = fb.textContent; fb.setAttribute('style', sa); fb.textContent = ta; [A.name, B.name] = [B.name, A.name];
      Y.sound('drop'); const ck = document.createElement('b'); ck.className = 'kept151'; ck.innerHTML = Y.ic('check'); B.el.appendChild(ck);
      ck.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)', offset: .3 }, { opacity: 1, transform: 'scale(1)', offset: .8 }, { opacity: 0, transform: 'scale(.9)' }], { duration: 1150, easing: sp }).onfinish = () => ck.remove();
      const hinge = document.createElement('i'); hinge.className = 'hinge151'; dk.appendChild(hinge);
      hinge.animate([{ opacity: 0, transform: 'scaleX(.2)' }, { opacity: 1, transform: 'scaleX(1)', offset: .4 }, { opacity: 0, transform: 'scaleX(1.04)' }], { duration: 900, delay: 200, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => hinge.remove(); }; });
  // 1.5.2: signed and notarized. The permissions tick on, a seal stamps onto the dock, the dock updates under them, and
  // they hold: granted once, kept across updates. Transform and opacity only; everything it adds is removed after.
  at(17700, () => { const film = document.querySelector('.film'), fr = film.getBoundingClientRect(), r = dk.getBoundingClientRect();
    const row = document.createElement('div'); row.className = 'perm152';
    row.innerHTML = ['Screen Recording', 'Input Monitoring', 'Accessibility'].map(t => `<span><b>${Y.ic('check')}</b>${t}</span>`).join(''); film.appendChild(row);
    row.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - row.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 70).toFixed(0)}px,0)`;
    const chips = [...row.children];
    chips.forEach((c, i) => { c.animate([{ opacity: 0, transform: 'translateY(10px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: i * 110, easing: sp, fill: 'both' });
      c.querySelector('b').animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1.2)', offset: .5 }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 260 + i * 140, easing: sp, fill: 'both' });
      setTimeout(() => Y.sound('hover'), 260 + i * 140); });
    const seal = document.createElement('b'); seal.className = 'seal152'; seal.innerHTML = Y.ic('shield'); dk.appendChild(seal);
    seal.animate([{ opacity: 0, transform: 'scale(1.9)' }, { opacity: 1, transform: 'scale(.94)', offset: .55 }, { opacity: 1, transform: 'none', offset: .7 }, { opacity: 1, transform: 'none', offset: .88 }, { opacity: 0, transform: 'scale(.9)' }], { duration: 2100, delay: 620, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both' }).onfinish = () => seal.remove();
    setTimeout(() => Y.sound('drop'), 1000);
    const ring = document.createElement('i'); ring.className = 'ring152'; dk.appendChild(ring);
    ring.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: .9, transform: 'scale(1)', offset: .2 }, { opacity: 0, transform: 'scale(2.2)' }], { duration: 800, delay: 1000, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }).onfinish = () => ring.remove();
    // the update: every icon turns over to its new face while the chips hold, then the chips give one small nod
    setTimeout(() => items.forEach((it, i) => { const face = it.el.querySelector('i'); if (face) face.animate([{ transform: 'perspective(300px) rotateY(0deg)' }, { transform: 'perspective(300px) rotateY(90deg) scale(.94)', opacity: .55, offset: .45 }, { transform: 'perspective(300px) rotateY(0deg)', opacity: 1 }], { duration: 460, delay: i * 45, easing: sp }); }), 1350);
    setTimeout(() => chips.forEach((c, i) => c.animate([{ transform: 'none' }, { transform: 'translateY(-3px) scale(1.05)', offset: .4 }, { transform: 'none' }], { duration: 480, delay: i * 70, easing: sp })), 1800);
    const cap = document.createElement('span'); cap.className = 'cap13'; cap.textContent = 'Signed by Apple: granted once, kept across updates'; film.appendChild(cap);
    cap.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - cap.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 116).toFixed(0)}px,0)`;
    cap.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .85 }, { opacity: 0 }], { duration: 2400, delay: 500 }).onfinish = () => cap.remove();
    row.animate([{ opacity: 1, transform: row.style.transform }, { opacity: 0, transform: row.style.transform + ' translateY(-12px)' }], { duration: 420, delay: 2500, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).onfinish = () => row.remove(); });
  // 1.5.3: lighter and steadier. Frame bars rise under the dock, tall and faint, and drop to short emerald ones as the
  // dock swells across them; then the pointer leaves past the end of the film and the dock settles by itself.
  at(20800, () => { const film = document.querySelector('.film'), fr = film.getBoundingClientRect(), r = dk.getBoundingClientRect(), N = 14;
    const bars = document.createElement('div'); bars.className = 'fb153'; bars.innerHTML = Array.from({ length: N }, () => '<i></i>').join(''); film.appendChild(bars);
    bars.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - bars.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 96).toFixed(0)}px,0)`;
    const bs = [...bars.children];
    bs.forEach((b, i) => { const h = .55 + .45 * Math.abs(Math.sin(i * 1.7));
      b.animate([{ opacity: 0, transform: 'scaleY(0)' }, { opacity: .5, transform: `scaleY(${h.toFixed(2)})` }], { duration: 520, delay: i * 35, easing: sp, fill: 'forwards' });
      setTimeout(() => { b.classList.add('lite'); b.animate([{ transform: `scaleY(${h.toFixed(2)})`, opacity: .5 }, { transform: 'scaleY(.3)', opacity: 1 }], { duration: 620, easing: sp, fill: 'forwards' }); if (i % 4 === 0) Y.sound('hover'); }, 900 + i * 70); });
    setTimeout(() => { measure(); auto = { t0: performance.now(), dur: 1500 }; kick(); }, 820);
    const cap = document.createElement('span'); cap.className = 'cap13'; cap.textContent = 'Lighter on every frame, steady when you leave'; film.appendChild(cap);
    cap.style.transform = `translate3d(${(r.left - fr.left + r.width / 2 - cap.offsetWidth / 2).toFixed(0)}px,${(r.top - fr.top - 136).toFixed(0)}px,0)`;
    cap.animate([{ opacity: 0 }, { opacity: 1, offset: .14 }, { opacity: 1, offset: .86 }, { opacity: 0 }], { duration: 2500, delay: 300 }).onfinish = () => cap.remove();
    bars.animate([{ opacity: 1 }, { opacity: 0, transform: bars.style.transform + ' translateY(-10px)' }], { duration: 420, delay: 2500, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).onfinish = () => bars.remove(); });
  // the cards and the refresh rate
  at(23600, () => { document.querySelectorAll('.card').forEach((c, i) => anim(c, [{ opacity: 0, transform: 'translateY(26px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 760, delay: i * 120 })); anim($('#hz'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 300 }); });
  // the tutorial
  at(27200, () => { document.querySelectorAll('.card').forEach((c, i) => anim(c, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-16px)' }], { duration: 420, delay: i * 50, easing: 'cubic-bezier(.4,0,.2,1)' })); anim($('#hz'), [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }); });
  at(27800, () => { $('#cards').classList.add('hidden'); $('#next').classList.remove('hidden'); $('#dots').classList.remove('hidden'); $('#skip').textContent = 'Skip'; showStep(0); });
})();
window.__intro = { get step() { return step; }, showStep, end, items };
})();
