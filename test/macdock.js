// Apple's Dock always comes back: the restore logic with a fake helper (test/fake-helper.js speaks the real helper's
// protocol and records the defaults commands it would run instead of running them).
//   1. a process that holds the guard is killed with SIGKILL: the helper sees its stdin close and restores the Dock
//   2. a clean stop drops the guard first, so nothing runs twice
//   3. the real app (main.js under Electron) with "Hide the macOS Dock" on: it hands the helper the way back at start,
//      and when the app is killed with SIGKILL the helper restores every key and restarts the Dock
//   4. the next start finds the backup the killed run left and restores from it before anything else
// Run: node test/macdock.js   (Linux or Mac; under xvfb-run on Linux for part 3). Writes /tmp/ypd-macdock.log.
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const LOGF = '/tmp/ypd-macdock.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const FAKE = path.join(__dirname, 'fake-helper.js');
const MD = require('../lib/macdock.js');
const read = f => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(50); } return false; };

if (process.argv[2] === 'child') {
  // stands in for YourperDock: start the helper, hand it the guard, say so, then wait to be killed (or stop cleanly)
  const { Helper } = require('../lib/native.js');
  const h = Helper({ onEvent: (ev) => { if (ev.ev === 'guarded' && ev.n > 0) { process.stdout.write('GUARDED\n'); if (process.argv[3] === 'clean') { h.stop(); setTimeout(() => process.exit(0), 600); } } } });
  h.start(); h.send({ cmd: 'guard', restore: MD.restoreCommands({ autohide: '0', tilesize: '64' }) });
  setInterval(() => {}, 1000);
  return;
}
(async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-macdock-'));
  const node = process.env.YPD_NODE || 'node';
  // 1. killed while holding the guard
  let L = path.join(T, 'kill.log');
  let c = spawn(node, [__filename, 'child'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', YPD_HELPER: `${node} ${FAKE}`, YPD_FAKE_LOG: L }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = ''; c.stdout.on('data', d => (out += d));
  ok(await until(() => /GUARDED/.test(out), 5000), 'the helper confirms it holds the way back');
  c.kill('SIGKILL'); await until(() => read(L).some(x => x.exit), 5000);
  let rec = read(L), runs = rec.filter(x => x.run).map(x => x.run.join(' '));
  ok(runs.length === MD.KEYS.length + 1 && runs.includes('defaults write com.apple.dock autohide -bool false') && runs.includes('defaults write com.apple.dock tilesize -int 64') && runs.includes('defaults delete com.apple.dock autohide-delay') && runs[runs.length - 1] === 'killall Dock',
    `kill -9: the helper put every key back and restarted the Dock (${runs.length} commands)`);
  ok(rec.some(x => x.exit === 'eof'), 'it noticed through its stdin closing');
  // 2. a clean stop
  L = path.join(T, 'clean.log');
  c = spawn(node, [__filename, 'child', 'clean'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', YPD_HELPER: `${node} ${FAKE}`, YPD_FAKE_LOG: L }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => c.on('exit', r)); await until(() => read(L).some(x => x.exit), 3000);
  rec = read(L);
  ok(rec.some(x => x.exit) && !rec.some(x => x.run), 'a clean stop drops the guard first: nothing runs twice');
  // 3 and 4. the real app
  let electron = null; try { electron = require('electron'); } catch {}
  if (typeof electron !== 'string') { log('SKIP the real-app part (no Electron binary)'); }
  else {
    const DIR = path.join(T, 'profile'); fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, 'settings.json'), JSON.stringify({ hideMacDock: true, macDockConfirmed: true, introSeen: true, whatsNewSeen: require('../package.json').version }));
    L = path.join(T, 'app.log');
    const env = { ...process.env, YPD_TEST: '1', YPD_TEST_DIR: DIR, YPD_HELPER: `${node} ${FAKE}`, YPD_FAKE_LOG: L, YPD_NO_FILMS: '1', ELECTRON_ENABLE_LOGGING: '0' };
    delete env.ELECTRON_RUN_AS_NODE;
    const boot = path.join(__dirname, 'boot.js');
    let app = spawn(electron, [boot, '--no-sandbox'], { env, stdio: ['ignore', 'ignore', 'ignore'] });
    const guarded = await until(() => read(L).some(x => x.got && x.got.cmd === 'guard' && x.got.restore && x.got.restore.length === MD.KEYS.length), 20000);
    ok(guarded, 'the app hands the helper the way back as soon as it hides the macOS Dock');
    const st = JSON.parse(fs.readFileSync(path.join(DIR, 'settings.json'), 'utf8'));
    ok(st.macDockBackup && typeof st.macDockBackup === 'object', 'the owner\'s Dock settings are saved before anything changes');
    app.kill('SIGKILL');
    ok(await until(() => read(L).some(x => x.exit), 8000), 'the app is gone');
    runs = read(L).filter(x => x.run).map(x => x.run.join(' '));
    ok(runs.length === MD.KEYS.length + 1 && runs[runs.length - 1] === 'killall Dock', `after kill -9 of the app, the helper restored the macOS Dock (${runs.length} commands)`);
    // 4. next start with the setting off: the backup the killed run left is restored first
    const st2 = JSON.parse(fs.readFileSync(path.join(DIR, 'settings.json'), 'utf8')); st2.hideMacDock = false; fs.writeFileSync(path.join(DIR, 'settings.json'), JSON.stringify(st2));
    const L2 = path.join(T, 'app2.log');
    app = spawn(electron, [boot, '--no-sandbox'], { env: { ...env, YPD_FAKE_LOG: L2 }, stdio: ['ignore', 'ignore', 'ignore'] });
    ok(await until(() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'settings.json'), 'utf8')).macDockBackup === null; } catch { return false; } }, 20000), 'the next start restores a Dock the last run left hidden, and clears the backup');
    app.kill('SIGTERM'); await wait(1500); try { app.kill('SIGKILL'); } catch {}
  }
  try { fs.rmSync(T, { recursive: true, force: true }); } catch {}
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch(e => { ok(false, 'crashed: ' + e.stack); process.exit(1); });
