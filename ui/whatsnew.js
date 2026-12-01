/* 1.5.3: the version carries its patch digit, which turns over after the number lands; then the small dock swells in
   one quick, even wave and settles, with a caption: lighter on every frame.
   1.5.2: after the glass fold, the small dock is sealed: an emerald seal with a shield stamps onto it, one ring leaves
   it, every tile turns over as an update lands under the seal, and a caption says the permissions stay granted.
   1.4: under the version a small dock plays the release once: it swells in a wave, then the glass fold: it tilts back
   about its bottom edge and darkens from the top, then clears.
   YourperDock's What's new film: it plays once after an update. The letterbox opens, the version number arrives at
   monument size, and this version's changes (WHATS_NEW in lib/whatsnew.js, only this version's) rise in one by one. */
(() => {
  const api = window.ypd, M = window.Mag, Y = window.YPD, $ = s => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const r = M.simulate(M.SPRINGS.pop, 0, 1, 120, 2000), endT = (r.settleMs || 900) / 1000, pts = [];
  for (let i = 0; i <= 40; i++) { const t = endT * i / 40, p = r.path.find(q => q[0] >= t) || r.path[r.path.length - 1]; pts.push(i === 40 ? 1 : p[1]); }
  const sp = `linear(${pts.map(x => +x.toFixed(4)).join(', ')})`;
  const anim = (el, kf, o) => el.animate(kf, { fill: 'forwards', easing: sp, duration: 700, ...o });
  // 1.2: it closes like the lid fold: the letterbox folds shut on an emerald hinge, then fades
  let ended = false; const end = () => { if (ended) return; ended = true; const D = reduce ? 0 : 1;
    [$('#bt'), $('#bb')].forEach(b => b.animate([{ transform: getComputedStyle(b).transform === 'none' ? 'scaleY(.12)' : getComputedStyle(b).transform }, { transform: 'scaleY(1)' }], { duration: 460 * D, easing: 'cubic-bezier(.6,0,.25,1)', fill: 'forwards' }));
    $('#fold').animate([{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1)' }], { duration: 420 * D, delay: 260 * D, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    const a = $('#film').animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.985)' }], { duration: 320, delay: 640 * D, fill: 'forwards' }); a.onfinish = () => api?.whatsNewDone(); setTimeout(() => api?.whatsNewDone(), 1400); };
  $('#skip').onclick = end; $('#done').onclick = end; addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Enter') end(); });
  (async () => {
    const d = await api?.whatsNew() || { version: '1.0.0', items: [] };
    $('#vn').textContent = String(d.version).split('.').slice(0, 2).join('.');
    { const pp = String(d.version).split('.')[2]; if (pp && pp !== '0') { $('#vp').textContent = '.' + pp; if (!reduce) $('#vp').animate([{ opacity: 0, transform: 'perspective(200px) rotateX(-90deg)' }, { opacity: 1, transform: 'none' }], { duration: 800, delay: 1300, easing: sp, fill: 'backwards' }); } }
    $('#list').innerHTML = d.items.map(i => `<li>${Y.ic(i.icon)}<span>${Y.esc(i.text)}</span></li>`).join('');
    const D = reduce ? 0 : 1;
    [$('#bt'), $('#bb')].forEach(b => anim(b, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.12)' }], { duration: 1000 * D, easing: 'cubic-bezier(.7,0,.2,1)' }));
    anim($('#hair'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 1100 * D, delay: 300 * D, easing: 'cubic-bezier(.6,0,.2,1)' });
    anim($('#ver'), [{ opacity: 0, transform: 'translateY(50px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 1000 * D, delay: 500 * D });
    document.querySelectorAll('#list li').forEach((li, i) => { anim(li, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], { duration: 760 * D, delay: (1000 + i * 140) * D }); if (D) setTimeout(() => Y.sound('hover'), 1000 + i * 140); });
  })();
  // 1.3: the small dock's beats (once; transform and opacity only)
  (() => { const D = reduce ? 0 : 1, wdk = $('#wdk'), tiles = [...wdk.querySelectorAll('i')], film = $('#film');
    if (!D) { wdk.style.opacity = '1'; return; }
    const ripple = (el) => { const r = el.getBoundingClientRect(), f = film.getBoundingClientRect(), n = document.createElement('i'); n.className = 'ripple'; n.style.left = (r.left - f.left + r.width / 2) + 'px'; n.style.top = (r.top - f.top + r.height / 2) + 'px'; film.appendChild(n);
      n.animate([{ opacity: .9, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => n.remove(); };
    const cap = (text, el, ms) => { const c = document.createElement('span'); c.className = 'cap13'; c.textContent = text; film.appendChild(c); const r = el.getBoundingClientRect(), f = film.getBoundingClientRect(), top = el.parentElement.getBoundingClientRect().bottom - 8 - el.offsetHeight;   // where it rests, even mid-slide
      c.style.transform = `translate3d(${(r.left - f.left).toFixed(0)}px,${(top - f.top - 36).toFixed(0)}px,0)`; c.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: ms }).onfinish = () => c.remove(); };
    setTimeout(() => anim(wdk, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { duration: 800 }), 1200);
    setTimeout(() => tiles.forEach((t, i) => { const k = 1.55; t.animate([{ transform: 'none' }, { transform: `translateY(-4px) scale(${k})`, offset: .5 }, { transform: 'none' }], { duration: 760, delay: i * 120, easing: 'cubic-bezier(.3,0,.2,1)' }); setTimeout(() => ripple(t), i * 120 + 300); }), 2300);
    // 1.4: the glass fold, on the small dock: it tilts back about its bottom edge, darkens from the top, and clears again
    setTimeout(() => { cap('The glass tilts, your desktop stays', wdk, 2200); wdk.style.transformOrigin = '50% 100%';
      wdk.animate([{ transform: 'perspective(500px) rotateX(0deg)' }, { transform: 'perspective(500px) rotateX(48deg)', offset: .45 }, { transform: 'perspective(500px) rotateX(48deg)', offset: .6 }, { transform: 'perspective(500px) rotateX(0deg)' }], { duration: 2000, easing: 'cubic-bezier(.45,0,.2,1)' });
      const sh = document.createElement('span'); sh.className = 'glass14'; sh.style.borderRadius = '18px'; wdk.appendChild(sh);
      sh.animate([{ opacity: 0 }, { opacity: 1, offset: .45 }, { opacity: 1, offset: .6 }, { opacity: 0 }], { duration: 2000 }).onfinish = () => sh.remove(); }, 3700);
    // 1.5.2: the seal, then an update lands under it and nothing has to be granted again
    setTimeout(() => { cap('Signed: permissions stay', wdk, 2600);
      const s = document.createElement('b'); s.className = 'wseal152'; s.innerHTML = Y.ic('shield'); wdk.appendChild(s);
      s.animate([{ opacity: 0, transform: 'scale(1.9)' }, { opacity: 1, transform: 'scale(.94)', offset: .3 }, { opacity: 1, transform: 'none', offset: .4 }, { opacity: 1, transform: 'none', offset: .85 }, { opacity: 0, transform: 'scale(.92)' }], { duration: 2400, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both' }).onfinish = () => s.remove();
      setTimeout(() => { Y.sound('drop'); ripple(s); }, 640);
      tiles.forEach((t, i) => t.animate([{ transform: 'perspective(260px) rotateY(0deg)' }, { transform: 'perspective(260px) rotateY(90deg) scale(.94)', opacity: .55, offset: .45 }, { transform: 'perspective(260px) rotateY(0deg)', opacity: 1 }], { duration: 460, delay: 1000 + i * 60, easing: 'cubic-bezier(.3,0,.2,1)' })); }, 6000);
  })();
  // 1.5.3: lighter on every frame: one quick, even wave across the small dock, then stillness
  (() => { if (reduce) return; const wdk = $('#wdk'), tiles = [...wdk.querySelectorAll('i')], film = $('#film');
    setTimeout(() => { const c = document.createElement('span'); c.className = 'cap13'; c.textContent = 'Lighter on every frame'; film.appendChild(c);
      const r = wdk.getBoundingClientRect(), f = film.getBoundingClientRect(); c.style.transform = `translate3d(${(r.left - f.left).toFixed(0)}px,${(r.top - f.top - 36).toFixed(0)}px,0)`;
      c.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 2000 }).onfinish = () => c.remove();
      tiles.forEach((t, i) => t.animate([{ transform: 'none' }, { transform: 'translateY(-3px) scale(1.32)', offset: .5 }, { transform: 'none' }], { duration: 560, delay: 200 + i * 70, easing: 'cubic-bezier(.3,0,.2,1)' })); }, 8900);
  })();
  window.__wn = { end };
})();
