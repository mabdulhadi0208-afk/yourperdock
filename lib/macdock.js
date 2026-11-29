// Hiding Apple's Dock while YourperDock runs, and always putting it back (from Surge 3.1's Dock, made crash-proof).
// Hidden = auto-hide with a reveal delay of 1000 s (it never slides up), no bouncing, no launch animation, smallest
// icons, running apps only, parked on another edge, then the Dock restarts. Plain `defaults` writes: no extra permission.
// The owner's own values are saved first (settings.macDockBackup) and put back exactly.
// Three ways back, so Apple's Dock can never stay gone:
//   1. quit: restoreSync() runs before YourperDock exits
//   2. crash or kill -9: the native helper holds the restore commands ("guard") and runs them when its stdin closes
//   3. next start: a backup left in the settings means the last run never restored, so it is restored first
const KEYS = [['autohide', 'bool'], ['autohide-delay', 'float'], ['autohide-time-modifier', 'float'], ['orientation', 'string'], ['tilesize', 'int'],
  ['magnification', 'bool'], ['static-only', 'bool'], ['show-recents', 'bool'], ['launchanim', 'bool'], ['no-bouncing', 'bool']];
const DOMAIN = 'com.apple.dock';
function wanted(edge) {
  return { autohide: 'true', 'autohide-delay': '1000', 'autohide-time-modifier': '0', orientation: edge === 'left' ? 'right' : 'left', tilesize: '16',
    magnification: 'false', 'static-only': 'true', 'show-recents': 'false', launchanim: 'false', 'no-bouncing': 'true' };
}
const boolOf = (v) => (/^(1|true|yes)$/i.test(String(v)) ? 'true' : 'false');
// defaults argument lists that put the owner's Dock back exactly
function restoreCommands(backup) {
  const keep = backup || {}, out = [];
  for (const [k, type] of KEYS) out.push(k in keep ? ['write', DOMAIN, k, '-' + type, type === 'bool' ? boolOf(keep[k]) : String(keep[k])] : ['delete', DOMAIN, k]);
  return out;
}
function hideCommands(edge) { const w = wanted(edge); return KEYS.map(([k, type]) => ['write', DOMAIN, k, '-' + type, w[k]]); }
const isHidden = (autohide, delay) => /^(1|true)$/i.test(String(autohide || '').trim()) && parseFloat(delay) >= 999;

// deps: { sh(cmd,args)->Promise<string|null>, shSync(cmd,args)->string|null, getBackup(), setBackup(b), guard(cmds|null), log }
function MacDock(deps) {
  let hidden = false, edgeNow = null, busy = null;
  const log = deps.log || (() => {});
  async function hide(edge) {
    if (busy) await busy.catch(() => {});
    busy = (async () => {
      if (!deps.getBackup()) {
        const keep = {}; for (const [k] of KEYS) { const v = await deps.sh('defaults', ['read', DOMAIN, k]); if (v != null) keep[k] = v; }
        deps.setBackup(keep);
      }
      deps.guard(restoreCommands(deps.getBackup()));      // the helper holds the way back before anything changes
      // already hidden (YourperDock just updated itself and relaunched): leave Apple's Dock alone, no restart, no flicker
      const want = wanted(edge);
      if (isHidden(await deps.sh('defaults', ['read', DOMAIN, 'autohide']), await deps.sh('defaults', ['read', DOMAIN, 'autohide-delay'])) && (await deps.sh('defaults', ['read', DOMAIN, 'orientation'])) === want.orientation) {
        hidden = true; edgeNow = edge; log('macOS Dock already hidden'); return true;
      }
      for (const a of hideCommands(edge)) await deps.sh('defaults', a);
      await deps.sh('killall', ['Dock']);
      hidden = true; edgeNow = edge;
      const ok = isHidden(await deps.sh('defaults', ['read', DOMAIN, 'autohide']), await deps.sh('defaults', ['read', DOMAIN, 'autohide-delay']));
      log(ok ? 'macOS Dock hidden' : 'macOS Dock did not take the hidden settings');
      return ok;
    })();
    return busy;
  }
  async function restore() {
    if (busy) await busy.catch(() => {});
    busy = (async () => {
      const b = deps.getBackup(); if (!b) { hidden = false; deps.guard(null); return false; }
      for (const a of restoreCommands(b)) await deps.sh('defaults', a);
      await deps.sh('killall', ['Dock']);
      hidden = false; edgeNow = null; deps.setBackup(null); deps.guard(null); log('macOS Dock restored to the owner\'s own settings');
      return true;
    })();
    return busy;
  }
  // on quit there is no time for promises
  function restoreSync() {
    const b = deps.getBackup(); if (!b) return false;
    for (const a of restoreCommands(b)) deps.shSync('defaults', a);
    deps.shSync('killall', ['Dock']);
    hidden = false; deps.setBackup(null); deps.guard(null); log('macOS Dock restored (quit)');
    return true;
  }
  // macOS or System Settings can bring the Dock back (after sleep, say): hide it again
  async function recheck() {
    if (!hidden) return;
    const ok = isHidden(await deps.sh('defaults', ['read', DOMAIN, 'autohide']), await deps.sh('defaults', ['read', DOMAIN, 'autohide-delay']));
    if (!ok) await hide(edgeNow || 'bottom');
  }
  return { hide, restore, restoreSync, recheck, get hidden() { return hidden; }, get edge() { return edgeNow; } };
}
module.exports = { KEYS, wanted, restoreCommands, hideCommands, isHidden, MacDock };
