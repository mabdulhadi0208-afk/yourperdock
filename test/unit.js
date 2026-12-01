// Unit tests (plain node): settings, export and import, the magnification and spring maths (including frame-rate
// independence at 60, 120 and 240 Hz), Apple's Dock restore commands, lsappinfo and badge parsing, stacks, the updater's
// version maths, What's new, and no emoji anywhere in the app. Writes /tmp/ypd-unit.log.
const fs = require('fs'), path = require('path');
const LOGF = '/tmp/ypd-unit.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ROOT = path.join(__dirname, '..');
const Settings = require('../lib/settings.js'), M = require('../ui/magnify.js'), MD = require('../lib/macdock.js'), Apps = require('../lib/apps.js'), Stacks = require('../lib/stacks.js'), WN = require('../lib/whatsnew.js'), Native = require('../lib/native.js');

/* settings */
const d = Settings.sanitize({});
ok(d.edge === 'bottom' && d.size === 56 && d.shelfStyle === 'floating' && d.magnify && d.theme === 'auto' && d.pinned.length > 3 && d.stacks[0].path === '~/Downloads', 'defaults are sane');
ok(d.spaces === false && Settings.sanitize({ spaces: 1 }).spaces === true && Settings.exportSettings(Settings.sanitize({ spaces: true }), '1.1.0').settings.spaces === true, '1.1: the desktops strip is off by default, and its setting exports');
const s = Settings.sanitize({ edge: 'top', size: 900, magnification: 9, theme: 'neon', pinned: ['/Applications/Safari.app', '/Applications/Safari.app', 7, ''], widgets: { clock: false, nope: true }, shortcuts: { toggle: 'Alt+Command+D; rm -rf' }, evil: 1 });
ok(s.edge === 'bottom' && s.size === 96 && s.magnification === 2.4 && s.theme === 'auto', 'bad values are clamped or reset');
ok(s.pinned.length === 1 && !('evil' in s) && s.widgets.clock === false && !('nope' in s.widgets) && s.shortcuts.toggle === 'Alt+Command+D', 'lists are cleaned, unknown keys dropped, shortcuts validated');
const cur = Settings.sanitize({ size: 40, introSeen: true, macDockBackup: { autohide: '0' }, recentApps: ['/Applications/Maps.app'] });
const ex = Settings.exportSettings(cur, '1.0.0');
ok(ex.app === 'YourperDock' && ex.settings.size === 40 && !('macDockBackup' in ex.settings) && !('introSeen' in ex.settings), 'export holds the settings and leaves this Mac\'s state out');
const im = Settings.importSettings(Settings.sanitize({ size: 60, introSeen: true, macDockBackup: { autohide: '1' } }), JSON.stringify({ ...ex, settings: { ...ex.settings, macDockBackup: { autohide: 'evil' }, introSeen: false } }));
ok(im.size === 40 && im.introSeen === true && im.macDockBackup.autohide === '1', 'import applies the file but keeps this Mac\'s own state');
let threw = ''; try { Settings.importSettings(cur, '{"app":"Other"}'); } catch (e) { threw = e.message; } ok(/not a YourperDock settings file/.test(threw), 'import refuses other files in plain words');

