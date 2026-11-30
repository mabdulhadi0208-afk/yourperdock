// YourperDock's What's new: the film (ui/whatsnew.html) plays ONCE after YourperDock updates to a new version, and again from
// Settings, About. Standing rule (CLAUDE.md): every update rewrites WHATS_NEW with ONLY that version's changes and makes
// the film and the update card better than the last version. The update card's "What is new" list reads the same list.
const WHATS_NEW = {
  version: '1.2.1',
  items: [
    { icon: 'spark', text: 'YourperDock opens again on the newest macOS: it now runs on a much newer engine, the same one Lumen uses' },
    { icon: 'gear', text: 'A safe start: if a launch ever crashes, the next one opens a plain, steady dock instead of closing, then tries the full dock again later' },
    { icon: 'lid', text: 'If you could not open 1.2: the lid fold is here, with its switch and Preview in Settings, Look and motion, Lid' },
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
