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
ok(d.edge === 'bottom' && d.size === 48 && d.magnify && d.theme === 'auto' && d.pinned.length > 3 && d.stacks[0].path === '~/Downloads', 'defaults are sane');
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

  /* stacks */
  const sorted = Stacks.sortEntries([{ name: 'old.pdf', t: 1 }, { name: '.DS_Store', t: 9 }, { name: 'new.png', t: 5 }, { name: 'x.crdownload', t: 8 }]);
  ok(sorted.map(x => x.name).join() === 'new.png,old.pdf', 'stacks: newest first, hidden files and unfinished downloads left out');
  ok(Stacks.kindOf('a.dmg') === 'archive' && Stacks.kindOf('Foo', true) === 'folder' && Stacks.kindOf('A.app', true) === 'app', 'stack item kinds');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ypd-stack-')); fs.writeFileSync(path.join(tmp, 'a.txt'), 'a'); fs.mkdirSync(path.join(tmp, 'Folder'));
  const st = await Stacks.list(tmp); ok(st.items.length === 2 && st.items.some(i => i.kind === 'folder'), 'stacks read a real folder without blocking');
  const miss = await Stacks.list(path.join(tmp, 'nope')); ok(miss.items.length === 0 && miss.error === 'missing', 'a missing folder is an empty stack, not an error');

  /* updater and What's new */
  const U = require('../lib/updater.js');
  ok(U._semver.newer('1.0.1', '1.0.0') && !U._semver.newer('1.0.0', '1.0.0') && U._semver.newer('v1.10.0', '1.9.9'), 'version maths');
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'updater.js'), 'utf8');
  ok(/mabdulhadi0208-afk\/yourperdock/.test(src) && /YourperDock-mac-arm64\.zip/.test(src) && /YourperDock-mac-arm64\.dmg/.test(src) && !/mabdulhadi0208-afk\/surge/.test(src), 'the updater points at mabdulhadi0208-afk/yourperdock and its YourperDock-mac-arm64 assets');
  const pkg = require('../package.json');
  ok(WN.WHATS_NEW.version === pkg.version, `WHATS_NEW is for this version (${WN.WHATS_NEW.version})`);
  ok(WN.wantsWhatsNew(pkg.version, '0.9.0') && !WN.wantsWhatsNew(pkg.version, pkg.version) && !WN.wantsWhatsNew('9.9.9', null), 'What\'s new plays once, for this version only');
  ok(pkg.name === 'yourperdock' && pkg.productName === 'YourperDock' && pkg.build.appId === 'app.yourperdock', 'package names');
  const z = Native.zoneFor({ edge: 'bottom', winX: 0, winY: 400, pill: { l: 100, t: 500, w: 600, h: 70 }, screen: { x: 0, y: 0, width: 1440, height: 900 } });
  ok(z.x === 100 && z.y === 900 && z.w === 600 && z.h === 0, 'zone math');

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
