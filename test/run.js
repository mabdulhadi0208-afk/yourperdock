// npm test: every test, one after another, each in its own process. Electron tests run under xvfb-run on Linux without a
// display. Prints one summary line per test and exits non-zero if any failed.  node test/run.js [names...] | shots | shots1x
const { spawnSync } = require('child_process'); const path = require('path');
const NODE = ['unit', 'macdock', 'updater-stall', 'liveui'];
const ELECTRON = ['smoke', 'dockfeel', 'gestures', 'helper11', 'lid', 'lag', 'flow', 'whatsnew', 'hide13', 'haptics13', 'lid14', 'liveui-e2e', 'apps151', 'fix153'];
// shots: the 2x (Retina) screenshots, test/shots2x.js; shots1x: the same at 1x, test/shots.js
let want = process.argv.slice(2); if (want[0] === 'shots') want = ['shots2x']; else if (want[0] === 'shots1x') want = ['shots'];
const list = want.length ? want : [...NODE, ...ELECTRON];
const needX = process.platform === 'linux' && !process.env.DISPLAY;
const electron = require('electron');
const results = [];
for (const t of list) {
  const file = path.join(__dirname, t + '.js'), t0 = Date.now();
  const isNode = NODE.includes(t);
  // 1.5.3: the 2x screenshots need a screen twice the windows' size: on xvfb-run's default 1280 x 1024 a 1400 x 620 window
  // at 2x was clamped to 640 x 512, the dock ran off both ends, and the right-click step found no menu and hung
  const xv = needX ? ['xvfb-run', '-a', ...(t === 'shots2x' ? ['-s', '-screen 0 3200x2000x24'] : [])] : [];
  const cmd = isNode ? (needX && t === 'macdock' ? ['xvfb-run', '-a', process.execPath, file] : [process.execPath, file]) : [...xv, electron, file, '--no-sandbox'];
  const env = { ...process.env, YPD_NODE: process.execPath }; delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(cmd[0], cmd.slice(1), { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000, maxBuffer: 64 << 20 });
  const lines = (r.stdout || '').split('\n'); const pass = lines.filter(l => /^PASS /.test(l)).length, fail = lines.filter(l => /^FAIL /.test(l));
  const okay = r.status === 0 && fail.length === 0 && pass > 0;
  results.push(okay); console.log(`${okay ? 'ok  ' : 'FAIL'} ${t.padEnd(14)} ${pass} passed, ${fail.length} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  for (const f of fail) console.log('     ' + f);
  for (const l of lines.filter(l => /^(perf|idle|magnification|ipc|hidden|  spring)/.test(l))) console.log('     ' + l.trim());
}
process.exit(results.every(Boolean) ? 0 : 1);
