// 1.2, the lid fold, in the real main process with the fake helper (test/fake-helper.js, protocol 4) standing in for
// native/ypd-dock and its hinge sensor:
//   - the angle-to-progress mapping (ui/lidmath.js)
//   - the helper is asked for the angle only while Lid animation is on, and told to stop when it is turned off
//   - the overlay appears only under the threshold, is click-through and on top, follows the angle, finishes on the real
//     close, and is destroyed when the lid opens again; nothing loops once the fold settles
//   - the frame work stays under the 4 ms p95 budget while the lid moves
//   - Preview plays the whole close and open once, then the window goes
//   - a Mac without the sensor: no overlay, and Settings says Not available on this Mac
//   - shots of the fold at p = .3, .7 and 1 in light and dark, and the Settings row (LID_SHOTS, default /tmp/ypd-lid-shots)
// Run: xvfb-run -a npx electron test/lid.js --no-sandbox   (writes /tmp/ypd-lid.log)
const fs = require('fs'), path = require('path'), os = require('os');
const LOGF = '/tmp/ypd-lid.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const SHOTS = process.env.LID_SHOTS || '/tmp/ypd-lid-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const FLOG = path.join(os.tmpdir(), `ypd-lid-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
process.env.YPD_HELPER = `${node} ${path.join(__dirname, 'fake-helper.js')}`; process.env.YPD_FAKE_LOG = FLOG; process.env.YPD_NO_FILMS = '1';
process.env.YPD_FAKE_CAPTURE = 'none';   // 1.4: no Screen Recording, so the 1.2 ink fold (the fallback) is what plays here
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version });
const L = require('../ui/lidmath.js');
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow, nativeTheme } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(50); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
const angle = a => main.helper.send({ cmd: 'fake:lid', angle: a });
const lidWin = () => main.lidWin && !main.lidWin.isDestroyed() ? main.lidWin : null;
const lj = c => lidWin().webContents.executeJavaScript(c);
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 150000);
app.whenReady().then(async () => {
  try {
    // the mapping
    ok(L.progress(140) === 0 && L.progress(100) === 0 && L.progress(15) === 1 && L.progress(3) === 1 && L.progress(NaN) === 0 && L.progress(undefined) === 0, 'progress is 0 at 100 degrees or more and 1 at 15 or less (and 0 for nonsense)');
    ok(Math.abs(L.progress(57.5) - 0.5) < 1e-9, 'half way between open and closed is half the fold');
    let mono = true; for (let a = 120; a > 0; a -= 0.5) if (L.progress(a - 0.5) < L.progress(a)) mono = false; ok(mono, 'the fold only ever grows as the lid closes');
    ok(L.progress(97) < 0.01 && L.progress(20) > 0.99, 'eased: it starts gently and lands softly');
    ok(!L.wantsOverlay(120) && !L.wantsOverlay(99) && L.wantsOverlay(97) && !L.wantsOverlay(null), 'the overlay is only wanted under the threshold');
    ok(L.panels(0) === 0 && L.panels(1) === 1 && L.words(0.5) === 0 && L.words(1) === 1, 'the panels meet exactly at 1, and the words only show at the very end');
    ok(L.previewAngle(0) > 100 && L.previewAngle(2000) < 15 && L.previewAngle(L.PREVIEW_MS) > 100, 'the preview sweep goes from open to shut and back');

    ok(!!(await until(() => main.helper && main.helper.running)), 'the fake helper runs');
    ok(main.S.lidAnimation === true, 'Lid animation is on by default');
    ok(!!(await until(() => got().some(o => o.cmd === 'lid' && o.on === true))), 'the helper is asked for the lid angle');
    ok(!!(await until(() => main.lidSupported === true)), 'the sensor is reported as found');
    angle(118); await wait(200); angle(104); await wait(200); angle(99); await wait(300);
    ok(!lidWin() && !find(/lid\.html/), 'no overlay while the lid is open, even close to the threshold');

    angle(80); const w = await until(() => lidWin() && !lidWin().webContents.isLoading() && lidWin());
    ok(!!w, 'under the threshold the overlay window opens');
    await until(() => lj('!!window.__lid'));
    const { screen } = require('electron'); const db = (screen.getAllDisplays().find(d => d.internal) || screen.getPrimaryDisplay()).bounds, wb = w.getBounds();
    ok(!w.isFocusable() && w.isAlwaysOnTop() && Math.abs(wb.width - db.width) <= 2 && Math.abs(wb.height - db.height) <= 2, `it is on top, never takes focus, and covers the built-in display (${wb.width}x${wb.height} of ${db.width}x${db.height})`);
    for (const a of [70, 60, 50, 40]) { angle(a); await wait(40); }
    const settled = await until(async () => !(await lj('__lid.running')), 4000);
    const p40 = await lj('__lid.p');
    ok(!!settled && Math.abs(p40 - L.progress(40)) < 0.002, `the fold follows the angle and settles on it (p ${p40.toFixed(3)} for 40 degrees)`);
    const f0 = await lj('__lid.frames'); await wait(600); const f1 = await lj('__lid.frames');
    ok(f1 === f0, 'once it settles nothing runs: no frames while the lid rests');

    // the frame budget while the lid moves, about 60 reads a second like the real helper
    for (let a = 40; a <= 96; a += 1) { angle(a); await wait(16); }
    for (let a = 96; a >= 18; a -= 1) { angle(a); await wait(16); }
    await until(async () => !(await lj('__lid.running')), 4000);
    const st = await lj('__lid.stats()');
    ok(st.frames > 60 && st.p95 < 4, `frame work stays under 4 ms p95 (${st.p95.toFixed(3)} ms p95, ${st.max.toFixed(3)} ms worst, ${st.frames} frames)`);

    // the real close: it finishes cleanly, then the wake parts it and the window goes
    main.helper.send({ cmd: 'fake:lidclose' });
    ok(!!(await until(async () => (await lj('__lid.p')) > 0.999 && !(await lj('__lid.running')), 4000)), 'the real close finishes the fold');
    ok(await lj('getComputedStyle(document.getElementById("gn")).opacity === "1"'), 'and "Good night" is on the ink');
    angle(30); await wait(200);
    ok((await lj('__lid.p')) > 0.999, 'after the close the fold holds shut whatever the sensor says, until the wake');
    main.helper.send({ cmd: 'fake:lidwake' }); await wait(50);
    for (const a of [40, 70, 100, 115]) { angle(a); await wait(60); }
    ok(!!(await until(() => !lidWin() && !find(/lid\.html/), 4000)), 'when the lid opens again the fold parts and the overlay window is destroyed');

    // off: the helper stops reading, and no overlay
    main.patch({ lidAnimation: false });
    ok(!!(await until(() => got().some(o => o.cmd === 'lid' && o.on === false))), 'turning it off tells the helper to stop reading the angle');
    angle(40); await wait(400); ok(!lidWin(), 'off: no overlay, whatever the angle');

    // Preview: the whole close and open once, on any Mac, even with the setting off
    main.lidPreview(); const pw = await until(() => lidWin()); ok(!!pw, 'Preview opens the fold');
    await until(() => lj('!!window.__lid'));
    ok(!!(await until(async () => lidWin() && (await lj('__lid.p')) > 0.98, 4000)), 'the preview folds all the way shut');
    ok(!!(await until(() => !lidWin() && !find(/lid\.html/), 7000)), 'then opens again and the window goes');

    // shots: the fold at .3, .7 and 1, light and dark, over a calm stand-in desktop
    main.patch({ lidAnimation: true });
    for (const theme of ['paper', 'ink']) {
      main.patch({ theme }); await wait(250);
      angle(60); const sw = await until(() => lidWin() && !lidWin().webContents.isLoading() && lidWin()); await until(() => lj('!!window.__lid'));
      await lj(`(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:-1;background:${theme === 'ink' ? '#2b2925' : '#d9d3c7'}'; d.innerHTML = '<div style="position:absolute;left:12%;top:14%;width:56%;height:58%;border-radius:12px;background:${theme === 'ink' ? '#161512' : '#fcfbf8'};box-shadow:0 18px 44px -22px rgba(0,0,0,.5)"></div>'; document.body.prepend(d); document.body.style.background = 'transparent'; })()`);
      for (const p of [0.3, 0.7, 1]) { await lj(`__lid.render(${p})`); await wait(120); fs.writeFileSync(path.join(SHOTS, `fold-${theme}-${String(p).replace('.', '')}.png`), (await sw.capturePage()).toPNG()); }
      main.dropLid(); angle(118); await wait(200);
    }
    const s = main.openSettings('look'); await until(() => !s.webContents.isLoading()); await wait(700);
    await s.webContents.executeJavaScript('document.getElementById("lidsec").scrollIntoView({block:"center"})'); await wait(500);
    fs.writeFileSync(path.join(SHOTS, 'settings-lid-ink.png'), (await s.webContents.capturePage()).toPNG());
    main.patch({ theme: 'paper' }); await wait(500); fs.writeFileSync(path.join(SHOTS, 'settings-lid-paper.png'), (await s.webContents.capturePage()).toPNG());
    ok(!(await s.webContents.executeJavaScript('getComputedStyle(document.getElementById("lidna")).display !== "none"')), 'on a Mac with the sensor Settings does not say it is unavailable');

    // a Mac without the sensor
    main.helper.send({ cmd: 'fake:capture', ok: false, why: 'os' });   // and before macOS 14: no glass unfold either
    main.helper.send({ cmd: 'fake:nolid' }); main.patch({ lidAnimation: false }); await wait(150); main.patch({ lidAnimation: true });
    ok(!!(await until(() => main.lidSupported === false)), 'a Mac without the sensor is reported as unsupported');
    angle(40); main.helper.send({ cmd: 'fake:lidclose' }); await wait(500);
    ok(!lidWin() && !find(/lid\.html/), 'unsupported means no overlay');
    ok(!!(await until(() => s.webContents.executeJavaScript('getComputedStyle(document.getElementById("lidna")).display !== "none" && document.querySelector("#lidsec .tg").disabled'))), 'Settings says Not available on this Mac and rests the switch');
    await wait(300); fs.writeFileSync(path.join(SHOTS, 'settings-lid-unavailable.png'), (await s.webContents.capturePage()).toPNG());
    log('shots in ' + SHOTS);
    const logTxt = fs.readFileSync(path.join(T.DIR, 'logs', 'yourperdock.log'), 'utf8'); ok(!/UNCAUGHT|UNHANDLED/.test(logTxt), 'no errors in the log');
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); setTimeout(() => app.exit(fails ? 1 : 0), 400);
});
