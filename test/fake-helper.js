// A stand-in for native/ypd-dock that speaks the same JSON-lines protocol (protocol 3), for tests on any OS.
// Instead of running `defaults` and `killall Dock`, it appends what it would run to $YPD_FAKE_LOG as JSON lines:
//   {"got":{...}}             every command it received
//   {"run":["defaults",...]}  every command it runs when the guard fires
//   {"exit":"eof"|"signal"}
// The guard fires when stdin closes (the app quit, crashed or was killed) or on SIGTERM, exactly like the real helper.
const fs = require('fs');
const LOG = process.env.YPD_FAKE_LOG || '/tmp/ypd-fake-helper.log';
const rec = (o) => { try { fs.appendFileSync(LOG, JSON.stringify(o) + '\n'); } catch {} };
const emit = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch {} };
let guard = [], spacesOn = false, cur = 11, zones = [];
const SP = [{ id: 11, full: false }, { id: 12, full: false }, { id: 19, full: true }, { id: 13, full: false }];
const spaces = () => { if (process.env.YPD_FAKE_SPACES === 'none') return { ev: 'spaces', ok: false, why: 'unreadable' }; let n = 0;
  return { ev: 'spaces', ok: true, switch: 'number', displays: [{ display: 'Main', spaces: SP.map(s => ({ id: s.id, n: s.full ? 0 : ++n, full: s.full, current: s.id === cur })) }] }; };
void zones;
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
    // 1.1: three desktops and a fullscreen app; switching moves the mark (YPD_FAKE_SPACES=none: Spaces cannot be read)
    else if (o.cmd === 'spaces') { if (typeof o.on === 'boolean') spacesOn = o.on; if (spacesOn || o.on === undefined) emit(spaces()); }
    else if (o.cmd === 'spacego') { if (SP.some(s => s.id === o.id)) { cur = o.id; emit({ ev: 'spacego', ok: true, how: 'number' }); if (spacesOn) emit(spaces()); } else emit({ ev: 'spacego', ok: false, why: 'gone' }); }
    else if (o.cmd === 'dropzones') { zones = Array.isArray(o.rects) ? o.rects : []; }
    else if (o.cmd === 'fake:filedrag') emit({ ev: 'filedrag', id: o.id == null ? null : o.id });
  }
});
process.stdin.on('end', () => restore('eof'));
process.stdin.on('error', () => restore('eof'));
process.on('SIGTERM', () => restore('signal'));
emit({ ev: 'ready', ax: false, protocol: 3, fps: 120, spaces: true });
emit({ ev: 'fullscreen', on: false });
