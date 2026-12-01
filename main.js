// YourperDock: the main process. One dock window per display it shows on, the Settings window, the intro, the What's new
// film and the update card; the menu-bar icon; settings; the native helper; hiding and always restoring Apple's Dock.
// Speed rules: nothing here polls while the dock is hidden, every helper process starts on a worker thread (lib/procs.js),
// and every IPC handler is timed by the lag watch below.
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, shell, globalShortcut, nativeTheme, dialog, powerMonitor } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const { execFile, sh } = require('./lib/procs.js');
const Settings = require('./lib/settings.js');
const Apps = require('./lib/apps.js');
const Stacks = require('./lib/stacks.js');
const Native = require('./lib/native.js');
const { MacDock } = require('./lib/macdock.js');
const WhatsNew = require('./lib/whatsnew.js');
const DockApps = require('./lib/dockapps.js');
const Updater = require('./lib/updater.js');
const LidMath = require('./ui/lidmath.js');
const LiveUI = require('./lib/liveui.js');
const UIAPI = require('./lib/uiapi.js');
const IS_MAC = process.platform === 'darwin';
const TEST = !!process.env.YPD_TEST, SELFTEST = process.env.YPD_SELFTEST || '';
// 1.5, live UI updates (lib/liveui.js): every page loads through UI()/loadUI(), from the live interface bundle in
// userData/ui/<n> when there is a good one, else from the built-in ui/ folder.
let Live = null;
const UI = (f) => (Live ? Live.UI(f) : path.join(__dirname, 'ui', f));
const loadUI = (win, f, opts) => (Live ? Live.load(win, f, opts) : win.loadFile(UI(f), opts));
const PRELOAD = path.join(__dirname, 'preload.js');

/* ------------------------------------------------------------------ log (~/Library/Logs/YourperDock/yourperdock.log) */
let logFile = null; try { const d = app.getPath('logs'); fs.mkdirSync(d, { recursive: true }); logFile = path.join(d, 'yourperdock.log'); } catch {}
function log(...a) { const line = `[${new Date().toISOString()}] ${a.map(x => x instanceof Error ? (x.stack || x.message) : typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ')}\n`; try { if (logFile) fs.appendFileSync(logFile, line); } catch {} if (TEST) try { process.stderr.write(line); } catch {} }
process.on('uncaughtException', e => log('UNCAUGHT', e)); process.on('unhandledRejection', e => log('UNHANDLED', e));

/* ------------------------------------------------------------------ lag watch (from Surge 3.1.4): every IPC handler is timed and the
   main event loop is looked at once a second; anything that holds the main process for 100 ms or more is logged. */
const stats = { ipc: new Map(), stalls: [], current: '', spawnsMain: 0 };
const slowLogged = new Map();
function noteSlow(name, ms) { const n = Date.now(); if (ms < 100 || n - (slowLogged.get(name) || 0) < 10000) return; slowLogged.set(name, n); log(`lag: ${name} held the main process for ${Math.round(ms)} ms`); }
function timed(name, fn) { return function (...a) { const t0 = performance.now(), prev = stats.current; stats.current = name; try { return fn.apply(this, a); } finally { const ms = performance.now() - t0; stats.current = prev; const e = stats.ipc.get(name) || { n: 0, total: 0, max: 0 }; e.n++; e.total += ms; e.max = Math.max(e.max, ms); stats.ipc.set(name, e); noteSlow('ipc ' + name, ms); } }; }
{ const h = ipcMain.handle.bind(ipcMain), o = ipcMain.on.bind(ipcMain); ipcMain.handle = (ch, fn) => h(ch, timed(ch, fn)); ipcMain.on = (ch, fn) => o(ch, timed(ch, fn)); }
{ let last = performance.now(); const t = setInterval(() => { const n = performance.now(), late = n - last - 1000; last = n; if (late > 16) { stats.stalls.push(Math.round(late)); if (stats.stalls.length > 200) stats.stalls.shift(); noteSlow('main event loop (last: ' + (stats.current || 'timer') + ')', late); } }, 1000); t.unref?.(); }

/* ------------------------------------------------------------------ settings */
let S = Settings.sanitize({});
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() { let raw = {}; try { raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch {} S = Settings.sanitize(raw); if (Settings.migrate(S)) { log('1.3: auto-hide turned on (once, said in What is new)'); save(); } return raw; }
let saveT = null;
function saveNow() { clearTimeout(saveT); saveT = null; try { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); const tmp = settingsPath() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(S, null, 2)); fs.renameSync(tmp, settingsPath()); } catch (e) { log('save failed', e); } }
function save() { if (!saveT) saveT = setTimeout(saveNow, 250); }
function patch(p) {
  const before = S; const next = { ...S, ...p };
  for (const k of ['widgets', 'shortcuts', 'updater']) if (p[k]) next[k] = { ...S[k], ...p[k] };
  S = Settings.sanitize(next); save(); applySettings(before); return S;
}
const publicSettings = () => { const o = { ...S }; delete o.macDockBackup; return o; };
function broadcast(ch, payload) { for (const w of BrowserWindow.getAllWindows()) { if (!w.isDestroyed()) try { w.webContents.send(ch, payload); } catch {} } }

/* ------------------------------------------------------------------ Apple's Dock: hidden while we run, always back on quit or crash */
const macDock = MacDock({
  sh: (c, a) => (IS_MAC ? sh(c, a, { timeout: 5000 }) : Promise.resolve(null)),
  shSync: (c, a) => { if (!IS_MAC) return null; try { return String(require('child_process').execFileSync(c, a, { timeout: 4000, encoding: 'utf8' }) || '').trim(); } catch { return null; } },
  getBackup: () => S.macDockBackup, setBackup: (b) => { S.macDockBackup = b; saveNow(); },
  guard: (cmds) => { if (helper) helper.send({ cmd: 'guard', restore: cmds || [] }); },
  log: (m) => log('macdock:', m),
});
async function syncMacDock() {
  if (!IS_MAC && !process.env.YPD_HELPER) return;
  const want = S.hideMacDock && S.macDockConfirmed;
  if (want && (!macDock.hidden || macDock.edge !== S.edge)) await macDock.hide(S.edge);
  else if (!want && (macDock.hidden || S.macDockBackup)) await macDock.restore();
}
let cleaned = false;
// keepMacDock: YourperDock is restarting into an update. Apple's Dock stays hidden through the swap (the new copy finds the
// backup and keeps it hidden, so nothing flickers); if the new copy never starts, the swap script reopens this one, and
// the next start restores from the backup.
function cleanExit(keepMacDock) { if (cleaned) return; cleaned = true; if (keepMacDock !== true) { try { macDock.restoreSync(); } catch (e) { log('restore on quit failed', e); } } else log('restarting into an update: the macOS Dock stays hidden through the swap'); try { helper && helper.stop(); } catch {} saveNow(); }

