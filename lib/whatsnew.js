// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.4.0',
  items: [
    { icon: 'lid', text: 'The glass fold: close your MacBook and your desktop seems to stay where it was while the glass tilts away over it, frosting and darkening. Open the lid and it is gone; nothing is saved' },
    { icon: 'shield', text: 'It needs Screen Recording once, for one picture of your screen as the lid starts to close: Settings, Look and motion, Lid. Until then the ink fold plays' },
    { icon: 'spark', text: 'The lid sensor is found on more MacBooks, the newest MacBook Pro included. Macs without one play it as you open the lid' },
    { icon: 'dock', text: 'A floating shelf on glass paper, with a soft shadow beneath, a baseline and bigger icons. Prefer it flush? Settings, Shelf, Classic' },
    { icon: 'apps', text: 'A richer name label, an emerald pill under the app in front, the clock in serif, and finer gauges' },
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
