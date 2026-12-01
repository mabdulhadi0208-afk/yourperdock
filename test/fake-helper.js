// A stand-in for native/ypd-dock that speaks the same JSON-lines protocol (protocol 6), for tests on any OS.
// 1.4: {"cmd":"lidfx"} answers whether the glass fold can play (YPD_FAKE_CAPTURE=none: no Screen Recording, until a
// grant); preview answers ok or not; fake:capture flips the permission; fake:lidprobe sends a candidates list.
// 1.3: {"cmd":"haptic","kind":...} is only recorded (the log is how tests see which taps fired); {"cmd":"edges"} is
// kept, and {"cmd":"fake:edge","id":N} answers {"ev":"edge","id":N} only while that dock's edge is watched.
// 1.5.1: YPD_FAKE_LID=permission: the sensor is there but Input Monitoring is not granted, so lid answers supported false,
// why permission, until {"cmd":"lid","grant":true} (allowed at once, like the user would) or fake:inputok; check looks again.
// 1.2: the lid. {"cmd":"lid","on":true} answers supported (angle 120) unless YPD_FAKE_LID=none (a Mac without the
// sensor); tests then push angles with {"cmd":"fake:lid","angle":N} and the real close and wake with fake:lidclose and
// fake:lidwake. Like the real helper it sends nothing about the lid unless asked, and nothing at all while it is off.
// Instead of running `defaults` and `killall Dock`, it appends what it would run to $YPD_FAKE_LOG as JSON lines:
//   {"got":{...}}             every command it received
//   {"run":["defaults",...]}  every command it runs when the guard fires
//   {"exit":"eof"|"signal"}
// The guard fires when stdin closes (the app quit, crashed or was killed) or on SIGTERM, exactly like the real helper.
const fs = require('fs');
const LOG = process.env.YPD_FAKE_LOG || '/tmp/ypd-fake-helper.log';
const rec = (o) => { try { fs.appendFileSync(LOG, JSON.stringify(o) + '\n'); } catch {} };
const emit = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch {} };
let capture = process.env.YPD_FAKE_CAPTURE !== 'none', noWhy = 'permission', fxOn = false, edges = [], guard = [], spacesOn = false, cur = 11, zones = [], lidOn = false, LID = process.env.YPD_FAKE_LID !== 'none' && process.env.YPD_FAKE_LID !== 'permission', NEEDINPUT = process.env.YPD_FAKE_LID === 'permission', lidWant = false;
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
    else if (o.cmd === 'lid' && (o.grant || o.check)) { if (o.grant && NEEDINPUT) { NEEDINPUT = false; LID = true; } lidAnswer(lidWant); }
    else if (o.cmd === 'lid') { lidWant = !!o.on; lidAnswer(lidWant); }
    else if (o.cmd === 'fake:inputok') { NEEDINPUT = false; LID = true; lidAnswer(lidWant); }
    else if (o.cmd === 'fake:nolid') { LID = false; lidOn = false; }   // become a Mac without the sensor
    else if (o.cmd === 'fake:lid') { if (lidOn) emit({ ev: 'lid', supported: true, angle: o.angle }); }
    else if (o.cmd === 'fake:lidclose') { if (lidOn) emit({ ev: 'lidclose', why: 'clamshell' }); }
    else if (o.cmd === 'fake:lidwake') { if (lidOn) emit({ ev: 'lidwake', why: 'screens' }); }
    // 1.4: the glass fold. YPD_FAKE_CAPTURE=none: Screen Recording is not allowed (grant allows it, like the user would)
    else if (o.cmd === 'lidfx') { if (typeof o.on === 'boolean') fxOn = o.on; if (o.grant && noWhy === 'permission') capture = true;
      if (o.preview) emit(capture ? { ev: 'lidfx', state: 'preview', ok: true } : { ev: 'lidfx', state: 'preview', ok: false, why: noWhy });
      else emit({ ev: 'lidfx', native: capture, why: capture ? '' : noWhy, sensor: LID }); }
    else if (o.cmd === 'fake:capture') { capture = !!o.ok; noWhy = o.why || 'permission'; emit({ ev: 'lidfx', native: capture, why: capture ? '' : noWhy, sensor: LID }); }   // why: permission, os or screen
    else if (o.cmd === 'fake:lidprobe') emit({ ev: 'lidprobe', candidates: [{ product: 0x8104, page: 32, usage: 138, report: 1, angle: 118, ok: true }, { product: 0x8340, page: 32, usage: 115 }], report: 1 });
    else if (o.cmd === 'haptic') { /* recorded above; a real Mac taps the trackpad */ }
    else if (o.cmd === 'edges') { edges = Array.isArray(o.rects) ? o.rects : []; }
    else if (o.cmd === 'fake:edge') { if (edges.some(r => r.id === o.id)) emit({ ev: 'edge', id: o.id }); }
    else if (o.cmd === 'fake:filedrag') emit({ ev: 'filedrag', id: o.id == null ? null : o.id });
  }
});
function lidAnswer(on) {
  const why = NEEDINPUT ? 'permission' : 'nodevice', access = NEEDINPUT ? 'denied' : 'granted';
  if (NEEDINPUT) emit({ ev: 'lidprobe', candidates: [{ product: 0x8104, page: 32, usage: 138, via: 'service', open: '0xe00002e2' }], report: 1, manager: '0xe00002e2', access, why });
  lidOn = !!on && LID;
  if (on && !LID) emit({ ev: 'lid', supported: false, why, access }); else if (lidOn) emit({ ev: 'lid', supported: true, angle: 120 }); else emit({ ev: 'lid', supported: LID, on: false, ...(LID ? {} : { why, access }) });
}
process.stdin.on('end', () => restore('eof'));
process.stdin.on('error', () => restore('eof'));
process.on('SIGTERM', () => restore('signal'));
emit({ ev: 'ready', ax: false, lidfx: true, protocol: Number(process.env.YPD_FAKE_PROTOCOL) || 6, fps: 120, spaces: true, lid: true });
emit({ ev: 'fullscreen', on: false });