/* ------------------------------------------------------------------ the native helper */
let helper = null, inFs = false, helperFps = 0, appsT = null, helperProtocol = 0, helperSpaces = false, helperLid = false;
function startHelper() {
  if (helper) return;
  helper = Native.Helper({ log: (m) => log(m), onEvent: (ev) => {
    if (!ev || typeof ev !== 'object') return;
    if (ev.ev === 'ready') { helperFps = ev.fps || 0; helperProtocol = ev.protocol || 0; helperSpaces = !!ev.spaces; helperLid = ev.lid === true && helperProtocol >= 4; if (!helperLid) setLidSupport(false); log('helper ready, protocol', ev.protocol, 'ax', ev.ax, 'fps', ev.fps); if (S.macDockBackup && macDock.hidden) helper.send({ cmd: 'guard', restore: require('./lib/macdock.js').restoreCommands(S.macDockBackup) }); sendZones(true); lastDropKey = ''; sendDropZones(); syncSpaces(); syncLid(); lastEdgeKey = ''; sendEdges(); }
    else if (ev.ev === 'fullscreen') { if (inFs !== !!ev.on) { inFs = !!ev.on; broadcastDock('dock:fullscreen', inFs); } }
    else if (ev.ev === 'apps') { clearTimeout(appsT); appsT = setTimeout(() => refreshApps('helper ' + ev.why), 120); }
    else if (ev.ev === 'guarded') log('helper guards the macOS Dock with', ev.n, 'commands');
    else if (ev.ev === 'spaces') { spacesNow = S.spaces ? Native.normSpaces(ev) : { ok: false, list: [] }; broadcastDock('spaces:update', spacesNow); }
    else if (ev.ev === 'spacego') { if (!ev.ok) { log('spaces: could not switch,', ev.why); broadcastDock('spaces:result', { ok: false, why: ev.why || 'failed' }); } }
    else if (ev.ev === 'filedrag') fileDragOver(ev.id == null ? null : ev.id);
    else if (ev.ev === 'lid') { if (typeof ev.supported === 'boolean') setLidSupport(ev.supported, ev.why, ev.access); if (Number.isFinite(ev.angle)) onLidAngle(ev.angle); }
    else if (ev.ev === 'lidclose') onLidClose(ev.why);
    else if (ev.ev === 'lidfx') onLidFx(ev);
    else if (ev.ev === 'lidprobe') log('lid: sensor candidates', JSON.stringify(ev.candidates || []), 'report', ev.report == null ? '-' : ev.report, ...(ev.manager != null ? ['manager', ev.manager, 'input monitoring', ev.access || '?', 'why', ev.why || '-'] : []));
    else if (ev.ev === 'edge') { const r = docks.get(ev.id); if (r && !r.win.isDestroyed() && !r.shown) try { r.win.webContents.send('dock:edge', true); } catch {} }
    else if (ev.ev === 'lidwake') onLidWake(ev.why);
  } });
  if (!helper.start()) helper = null;
}

/* ------------------------------------------------------------------ dock windows: one per display it shows on */
const docks = new Map();   // display id -> { win, display, shown, pill }
const CROSS = 620;          // the window's depth from the edge: room for magnification, labels, stacks and menus
function targetDisplays() {
  const all = screen.getAllDisplays(), prim = screen.getPrimaryDisplay();
  if (S.display === 'all') return all;
  if (Number.isInteger(S.display)) return [all.find(d => d.id === S.display) || prim];
  return [prim];
}
function boundsFor(d) {
  const b = d.bounds, wa = S.hideMacDock && S.macDockConfirmed ? b : d.workArea;
  const c = Math.min(CROSS, S.edge === 'bottom' ? wa.height : wa.width);
  if (S.edge === 'left') return { x: wa.x, y: wa.y, width: c, height: wa.height };
  if (S.edge === 'right') return { x: wa.x + wa.width - c, y: wa.y, width: c, height: wa.height };
  return { x: wa.x, y: wa.y + wa.height - c, width: wa.width, height: c };
}
function makeDock(d) {
  const win = new BrowserWindow({ ...boundsFor(d), show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, fullscreenable: false, backgroundColor: '#00000000', enableLargerThanScreen: true,
    // a Dock, not a window: a non-activating panel left out of Mission Control. No frameRate cap anywhere: requestAnimationFrame
    // runs at the display's own refresh rate (120 Hz ProMotion, 144 to 240 Hz external screens).
    // safe mode (after a launch that crashed) leaves out the panel type, the dock window level and the window add-on
    ...(IS_MAC && !safeMode ? { type: 'panel', hiddenInMissionControl: true } : {}),
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: false, spellcheck: false, backgroundThrottling: true } });
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
  try { win.setAlwaysOnTop(true, IS_MAC && !safeMode ? 'dock' : 'floating'); } catch { win.setAlwaysOnTop(true, 'floating'); }
  win.setIgnoreMouseEvents(true, { forward: true });
  loadUI(win, 'dock.html', { query: { display: String(d.id) } });
  const rec = { win, display: d, shown: true, pill: null, quiet: false };
  win.webContents.on('did-finish-load', () => { if (win.isDestroyed()) return; if (!rec.quiet && !hiddenByUser) win.showInactive(); if (!liveStarted) { liveStarted = true; Live && Live.start(8000); } if (!safeMode) Native.makeDock(win, true); refreshApps('load'); sendDropZones(); if (S.spaces) win.webContents.send('spaces:update', spacesNow);
    // 1.5.3: the page can say it is shown before this showInactive makes the window visible; the widgets must start anyway
    lastWidgetsKey = ''; updateTicks(); });
  win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) log('dock', msg); });
  win.on('closed', () => { if (docks.get(d.id) === rec) docks.delete(d.id); });
  docks.set(d.id, rec);
  return rec;
}
function placeDocks() {
  const want = targetDisplays(), ids = new Set(want.map(d => d.id));
  for (const [id, r] of docks) if (!ids.has(id)) { try { r.win.destroy(); } catch {} docks.delete(id); }
  for (const d of want) { const r = docks.get(d.id); if (!r) makeDock(d); else { r.display = d; const b = boundsFor(d); if (JSON.stringify(r.win.getBounds()) !== JSON.stringify(b)) r.win.setBounds(b, false); } }
  sendZones(true); sendDropZones(); sendEdges();
}
function broadcastDock(ch, p) { for (const r of docks.values()) if (!r.win.isDestroyed()) try { r.win.webContents.send(ch, p); } catch {} }
const dockFor = (e) => { for (const r of docks.values()) if (!r.win.isDestroyed() && r.win.webContents === e.sender) return r; return null; };
const anyShown = () => [...docks.values()].some(r => r.shown && r.win.isVisible());
let hiddenByUser = false;
function toggleDock() { hiddenByUser = !hiddenByUser; for (const r of docks.values()) { if (hiddenByUser) r.win.hide(); else r.win.showInactive(); } sendZones(true); sendDropZones(); sendEdges(); updateTicks(); }
let lastZone = '';
function sendZones(force) {
  if (!helper) return; const r = docks.get(screen.getPrimaryDisplay().id) || [...docks.values()][0]; if (!r || r.win.isDestroyed()) return;
  const [winX, winY] = r.win.getPosition(); const on = S.keepClear && !S.autohide && r.win.isVisible() && !!r.pill;
  const z = Native.zoneFor({ edge: S.edge, winX, winY, pill: r.pill, screen: r.display.bounds });
  const key = JSON.stringify([z, on]); if (!force && key === lastZone) return; lastZone = key;
  helper.send({ cmd: 'zone', ...z }); helper.send({ cmd: 'keepclear', on });
}

// 1.3: while a dock is hidden (auto-hide), the helper watches for the pointer touching that display's edge and says so, so
// the dock comes back even when the forwarded mouse moves do not reach its window. Shown docks: nothing is watched.
let lastEdgeKey = '';
function sendEdges() {
  if (!helper || helperProtocol < 5) return; const rects = [];
  for (const [id, r] of docks) { if (r.win.isDestroyed() || r.shown || hiddenByUser || !r.win.isVisible()) continue; const b = r.display.bounds; rects.push({ id, edge: S.edge, x: b.x, y: b.y, w: b.width, h: b.height }); }
  const key = JSON.stringify(rects); if (key === lastEdgeKey) return; lastEdgeKey = key; helper.send({ cmd: 'edges', rects });
}

/* ------------------------------------------------------------------ 1.1: Spaces, and file drags into the click-through dock */
let spacesNow = { ok: false, list: [] }, spacesAskAt = 0;
// the helper reports the desktops only while the strip is on (and whenever the Space changes); off, it does nothing
function syncSpaces() {
  if (!S.spaces) { spacesNow = { ok: false, list: [] }; broadcastDock('spaces:update', spacesNow); }
  if (helper) helper.send({ cmd: 'spaces', on: !!S.spaces });
}
// The dock window lets the pointer through except over the dock, and only forwarded mouse moves tell it where the pointer
// is. A drag from Finder sends none, so the helper says when a file drag is over a dock; that dock then catches the pointer
// until the drag leaves or ends, and the drop lands on the icon under it.
let lastDropKey = '';
function sendDropZones() {
  if (!helper) return; const rects = [];
  for (const [id, r] of docks) { if (r.win.isDestroyed() || !r.win.isVisible() || hiddenByUser) continue; const [winX, winY] = r.win.getPosition(); const z = Native.dropZone({ edge: S.edge, winX, winY, pill: r.pill, size: S.size }); if (z) rects.push({ id, ...z }); }
  const key = JSON.stringify(rects); if (key === lastDropKey) return; lastDropKey = key; helper.send({ cmd: 'dropzones', rects });
}
function fileDragOver(id) {
  for (const [did, r] of docks) {
    if (r.win.isDestroyed()) continue; const on = did === id;
    if (on && !r.fileDrag) { r.fileDrag = true; try { r.win.setIgnoreMouseEvents(false); } catch {} try { r.win.webContents.send('dock:filedrag', true); } catch {} }
    else if (!on && r.fileDrag) { r.fileDrag = false; try { r.win.setIgnoreMouseEvents(!r.over, { forward: true }); } catch {} try { r.win.webContents.send('dock:filedrag', false); } catch {} }
  }
}

