// 1.5.1: choosing the apps in the dock. YourperDock keeps its own list (settings.pinned) and never edits the macOS Dock;
// "Reset to my Mac's Dock" reads Apple's list once (`defaults read com.apple.dock persistent-apps`, no permission) and
// copies it, with Finder first as on every Mac. Pure parts are unit tested (test/unit.js, test/dockapps.js).
const FINDER = '/System/Library/CoreServices/Finder.app';

// the app paths in `defaults read com.apple.dock persistent-apps` (old-style plist text), in order. Each tile carries
// "_CFURLString" = "file:///Applications/Safari.app/"; (percent-encoded; older macOS also writes plain paths with
// _CFURLStringType 0). Anything that is not an .app (a folder, a URL tile) is skipped.
function parsePersistentApps(text) {
  const out = [];
  const re = /"?_CFURLString"?\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g; let m;
  while ((m = re.exec(String(text || '')))) {
    let u = m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    if (/^file:\/\//i.test(u)) { u = u.replace(/^file:\/\/(localhost)?/i, ''); try { u = decodeURIComponent(u); } catch { continue; } }
    // `defaults` writes non-ASCII as \Uxxxx
    u = u.replace(/\\U([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\/+$/, '');
    if (!u.startsWith('/') || !/\.app$/i.test(u) || u.includes('\0') || u.length > 1000) continue;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}
// the list YourperDock keeps after a reset: Finder, then the Mac's own apps (at most 60, like settings.sanitize)
function mirrorList(paths) {
  const list = [FINDER];
  for (const p of paths || []) if (typeof p === 'string' && !list.includes(p)) list.push(p);
  return list.slice(0, 60);
}
// move one app to a new place in the list (pure; the Settings list and the dock both reorder this way)
function moveApp(list, from, to) {
  const l = [...(list || [])]; if (from < 0 || from >= l.length) return l;
  const [x] = l.splice(from, 1); l.splice(Math.max(0, Math.min(l.length, to)), 0, x); return l;
}
// add apps the picker chose, keeping the order they were chosen in and skipping ones already there
function addApps(list, paths) {
  const l = [...(list || [])];
  for (const p of paths || []) if (typeof p === 'string' && !l.includes(p)) l.push(p);
  return l.slice(0, 60);
}
// read the Mac's Dock. sh(cmd, args) -> Promise<string|null>. Resolves { ok, list } (ok false: nothing could be read)
async function readMacDock(sh) {
  if (process.env.YPD_FAKE_MACDOCK != null) return { ok: !!process.env.YPD_FAKE_MACDOCK, list: mirrorList(parsePersistentApps(process.env.YPD_FAKE_MACDOCK)) };
  const out = await sh('defaults', ['read', 'com.apple.dock', 'persistent-apps']).catch(() => null);
  const apps = parsePersistentApps(out);
  return { ok: out != null && apps.length > 0, list: mirrorList(apps) };
}
module.exports = { FINDER, parsePersistentApps, mirrorList, moveApp, addApps, readMacDock };
