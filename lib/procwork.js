// From Surge 3.1.3: starts the helper processes (pmset, lsappinfo, osascript, plutil, sips, defaults, curl) on a worker thread.
// Starting a process makes the calling thread wait for the fork; on a Mac that cost Surge's (YourperDock's ancestor) main thread up to 150 ms a time
// ("ipc apps:running held the main process for 143 ms"), so the main thread now only posts a message here and hears back.
// In: { id, cmd, args, opts }. Out: { id, err: { message, code, killed, signal } | null, out, errOut }.
const { parentPort } = require('worker_threads');
const { execFile, spawn } = require('child_process');
parentPort.on('message', ({ id, cmd, args, opts, detached }) => {
  // 3.1.5: a detached helper (the crash watchdog) is started here too, so its fork never stalls the main thread
  if (detached) { try { spawn(cmd, args || [], { detached: true, stdio: 'ignore' }).unref(); parentPort.postMessage({ id, err: null, out: '', errOut: '' }); } catch (e) { parentPort.postMessage({ id, err: { message: String(e && e.message || e) }, out: '', errOut: '' }); } return; }
  try {
    execFile(cmd, args || [], opts || {}, (e, out, errOut) => {
      parentPort.postMessage({ id, err: e ? { message: e.message, code: e.code, killed: e.killed, signal: e.signal } : null, out: out == null ? '' : out, errOut: errOut == null ? '' : errOut });
    });
  } catch (e) { parentPort.postMessage({ id, err: { message: String(e && e.message || e) }, out: '', errOut: '' }); }
});