/* ------------------------------------------------------------------ 1.1: per-app Open at Login (System Events login items) */
const loginCache = { list: null, at: 0, job: null };
let fakeLogin = null; try { if (TEST && process.env.YPD_FAKE_LOGIN) fakeLogin = JSON.parse(process.env.YPD_FAKE_LOGIN); } catch {}
const asq = (p) => '"' + String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
function loginItems(force) {
  if (fakeLogin) return Promise.resolve({ ok: true, list: [...fakeLogin] });
  if (!IS_MAC) return Promise.resolve({ ok: false, list: [] });
  if (!force && loginCache.list && Date.now() - loginCache.at < 30000) return Promise.resolve({ ok: true, list: loginCache.list });
  if (loginCache.job) return loginCache.job;
  loginCache.job = sh('osascript', ['-e', 'set AppleScript\'s text item delimiters to linefeed', '-e', 'tell application "System Events" to set p to path of every login item', '-e', 'return p as text'], { timeout: 8000 })
    .then(o => { loginCache.job = null; if (o == null) return { ok: false, list: [] }; loginCache.list = o.split('\n').map(x => x.trim().replace(/\/$/, '')).filter(Boolean); loginCache.at = Date.now(); return { ok: true, list: loginCache.list }; });
  return loginCache.job;
}
async function setLoginItem(p, on) {
  if (!okPath(p) || !/^\/.+\.app$/i.test(p)) return { ok: false };   // an app bundle, on every platform
  if (fakeLogin) { fakeLogin = fakeLogin.filter(x => x !== p); if (on) fakeLogin.push(p); return { ok: true, on: !!on, list: [...fakeLogin] }; }
  if (!IS_MAC) return { ok: false, why: 'mac' };
  const script = on ? `tell application "System Events" to make login item at end with properties {path:${asq(p)}, hidden:false}` : `tell application "System Events" to delete (every login item whose path is ${asq(p)})`;
  const r = await sh('osascript', ['-e', script], { timeout: 8000 });
  loginCache.list = null; const now = await loginItems(true);
  log('login item', on ? 'added' : 'removed', p, r == null ? '(failed)' : '');
  return { ok: r != null, on: now.list.includes(p), list: now.list };
}

/* ------------------------------------------------------------------ running apps, badges and recents, pushed to the docks */
let lastAppsKey = '', badgeAt = 0, badgesNow = {}, runningNow = null;
async function refreshApps(why) {
  if (!docks.size) return;
  const list = runningNow = await Apps.running().catch(() => []);
  if (Date.now() - badgeAt > 20000 && anyShown()) { badgeAt = Date.now(); badgesNow = await Apps.badges(list.map(a => a.pid)).catch(() => ({})); }
  const front = list.find(a => a.front);
  if (front && !S.pinned.includes(front.path) && !S.recentApps.includes(front.path)) { S.recentApps = [front.path, ...S.recentApps].slice(0, 3); save(); }
  const out = list.map(a => ({ path: a.path, name: a.name, bundleId: a.bundleId, pid: a.pid, front: !!a.front, badge: badgesNow[a.pid] || null }));
  const key = JSON.stringify(out) + S.recentApps.join();
  if (key === lastAppsKey && why !== 'load') return; lastAppsKey = key;
  broadcastDock('apps:update', { running: out, recent: S.recentApps });
}

/* ------------------------------------------------------------------ widgets: asked for only while a dock is on screen */
let tickT = null, lastBatt = 0, lastVol = 0, volNow = null, battNow = null, mediaNow = null, lastWidgetsKey = '';
function osa(script) { return sh('osascript', ['-e', script], { timeout: 2500 }); }
async function widgetTick(force) {
  if (!anyShown() || hiddenByUser) return;
  const w = S.widgets, t = Date.now(), data = {};
  if (w.battery && IS_MAC && (force || t - lastBatt > 60000)) { lastBatt = t; const o = await sh('pmset', ['-g', 'batt']); if (o) { const m = /(\d+)%;\s*([^;]+);\s*([^\s;]*)/.exec(o); if (m) battNow = { level: +m[1], state: m[2].trim(), remaining: /\d+:\d+/.test(m[3]) ? m[3] : null, source: /AC Power/.test(o) ? 'Power adapter' : 'Battery' }; } }
  if (w.volume && IS_MAC && (force || t - lastVol > 30000)) { lastVol = t; const v = await osa('output volume of (get volume settings)'); volNow = v == null || v === 'missing value' ? null : +v; }
  if (w.media && IS_MAC) { const run = helper && runningNow ? runningNow : await Apps.running();   // 1.5.3: the list the helper's app events keep fresh, not a new lsappinfo every 5 s
    mediaNow = null; for (const name of ['Spotify', 'Music']) if (run.some(a => a.name === name)) { const info = await osa(`tell application "${name}" to if player state is playing then return (name of current track) & "|" & (artist of current track) & "|playing" else return (name of current track) & "|" & (artist of current track) & "|paused"`); if (info) { const [n, a, st] = info.split('|'); mediaNow = { app: name, name: n, artist: a, playing: st === 'playing' }; break; } } }
  if (TEST && process.env.YPD_FAKE_WIDGETS) Object.assign(data, JSON.parse(process.env.YPD_FAKE_WIDGETS));
  else Object.assign(data, { battery: battNow, volume: volNow, media: mediaNow });
  // 1.5.3: only when something changed (or a dock asks): the same numbers every 5 s made every dock repaint its widgets
  const key = JSON.stringify(data); if (!force && key === lastWidgetsKey) return; lastWidgetsKey = key;
  broadcastDock('widgets:data', data);
}
function updateTicks() {
  const need = anyShown() && !hiddenByUser && (S.widgets.battery || S.widgets.volume || S.widgets.media);
  if (need && !tickT) { tickT = setInterval(() => widgetTick(false), 5000); widgetTick(true); }
  else if (!need && tickT) { clearInterval(tickT); tickT = null; }
  if (anyShown()) refreshApps('shown');
}

/* ------------------------------------------------------------------ IPC */
const isApp = Apps.isApp;
const okPath = (p) => typeof p === 'string' && p.length > 1 && p.length < 2048 && !p.includes('\0');
ipcMain.handle('settings:get', () => publicSettings());
ipcMain.handle('settings:set', (_e, p) => { if (!p || typeof p !== 'object') return publicSettings(); const clean = { ...p }; for (const k of Settings.LOCAL) if (k !== 'macDockConfirmed') delete clean[k]; delete clean.macDockBackup; patch(clean); return publicSettings(); });
ipcMain.handle('settings:reset', () => { const keep = {}; for (const k of Settings.LOCAL) keep[k] = S[k]; const before = S; S = Settings.sanitize(keep); save(); applySettings(before); return publicSettings(); });
ipcMain.handle('settings:export', async () => {
  const data = JSON.stringify(Settings.exportSettings(S, app.getVersion()), null, 2);
  if (TEST) return { ok: true, data };
  const r = await dialog.showSaveDialog(settingsWin || undefined, { defaultPath: path.join(app.getPath('downloads'), 'YourperDock settings.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { ok: false }; await fs.promises.writeFile(r.filePath, data); return { ok: true, file: r.filePath };
});
ipcMain.handle('settings:import', async (_e, text) => {
  try {
    if (typeof text !== 'string') { const r = await dialog.showOpenDialog(settingsWin || undefined, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }); if (r.canceled || !r.filePaths[0]) return { ok: false }; text = await fs.promises.readFile(r.filePaths[0], 'utf8'); }
    const before = S; S = Settings.importSettings(S, text); save(); applySettings(before); return { ok: true, settings: publicSettings() };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, lid: lidSupported, lidfx: lidState(), fps: Math.round(screen.getPrimaryDisplay().displayFrequency || helperFps || 60), helper: !!helper, displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, label: d.label || `Display ${i + 1}`, primary: d.id === screen.getPrimaryDisplay().id, size: `${d.size.width} x ${d.size.height}`, hz: Math.round(d.displayFrequency || 60) })) }));
