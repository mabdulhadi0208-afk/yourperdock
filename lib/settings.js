// YourperDock settings: the defaults, the clean-up every load and every import goes through, and export. Pure, unit tested.
const path = require('path');
const os = require('os');

const IS_WIN = process.platform === 'win32';
const DEFAULT_PINS = ['/System/Library/CoreServices/Finder.app', '/Applications/Safari.app', '/System/Applications/Messages.app',
  '/System/Applications/Mail.app', '/System/Applications/Music.app', '/System/Applications/Notes.app', '/System/Applications/Calendar.app',
  '/System/Applications/System Settings.app'];

const DEFAULTS = {
  edge: 'bottom',            // bottom | left | right
  display: 'primary',        // primary | all | <display id>
  size: 56,                  // icon size at rest, CSS px (1.4: 56 for new installs, was 48)
  magnify: true,
  magnification: 1.7,        // peak scale under the pointer
  autohide: true,            // 1.3: on by default, and turned on once for everyone who updates (migrate)
  hideDelay: 200,            // 1.3: ms after the pointer leaves before the dock slides away: 0, 200, 500 or 1000
  haptics: true,             // 1.3: Force Touch trackpad taps through the helper (macOS plays them only while you touch the trackpad)
  hideMacDock: false,        // hide Apple's Dock while YourperDock runs (always restored on quit or crash)
  macDockConfirmed: false,
  keepClear: false,          // keep zoomed windows above the dock (Accessibility)
  theme: 'auto',             // paper | ink | auto
  shelfStyle: 'floating',    // 1.4: floating (lifted off the edge, glass paper) | classic (flush, as in 1.3)
  sounds: true,
  motion: 'jelly',           // jelly | calm | off
  recents: true,             // a few recently used apps after the pinned ones
  pinned: DEFAULT_PINS,
  stacks: [{ path: '~/Downloads', view: 'fan' }],
  trash: true,
  spaces: false,             // 1.1: a strip of your desktops (Spaces) on the dock, the current one marked
  lidAnimation: true,        // 1.2: the fold when a MacBook's lid closes (does nothing on Macs without the hinge sensor)
  widgets: { clock: true, battery: false, volume: false, media: false },
  shortcuts: { toggle: 'Alt+Command+D', focus: 'Alt+Command+F', settings: 'Alt+Command+,' },
  updater: { auto: true, popup: true },
  launchAtLogin: false,
};
// kept on this Mac, never exported or imported
const LOCAL = ['macDockBackup', 'macDockConfirmed', 'introSeen', 'whatsNewSeen', 'recentApps', 'autohide13'];
const HIDE_DELAYS = [0, 200, 500, 1000];

