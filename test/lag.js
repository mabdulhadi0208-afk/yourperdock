// The lag gate (after Surge 3.1.4's): boots the real app with a fake Applications folder of 400 apps and a Mac's costs
// simulated (every process the MAIN thread starts holds it for LAG_SPAWN_MS, default 100 ms; every synchronous read of an
// Applications folder for LAG_FS_MS, default 150 ms), then checks:
//   1. start-up never holds the main process for 250 ms or more
//   2. every IPC the dock and Settings use answers in under 50 ms of main-thread time
//   3. no helper process is started from the main thread while the dock runs (they start on a worker, lib/procs.js)
//   4. idle CPU of every YourperDock process over LAG_IDLE_S seconds (default 15) is near zero, and the dock's frame
//      loop is not running
//   5. magnification in the real dock window: the work per frame stays at most 4 ms p95 and 8 ms worst (240 and 120 Hz)
//   6. with auto-hide, the hidden dock rests: no frame loop, no widget polling
// Run: xvfb-run -a npx electron test/lag.js --no-sandbox   (writes /tmp/ypd-lag.log and /tmp/ypd-lag.json)
const fs = require('fs'), path = require('path'), os = require('os');
const { performance } = require('perf_hooks');
const LOGF = '/tmp/ypd-lag.log'; try { fs.unlinkSync(LOGF); } catch {}
const LOG = m => { console.log(m); try { fs.appendFileSync(LOGF, m + '\n'); } catch {} };
let fails = 0; const ok = (c, m) => { LOG((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const APPS = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-apps-'));
for (let i = 0; i < 400; i++) fs.mkdirSync(path.join(APPS, `App ${String(i).padStart(3, '0')}.app`));
process.env.YPD_APP_DIRS = APPS;
process.env.YPD_FAKE_WIDGETS = JSON.stringify({ battery: { level: 70, state: 'discharging', remaining: '3:10', source: 'Battery' }, volume: 40 });
process.env.YPD_NO_FILMS = '1';
const SPAWN_MS = +(process.env.LAG_SPAWN_MS ?? 100), FS_MS = +(process.env.LAG_FS_MS ?? 150), IDLE_S = +(process.env.LAG_IDLE_S || 15);
const busy = ms => { const e = performance.now() + ms; while (performance.now() < e); };
{ const o = fs.readdirSync; fs.readdirSync = function (d, ...a) { if (String(d).startsWith(APPS)) busy(FS_MS); return o.call(this, d, ...a); };
  const op = fs.promises.readdir; fs.promises.readdir = async function (d, ...a) { if (String(d).startsWith(APPS)) await new Promise(r => setTimeout(r, FS_MS)); return op.call(this, d, ...a); }; }
const cp = require('child_process'); let spawns = 0; const spawnNames = {};
for (const k of ['spawn', 'execFile', 'execFileSync', 'exec']) { const o = cp[k]; cp[k] = function (...a) { busy(SPAWN_MS); spawns++; const n = path.basename(String(a[0])); spawnNames[n] = (spawnNames[n] || 0) + 1; return o.apply(this, a); }; }
const t0 = performance.now(); let readyAt = null; const blocks = []; let last = t0;
const det = setInterval(() => { const n = performance.now(); if (n - last > 40) blocks.push({ at: last - t0, ms: n - last - 10 }); last = n; }, 10);
const { app, BrowserWindow } = require('electron');
app.prependOnceListener('ready', () => { readyAt = performance.now() - t0; });
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version, widgets: { clock: true, battery: true, volume: true, media: false } });
const T = require('./boot.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const pct = (d, p) => { if (!d.length) return 0; const s = [...d].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
setTimeout(() => { LOG('TIMEOUT'); app.exit(1); }, 240000);
const out = {};
app.whenReady().then(async () => {
  try {
    await wait(4000);
    const startup = blocks.filter(b => b.at + b.ms >= readyAt - 5); const worst = Math.max(0, ...startup.map(b => b.ms));
    out.startupBlockMs = Math.round(worst);
    ok(worst < 250, `start-up never holds the main process for 250 ms or more (worst ${worst.toFixed(0)} ms, blocks ${JSON.stringify(startup.map(b => Math.round(b.ms)))})`);
    const dock = find(/dock\.html/); ok(!!dock, 'the dock is up');
    const js = c => dock.webContents.executeJavaScript(c);
    const sp0 = spawns;
    const ipcs = ['ypd.appsInstalled()', 'ypd.appsRunning()', 'ypd.getSettings()', 'ypd.info()', 'ypd.stack("~")', 'ypd.trashCount()', 'ypd.whatsNew()', 'ypd.updater("state")', 'ypd.widgetsNow()'];
    for (const e of ipcs) for (let i = 0; i < 3; i++) await js(e).catch(() => null);
    const inst = await js('ypd.appsInstalled()'); ok(Array.isArray(inst) && inst.filter(a => a.path.startsWith(APPS)).length === 400, `apps:installed lists all 400 apps (${inst && inst.length})`);
    const st = await js('ypd.lagStats()'); const worstIpc = Object.entries(st.ipc).sort((a, b) => b[1].max - a[1].max);
    out.ipcMaxMs = +(worstIpc[0] ? worstIpc[0][1].max : 0).toFixed(2);
    LOG('ipc main-thread time, worst first: ' + worstIpc.slice(0, 6).map(([k, v]) => `${k} ${v.max.toFixed(1)} ms`).join(', '));
    ok(worstIpc.every(([, v]) => v.max < 50), `every IPC answers in under 50 ms of main-thread time (worst ${worstIpc[0] && worstIpc[0][0]} ${out.ipcMaxMs} ms)`);
    ok(spawns === sp0, `no helper process started from the main thread while the dock is used (${spawns - sp0}; at start ${sp0}: ${JSON.stringify(spawnNames)})`);
    // idle
    await wait(1500); app.getAppMetrics();
    const evBlocksBefore = blocks.length; await wait(IDLE_S * 1000);
    const met = app.getAppMetrics(); const cpu = met.reduce((a, m) => a + (m.cpu.percentCPUUsage || 0), 0);
    out.idleCpuPercent = +cpu.toFixed(2); out.idleProcesses = met.length;
    LOG(`idle ${IDLE_S} s: ${met.length} processes, CPU ${met.map(m => `${m.type} ${m.cpu.percentCPUUsage.toFixed(2)}%`).join(', ')}`);
    ok(cpu < 3, `idle CPU of every YourperDock process together stays near zero (${cpu.toFixed(2)}%)`);
    ok(blocks.length === evBlocksBefore, `no main-thread block while idle (${blocks.length - evBlocksBefore})`);
    ok(!(await js('__ypd.state.raf')), 'the dock\'s frame loop is not running at rest');
    // magnification in the real window
    await js('__ypd.measure()'); const pos = await js(`__ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
    await js('__ypd.work(true)');
    const y = Math.round(pos[0][1]);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= 80; i++) { const x = Math.round(pos[0][0] - 40 + (pos[pos.length - 1][0] - pos[0][0] + 80) * (pass ? 1 - i / 80 : i / 80)); dock.webContents.sendInputEvent({ type: 'mouseMove', x, y }); await wait(12); }
    const work = await js('__ypd.work(false)');
    out.magFrames = work.length; out.magWorkP95 = +pct(work, .95).toFixed(3); out.magWorkMax = +Math.max(0, ...work).toFixed(3);
    LOG(`magnification in the real dock: ${work.length} frames, work p95 ${out.magWorkP95} ms, worst ${out.magWorkMax} ms`);
    ok(work.length > 60 && out.magWorkP95 <= 4 && out.magWorkMax <= 8, `magnification frame work fits 240 Hz (p95 ${out.magWorkP95} ms <= 4, worst ${out.magWorkMax} ms <= 8)`);
    // auto-hide: hidden means resting
    dock.webContents.sendInputEvent({ type: 'mouseMove', x: 30, y: 30 }); await wait(400);
    T.main.patch({ autohide: true }); await wait(2500);
    const hid = await js('__ypd.state'); ok(hid.hidden && !hid.raf, 'with auto-hide the dock slides away and its frame loop stops');
    ok(![...T.main.docks.values()].some(r => r.shown), 'the main process knows the dock rests (widget polling stops)');
    app.getAppMetrics(); await wait(5000); const met2 = app.getAppMetrics(); const cpu2 = met2.reduce((a, m) => a + (m.cpu.percentCPUUsage || 0), 0);
    out.hiddenCpuPercent = +cpu2.toFixed(2); ok(cpu2 < 3, `hidden, it costs nothing either (${cpu2.toFixed(2)}% CPU)`);
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  clearInterval(det);
  fs.writeFileSync('/tmp/ypd-lag.json', JSON.stringify(out, null, 1));
  LOG(fails ? `FAILED ${fails}` : 'ALL PASS'); T.main.cleanExit(); app.exit(fails ? 1 : 0);
});