ipcMain.handle('apps:running', () => Apps.running());
ipcMain.handle('apps:installed', () => Apps.installed());
ipcMain.handle('apps:icon', (_e, p) => (okPath(p) ? Apps.icon(p, path.join(app.getPath('userData'), 'icons'), app) : null));
const THUMB_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
async function imageThumb(p) {
  const type = THUMB_EXT[path.extname(String(p)).toLowerCase()]; if (!type) return null;
  // 1.5.3: a file URL, not the picture itself as base64 (up to 5 MB a file through IPC, encoded on the main thread and
  // kept for good by the dock). The dock page is a file: page and its CSP allows file: images, so Chromium decodes it
  // off the main thread, at the size it is drawn, and drops it when it is no longer shown.
  try { const st = await fs.promises.stat(p); if (!st.isFile() || st.size > 64 * 1024 * 1024) return null; return require('url').pathToFileURL(p).href.replace(/["'()\\]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()); } catch { return null; }
}
// 1.2.2: never on macOS. app.getFileIcon asks AppKit for the icon from Chromium's thread pool, and on macOS 27 that
// trips a hard crash a second after launch (the Downloads stack asks for its icons at once). The dock draws its own file
// tiles instead (ui/dock.js fileTile), and pictures show their own thumbnail.
ipcMain.handle('file:icon', async (_e, p) => { if (!okPath(p)) return null; if (IS_MAC) return imageThumb(p); try { const i = await app.getFileIcon(p, { size: 'large' }); return i.isEmpty() ? null : i.toDataURL(); } catch { return null; } });
ipcMain.handle('stack:list', (_e, p) => (okPath(p) ? Stacks.list(p) : null));
ipcMain.handle('trash:count', () => Stacks.trashCount());
ipcMain.on('apps:open', (_e, p) => { if (!okPath(p)) return; if (IS_MAC) execFile('open', ['-a', p], (err) => err && execFile('open', [p], () => {})); else shell.openPath(p); });
ipcMain.on('apps:toggle', (_e, a) => { if (!a) return; if (helper && Number.isInteger(a.pid)) helper.send({ cmd: 'toggle', pid: a.pid }); else if (IS_MAC && okPath(a.path)) execFile('open', ['-a', a.path], () => {}); });
ipcMain.on('apps:cycle', (_e, pid, dir) => { if (helper && Number.isInteger(pid)) helper.send({ cmd: 'cycle', pid, dir: dir < 0 ? -1 : 1 }); });
ipcMain.on('apps:newwin', (_e, a) => { if (!a) return; if (helper && Number.isInteger(a.pid)) helper.send({ cmd: 'newwin', pid: a.pid }); else if (IS_MAC && okPath(a.path)) execFile('open', ['-n', '-a', a.path], () => {}); });
ipcMain.on('apps:quit', (_e, a) => { if (!a) return; if (Number.isInteger(a.pid) && a.pid > 1) { try { process.kill(a.pid, 'SIGTERM'); } catch {} } });
ipcMain.on('apps:forcequit', (_e, pid) => { if (Number.isInteger(pid) && pid > 1) { try { process.kill(pid, 'SIGKILL'); } catch {} } });
ipcMain.on('apps:reveal', (_e, p) => { if (okPath(p)) shell.showItemInFolder(Settings.expand(p)); });
ipcMain.on('apps:openwith', (_e, p, files) => { if (!isApp(p) || !Array.isArray(files)) return; const fl = files.filter(okPath).slice(0, 50); if (IS_MAC) execFile('open', ['-a', p, ...fl], () => {}); });
ipcMain.on('file:open', (_e, p) => { if (okPath(p)) shell.openPath(Settings.expand(p)); });
ipcMain.handle('file:trash', async (_e, files) => { let n = 0; for (const f of (Array.isArray(files) ? files : []).filter(okPath).slice(0, 50)) { try { await shell.trashItem(f); n++; } catch {} } broadcastDock('trash:changed'); return n; });
ipcMain.on('trash:open', () => { if (IS_MAC) execFile('open', [Stacks.trashDir()], () => {}); });
ipcMain.handle('trash:empty', async () => { if (!IS_MAC) return false; const r = await osa('tell application "Finder" to empty trash'); broadcastDock('trash:changed'); return r != null; });
ipcMain.on('widget:volume', (_e, v) => { v = Math.max(0, Math.min(100, Math.round(+v))); if (!Number.isFinite(v)) return; volNow = v; lastVol = Date.now(); if (IS_MAC) osa(`set volume output volume ${v}`); });
ipcMain.on('widget:media', (_e, cmd) => { if (!IS_MAC || !mediaNow) return; const verb = cmd === 'next' ? 'next track' : cmd === 'prev' ? 'previous track' : 'playpause'; osa(`tell application "${mediaNow.app}" to ${verb}`).then(() => setTimeout(() => widgetTick(true), 400)); });
ipcMain.on('widget:calendar', () => { if (IS_MAC) execFile('open', ['-a', 'Calendar'], () => {}); });
ipcMain.handle('widgets:now', () => widgetTick(true));
// the dock window: only the dock itself catches the pointer, the rest passes through to whatever is behind
ipcMain.on('dock:hover', (e, over) => { const r = dockFor(e); if (!r) return; r.over = !!over; if (!r.fileDrag) try { r.win.setIgnoreMouseEvents(!over, { forward: true }); } catch {}
  if (over && S.spaces && helper && Date.now() - spacesAskAt > 3000) { spacesAskAt = Date.now(); helper.send({ cmd: 'spaces' }); } });   // desktops added in Mission Control show up on the next visit
ipcMain.on('dock:rect', (e, pill) => { const r = dockFor(e); if (!r || !pill || !isFinite(pill.l + pill.t + pill.w + pill.h)) return; r.pill = pill; sendZones(); sendDropZones(); });
ipcMain.handle('spaces:now', () => spacesNow);
ipcMain.on('spaces:go', (_e, id) => { if (!Number.isInteger(id)) return; if (helper) helper.send({ cmd: 'spacego', id }); else broadcastDock('spaces:result', { ok: false, why: 'helper' }); });
// files dropped on a stack: moved into its folder, or copied with Option. Only into a folder that is one of the stacks.
let lastStackDrop = null;
ipcMain.handle('stack:drop', async (_e, dest, files, copy) => {
  if (!okPath(dest) || !Array.isArray(files)) return { ok: false };
  const st = (S.stacks || []).find(x => x.path === dest || Settings.expand(x.path) === Settings.expand(dest)); if (!st) return { ok: false, error: 'not a stack' };
  const res = await Stacks.dropInto(Settings.expand(st.path), files.filter(okPath).slice(0, 200), !!copy);
  if (res.ok) { lastStackDrop = res; broadcastDock('stack:changed', st.path); }
  log('stack drop', res.copy ? 'copied' : 'moved', res.done.length, 'into', st.path, res.failed ? `(${res.failed} failed)` : '');
  return { ok: res.ok, n: res.done.length, copy: res.copy, skipped: res.skipped, failed: res.failed, error: res.error || null, stack: st.path };
});
ipcMain.handle('stack:undo', async () => { const d = lastStackDrop; lastStackDrop = null; if (!d) return 0; const n = await Stacks.undoDrop(d, (f) => shell.trashItem(f)); for (const st of S.stacks || []) broadcastDock('stack:changed', st.path); return n; });
ipcMain.handle('login:items', () => loginItems(false));
ipcMain.handle('login:set', (_e, p, on) => setLoginItem(p, !!on));
ipcMain.on('dock:shown', (e, shown) => { const r = dockFor(e); if (!r) return; r.shown = !!shown;
  if (r.quiet && !shown) quietShown(r);
  else if (!shown && Live && Live.isStale(r.win)) setTimeout(() => refreshLive('the dock went to rest'), 600);
  updateTicks(); sendZones(); sendEdges(); });
ipcMain.handle('liveui:state', () => (Live ? Live.info() : { n: 0, live: false, builtIn: false, network: false }));
ipcMain.handle('liveui:builtin', (_e, on) => { if (!Live) return null; const r = Live.useBuiltIn(!!on); if (r.changed) { refreshLive('chosen in Settings', true); if (settingsWin && !settingsWin.isDestroyed()) loadUI(settingsWin, 'settings.html', { query: { s: 'about' } }); } return r; });
// 1.3: haptics through the helper (protocol 5): alignment, level or generic. Only with Settings, Haptic feedback on, and
// at most one alignment tap per 50 ms whatever the renderer asks. macOS plays them only while a finger is on a Force Touch trackpad.
const HAPTIC_KINDS = ['alignment', 'level', 'generic']; let hapticAt = 0;
function haptic(kind) {
  if (!S.haptics || !HAPTIC_KINDS.includes(kind) || !helper || helperProtocol < 5) return false;
  if (kind === 'alignment') { const n = Date.now(); if (n - hapticAt < 50) return false; hapticAt = n; }
  helper.send({ cmd: 'haptic', kind }); return true;
}
ipcMain.on('dock:haptic', (_e, kind) => haptic(kind));
ipcMain.on('dock:focus', (e, on) => { const r = dockFor(e) || [...docks.values()][0]; if (!r) return; try { if (on) { r.win.setFocusable(true); r.win.setIgnoreMouseEvents(false); r.win.focus(); } else { r.win.setFocusable(false); r.win.setIgnoreMouseEvents(!r.over && !r.fileDrag, { forward: true }); } } catch {} });   // 1.5.3: a dock still under the pointer keeps catching it
ipcMain.handle('dock:pin', (_e, p, index) => { if (!okPath(p)) return S.pinned; const pins = S.pinned.filter(x => x !== p); pins.splice(Number.isInteger(index) ? Math.max(0, Math.min(pins.length, index)) : pins.length, 0, p); patch({ pinned: pins }); return S.pinned; });
ipcMain.handle('dock:unpin', (_e, p) => { patch({ pinned: S.pinned.filter(x => x !== p) }); return S.pinned; });
// 1.5.1: choosing the dock's apps. The list is YourperDock's own (S.pinned; Settings adds, removes and reorders it through
// settings:set). Reset to my Mac's Dock reads Apple's list once (`defaults read`, no permission) and copies it, Finder
// first; it never writes to the macOS Dock. If that list cannot be read, the standard apps come back instead.
async function resetToMacDock() {
  const r = IS_MAC || process.env.YPD_FAKE_MACDOCK != null ? await DockApps.readMacDock(sh) : { ok: false, list: [] };
  const before = [...S.pinned]; patch({ pinned: r.ok ? r.list : [...Settings.DEFAULTS.pinned] });
  log('apps: reset to', r.ok ? "the Mac's Dock," : 'the standard apps (the Mac\'s Dock could not be read),', S.pinned.length, 'apps');
  return { ok: r.ok, pinned: S.pinned, before };
}
ipcMain.handle('dock:resetmac', () => resetToMacDock());
ipcMain.on('open:settings', (_e, sec) => openSettings(sec));
ipcMain.on('app:quit', () => app.quit());
ipcMain.on('open:external', (_e, u) => { if (/^https:\/\/(github\.com|getlumen\.info)\//.test(String(u))) shell.openExternal(u); });
ipcMain.handle('intro:data', () => ({ version: app.getVersion(), fps: Math.round(screen.getPrimaryDisplay().displayFrequency || 60) }));
ipcMain.on('intro:done', () => { S.introSeen = true; saveNow(); if (introWin && !introWin.isDestroyed()) introWin.destroy(); });
ipcMain.handle('whatsnew:data', () => WhatsNew.data(app.getVersion()));
ipcMain.on('whatsnew:done', () => { if (wnWin && !wnWin.isDestroyed()) wnWin.destroy(); });
ipcMain.on('whatsnew:play', () => playWhatsNew('replay'));
ipcMain.on('intro:play', () => playIntro('replay'));
ipcMain.handle('updater:action', (_e, name, arg) => { const a = Updater.actions[name]; return a ? a(arg) : null; });
ipcMain.on('update:height', (_e, h) => { if (!updWin || updWin.isDestroyed()) return; const b = updWin.getBounds(), H = Math.max(160, Math.min(520, Math.ceil(+h || 300))); if (b.height !== H) updWin.setBounds({ ...b, height: H }, false); });
ipcMain.handle('macdock:confirm', async () => {
  if (S.macDockConfirmed) return true;
  const r = await dialog.showMessageBox(settingsWin || undefined, { type: 'question', buttons: ['Hide it', 'Keep the macOS Dock'], defaultId: 0, cancelId: 1, message: 'Hide the macOS Dock while YourperDock runs?',
    detail: 'Apple\'s Dock goes away while YourperDock runs. Your own Dock settings are saved first, and they come back exactly as they were when you turn this off or quit YourperDock, and even if YourperDock crashes.' });
  if (r.response !== 0) { patch({ hideMacDock: false }); return false; }
  patch({ macDockConfirmed: true, hideMacDock: true }); return true;
});
ipcMain.handle('dialog:folder', async () => { const r = await dialog.showOpenDialog(settingsWin || undefined, { properties: ['openDirectory'], defaultPath: os.homedir() }); return r.canceled ? null : r.filePaths[0] || null; });
ipcMain.on('lid:idle', (e) => { if (!lidWin || e.sender !== lidWin.webContents) return; if (lidPreviewing || !LidMath.wantsOverlay(lidAngle)) dropLid(); });
ipcMain.handle('lid:preview', () => lidPreview());
ipcMain.handle('lid:state', () => { if (helper && helperProtocol >= 6) { helper.send({ cmd: 'lidfx' }); if (lidWhy === 'permission') helper.send({ cmd: 'lid', check: true }); } return lidState(); });
ipcMain.handle('lid:grant', () => lidGrant());
ipcMain.handle('lid:grantinput', () => lidGrantInput());
ipcMain.handle('lag:stats', () => ({ ipc: Object.fromEntries(stats.ipc), stalls: stats.stalls, spawnsMain: stats.spawnsMain }));

/* ------------------------------------------------------------------ the lid fold (1.2) */
// The helper reads the MacBook's hinge angle (protocol 4) only while Settings, Lid animation is on. Under LidMath.SHOW
// degrees a click-through overlay opens on the built-in display and folds shut with the lid (ui/lid.html); when the lid
// opens again the fold parts, the page says it is idle, and the window is destroyed: nothing sits on screen at rest.
let lidSupported = IS_MAC ? null : false, lidAngle = null, lidWin = null, lidPreviewing = false, lidGuardT = null;
// 1.5.1: why the sensor is not read (nodevice, read, permission: Input Monitoring is missing) and the Input Monitoring
// state the helper last reported. With permission Settings offers Allow Input Monitoring instead of "Not available".
let lidWhy = '', lidAccess = '';
function setLidSupport(v, why, access) {
  v = !!v; const w = v ? '' : String(why || ''), acc = typeof access === 'string' ? access : lidAccess;
  const whyChanged = w !== lidWhy || acc !== lidAccess; lidWhy = w; lidAccess = acc;
  if (lidSupported === v && !whyChanged) return;
  const was = lidSupported; lidSupported = v;
  if (was !== v || whyChanged) log('lid: angle sensor', v ? 'found' : w === 'permission' ? `needs Input Monitoring (${acc || 'not granted'})` : 'not available' + (w ? ' (' + w + ')' : ''));
  if (was !== v) broadcast('lid:support', v);
  if (whyChanged) broadcast('lid:fx', lidState());
  if (!v && !lidPreviewing) dropLid();
}
// 1.5.1: ask macOS for Input Monitoring (the helper calls IOHIDRequestAccess and opens the pane), then it looks again
function lidGrantInput() {
  if (!helper || helperProtocol < 6) return false;
  helper.send({ cmd: 'lid', grant: true }); log('lid: asked for Input Monitoring'); return true;
}
function syncLid() { if (helper && helperLid) helper.send({ cmd: 'lid', on: !!S.lidAnimation }); if (helper && helperProtocol >= 6) helper.send({ cmd: 'lidfx', on: !!S.lidAnimation }); if (!S.lidAnimation && !lidPreviewing) dropLid(); }
// 1.4, the glass fold: the helper plays it natively (a snapshot of the screen that seems to stay put while the glass tilts
// away, frosting and darkening) when it can: macOS 14, the built-in screen, Screen Recording allowed. Otherwise the 1.2 ink
// fold below plays, and Settings offers Grant Screen Recording. lidFx is what the helper last said.
let lidFx = { native: false, why: 'helper', sensor: null };
const lidState = () => ({ supported: lidSupported, native: !!lidFx.native, why: lidFx.why || '', sensor: lidFx.sensor == null ? lidSupported : !!lidFx.sensor, lidWhy, access: lidAccess });
function onLidFx(ev) {
  if (typeof ev.native === 'boolean') { const was = lidFx.native; lidFx = { native: ev.native, why: ev.why || '', sensor: typeof ev.sensor === 'boolean' ? ev.sensor : lidFx.sensor };
    if (was !== ev.native || !onLidFx.said) { onLidFx.said = true; log('lid: glass fold', ev.native ? 'ready' : 'not here (' + (ev.why || '?') + '), the ink fold plays instead'); }
    if (ev.native && lidWin && !lidPreviewing) dropLid(); broadcast('lid:fx', lidState()); return; }
  if (ev.state) log('lid: glass fold', ev.state, ev.mode || '', ev.why || '');
  if (ev.state === 'start' && ev.mode === 'ink') { lidFx = { ...lidFx, native: false, why: ev.why || lidFx.why }; broadcast('lid:fx', lidState()); if (Number.isFinite(lidAngle)) onLidAngle(lidAngle); }
  if (ev.state === 'preview' && ev.ok === false) inkPreview();
}
const glassOn = () => !!(lidFx.native && helper && helperProtocol >= 6);
function lidGrant() {
  if (helper && helperProtocol >= 6) helper.send({ cmd: 'lidfx', grant: true });
  if (IS_MAC && !TEST) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture').catch(() => {});
  log('lid: asked for Screen Recording'); return true;
}
function lidDisplay() { return screen.getAllDisplays().find(d => d.internal) || screen.getPrimaryDisplay(); }
function ensureLid(query) {
  if (lidWin && !lidWin.isDestroyed()) return lidWin;
  const b = lidDisplay().bounds;
  const win = lidWin = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, fullscreenable: false, enableLargerThanScreen: true, show: false, backgroundColor: '#00000000', webPreferences: { preload: PRELOAD, contextIsolation: true, backgroundThrottling: false } });
  try { win.setIgnoreMouseEvents(true); win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); win.setAlwaysOnTop(true, 'screen-saver'); } catch {}
  loadUI(win, 'lid.html', { query: { ...query, ...(S.motion === 'off' ? { motion: 'off' } : {}) } });
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
  win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) log('lid', msg); });
  win.on('closed', () => { if (lidWin === win) { lidWin = null; lidPreviewing = false; } });
  return win;
}
function dropLid() { clearTimeout(lidGuardT); lidGuardT = null; const w = lidWin; lidWin = null; lidPreviewing = false; if (w && !w.isDestroyed()) w.destroy(); }
const lidSend = (ch, m) => { if (lidWin && !lidWin.isDestroyed()) try { lidWin.webContents.send(ch, m); } catch {} };
// a fold left open after the lid is back up goes on its own, even if the page never says it is idle
function lidGuard(ms) { clearTimeout(lidGuardT); lidGuardT = setTimeout(() => { lidGuardT = null; if (!lidPreviewing && !LidMath.wantsOverlay(lidAngle)) dropLid(); }, ms); lidGuardT.unref?.(); }
function onLidAngle(a) {
  lidAngle = a; if (!S.lidAnimation || lidPreviewing || lidSupported === false || glassOn()) return;
  if (LidMath.wantsOverlay(a)) { clearTimeout(lidGuardT); lidGuardT = null; if (!lidWin) ensureLid({ a: String(a) }); else lidSend('lid:angle', { angle: a }); }
  else if (lidWin) { lidSend('lid:angle', { angle: a }); lidGuard(2500); }
}
function onLidClose(why) { if (!S.lidAnimation || lidSupported === false || lidPreviewing || glassOn()) return; log('lid: closed', why); ensureLid({ a: '0' }); lidSend('lid:close'); }
function onLidWake(why) { if (!lidWin || lidPreviewing) return; log('lid: wake', why); lidSend('lid:angle', { reopen: true }); lidGuard(3000); }
// Preview: the glass fold on the real overlay when the helper can play it, else the ink fold
function lidPreview() { if (glassOn()) { dropLid(); helper.send({ cmd: 'lidfx', preview: true }); return { glass: true }; } return inkPreview(); }
function inkPreview() { dropLid(); lidPreviewing = true; ensureLid({ preview: '1' }); clearTimeout(lidGuardT); lidGuardT = setTimeout(dropLid, LidMath.PREVIEW_MS + 4000); lidGuardT.unref?.(); return true; }