const clamp = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const isPathish = (p) => typeof p === 'string' && p.length > 1 && p.length < 1024 && !p.includes('\0');
const ACCEL = /^((Command|Cmd|CommandOrControl|Control|Ctrl|Alt|Option|Shift)\+){1,4}([A-Z0-9]|F[1-9]|F1[0-9]|[,./;'\[\]\-=`]|Space|Up|Down|Left|Right)$/i;

// Every known key, cleaned and clamped; anything unknown is dropped. Used on load and on import.
function sanitize(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const D = DEFAULTS, s = {};
  s.edge = oneOf(raw.edge, ['bottom', 'left', 'right'], D.edge);
  s.display = raw.display === 'all' || raw.display === 'primary' ? raw.display : (Number.isInteger(raw.display) ? raw.display : D.display);
  s.size = Math.round(clamp(raw.size, 28, 96, D.size));
  s.magnify = raw.magnify === undefined ? D.magnify : !!raw.magnify;
  s.magnification = Math.round(clamp(raw.magnification, 1.1, 2.4, D.magnification) * 100) / 100;
  for (const k of ['autohide', 'haptics', 'hideMacDock', 'macDockConfirmed', 'keepClear', 'sounds', 'recents', 'trash', 'spaces', 'lidAnimation', 'launchAtLogin']) s[k] = raw[k] === undefined ? D[k] : !!raw[k];
  { const d = Number(raw.hideDelay); s.hideDelay = HIDE_DELAYS.includes(d) ? d : D.hideDelay; }
  s.theme = oneOf(raw.theme, ['paper', 'ink', 'auto'], D.theme);
  s.motion = oneOf(raw.motion, ['jelly', 'calm', 'off'], D.motion);
  s.shelfStyle = oneOf(raw.shelfStyle, ['floating', 'classic'], D.shelfStyle);
  s.pinned = Array.isArray(raw.pinned) ? [...new Set(raw.pinned.filter(isPathish))].slice(0, 60) : [...D.pinned];
  s.stacks = Array.isArray(raw.stacks) ? raw.stacks.filter(x => x && isPathish(x.path)).slice(0, 8).map(x => ({ path: x.path, view: oneOf(x.view, ['fan', 'grid'], 'fan') })) : D.stacks.map(x => ({ ...x }));
  const w = raw.widgets && typeof raw.widgets === 'object' ? raw.widgets : {};
  s.widgets = {}; for (const k of Object.keys(D.widgets)) s.widgets[k] = w[k] === undefined ? D.widgets[k] : !!w[k];
  const sc = raw.shortcuts && typeof raw.shortcuts === 'object' ? raw.shortcuts : {};
  s.shortcuts = {}; for (const k of Object.keys(D.shortcuts)) s.shortcuts[k] = typeof sc[k] === 'string' && (sc[k] === '' || ACCEL.test(sc[k])) ? sc[k] : D.shortcuts[k];
  const u = raw.updater && typeof raw.updater === 'object' ? raw.updater : {};
  s.updater = { auto: u.auto === undefined ? true : !!u.auto, popup: u.popup === undefined ? true : !!u.popup, skipped: typeof u.skipped === 'string' ? u.skipped : null };
  // local state rides along on load (sanitize(file)), but import strips it first
  if (raw.macDockBackup && typeof raw.macDockBackup === 'object') { const b = {}; for (const [k, v] of Object.entries(raw.macDockBackup)) if (/^[a-z-]{2,30}$/.test(k) && typeof v === 'string' && v.length < 200) b[k] = v; s.macDockBackup = b; }
  else s.macDockBackup = null;
  s.introSeen = !!raw.introSeen;
  s.whatsNewSeen = typeof raw.whatsNewSeen === 'string' ? raw.whatsNewSeen : null;
  s.autohide13 = !!raw.autohide13;
  s.recentApps = Array.isArray(raw.recentApps) ? raw.recentApps.filter(isPathish).slice(0, 3) : [];
  return s;
}

function exportSettings(s, version) {
  const out = { app: 'YourperDock', version: String(version || ''), exported: new Date().toISOString(), settings: {} };
  for (const [k, v] of Object.entries(sanitize(s))) if (!LOCAL.includes(k)) out.settings[k] = v;
  return out;
}
// Returns the merged settings, or throws a plain-words error.
function importSettings(current, file) {
  let o = file; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { throw new Error('That file is not a YourperDock settings file.'); } }
  if (!o || o.app !== 'YourperDock' || !o.settings || typeof o.settings !== 'object') throw new Error('That file is not a YourperDock settings file.');
  const incoming = { ...o.settings }; for (const k of LOCAL) delete incoming[k];
  const keep = {}; for (const k of LOCAL) keep[k] = current[k];
  return sanitize({ ...sanitize(incoming), ...keep });
}
// 1.3: auto-hide is on by default, and turned on ONCE for everyone updating from 1.2 or earlier (said in What's new).
// After that their choice stands. Returns true when it changed something (the caller saves).
function migrate(s) {
  if (s.autohide13) return false;
  s.autohide = true; s.autohide13 = true; return true;
}
const expand = (p) => (p.startsWith('~/') || p === '~' ? path.join(os.homedir(), p.slice(1)) : p);

module.exports = { DEFAULTS, LOCAL, HIDE_DELAYS, migrate, sanitize, exportSettings, importSettings, expand, IS_WIN };
