/* YourperDock's What's new film: it plays once after an update. The letterbox opens, the version number arrives at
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
    $('#list').innerHTML = d.items.map(i => `<li>${Y.ic(i.icon)}<span>${Y.esc(i.text)}</span></li>`).join('');
    const D = reduce ? 0 : 1;
    [$('#bt'), $('#bb')].forEach(b => anim(b, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.12)' }], { duration: 1000 * D, easing: 'cubic-bezier(.7,0,.2,1)' }));
    anim($('#hair'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 1100 * D, delay: 300 * D, easing: 'cubic-bezier(.6,0,.2,1)' });
    anim($('#ver'), [{ opacity: 0, transform: 'translateY(50px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 1000 * D, delay: 500 * D });
    document.querySelectorAll('#list li').forEach((li, i) => { anim(li, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], { duration: 760 * D, delay: (1000 + i * 140) * D }); if (D) setTimeout(() => Y.sound('hover'), 1000 + i * 140); });
  })();
  window.__wn = { end };
})();