/* ------------------------------------------------------------------ windows: Settings, intro, What's new, update card */
let settingsWin = null, introWin = null, wnWin = null, updWin = null;
function openSettings(section) {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); if (section) settingsWin.webContents.send('settings:section', section); return settingsWin; }
  settingsWin = new BrowserWindow({ width: 860, height: 620, minWidth: 760, minHeight: 520, show: false, title: 'YourperDock Settings', backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d0c0a' : '#f6f3ed',
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } } : {}),
    webPreferences: { preload: PRELOAD, contextIsolation: true, spellcheck: false } });
  loadUI(settingsWin, 'settings.html', { query: section ? { s: section } : {} });
  settingsWin.once('ready-to-show', () => { if (!SELFTEST && !TEST) { settingsWin.show(); settingsWin.focus(); } else settingsWin.showInactive(); });
  settingsWin.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) log('settings', msg); });
  settingsWin.on('closed', () => (settingsWin = null));
  return settingsWin;
}
function filmWindow(file, query) {
  const d = screen.getPrimaryDisplay().workArea, w = Math.min(980, d.width - 40), h = Math.min(620, d.height - 40);
  const win = new BrowserWindow({ width: w, height: h, x: Math.round(d.x + d.width / 2 - w / 2), y: Math.round(d.y + d.height / 2 - h / 2), frame: false, transparent: true, hasShadow: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, show: false, backgroundColor: '#00000000', webPreferences: { preload: PRELOAD, contextIsolation: true } });
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); win.setAlwaysOnTop(true, 'screen-saver'); } catch {}
  loadUI(win, file, { query });
  win.once('ready-to-show', () => { if (win.isDestroyed()) return; win.show(); if (!TEST) win.focus(); });
  win.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 2) log(file, msg); });
  // a film can never be left on screen: if the page does not finish on its own, the window goes
  const guard = setTimeout(() => { if (!win.isDestroyed()) { log(file, 'guard closed the film'); win.destroy(); } }, 120000); guard.unref?.();
  win.on('closed', () => clearTimeout(guard));
  return win;
}
function playIntro(why) { if (introWin && !introWin.isDestroyed()) { introWin.show(); return; } introWin = filmWindow('intro.html', { why }); introWin.on('closed', () => { introWin = null; S.introSeen = true; saveNow(); }); log('intro: playing', why); }
function playWhatsNew(why) { if (wnWin && !wnWin.isDestroyed()) { wnWin.show(); return; } S.whatsNewSeen = app.getVersion(); saveNow(); wnWin = filmWindow('whatsnew.html', { why }); wnWin.on('closed', () => (wnWin = null)); log('whatsnew: playing', why); }
function showCard() {
  if (updWin && !updWin.isDestroyed()) { if (!updWin.isVisible()) updWin.showInactive(); return; }
  const d = screen.getPrimaryDisplay().workArea, w = 640, h = 320;
  updWin = new BrowserWindow({ width: w, height: h, x: Math.round(d.x + d.width / 2 - w / 2), y: d.y + 14, frame: false, transparent: true, hasShadow: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: PRELOAD, contextIsolation: true } });
  try { updWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); updWin.setAlwaysOnTop(true, 'screen-saver'); } catch {}
  loadUI(updWin, 'update.html'); updWin.once('ready-to-show', () => updWin && !updWin.isDestroyed() && updWin.showInactive()); updWin.on('closed', () => (updWin = null));
}
function hideCard() { if (updWin && !updWin.isDestroyed()) updWin.hide(); }

