// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.0.0',
  items: [
    { icon: 'dock', text: 'Meet YourperDock: a dock that swells under your pointer on real springs, at your display\'s full refresh rate' },
    { icon: 'apps', text: 'Running apps wear a dot, the app in front an emerald bar, and launching an app makes it hop' },
    { icon: 'stack', text: 'Stacks for Downloads and any folder, fanned out or as a grid, plus a Trash you can empty' },
    { icon: 'move', text: 'Drag to arrange, drag off to remove with Undo, and drop apps from Finder to keep them' },
    { icon: 'edge', text: 'Bottom, left or right, on one display or all of them, with a calm auto-hide' },
    { icon: 'gear', text: 'A calm Settings window with paper, ink and automatic themes, shortcuts, and export and import' },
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
