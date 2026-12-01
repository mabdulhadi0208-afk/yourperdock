/* 1.5.3: the patch digit of the version turns over on its own when a fix release arrives, and the card only asks for
   a new height when its height changes (a download repainted it, and resized it, several times a second).
   1.5.2: signed and notarized. The updater reads who signed the update it staged (codesign, information only), and when
   it is YourperDock's Apple Developer ID the card stamps a seal on the icon (one emerald ring leaves it, the chip under
   the version lands as "Apple notarized"), says why it matters (permissions stay granted across updates), and the
   last restart beat says so too. Anything else reads "Verified" as before.
   1.5.1: the little shelf in the rail lives the update with you. When an update is ready (or you arrive on the new
   version) two of its tiles trade places on an arc, the move you now make in Settings, Apps in the dock, and an emerald
   tick lands on the one that arrived. During the restart the shelf follows the three beats: on Away its tiles tuck down
   one after another, on Swap the middle one turns over to its new face, and on Back they rise into place again.
   1.5: up to date, the card also says when a newer interface came in on its own since this release (live UI updates),
   and its line rises in on its own beat. It says nothing extra when the built-in interface runs.
   1.4: the card tilts up into place like a lid opening, clearing from dark glass.
   1.3: under the version, a small shelf swells in one wave as the card arrives (the dock's own magnification, played once),
   and the card settles with a calm spring when the update is ready to install.
   1.2: the card unfolds from a hinge line when it arrives and folds shut as YourperDock restarts, like the lid fold.
   1.1: the version in the rail flips to the new one (the old number lifts away, the new one rises in on a spring) and the
   restart has its own three-beat track (Away, Swap, Back) that fills as each beat happens, so a restart always shows
   where it is. The "What is new" lines rise in one after another.
   The update card (from Surge 3.1.3's, made over): real download numbers, Reconnecting when GitHub stalls, a plain error
   with Try again (it resumes) and Download in browser, never an endless spinner, and a restart that says what it does. */