/* ------------------------------------------------------------------ menu-bar icon and shortcuts */
let tray = null;
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: hiddenByUser ? 'Show YourperDock' : 'Hide YourperDock', accelerator: S.shortcuts.toggle || undefined, click: toggleDock },
    { label: 'Settings...', accelerator: 'Command+,', click: () => openSettings() },
    { type: 'separator' },
    { label: 'Check for Updates...', click: () => Updater.actions.check() },
    { label: 'What\'s New', click: () => playWhatsNew('menu') },
    { label: 'Replay the Intro', click: () => playIntro('menu') },
    { type: 'separator' },
    { label: 'Quit YourperDock', accelerator: 'Command+Q', click: () => app.quit() },
  ]);
}
function makeTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'trayTemplate.png')); if (IS_MAC) img.setTemplateImage(true);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img); tray.setToolTip('YourperDock');
  tray.on('click', () => tray.popUpContextMenu(trayMenu())); tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
}
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const sc = S.shortcuts, reg = (acc, fn) => { if (!acc) return; try { globalShortcut.register(acc, fn) || log('shortcut taken:', acc); } catch (e) { log('shortcut', acc, e.message); } };
  reg(sc.toggle, toggleDock); reg(sc.settings, () => openSettings());
  reg(sc.focus, () => { const r = docks.get(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id) || [...docks.values()][0]; if (r) { r.win.setFocusable(true); r.win.setIgnoreMouseEvents(false); r.win.focus(); r.win.webContents.send('dock:keyfocus'); } });
}

