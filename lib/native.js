// YourperDock's native parts on macOS (from Surge 3.0.5's Dock): the window add-on (native/dockwin.mm) and the helper
// (native/ypd-dock.swift). Everything here is optional: if a part is missing or fails, the dock keeps working and nothing throws.
// The helper speaks JSON lines over stdin/stdout. Besides Surge's zone/keepclear/fullscreen it now:
//   - says when apps launch, quit or come to the front ({"ev":"apps"}), so the dock never polls for them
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
      if (restarts++ < 3) setTimeout(() => { if (start()) for (const k of ['zone', 'keepclear', 'guard']) if (last[k]) send(last[k]); }, 1000 * restarts); });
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
module.exports = { makeDock, Helper, zoneFor, nativeDir, helperPath };
