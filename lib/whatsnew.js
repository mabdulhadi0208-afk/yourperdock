// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.3.0',
  items: [
    { icon: 'down', text: 'Auto-hide is now on, and quick: the dock slides away 0.2 seconds after you leave it and is back the instant you touch the screen edge. Change the wait, or turn it off, in Settings, Dock' },
    { icon: 'spark', text: 'Haptic feedback on a Force Touch trackpad: a light tap as the dock settles on each icon, a firmer one when you open an app, and one when a drag crosses into the dock or a stack and when it lands' },
    { icon: 'dock', text: 'A new shelf: a crisp hairline, one soft shadow and a baseline the icons stand on. They lift as they swell, on springs tuned for 120 Hz, and the name glides from icon to icon' },
    { icon: 'apps', text: 'Opening an app is a soft bounce, two at most, and its emerald dot breathes once. Icons give a little under your click' },
    { icon: 'stack', text: 'Stacks open with depth: the grid springs out of its own icon and the screen behind dims slightly' },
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