/* ------------------------------------------------------------------ applying settings */
function applySettings(before) {
  before = before || {};
  nativeTheme.themeSource = S.theme === 'paper' ? 'light' : S.theme === 'ink' ? 'dark' : 'system';
  if (before.edge !== S.edge || before.display !== S.display || before.hideMacDock !== S.hideMacDock || before.macDockConfirmed !== S.macDockConfirmed) placeDocks();
  if (JSON.stringify(before.shortcuts) !== JSON.stringify(S.shortcuts)) registerShortcuts();
  if (before.launchAtLogin !== S.launchAtLogin && IS_MAC && app.isPackaged) try { app.setLoginItemSettings({ openAtLogin: S.launchAtLogin }); } catch {}
  if (before.spaces !== S.spaces) syncSpaces();
  if (before.lidAnimation !== S.lidAnimation) syncLid();
  if (before.edge !== S.edge || before.size !== S.size) { lastDropKey = ''; setTimeout(sendDropZones, 400); }
  if (before.hideMacDock !== S.hideMacDock || before.edge !== S.edge || before.macDockConfirmed !== S.macDockConfirmed) syncMacDock().catch(e => log('macdock', e));
  broadcast('settings:update', publicSettings());
  updateTicks();
}

/* ------------------------------------------------------------------ 1.5: live UI updates (lib/liveui.js)
   A new interface bundle is used by every window that loads after it arrives. Docks at rest reload quietly: only a dock
   that auto-hide has tucked away (or that you hid) is reloaded, with its window see-through until the new page has tucked
   itself away too, so nothing moves on screen. A dock in use, or shown all the time, waits for its next natural load.
   Settings, the films, the update card and the lid overlay always wait for their next load. A bundle marked bad
   (lib/liveui.js, the launch guard) reloads its windows from the built-in interface at once. */
let liveStarted = false;
function reloadDock(r, quiet) {
  if (!r || r.win.isDestroyed()) return;
  r.over = false; r.quiet = !!quiet && !hiddenByUser;
  try { r.win.setIgnoreMouseEvents(true, { forward: true }); } catch {}
  if (r.quiet) { try { r.win.setOpacity(0); } catch {} clearTimeout(r.quietT); r.quietT = setTimeout(() => quietShown(r), 5000); r.quietT.unref?.(); }
  loadUI(r.win, 'dock.html', { query: { display: String(r.display.id) } });
}
function quietShown(r) { clearTimeout(r.quietT); if (!r.quiet) return; r.quiet = false; if (r.win.isDestroyed()) return; try { r.win.setOpacity(1); } catch {} if (!hiddenByUser) r.win.showInactive(); sendEdges(); }
function refreshLive(why, now) {
  if (!Live) return;
  for (const r of docks.values()) {
    if (r.win.isDestroyed() || !Live.isStale(r.win)) continue;
    const atRest = hiddenByUser || (r.shown === false && !r.over && !r.fileDrag && !r.win.isFocused());
    if (now || atRest) { log('live ui: reloading a dock', now ? '(' + why + ')' : 'at rest'); reloadDock(r, atRest); }
  }
}
function onLiveBad() {
  // the bad bundle's windows come back on the built-in interface right away
  for (const r of docks.values()) if (Live.isStale(r.win)) reloadDock(r, false);
  for (const w of [settingsWin, updWin, wnWin, introWin]) if (w && !w.isDestroyed() && Live.isStale(w)) { const u = new URL(w.webContents.getURL()); loadUI(w, path.basename(u.pathname), { query: Object.fromEntries(u.searchParams) }); }
  if (lidWin && Live.isStale(lidWin)) dropLid();
}

/* ------------------------------------------------------------------ launch guard (1.2.1)
   A marker is written before the dock windows are made and removed once they have been up for a few seconds. If it is
   still there at the next launch, that launch died while starting (a hard crash cannot be caught), so this launch starts
   in safe mode: plain floating windows without the panel type, the dock level or the native window add-on. After two
   clean launches in safe mode the full dock is tried once more; if that crashes too, safe mode stays. */
let safeMode = false;
const guardPath = () => path.join(app.getPath('userData'), 'launch-guard.json');
function launchGuardStart() {
  if (TEST || SELFTEST) return;
  try {
    let g = {}; try { g = JSON.parse(fs.readFileSync(guardPath(), 'utf8')) || {}; } catch {}
    if (g.starting) g.crashes = (g.crashes || 0) + 1;
    // one crash: safe mode for two launches, then the full dock is tried once more; a second crash keeps safe mode
    safeMode = (g.crashes || 0) >= 2 || ((g.crashes || 0) === 1 && (g.safeOk || 0) < 2);
    g.starting = true; g.at = Date.now();
    fs.mkdirSync(path.dirname(guardPath()), { recursive: true });
    fs.writeFileSync(guardPath(), JSON.stringify(g));
    log('launch guard', safeMode ? 'safe mode (the last launch crashed)' : 'normal', JSON.stringify(g));
  } catch (e) { log('launch guard', e); }
}
function launchGuardDone() {
  if (TEST || SELFTEST) return;
  try {
    let g = {}; try { g = JSON.parse(fs.readFileSync(guardPath(), 'utf8')) || {}; } catch {}
    if (safeMode) { g.safeOk = (g.safeOk || 0) + 1; g.starting = false; fs.writeFileSync(guardPath(), JSON.stringify(g)); }
    else fs.rmSync(guardPath(), { force: true });
  } catch (e) { log('launch guard', e); }
}

