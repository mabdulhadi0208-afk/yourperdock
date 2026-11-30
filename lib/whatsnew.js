// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.2.0',
  items: [
    { icon: 'lid', text: 'The lid fold: close your MacBook and the screen folds shut along a hinge line, following the lid degree by degree, then says good night' },
    { icon: 'spark', text: 'Open the lid again and the fold parts and slides away, leaving nothing on screen' },
    { icon: 'gear', text: 'Turn it on or off in Settings, Look and motion, Lid, and press Preview to watch it on any Mac' },
    { icon: 'film', text: 'The intro and What\'s new now close the way the lid does, and the update card unfolds as it arrives' },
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
