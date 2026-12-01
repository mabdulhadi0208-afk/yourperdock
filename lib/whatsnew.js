// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.5.3',
  items: [
    { icon: 'spark', text: 'Lighter on every frame: magnification restyles one layer per icon instead of each icon\'s whole insides, about a third of the work it was, so the swell stays smooth at 120 Hz' },
    { icon: 'down', text: 'The dock settles and hides when your pointer leaves it onto another display, instead of staying magnified with its name up' },
    { icon: 'dock', text: 'It always fits your screen: with many apps the icons shrink until the whole dock is on screen, and grow back when there is room' },
    { icon: 'stack', text: 'File drops find the dock again after you switch apps while it is hidden, a scroll on a stack opens it once, and stack pictures no longer travel as megabytes' },
    { icon: 'check', text: 'Fixes: the battery and volume widgets fill in at start, two quick Removes in Settings both stick, and the dock still takes clicks after keyboard focus ends' },
  ],
};
// plays when YourperDock runs the version WHATS_NEW describes (or a build of it) and that version has not been seen yet
function wantsWhatsNew(version, seen) {
  const v = String(version || ''), f = String(WHATS_NEW.version || ''), norm = x => x.replace(/(\.0)+$/, '');
  if (!v || !f || seen === v) return false;
  return norm(v) === norm(f) || v.startsWith(f + '.');
}
const data = (version) => ({ version, forVersion: WHATS_NEW.version, items: WHATS_NEW.items.map(i => ({ ...i })) });
module.exports = { WHATS_NEW, wantsWhatsNew, data };