/* ------------------------------------------------------------------ boot */
if (!TEST && !app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => openSettings());
  if (IS_MAC && app.dock) app.dock.hide();
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => cleanExit()); app.on('will-quit', () => cleanExit());
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { cleanExit(); app.exit(0); });
  app.whenReady().then(async () => {
    const raw = loadSettings();
    log('boot', app.getVersion(), process.platform, process.arch, 'electron', process.versions.electron, TEST ? '(test)' : '');
    startHelper();
    // a backup left over means the last run ended without putting Apple's Dock back (and the helper could not either)
    if (S.macDockBackup && !(S.hideMacDock && S.macDockConfirmed)) { log('macdock: restoring a Dock left hidden by the last run'); await macDock.restore().catch(e => log(e)); }
    nativeTheme.themeSource = S.theme === 'paper' ? 'light' : S.theme === 'ink' ? 'dark' : 'system';
    launchGuardStart();
    const liveBase = (TEST || !app.isPackaged) ? process.env.YPD_LIVEUI_BASE : '';
    Live = LiveUI.create({ app, repo: UIAPI.REPO, bundled: __dirname, uiApi: UIAPI.UI_API, livePaths: UIAPI.LIVE_PATHS, required: UIAPI.REQUIRED, log,
      network: liveBase ? true : !(TEST || SELFTEST), base: liveBase || undefined, onReady: () => refreshLive('a new interface arrived'), onBad: () => onLiveBad() }).init();
    makeTray(); placeDocks(); registerShortcuts();
    setTimeout(launchGuardDone, 6000);
    screen.on('display-added', placeDocks); screen.on('display-removed', placeDocks); screen.on('display-metrics-changed', placeDocks);
    try { powerMonitor.on('resume', () => setTimeout(() => macDock.recheck().catch(() => {}), 1500)); powerMonitor.on('unlock-screen', () => setTimeout(() => macDock.recheck().catch(() => {}), 1500)); } catch {}
    syncMacDock().catch(e => log('macdock', e));
    Updater.start({ app, log, broadcast, showCard, hideCard, mod: () => ({ ...S.updater, pollSeconds: 1800 }), applyPatch: (p) => { if (p.modules?.updater) patch({ updater: p.modules.updater }); },
      setTray() {}, fireGlow() {}, notify(title, body) { try { const { Notification } = require('electron'); if (Notification.isSupported() && !TEST) new Notification({ title, body, silent: true }).show(); } catch {} },
      uiSound() {}, markCleanExit: () => cleanExit(true), whatsNewPending: () => WhatsNew.wantsWhatsNew(app.getVersion(), raw.whatsNewSeen) });
    // first launch: the intro; after an update: the What's new film (once)
    if (!SELFTEST && !process.env.YPD_NO_FILMS) {
      if (!S.introSeen) setTimeout(() => playIntro('first'), 900);
      else if (WhatsNew.wantsWhatsNew(app.getVersion(), S.whatsNewSeen)) setTimeout(() => playWhatsNew('update'), 2200);
    }
    if (SELFTEST === '1') selfTest();
  });
}

/* ------------------------------------------------------------------ the release gate's self test (YPD_SELFTEST=1) */
async function selfTest() {
  const out = []; const ok = (c, m) => out.push((c ? 'PASS ' : 'FAIL ') + m);
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
  try {
    ok(await until(() => docks.size > 0 && [...docks.values()].every(r => !r.win.webContents.isLoading()), 10000), 'dock window loaded');
    const r = [...docks.values()][0];
    ok(await until(async () => (await r.win.webContents.executeJavaScript('document.querySelectorAll("#row .slot").length').catch(() => 0)) > 0, 8000), 'dock shows its items');
    const sw = openSettings(); ok(await until(() => !sw.webContents.isLoading(), 8000), 'Settings loads');
    ok(await until(async () => !!(await sw.webContents.executeJavaScript('!!document.querySelector("nav button")').catch(() => false)), 5000), 'Settings draws its sections');
    sw.destroy();
    ok(typeof Updater.actions.state === 'function' && !!Updater.actions.state().current, 'updater answers');
    ok(WhatsNew.WHATS_NEW.items.length > 0, 'What\'s new has items');
    ok(typeof Stacks.dropInto === 'function' && Native.normSpaces({ ok: true, displays: [{ display: 'Main', spaces: [{ id: 1, n: 1, current: true }] }] }).ok && 'spaces' in S, '1.1 parts load (Spaces, stack drops)');
    // 1.1: a file drag over the dock makes the click-through window catch the pointer, then let it go again. On a Mac the
    // window add-on reads NSWindow.ignoresMouseEvents back, so this is the real window state, not our own bookkeeping.
    const [did, dr] = [...docks.entries()][0]; fileDragOver(did); await new Promise(r => setTimeout(r, 150)); const c1 = Native.catchesPointer(dr.win);
    fileDragOver(null); await new Promise(r => setTimeout(r, 150)); const c2 = Native.catchesPointer(dr.win);
    ok(IS_MAC ? c1 === true && c2 === false : c1 === null, `a file drag over the dock makes its window catch the pointer, and let it go after (${c1}, ${c2})`);
    if (IS_MAC) ok(await until(() => helperProtocol >= 3, 5000), `the helper speaks protocol 3 (${helperProtocol}; Spaces API ${helperSpaces ? 'found' : 'missing'})`);
    ok(LidMath.progress(120) === 0 && LidMath.progress(LidMath.CLOSED) === 1 && typeof lidPreview === 'function', `1.2 lid fold parts load (sensor ${lidSupported === true ? 'found' : lidSupported === false ? 'not on this Mac' : 'not asked yet'})`);
    if (IS_MAC) ok(await until(() => helperProtocol >= 4, 5000), `the helper speaks protocol 4 (${helperProtocol})`);
    if (IS_MAC) ok(await until(() => helperProtocol >= 6, 5000), `the helper speaks protocol 6, the glass fold (${helperProtocol}; glass ${lidFx.native ? 'ready' : 'not here: ' + lidFx.why})`);
    if (IS_MAC) ok(await until(() => helperProtocol >= 5, 5000), `the helper speaks protocol 5, haptics and the edge watch (${helperProtocol})`);
    ok(S.hideDelay === 200 || Settings.HIDE_DELAYS.includes(S.hideDelay), `1.3: auto-hide waits ${S.hideDelay} ms, haptics ${S.haptics ? 'on' : 'off'}`);
    ok(typeof loginItems === 'function' && typeof setLoginItem === 'function', 'login items are wired (not asked here: that would need the Automation prompt)');
    { const li = Live && Live.info(); ok(!!li && li.network === false && Live.root() === __dirname && /ui[\/\\]dock\.html$/.test(UI('dock.html')), `1.5: live UI updates are wired, offline in the self test, on the built-in interface (API ${UIAPI.UI_API})`); }
    const helperOk = !IS_MAC || !!helper; ok(helperOk, 'native helper started' + (helper ? '' : ' (not on this OS)'));
  } catch (e) { ok(false, 'self test crashed: ' + e.message); }
  const fails = out.filter(l => l.startsWith('FAIL')).length;
  for (const l of out) log('selftest', l);
  log(fails ? `selftest FAILED ${fails}` : 'selftest pass');
  try { process.stdout.write(out.join('\n') + '\n' + (fails ? 'SELFTEST FAILED\n' : 'SELFTEST PASS\n')); } catch {}
  cleanExit(); app.exit(fails ? 1 : 0);
}
module.exports = { _test: { toggleDock, imageThumb, get hiddenByUser() { return hiddenByUser; }, get Live() { return Live; }, resetToMacDock, lidGrantInput, get lidWhy() { return lidWhy; }, refreshLive, reloadDock, haptic, sendEdges, get helperProtocol() { return helperProtocol; }, get S() { return S; }, get spaces() { return spacesNow; }, fileDragOver, sendDropZones, docks, macDock, stats, refreshApps, playIntro, playWhatsNew, openSettings, showCard, Updater, cleanExit, get helper() { return helper; }, patch, get lidWin() { return lidWin; }, get lidSupported() { return lidSupported; }, get lidFx() { return lidState(); }, lidPreview, dropLid, lidGrant } };
