// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.5.1',
  items: [
    { icon: 'apps', text: 'Choose your apps: Settings, Apps and stacks, Apps in the dock lists every app your dock keeps. Drag a row to move it, or remove it with Undo' },
    { icon: 'spark', text: 'Add apps opens a sheet with everything installed on your Mac and a search, and Reset to my Mac\'s Dock copies the macOS Dock without ever changing it' },
    { icon: 'dock', text: 'Right-click the dock for Choose Apps..., and Keep in Dock or Remove from Dock on any app. Apps you open that are not on your list still show up while they run' },
    { icon: 'lid', text: 'The lid animation finds the hinge sensor on the newest MacBook Pro: when macOS blocks it, Settings asks for Input Monitoring instead of saying it is not available, and the lid follows once you allow it' },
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