(() => {
const $ = s => document.querySelector(s), api = window.ypd, Y = window.YPD, M = window.Mag;
{ const r = M.simulate(M.SPRINGS.pop, 0, 1, 120, 2000), end = (r.settleMs || 900) / 1000, pts = []; for (let i = 0; i <= 32; i++) { const t = end * i / 32, p = r.path.find(q => q[0] >= t) || r.path[r.path.length - 1]; pts.push(i === 32 ? 1 : p[1]); } document.documentElement.style.setProperty('--sp', `linear(${pts.map(x => +x.toFixed(4)).join(', ')})`); }
const fmt = b => (b / 1048576).toFixed(1) + ' MB', secs = s => s >= 60 ? Math.round(s / 60) + ' min' : Math.max(1, s) + ' s';
$('#x').innerHTML = Y.ic('x'); $('#ei').innerHTML = Y.ic('alert'); $('#chk').innerHTML = Y.ic('check'); $('#mtick').innerHTML = Y.ic('check'); $('#verified').innerHTML = Y.ic('shield') + 'Verified';
document.querySelectorAll('.st i').forEach(d => d.innerHTML = Y.ic('check'));
// 1.2: the card unfolds from a hinge line as it arrives, like the lid fold opening, and folds shut on the last beat of a restart
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
// 1.4: the card tilts up into place about its top edge, like a lid opening, and clears from dark glass as it comes
$('#card').style.transformOrigin = '50% 0';
$('#card').animate(RM ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'perspective(900px) rotateX(-58deg)' }, { opacity: 1, offset: .35 }, { opacity: 1, transform: 'perspective(900px) rotateX(0deg)' }], { duration: RM ? 300 : 820, easing: getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out' });
if (!RM) { const g = document.createElement('i'); g.className = 'glass'; $('#card').appendChild(g); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 120, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' }).onfinish = () => g.remove(); }
// 1.3: the mini shelf's wave, once, on the dock's magnification curve (transform and opacity only)
if (!RM) { const tiles = [...document.querySelectorAll('#mini i')], ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out';
  tiles.forEach((t, i) => { const k = 1 + 0.6 * Math.max(0, 1 - Math.abs(i - 2) / 2.2); t.animate([{ transform: 'none' }, { transform: `translateY(${(-(k - 1) * 6).toFixed(1)}px) scale(${k.toFixed(3)})`, offset: .45 }, { transform: 'none' }], { duration: 900, delay: 520 + i * 70, easing: 'cubic-bezier(.3,0,.2,1)' }); void ease; });
  $('#mini b').animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1.8)', offset: .4 }, { opacity: 1, transform: 'none' }], { duration: 1100, delay: 900, fill: 'forwards' }); }
else $('#mini b').style.opacity = '1';
// 1.5.1: two tiles of the mini shelf trade places on an arc, then a tick lands on the one that arrived (once per state)
function trade() {
  if (RM) return; const t = [...document.querySelectorAll('#mini i')], a = t[1], b = t[3]; if (!a || !b) return;
  const dx = b.offsetLeft - a.offsetLeft, ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out';
  a.animate([{ transform: 'none' }, { transform: `translate3d(${dx / 2}px,-9px,0) scale(1.25)`, offset: .5 }, { transform: `translate3d(${dx}px,0,0)` }], { duration: 760, easing: ease });
  b.animate([{ transform: 'none' }, { transform: `translate3d(${-dx / 2}px,3px,0) scale(.85)`, offset: .5 }, { transform: `translate3d(${-dx}px,0,0)` }], { duration: 760, easing: ease });
  const k = $('#mtick'); k.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1.15)', offset: .45 }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 640, easing: ease, fill: 'forwards' });
}
// 1.5.2: the seal, once per staged update
let sealed = '';
function seal(v) {
  if (sealed === v) return; sealed = v; const ch = $('#verified');
  if (RM) return; const ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out';
  $('#seal').animate([{ opacity: 0, transform: 'scale(.86)' }, { opacity: .95, transform: 'scale(1)', offset: .2 }, { opacity: 0, transform: 'scale(1.42)' }], { duration: 1100, delay: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  ch.animate([{ opacity: 0, transform: 'translateY(4px) scale(1.35)' }, { opacity: 1, transform: 'none' }], { duration: 640, delay: 420, easing: ease, fill: 'backwards' });
}
let folded = null;
function foldShut() { if (RM || folded) return; folded = $('#card').animate([{ transform: 'none', opacity: 1 }, { transform: 'scaleY(.04)', opacity: 1, offset: .8 }, { transform: 'scaleY(.04)', opacity: 0 }], { duration: 620, easing: 'cubic-bezier(.6,0,.25,1)', fill: 'forwards' }); }
function unfold() { if (folded) { folded.cancel(); folded = null; } }
let U = {}, restartT = [], goT = 0, LIVE = { live: false, n: 0 };
function paint(u) {
  if (u && u.status !== U.status) { clearTimeout(goT); $('#go').classList.remove('going'); }
  if (u && (u.status === 'ready' || u.status === 'updated') && u.status !== U.status) setTimeout(trade, U.status ? 120 : 1500);
  if (u && u.status === 'ready' && U.status && U.status !== 'ready' && !RM) $('#card').animate([{ transform: 'none' }, { transform: 'translateY(-3px) scale(1.012)', offset: .35 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,0,.2,1)' });
  const E = Y.esc; U = u || {}; const st = U.status || 'idle', L = String(U.latest || '').replace(/^v/, ''), C = U.current || '', c = $('#card');
  const recon = st === 'downloading' && !!U.reconnecting, dlErr = st === 'error' && U.errorKind === 'download';
  c.className = 'card ' + st + (recon ? ' recon' : '');
  // 1.5.3: the big number carries the patch digit as a small emerald figure, and it is that digit that turns over when a
  // fix release arrives (1.5.2 to 1.5.3 used to show 1.5 and 1.5, so nothing moved); a new minor version still rises whole
  const V = (st === 'updated' || st === 'uptodate' || !L) ? C : L, parts = V.split('.'), VV = parts.slice(0, 2).join('.'), PP = parts[2] && parts[2] !== '0' ? parts[2] : '', bv = $('#bigv');
  if (bv.dataset.v !== V) { const had = bv.dataset.v, hadVV = bv.dataset.vv; bv.innerHTML = E(VV) + (PP ? `<small>.${E(PP)}</small>` : ''); bv.dataset.v = V; bv.dataset.vv = VV;
    if (had && !RM) { const ease = getComputedStyle(document.documentElement).getPropertyValue('--sp').trim() || 'ease-out', pp = bv.querySelector('small');
      if (hadVV !== VV || !pp) bv.animate([{ opacity: 0, transform: 'translateY(16px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 700, easing: ease });
      else pp.animate([{ opacity: 0, transform: 'perspective(120px) rotateX(-90deg) translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 760, delay: 120, easing: ease, fill: 'backwards' }); } }
  const T = { available: ['New version', `YourperDock <em>${E(L)}</em> is here`, 'It downloads in the background. You choose when to restart.'], checking: ['Software update', 'Looking for updates', 'One moment.'],
    downloading: ['Downloading', `Getting YourperDock <em>${E(L)}</em>`, 'Keep working, the dock stays right where it is.'], unpacking: ['Almost there', `Checking <em>${E(L)}</em>`, 'Making sure the download is complete and exactly the release.'],
    ready: ['Ready to install', `YourperDock <em>${E(L)}</em> is ready`, U.signed === 'developer-id' ? 'Restart now, about 3 seconds. It is signed with YourperDock\'s Apple Developer ID and notarized, so the permissions you granted stay granted.' : 'Restart now. It takes about 3 seconds, your dock and settings stay exactly as they are, and Apple\'s Dock never flickers back.'],
    installing: ['Restarting', 'See you in a moment', 'Closing YourperDock.'],
    error: dlErr ? ['Update paused', `<em>${E(L)}</em> did not finish`, ''] : U.errorKind === 'check' ? ['Update paused', 'Could not check', ''] : ['Update paused', 'Not this time', ''],
    uptodate: ['All good', 'YourperDock is up to date', ''], updated: ['You are on the new version', `Welcome to YourperDock <em>${E(C)}</em>`, 'Here is what changed.'] }[st] || ['Software update', 'Update YourperDock', ''];
  $('#eye').textContent = T[0]; $('#title').innerHTML = T[1]; $('#sub').textContent = T[2]; $('#sub').style.display = T[2] ? '' : 'none';
  if (st === 'uptodate' && LIVE.live) { $('#sub').textContent = `Interface ${LIVE.n} came in on its own since this release. Small fixes to these screens keep arriving without a restart.`; $('#sub').style.display = ''; if (!paint.liveSaid && !RM) { paint.liveSaid = true; $('#sub').animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 160, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); } }
  if (recon) { $('#eye').textContent = 'Reconnecting'; $('#sub').textContent = 'GitHub stopped sending for a moment. YourperDock picks up where it left off.'; $('#sub').style.display = ''; }
  const flow = (['available', 'downloading', 'unpacking', 'ready', 'installing'].includes(st) || dlErr) && L && L !== C;
  $('#tube').style.display = flow ? '' : 'none'; $('#steps').style.display = flow && st !== 'available' ? '' : 'none'; $('#from').textContent = C; $('#to').textContent = L;
  const p = st === 'downloading' || dlErr ? (U.size ? Math.min(99, Math.floor((U.bytes || 0) / U.size * 100)) : (U.progress || 0)) : ['unpacking', 'ready', 'installing'].includes(st) ? 100 : 0;
  $('#fill').style.setProperty('--f', p / 100); $('#ring').style.setProperty('--p', p);
  const at = { downloading: 0, unpacking: 1, ready: 2, installing: 2 }[st];
  document.querySelectorAll('.st').forEach(s => { const i = +s.dataset.s; s.classList.toggle('done', at != null && (i < at || (st === 'installing' && i < 2))); s.classList.toggle('now', at != null && i === at && st !== 'ready'); s.classList.toggle('halt', dlErr && i === 0); });
  $('#s3').textContent = st === 'installing' ? 'Restarting' : 'Restart';
  restartT.forEach(clearTimeout); restartT = [];
  const beat = (k) => { $('#rsf').style.setProperty('--r', k / 3); $('#mini').dataset.k = st === 'installing' ? String(k) : ''; document.querySelectorAll('.rsl').forEach(x => x.classList.toggle('on', +x.dataset.k <= k)); };
  $('#rs').classList.toggle('show', st === 'installing'); if (st !== 'installing') beat(0);
  if (st === 'installing') { const say = (t, ms, k) => restartT.push(setTimeout(() => { if (U.status === 'installing') { $('#sub').textContent = t; beat(k); $('#sub').animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 400 }); } }, ms)); say('Putting the dock away for a second.', 700, 1); say(`Swapping in ${L}.`, 1500, 2); say(U.signed === 'developer-id' ? 'Opening YourperDock again, permissions and all.' : 'Opening YourperDock again.', 2400, 3); restartT.push(setTimeout(() => { if (U.status === 'installing') foldShut(); }, 2900)); } else unfold();
  $('#dl').classList.toggle('show', st === 'downloading'); $('#pc').textContent = p;
  $('#m1').innerHTML = U.size ? `<b>${fmt(U.bytes || 0)}</b> of ${fmt(U.size)}` : `<b>${fmt(U.bytes || 0)}</b>`;
  $('#m2').innerHTML = recon ? 'waiting for GitHub' : U.speed > 1024 ? `<b>${fmt(U.speed)}/s</b>${U.eta ? ', about ' + secs(U.eta) + ' left' : ''}` : 'starting';
  const A = U.attempt || 1, Tt = U.tries || 0; $('#try').textContent = A > 1 ? (Tt && A <= Tt ? `Attempt ${A} of ${Tt}` : `Attempt ${A}`) : '';
  $('#dls').textContent = recon ? `Reconnecting at ${p}%` : A > 1 ? 'Connected again, resuming' : 'Downloading from GitHub';
  $('#err').classList.toggle('show', st === 'error'); if (st === 'error') { $('#eh').textContent = dlErr ? 'The download stopped' : U.errorKind === 'check' ? 'GitHub did not answer' : 'Something went wrong'; $('#ep').textContent = (U.error || 'YourperDock will try again on its own.') + (U.browserUrl ? ' Or download it in your browser and install it by hand.' : ''); }
  $('#web').style.display = st === 'error' && U.browserUrl ? '' : 'none';
  const news = (st === 'available' || st === 'ready' || st === 'updated') && U.whatsNew?.length; $('#notes').classList.toggle('show', !!news);
  if (news) { $('#nh').innerHTML = `What is new in ${E(st === 'updated' ? C : L)} <span>${U.whatsNew.length} change${U.whatsNew.length === 1 ? '' : 's'}</span>`; $('#news').innerHTML = U.whatsNew.map((t, i) => `<li style="--i:${i}"><b>${i + 1}</b><span>${E(t)}</span></li>`).join(''); }
  $('#verified').style.visibility = ['ready', 'installing', 'updated', 'unpacking'].includes(st) ? 'visible' : 'hidden';
  { const sg = U.signed === 'developer-id' && ['ready', 'installing'].includes(st), ch = $('#verified'); if (ch.classList.contains('signed') !== sg) { ch.classList.toggle('signed', sg); ch.innerHTML = Y.ic('shield') + (sg ? 'Apple notarized' : 'Verified'); } if (sg && st === 'ready') seal(L); }
  const b = $('#go'); b.disabled = false;
  if (st === 'ready') b.textContent = 'Restart now'; else if (st === 'downloading') b.textContent = 'Cancel'; else if (st === 'error') b.textContent = 'Try again';
  else if (st === 'checking' || st === 'installing' || st === 'unpacking') { b.innerHTML = `<i class="sp"></i>${st === 'installing' ? 'Restarting' : st === 'unpacking' ? 'Verifying' : 'Checking'}`; b.disabled = true; }
  else if (st === 'updated' || st === 'uptodate') b.textContent = 'Done'; else b.textContent = 'Update now';
  b.classList.toggle('pri', !(st === 'downloading' || st === 'unpacking')); b.style.display = st === 'installing' ? 'none' : '';
  $('#skip').style.display = (st === 'available' || st === 'ready') ? '' : 'none'; $('#later').style.display = ['updated', 'uptodate', 'installing', 'checking', 'error'].includes(st) ? 'none' : '';
  requestAnimationFrame(() => { const h = Math.ceil($('#card').offsetHeight + 40); if (h !== paint.h) { paint.h = h; api?.updHeight(h); } });   // 1.5.3: only when it changes (progress repaints many times a second)
}
function pressed() { const b = $('#go'); b.classList.add('going'); b.innerHTML = '<i class="sp"></i>Starting'; clearTimeout(goT); goT = setTimeout(() => { b.classList.remove('going'); paint(U); }, 10000); }
$('#go').onclick = () => { const st = U.status; if (['unpacking', 'checking', 'installing'].includes(st)) return;
  if (st === 'ready') { pressed(); api?.updater('install'); } else if (st === 'downloading') api?.updater('cancel'); else if (st === 'error') { pressed(); api?.updater('retry'); }
  else if (st === 'updated' || st === 'uptodate') api?.updater('close'); else { pressed(); api?.updater('download'); } };
$('#later').onclick = () => api?.updater('later'); $('#web').onclick = () => api?.updater('browser'); $('#skip').onclick = () => api?.updater('skip');
$('#x').onclick = () => api?.updater(U.status === 'updated' || U.status === 'uptodate' ? 'close' : 'later');
addEventListener('keydown', e => { if (e.key === 'Escape') $('#x').click(); else if (e.key === 'Enter' && !$('#go').disabled && U.status !== 'downloading') $('#go').click(); });
(async () => { LIVE = await api?.liveUI?.().catch(() => null) || LIVE; paint(await api?.updater('state') || {}); api?.on('updater:state', paint); })();
window.__upd = { paint };
})();