/* springs and magnification: frame-rate independent */
const R = {};
for (const fps of [60, 120, 144, 240]) R[fps] = M.simulate(M.SPRINGS.mag, 1, 1.7, fps, 1500);
const at = (r, ms) => { const p = r.path.find(q => q[0] * 1000 >= ms) || r.path[r.path.length - 1]; return p[1]; };
ok(Object.values(R).every(r => r.end === 1.7), 'the magnification spring lands exactly on target at 60, 120, 144 and 240 Hz');
// compare at the same moments: positions sampled at the frame nearest each time agree within the movement of one 60 Hz frame
const cmp = [40, 80, 120, 200].map(ms => [60, 120, 240].map(f => at(R[f], ms)));
const spread = Math.max(...cmp.map(row => Math.max(...row) - Math.min(...row)));
const exact = [16.667 * 3, 16.667 * 6, 16.667 * 12].map(ms => [60, 120, 240].map(f => { const sp = { v: 1, vel: 0 }; const n = Math.round(ms / 1000 * f); for (let i = 0; i < n; i++) M.step(sp, 1.7, 1 / f, M.SPRINGS.mag); return sp.v; }));
const exactSpread = Math.max(...exact.map(r => Math.max(...r) - Math.min(...r)));
log(`  spring at 50/100/200 ms, 60 vs 120 vs 240 Hz: ${exact.map(r => r.map(v => v.toFixed(5)).join('/')).join('  ')} (spread ${exactSpread.toExponential(2)})`);
ok(exactSpread < 1e-3, `same position at the same moment at 60, 120 and 240 Hz (spread ${exactSpread.toExponential(2)})`);
const settle = [60, 120, 240].map(f => R[f].settleMs);
ok(Math.max(...settle) - Math.min(...settle) <= 1000 / 60 + 1, `the same settle time at every rate (${settle.map(x => x.toFixed(0)).join(', ')} ms)`);
ok(settle[0] < 600, `magnification settles quickly (${settle[0].toFixed(0)} ms)`);
const os = M.simulate(M.SPRINGS.mag, 1, 1.7, 240, 1500); const peak = Math.max(...os.path.map(p => p[1]));
ok(peak - 1.7 < 0.02, `the magnification overshoot is a whisper (${((peak - 1.7) / .7 * 100).toFixed(1)}%)`);
const jr = M.simulate(M.SPRINGS.reveal, 0, 1, 120, 2000), jp = Math.max(...jr.path.map(p => p[1]));
ok(jp > 1.01 && jp < 1.08, `the auto-hide reveal rises with a gentle overshoot (${((jp - 1) * 100).toFixed(1)}%)`);
// a whole magnification sweep: the same end state whatever the rate, driven by time
const sweep = (fps) => { const items = Array.from({ length: 10 }, (_, i) => ({ cx: 30 + i * 54, w: 48, mag: true, s: 1 })); let t = 0, r;
  while (t < 1.2) { const ptr = t < .8 ? 30 + 486 * (t / .8) : null; r = M.frame(items, ptr, 1 / fps, { peak: 1.7, reach: 150 }); t += 1 / fps; }
  return { s: items.map(i => +i.s.toFixed(4)), moving: r.moving }; };
const s60 = sweep(60), s120 = sweep(120), s240 = sweep(240);
ok(!s60.moving && !s240.moving && JSON.stringify(s60.s) === JSON.stringify(s240.s) && JSON.stringify(s120.s) === JSON.stringify(s240.s), 'a full sweep ends at rest with identical scales at 60, 120 and 240 Hz');
const mid = (fps) => { const items = Array.from({ length: 10 }, (_, i) => ({ cx: 30 + i * 54, w: 48, mag: true, s: 1 })); let t = 0; const T = 0.4; while (t + 1e-9 < T) { M.frame(items, 30 + 486 * (t / .8), 1 / fps, { peak: 1.7, reach: 150 }); t += 1 / fps; } return items.map(i => i.s); };
const m60 = mid(60), m240 = mid(240), md = Math.max(...m60.map((v, i) => Math.abs(v - m240[i])));
ok(md < 0.06, `mid-sweep the icons agree at 60 and 240 Hz within one 60 Hz frame of motion (max ${md.toFixed(3)})`);
// the no-relayout layout: the row stays centred and neighbours part by exactly what the swollen icons gained
const L = M.layout([{ w: 48, mag: true, s: 1.5 }, { w: 48, mag: true, s: 1 }, { w: 48, mag: true, s: 1 }]);
ok(Math.abs(L.E - 24) < 1e-9 && Math.abs(L.off[0]) < 1e-9 && Math.abs(L.off[1] - 12) < 1e-9 && Math.abs(L.off[2] - 12) < 1e-9, 'neighbours slide apart by exactly the width gained, centred');
ok(M.targetScale(0, 1.7, 150) === 1.7 && M.targetScale(150, 1.7, 150) === 1 && M.targetScale(null, 1.7, 150) === 1, 'target scale: peak under the pointer, rest out of reach');

