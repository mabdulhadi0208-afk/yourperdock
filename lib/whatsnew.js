// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.1.0',
  items: [
    { icon: 'dock', text: 'Desktops on the dock: turn it on in Settings, Widgets to see your Spaces with the one you are on marked, and click one to go there' },
    { icon: 'stack', text: 'Drop files on a stack to move them into its folder, or hold Option to copy them, with Undo' },
    { icon: 'move', text: 'Drag a stack along the dock to reorder it, or drag it off to remove it' },
    { icon: 'spark', text: 'Whatever a file drag is over swells and says what will happen: Move to, Copy to, Open with, Move to Trash' },
    { icon: 'power', text: 'Open at Login for any app, from its right-click menu, under Options' },
    { icon: 'apps', text: 'Badge counts read more reliably, including large counts and dot badges' },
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
