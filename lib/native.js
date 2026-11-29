// YourperDock's native parts on macOS (from Surge 3.0.5's Dock): the window add-on (native/dockwin.mm) and the helper
// (native/ypd-dock.swift). Everything here is optional: if a part is missing or fails, the dock keeps working and nothing throws.
// The helper speaks JSON lines over stdin/stdout. Besides Surge's zone/keepclear/fullscreen it now:
//   - says when apps launch, quit or come to the front ({"ev":"apps"}), so the dock never polls for them
//   - (1.1) lists the desktops and switches between them, and says when a file drag is over a dock
//   - holds the way back for Apple's Dock ({"cmd":"guard","restore":[[defaults args]...]}) and runs it when stdin
//     closes, which is what happens when YourperDock quits, crashes or is killed
// YPD_HELPER (tests): a command line to run instead, e.g. "node test/fake-helper.js".
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const MAC = process.platform === 'darwin';

function nativeDir() {   // packaged: YourperDock.app/Contents/Resources/native ; from source: native/bin
  const packaged = process.resourcesPath ? path.join(process.resourcesPath, 'native') : null;
  return packaged && fs.existsSync(packaged) ? packaged : path.join(__dirname, '..', 'native', 'bin');
}
function helperPath() {  // packaged: next to the main binary (Contents/MacOS/ypd-dock)
  const next = path.join(path.dirname(process.execPath), 'ypd-dock');
  return fs.existsSync(next) ? next : path.join(__dirname, '..', 'native', 'bin', 'ypd-dock');
}
let addon, addonTried = false;
function loadAddon() {
  if (addonTried) return addon; addonTried = true;
  if (!MAC) return (addon = null);
  try { addon = require(path.join(nativeDir(), 'ypd-dockwin.node')); } catch { addon = null; }
  return addon;
}
// stationary in Mission Control, on every desktop (and in fullscreen Spaces when asked), skipped by Cmd+`, at the Dock's level
function makeDock(win, fullscreen) {
  const a = loadAddon(); if (!a || !win || win.isDestroyed()) return false;
  try { return a.makeDock(win.getNativeWindowHandle(), !!fullscreen) === true; } catch { return false; }
}

// 1.1: does the window catch the pointer (and file drops) right now? null when the add-on cannot say (not a Mac, or missing)
function catchesPointer(win) {
  const a = loadAddon(); if (!a || typeof a.catchesPointer !== 'function' || !win || win.isDestroyed()) return null;
  try { const v = a.catchesPointer(win.getNativeWindowHandle()); return typeof v === 'boolean' ? v : null; } catch { return null; }
}
function Helper({ onEvent = () => {}, log = () => {}, spawnFn = spawn, bin = null } = {}) {
  let proc = null, buf = '', restarts = 0, stopped = false; const last = {};
  const custom = process.env.YPD_HELPER ? process.env.YPD_HELPER.split(' ') : null;
  const cmd = bin ? [bin] : custom || [helperPath()];
  const send = (o) => { last[o.cmd] = o; try { if (proc && proc.stdin.writable) proc.stdin.write(JSON.stringify(o) + '\n'); } catch {} };
  function start() {
    if (stopped || proc) return false;
    if (!custom && !bin && (!MAC || !fs.existsSync(cmd[0]))) { if (MAC) log('dock helper missing: ' + cmd[0]); return false; }
    try { proc = spawnFn(cmd[0], cmd.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { log('dock helper failed to start: ' + e.message); proc = null; return false; }
    buf = '';
    proc.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { onEvent(JSON.parse(line)); } catch {} } });
    proc.on('error', () => {});
    proc.on('exit', (code) => { proc = null; if (stopped) return; log('dock helper exited ' + code);
      if (restarts++ < 3) setTimeout(() => { if (start()) for (const k of ['zone', 'keepclear', 'guard', 'spaces', 'dropzones']) if (last[k]) send(last[k]); }, 1000 * restarts); });
    proc.stdin.on('error', () => {});
    return true;
  }
  // stop the helper. A clean stop drops the guard first, so the helper does not restart Apple's Dock a second time.
  function stop() { stopped = true; try { if (proc) { send({ cmd: 'guard', restore: [] }); proc.stdin.end(); } } catch {} const p = proc; proc = null; setTimeout(() => { try { p && p.kill(); } catch {} }, 300).unref?.(); }
  return { start, stop, send, get running() { return !!proc; }, get pid() { return proc && proc.pid; } };
}

// The band the dock covers, in global top-left coordinates, from the dock itself (pill) to the screen edge it sits on.
function zoneFor({ edge = 'bottom', winX, winY, pill, screen }) {
  const r = pill || { l: 0, t: 0, w: 0, h: 0 };
  const L = Math.round(winX + r.l), T = Math.round(winY + r.t), W = Math.round(r.w), Hh = Math.round(r.h);
  const sc = { sx: screen.x, sy: screen.y, sw: screen.width, sh: screen.height, edge };
  if (edge === 'left') return { x: screen.x, y: T, w: L + W - screen.x, h: Hh, ...sc };
  if (edge === 'right') return { x: L, y: T, w: screen.x + screen.width - L, h: Hh, ...sc };
  return { x: L, y: T, w: W, h: screen.y + screen.height - T, ...sc };
}
// 1.1: the helper's {"ev":"spaces"} report, cleaned to what the dock draws: the desktops of one display (the one called
// "Main" when every display shares its Spaces, else the first), each {id, n, full, current}. Anything odd hides the strip.
function normSpaces(ev) {
  if (!ev || ev.ok !== true || !Array.isArray(ev.displays) || !ev.displays.length) return { ok: false, why: (ev && typeof ev.why === 'string' && ev.why) || 'unreadable', list: [] };
  const d = ev.displays.find(x => x && x.display === 'Main') || ev.displays.find(x => x && Array.isArray(x.spaces) && x.spaces.length) || {};
  const list = (Array.isArray(d.spaces) ? d.spaces : []).filter(s => s && Number.isInteger(s.id)).slice(0, 16)
    .map(s => ({ id: s.id, n: Number.isInteger(s.n) ? s.n : 0, full: !!s.full, current: !!s.current }));
  const sw = ['number', 'arrows', 'ax', 'none'].includes(ev.switch) ? ev.switch : 'none';
  return list.length ? { ok: true, list, switch: sw } : { ok: false, why: 'empty', list: [] };
}
// 1.1: where each dock catches file drags, in global top-left coordinates: the shelf, plus room above it (or beside it)
// for the magnified icons, so a drag is caught a little before it reaches the shelf.
function dropZone({ edge = 'bottom', winX, winY, pill, size = 48 }) {
  if (!pill || !(pill.w > 0) || !(pill.h > 0)) return null;
  const pad = Math.round(size * 1.2 + 24); let x = winX + pill.l, y = winY + pill.t, w = pill.w, h = pill.h;
  if (edge === 'left') w += pad; else if (edge === 'right') { x -= pad; w += pad; } else { y -= pad; h += pad; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
module.exports = { makeDock, catchesPointer, Helper, zoneFor, nativeDir, helperPath, normSpaces, dropZone };