/* Apple's Dock */
const back = MD.restoreCommands({ autohide: '0', tilesize: '64', orientation: 'bottom' });
ok(back.length === MD.KEYS.length && back.some(a => a.join(' ') === 'write com.apple.dock autohide -bool false') && back.some(a => a.join(' ') === 'write com.apple.dock tilesize -int 64') && back.some(a => a.join(' ') === 'delete com.apple.dock autohide-delay'), 'restore writes back the owner\'s values and deletes what they never set');
ok(MD.hideCommands('bottom').some(a => a.join(' ') === 'write com.apple.dock autohide-delay -float 1000'), 'hiding parks Apple\'s Dock with a 1000 s reveal delay');
ok(MD.isHidden('1', '1000') && !MD.isHidden('0', '1000') && !MD.isHidden('1', '0.5'), 'hidden check');
(async () => {
  const fake = { '1': null }; const ran = []; let backup = null, guard;
  const store = { autohide: '0', tilesize: '50' };
  const sh = async (c, a) => { ran.push([c, ...a]); if (c === 'defaults' && a[0] === 'read') return a[2] in store ? store[a[2]] : null; if (c === 'defaults' && a[0] === 'write') { store[a[2]] = a[4] === 'true' ? '1' : a[4] === 'false' ? '0' : a[4]; } if (c === 'defaults' && a[0] === 'delete') delete store[a[2]]; return ''; };
  const md = MD.MacDock({ sh, shSync: (c, a) => { sh(c, a); return ''; }, getBackup: () => backup, setBackup: (b) => { backup = b; }, guard: (g) => { guard = g; } });
  const okHide = await md.hide('bottom');
  ok(okHide && md.hidden && backup.autohide === '0' && backup.tilesize === '50' && Array.isArray(guard) && guard.length === MD.KEYS.length, 'hide saves the owner\'s Dock first and hands the helper the way back');
  ok(ran.findIndex(r => r[1] === 'write') > ran.findIndex(r => r[1] === 'read'), 'the backup is read before anything is written');
  md.restoreSync();
  ok(!md.hidden && backup === null && guard === null && store.autohide === '0' && store.tilesize === '50' && !('autohide-delay' in store), 'quit puts every value back exactly, and drops the guard');
  void fake;

  /* lsappinfo and badges */
  const ls = `1) "Safari" ASN:0x0-0x1:\n    bundleID="com.apple.Safari"\n    bundle path="/Applications/Safari.app"\n    pid = 412 type="Foreground" flavor=3 Version="17" (in front)\n2) "loginwindow" ASN:0x0-0x2:\n    bundleID="com.apple.loginwindow"\n    bundle path="/System/Library/CoreServices/loginwindow.app"\n    pid = 99 type="UIElement"\n3) "YourperDock" ASN:\n    bundle path="/Applications/YourperDock.app"\n    pid = 7 type="Foreground"\n4) "Mail" ASN:\n    bundle path="/System/Applications/Mail.app/"\n    pid = 500 type="Foreground"`;
  const apps = Apps.parseLsappinfo(ls);
  ok(apps.length === 2 && apps[0].front && apps[0].pid === 412 && apps[1].path === '/System/Applications/Mail.app', 'running apps: front app found, background apps and YourperDock itself left out');
  const b = Apps.parseBadges('@412\n"StatusLabel"={ "label"="" }\n@500\n"StatusLabel"={ "label"="12" }\n@9\n');
  ok(b[500] === '12' && !(412 in b) && !(9 in b), 'badge counts come from the system label, empty ones are left out');
  // 1.1: every shape lsappinfo has been seen to print
  const SAMPLES = [
    ['a count', '@10\n"StatusLabel"={ "label"="3" }\n', { 10: '3' }],
    ['CRLF line ends', '@11\r\n"StatusLabel"={ "label"="5" }\r\n', { 11: '5' }],
    ['the answer split over lines, with a trailing ;', '@12\n"StatusLabel"={\n    "label"="8" ;\n}\n', { 12: '8' }],
    ['on the same line as its marker', '@13 "StatusLabel"={ "label"="2" }\n', { 13: '2' }],
    ['padding', '@14\n"StatusLabel"={ "label"=" 7 " }\n', { 14: '7' }],
    ['a thousands separator', '@15\n"StatusLabel"={ "label"="1,024" }\n', { 15: '999+' }],
    ['a capped count', '@16\n"StatusLabel"={ "label"="99+" }\n', { 16: '99+' }],
    ['a dot badge', '@17\n"StatusLabel"={ "label"="\\u2022" }\n', { 17: '\u2022' }],
    ['a word', '@18\n"StatusLabel"={ "label"="New" }\n', { 18: 'New' }],
    ['escaped quotes, kept short', '@19\n"StatusLabel"={ "label"="a\\"bcdef" }\n', { 19: 'a"bc' }],
    ['NULL', '@20\n"StatusLabel"=[ NULL ]\n@21\n"StatusLabel"=NULL\n', {}],
    ['zero and empty', '@22\n"StatusLabel"={ "label"="0" }\n@23\n"StatusLabel"={ "label"="" }\n@24\n', {}],
    ['other keys around it', '@25\n"LSDisplayName"="Mail"\n"StatusLabel"={ "label"="4" }\n"pid"=25\n', { 25: '4' }],
    ['a label for the wrong key is ignored', '@26\n"Other"={ "name"="9" }\n', {}],
    ['an emoji pair is never cut in half', '@27\n"StatusLabel"={ "label"="ab\uD83D\uDE00c" }\n', { 27: 'ab\uD83D\uDE00c' }],
    ['junk', 'lsappinfo: error\n@x\n@\n', {}],
  ];
  for (const [what, out, want] of SAMPLES) { const got = Apps.parseBadges(out); ok(JSON.stringify(got) === JSON.stringify(want), `badges: ${what} (${JSON.stringify(got)})`); }
  ok(JSON.stringify(Apps.parseBadges('"StatusLabel"={ "label"="6" }', 31)) === '{"31":"6"}' && JSON.stringify(Apps.parseBadges('', 31)) === '{}', 'badges: a single answer without markers belongs to the pid asked about');
  ok(Apps.badgeText('12') === '12' && Apps.badgeText('1000') === '999+' && Apps.badgeText(null) === null && Apps.badgeText('(null)') === null, 'badge text: counts, caps and nothing');

  /* 1.1: Spaces and drop zones */
  const ns = Native.normSpaces({ ev: 'spaces', ok: true, switch: 'arrows', displays: [{ display: 'X', spaces: [{ id: 1, n: 1 }] }, { display: 'Main', spaces: [{ id: 5, n: 1, current: true }, { id: 9, n: 0, full: true }, { id: 'bad' }, { id: 6, n: 2 }] }] });
  ok(ns.ok && ns.list.length === 3 && ns.list[0].current && ns.list[1].full && ns.switch === 'arrows', 'Spaces: the Main display\'s desktops, cleaned');
  ok(!Native.normSpaces({ ok: false, why: 'unreadable' }).ok && !Native.normSpaces(null).ok && !Native.normSpaces({ ok: true, displays: [] }).ok && !Native.normSpaces({ ok: true, displays: [{ spaces: [] }] }).ok, 'Spaces: anything unreadable hides the strip');
  ok(Native.normSpaces({ ok: true, switch: 'rm -rf', displays: [{ spaces: [{ id: 1 }] }] }).switch === 'none', 'Spaces: an unknown switch mode means none');
  const dzb = Native.dropZone({ edge: 'bottom', winX: 0, winY: 400, pill: { l: 100, t: 500, w: 600, h: 70 }, size: 48 });
  ok(dzb.x === 100 && dzb.w === 600 && dzb.y < 900 && dzb.y + dzb.h === 970, `drop zone: the shelf plus room above it (${JSON.stringify(dzb)})`);
  const dzl = Native.dropZone({ edge: 'left', winX: 0, winY: 0, pill: { l: 6, t: 100, w: 70, h: 600 }, size: 48 });
  ok(dzl.x === 6 && dzl.w > 70 && dzl.h === 600, 'drop zone on the left edge reaches out to the right');
  ok(Native.dropZone({ edge: 'bottom', winX: 0, winY: 0, pill: null }) === null, 'no drop zone before the dock has drawn');

  /* stacks */
  const sorted = Stacks.sortEntries([{ name: 'old.pdf', t: 1 }, { name: '.DS_Store', t: 9 }, { name: 'new.png', t: 5 }, { name: 'x.crdownload', t: 8 }]);
  ok(sorted.map(x => x.name).join() === 'new.png,old.pdf', 'stacks: newest first, hidden files and unfinished downloads left out');
  ok(Stacks.kindOf('a.dmg') === 'archive' && Stacks.kindOf('Foo', true) === 'folder' && Stacks.kindOf('A.app', true) === 'app', 'stack item kinds');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ypd-stack-')); fs.writeFileSync(path.join(tmp, 'a.txt'), 'a'); fs.mkdirSync(path.join(tmp, 'Folder'));
  const st = await Stacks.list(tmp); ok(st.items.length === 2 && st.items.some(i => i.kind === 'folder'), 'stacks read a real folder without blocking');
  const miss = await Stacks.list(path.join(tmp, 'nope')); ok(miss.items.length === 0 && miss.error === 'missing', 'a missing folder is an empty stack, not an error');
  // 1.1: dropping files on a stack
  const dst = path.join(tmp, 'Stack'), srcd = path.join(tmp, 'From'); fs.mkdirSync(dst); fs.mkdirSync(srcd);
  fs.writeFileSync(path.join(srcd, 'a.txt'), 'new'); fs.writeFileSync(path.join(dst, 'a.txt'), 'old'); fs.writeFileSync(path.join(srcd, 'b'), 'b'); fs.mkdirSync(path.join(srcd, 'Dir')); fs.writeFileSync(path.join(srcd, 'Dir', 'x'), 'x');
  const mv = await Stacks.dropInto(dst, [path.join(srcd, 'a.txt'), path.join(srcd, 'b'), path.join(srcd, 'Dir'), path.join(srcd, 'gone.txt'), dst, path.join(dst, 'a.txt')], false);
  ok(mv.ok && mv.done.length === 3 && mv.skipped === 3 && fs.readFileSync(path.join(dst, 'a 2.txt'), 'utf8') === 'new' && fs.readFileSync(path.join(dst, 'a.txt'), 'utf8') === 'old' && fs.existsSync(path.join(dst, 'Dir', 'x')) && !fs.existsSync(path.join(srcd, 'b')),
    `stack drop moves files and folders in, renames on a clash, skips what is missing, the stack itself and what is already there (${mv.done.length} moved, ${mv.skipped} skipped)`);
  ok(await Stacks.undoDrop(mv, async () => {}) === 3 && fs.existsSync(path.join(srcd, 'a.txt')) && fs.existsSync(path.join(srcd, 'Dir', 'x')) && !fs.existsSync(path.join(dst, 'a 2.txt')), 'Undo moves them back');
  const trashed = []; const cpy = await Stacks.dropInto(dst, [path.join(srcd, 'b')], true);
  ok(cpy.ok && cpy.copy && fs.existsSync(path.join(srcd, 'b')) && fs.existsSync(path.join(dst, 'b')), 'with Option it copies');
  ok(await Stacks.undoDrop(cpy, async (f) => trashed.push(f)) === 1 && trashed[0] === path.join(dst, 'b'), 'Undo of a copy sends the copy to the Trash');
  const into = await Stacks.dropInto(path.join(srcd, 'Dir'), [srcd], false); ok(!into.ok && into.skipped === 1, 'a folder is never moved into itself');
  ok((await Stacks.dropInto(path.join(tmp, 'nope'), [path.join(srcd, 'b')], false)).error === 'missing', 'a stack whose folder is gone refuses the drop');
  const taken = new Set(); ok(Stacks.freeName(dst, 'a.txt', taken) === 'a 2.txt' && Stacks.freeName(dst, 'a.txt', taken) === 'a 3.txt' && Stacks.freeName(dst, '.hidden', new Set()) === '.hidden', 'free names count up like Finder');

  /* updater and What's new */
  const U = require('../lib/updater.js'), pkg0 = require('../package.json');
  ok(U._semver.newer('1.0.1', '1.0.0') && !U._semver.newer('1.0.0', '1.0.0') && U._semver.newer('v1.10.0', '1.9.9'), 'version maths');
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'updater.js'), 'utf8');
  ok(/mabdulhadi0208-afk\/yourperdock/.test(src) && /YourperDock-mac-arm64\.zip/.test(src) && /YourperDock-mac-arm64\.dmg/.test(src) && !/mabdulhadi0208-afk\/surge/.test(src), 'the updater points at mabdulhadi0208-afk/yourperdock and its YourperDock-mac-arm64 assets');
  /* 1.5.2: Developer ID. The updater reads who signed a staged update for the card, and never refuses one for it:
     1.5.1 and before are ad-hoc, 1.5.2 on are Developer ID (team F44TV4P765), and ad-hoc copies must take the signed one */
  { const DEV = 'Executable=/x/YourperDock.app/Contents/MacOS/YourperDock\nIdentifier=app.yourperdock\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20500 size=1 flags=0x10000(runtime) hashes=1+7 location=embedded\nSignature size=9000\nAuthority=Developer ID Application: Nauman Munir (F44TV4P765)\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA\nTimestamp=1 Dec 2026 at 10:00:00\nTeamIdentifier=F44TV4P765\n';
    const ADHOC = 'Executable=/x/YourperDock.app/Contents/MacOS/YourperDock\nIdentifier=app.yourperdock\nCodeDirectory v=20400 size=1 flags=0x2(adhoc) hashes=1+7 location=embedded\nSignature=adhoc\nTeamIdentifier=not set\n';
    ok(U._signerOf(DEV).kind === 'developer-id' && U._signerOf(DEV).team === 'F44TV4P765', 'a Developer ID update from team F44TV4P765 reads as signed');
    ok(U._signerOf(ADHOC).kind === 'adhoc' && U._signerOf(ADHOC).team === null, 'an ad-hoc copy (1.5.1 and before) reads as ad-hoc');
    ok(U._signerOf(DEV.replace(/F44TV4P765/g, 'ABCDE12345')).kind === 'other' && U._signerOf('').kind === 'unknown' && U._signerOf('Authority=Developer ID Application: X (F44TV4P765)\nTeamIdentifier=ABCDE12345').kind === 'other', 'another team, a mismatched team or no answer never reads as YourperDock\'s Developer ID');
    const ins = src.slice(src.indexOf('async function install()'), src.indexOf('async function poll') > 0 ? src.indexOf('async function poll') : undefined), dl = src.slice(src.indexOf('async function doDownload()'), src.indexOf('async function install()'));
    ok(!/signed|signer|codesign/.test(ins) && !/signed\s*[!=]==|sig\.kind\s*[!=]==|throw[^;]*sign/i.test(dl), 'the signature is never a gate: ad-hoc to Developer ID (and back) installs as before');
    const B = pkg0.build, SB = require('../build/mac-signed.js'); const ent = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');   // the keys, not the comments
    ok(B.mac.identity === null && !('identity' in SB.mac) && SB.mac.hardenedRuntime === true && SB.mac.notarize === true, 'package.json stays unsigned (local and ad-hoc builds); build/mac-signed.js hardens and notarizes');
    ok(SB.mac.extraFiles[0].to === 'MacOS/ypd-dock' && SB.mac.extraResources[0].to === 'native/ypd-dockwin.node' && SB.appId === 'app.yourperdock' && JSON.stringify(SB.mac.extendInfo) === JSON.stringify(B.mac.extendInfo), 'the signed build ships the same helper, add-on and Info.plist');
    ok(SB.mac.signIgnore.some(r => new RegExp(r).test('/a/YourperDock.app/Contents/MacOS/ypd-dock')) && SB.mac.signIgnore.some(r => new RegExp(r).test('/a/YourperDock.app/Contents/Resources/native/ypd-dockwin.node')) && !SB.mac.signIgnore.some(r => new RegExp(r).test('/a/YourperDock.app/Contents/MacOS/YourperDock')), 'the helper and the add-on keep the signature CI gave them (own identifier, no Electron entitlements)');
    const app = ent(SB.mac.entitlements), inh = ent(SB.mac.entitlementsInherit), hlp = ent('build/entitlements.helper.plist');
    ok(/allow-jit/.test(app) && /automation\.apple-events/.test(app) && /allow-jit/.test(inh) && !/apple-events/.test(inh), 'entitlements: JIT for Electron, Apple Events (osascript) for the app only');
    ok(![app, inh, hlp].some(x => /disable-library-validation|get-task-allow|allow-dyld-environment/.test(x)) && !/<key>/.test(hlp), 'no library validation off, no debugging, no DYLD, and the helper asks for no exceptions');
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build.yml'), 'utf8');
    ok(/secrets\.CSC_LINK/.test(wf) && !/MAC_CERT_P12/.test(wf) && /--config build\/mac-signed\.js/.test(wf) && /--sign - /.test(wf) && /--identifier app\.yourperdock\.ypd-dock/.test(wf), 'CI signs with Developer ID when CSC_LINK is set and keeps ad-hoc without it');
    ok(wf.indexOf('notarize-dmg.sh') > wf.indexOf('Publish the zip') && wf.indexOf('notarize-dmg.sh') < wf.indexOf('Add the DMG to the release'), 'zip first; the DMG is notarized and stapled before it is added'); }
  const pkg = require('../package.json');
  ok(WN.WHATS_NEW.version === pkg.version, `WHATS_NEW is for this version (${WN.WHATS_NEW.version})`);
  ok(WN.wantsWhatsNew(pkg.version, '0.9.0') && !WN.wantsWhatsNew(pkg.version, pkg.version) && !WN.wantsWhatsNew('9.9.9', null), 'What\'s new plays once, for this version only');
  ok(pkg.name === 'yourperdock' && pkg.productName === 'YourperDock' && pkg.build.appId === 'app.yourperdock', 'package names');
  const z = Native.zoneFor({ edge: 'bottom', winX: 0, winY: 400, pill: { l: 100, t: 500, w: 600, h: 70 }, screen: { x: 0, y: 0, width: 1440, height: 900 } });
  ok(z.x === 100 && z.y === 900 && z.w === 600 && z.h === 0, 'zone math');

  /* 1.5.1: choosing the dock's apps (lib/dockapps.js) */
  { const DA = require('../lib/dockapps.js');
    const sample = `(
    {
        GUID = 1;
        "tile-data" = {
            "file-data" = {
                "_CFURLString" = "file:///Applications/Safari.app/";
                "_CFURLStringType" = 15;
            };
            "file-label" = Safari;
        };
        "tile-type" = "file-tile";
    },
    { "tile-data" = { "file-data" = { "_CFURLString" = "file:///System/Applications/Messages.app/"; "_CFURLStringType" = 15; }; }; },
    { "tile-data" = { "file-data" = { "_CFURLString" = "file:///Applications/Visual%20Studio%20Code.app/"; "_CFURLStringType" = 15; }; }; },
    { "tile-data" = { "file-data" = { "_CFURLString" = "file:///Users/you/Applications/Caf%C3%A9.app/"; "_CFURLStringType" = 15; }; }; },
    { "tile-data" = { "file-data" = { "_CFURLString" = "/Applications/Old Style.app"; "_CFURLStringType" = 0; }; }; },
    { "tile-data" = { "file-data" = { "_CFURLString" = "file:///Users/you/Downloads/"; "_CFURLStringType" = 15; }; }; },
    { "tile-data" = { "file-data" = { "_CFURLString" = "file:///Applications/Safari.app/"; "_CFURLStringType" = 15; }; }; }
)`;
    const got = DA.parsePersistentApps(sample);
    ok(JSON.stringify(got) === JSON.stringify(['/Applications/Safari.app', '/System/Applications/Messages.app', '/Applications/Visual Studio Code.app', '/Users/you/Applications/Café.app', '/Applications/Old Style.app']),
      `1.5.1: the Mac's Dock apps are read in order, decoded, folders and repeats skipped (${got.length})`);
    ok(DA.parsePersistentApps('').length === 0 && DA.parsePersistentApps(null).length === 0 && DA.parsePersistentApps('"_CFURLString" = "file:///bad%E0%A4%A.app/";').length === 0, '1.5.1: nothing, or a broken URL, reads as no apps');
    const m = DA.mirrorList(got); ok(m[0] === DA.FINDER && m.length === 6 && DA.mirrorList([DA.FINDER, '/Applications/A.app'])[1] === '/Applications/A.app' && DA.mirrorList([]).length === 1, '1.5.1: the mirrored list starts with Finder, once');
    ok(DA.mirrorList(Array.from({ length: 90 }, (_, i) => `/Applications/A${i}.app`)).length === 60, '1.5.1: at most 60 apps, like the settings');
    ok(JSON.stringify(DA.moveApp(['a', 'b', 'c', 'd'], 0, 2)) === '["b","c","a","d"]' && JSON.stringify(DA.moveApp(['a', 'b', 'c'], 2, 0)) === '["c","a","b"]' && JSON.stringify(DA.moveApp(['a'], 5, 0)) === '["a"]', '1.5.1: moving an app in the list');
    ok(JSON.stringify(DA.addApps(['a'], ['b', 'a', 'c', 7])) === '["a","b","c"]', '1.5.1: adding apps skips ones already there');
    process.env.YPD_FAKE_MACDOCK = sample; const r = await DA.readMacDock(() => Promise.resolve(null)); ok(r.ok && r.list[0] === DA.FINDER && r.list[1] === '/Applications/Safari.app', '1.5.1: readMacDock (fake)');
    process.env.YPD_FAKE_MACDOCK = ''; ok(!(await DA.readMacDock(() => Promise.resolve(null))).ok, '1.5.1: an unreadable Dock says so'); delete process.env.YPD_FAKE_MACDOCK;
    const r2 = await DA.readMacDock((c, a) => Promise.resolve(c === 'defaults' && a.join(' ') === 'read com.apple.dock persistent-apps' ? sample : null)); ok(r2.ok && r2.list.length === 6, '1.5.1: readMacDock reads `defaults read com.apple.dock persistent-apps` and writes nothing');
    const sw = fs.readFileSync(path.join(ROOT, 'native', 'ypd-dock.swift'), 'utf8');
    ok(/IOHIDCheckAccess\(kIOHIDRequestTypeListenEvent\)/.test(sw) && /IOHIDRequestAccess\(kIOHIDRequestTypeListenEvent\)/.test(sw) && /Privacy_ListenEvent/.test(sw) && /IOServiceGetMatchingServices\(mach_port_t\(0\)/.test(sw) && /IOHIDDeviceOpen\(d, IOOptionBits\(0\)\)/.test(sw) && /c\["lidWhy"\]/.test(sw) && /c\["lidMatch"\]/.test(sw),
      '1.5.1: the helper asks for Input Monitoring, falls back to the I/O Registry, opens each sensor and self-tests the new parts');
    ok(!/guard IOHIDManagerOpen/.test(sw), '1.5.1: a failing IOHIDManagerOpen no longer stops the search'); }

  /* no emoji and nothing from Surge left behind */
  const files = []; const walk = (dd) => { for (const f of fs.readdirSync(dd, { withFileTypes: true })) { if (['node_modules', '.git', 'dist', 'fonts', 'build', 'assets'].includes(f.name)) continue; const p = path.join(dd, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|html|css|md|json|swift|mm|sh|yml)$/.test(f.name) && f.name !== 'package-lock.json') files.push(p); } };
  walk(ROOT);
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
  const bad = files.filter(f => EMOJI.test(fs.readFileSync(f, 'utf8')));
  ok(bad.length === 0, `no emoji in the app, tests or notes (${files.length} files${bad.length ? ': ' + bad.map(f => path.relative(ROOT, f)).join(', ') : ''})`);
  const surge = files.filter(f => !/test\/|CLAUDE\.md|README\.md|lib\/procs|lib\/updater|lib\/native|lib\/macdock|lib\/apps|ui\/uisounds|native\//.test(f) && /require\([^)]*surge/i.test(fs.readFileSync(f, 'utf8')));
  ok(surge.length === 0, 'YourperDock depends on nothing in Surge');
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch(e => { ok(false, 'crashed: ' + e.stack); process.exit(1); });
