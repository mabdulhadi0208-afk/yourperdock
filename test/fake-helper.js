// A stand-in for native/ypd-dock that speaks the same JSON-lines protocol (protocol 2), for tests on any OS.
// Instead of running `defaults` and `killall Dock`, it appends what it would run to $YPD_FAKE_LOG as JSON lines:
//   {"got":{...}}             every command it received
//   {"run":["defaults",...]}  every command it runs when the guard fires
//   {"exit":"eof"|"signal"}
// The guard fires when stdin closes (the app quit, crashed or was killed) or on SIGTERM, exactly like the real helper.
const fs = require('fs');
const LOG = process.env.YPD_FAKE_LOG || '/tmp/ypd-fake-helper.log';
const rec = (o) => { try { fs.appendFileSync(LOG, JSON.stringify(o) + '\n'); } catch {} };
const emit = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch {} };
let guard = [];
function restore(why) {
  for (const c of guard) rec({ run: ['defaults', ...c] });
  if (guard.length) rec({ run: ['killall', 'Dock'] });
  guard = []; rec({ exit: why }); process.exit(0);
}
let buf = '';
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1); let o; try { o = JSON.parse(line); } catch { continue; }
    rec({ got: o });
    if (o.cmd === 'guard') { guard = Array.isArray(o.restore) ? o.restore.filter(a => Array.isArray(a) && a.length) : []; emit({ ev: 'guarded', n: guard.length }); }
    else if (o.cmd === 'check') emit({ ev: 'fullscreen', on: false });
  }
});
process.stdin.on('end', () => restore('eof'));
process.stdin.on('error', () => restore('eof'));
process.on('SIGTERM', () => restore('signal'));
emit({ ev: 'ready', ax: false, protocol: 2, fps: 120 });
emit({ ev: 'fullscreen', on: false });
