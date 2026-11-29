// From Surge 3.1.3 (YourperDock keeps it): execFile with the same callback, but the process is started on a worker thread (procwork.js), so the fork never
// stalls the main thread. Falls back to child_process.execFile when a worker cannot be made. The worker keeps nothing
// alive: it is unref'd, and it only runs while a helper process is out.
const path = require('path');
let worker = null, jobs = new Map(), next = 0, broken = false;
function ensure() {
  if (worker || broken) return worker;
  try {
    const { Worker } = require('worker_threads'); const w = new Worker(path.join(__dirname, 'procwork.js'));
    w.on('message', m => { const j = jobs.get(m.id); if (!j) return; jobs.delete(m.id); if (!jobs.size) w.unref(); j(m); });
    const gone = (why) => { if (worker !== w) return; worker = null; for (const j of jobs.values()) j({ err: { message: 'process worker ' + why }, out: '', errOut: '' }); jobs.clear(); };
    w.on('error', () => gone('error')); w.on('exit', () => gone('exit'));
    w.unref(); worker = w;
  } catch { broken = true; worker = null; }
  return worker;
}
function execFile(cmd, args, opts, cb) {
  if (typeof args === 'function') { cb = args; args = []; opts = {}; } else if (typeof opts === 'function') { cb = opts; opts = {}; }
  args = args || []; opts = opts || {};
  const w = ensure();
  if (!w) return require('child_process').execFile(cmd, args, opts, cb);
  const id = ++next; const clean = {}; for (const k of ['timeout', 'maxBuffer', 'encoding', 'windowsHide', 'cwd', 'env']) if (opts[k] !== undefined) clean[k] = opts[k];
  jobs.set(id, (m) => { if (!cb) return; let e = null; if (m.err) { e = new Error(m.err.message); Object.assign(e, m.err); } try { cb(e, m.out, m.errOut); } catch (x) { console.error(x); } });
  w.ref(); w.postMessage({ id, cmd, args: args.map(String), opts: clean });
}
// promise form: resolves to trimmed stdout, or null on any error
const sh = (cmd, args, opts) => new Promise(res => execFile(cmd, args, opts || {}, (e, out) => res(e ? null : String(out || '').trim())));
// 3.1.5: start a detached helper that outlives Surge (the crash watchdog) from the worker thread; cb(err) when it is out
function spawnDetached(cmd, args, cb) {
  const w = ensure();
  if (!w) { try { require('child_process').spawn(cmd, args || [], { detached: true, stdio: 'ignore' }).unref(); cb && cb(null); } catch (e) { cb && cb(e); } return; }
  const id = ++next; jobs.set(id, (m) => { cb && cb(m.err ? new Error(m.err.message) : null); });
  w.ref(); w.postMessage({ id, cmd, args: (args || []).map(String), opts: {}, detached: true });
}
module.exports = { execFile, sh, spawnDetached };
