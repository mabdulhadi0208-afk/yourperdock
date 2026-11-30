// 1.4, the glass fold, in the real main process with the fake helper (test/fake-helper.js, protocol 6):
//   - the helper is told to play the glass fold while Settings, Lid animation is on, and off when it is off
//   - when the helper can play it, YourperDock never opens its own (ink) overlay, and Preview plays on the helper
//   - without Screen Recording the ink fold from 1.2 plays instead, Preview plays the ink fold, and Settings offers
//     Grant Screen Recording; granting it hands the fold back to the helper and the ink overlay goes
//   - Settings says "Follows your lid" with a sensor, and "Plays when you open the lid" on a Mac without one
//   - the sensor candidates the helper looked at land in the log (for diagnosing a Mac that says not available)
// Run: xvfb-run -a npx electron test/lid14.js --no-sandbox   (writes /tmp/ypd-lid14.log)
const fs = require('fs'), path = require('path'), os = require('os');
const LOGF = '/tmp/ypd-lid14.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const FLOG = path.join(os.tmpdir(), `ypd-lid14-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
process.env.YPD_HELPER = `${node} ${path.join(__dirname, 'fake-helper.js')}`; process.env.YPD_FAKE_LOG = FLOG; process.env.YPD_NO_FILMS = '1';
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version });
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(50); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
const angle = a => main.helper.send({ cmd: 'fake:lid', angle: a });
const lidWin = () => main.lidWin && !main.lidWin.isDestroyed() ? main.lidWin : null;
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  try {
    ok(!!(await until(() => main.helper && main.helper.running && main.helperProtocol >= 6)), `the fake helper speaks protocol ${main.helperProtocol}`);
    ok(!!(await until(() => got().some(o => o.cmd === 'lidfx' && o.on === true))), 'the helper is told to play the glass fold (Lid animation is on)');
    ok(!!(await until(() => main.lidFx.native === true)), 'it says it can (macOS 14, the built-in screen, Screen Recording)');
    // the glass fold: YourperDock's own overlay stays out of it
    for (const a of [118, 110, 90, 60, 30]) { angle(a); await wait(80); }
    main.helper.send({ cmd: 'fake:lidclose' }); await wait(400);
    ok(!lidWin() && !find(/lid\.html/), 'with the glass fold the ink overlay never opens, even through the close');
    angle(118); await wait(200);
    // Preview on the helper
    main.lidPreview(); ok(!!(await until(() => got().some(o => o.cmd === 'lidfx' && o.preview === true))), 'Preview plays the glass fold on the helper');
    await wait(300); ok(!lidWin(), 'and not the ink one');
    // Settings with a sensor
    const s = main.openSettings('look'); await until(() => !s.webContents.isLoading()); await wait(800);
    const sj = c => s.webContents.executeJavaScript(c);
    ok(!!(await until(() => sj(`document.getElementById('lidmode').textContent === 'Follows your lid'`))), 'Settings says Follows your lid');
    ok(await sj(`!document.getElementById('lidgrantrow').classList.contains('show')`), 'and asks for nothing');
    // Screen Recording is taken away: the ink fold is the fallback
    main.helper.send({ cmd: 'fake:capture', ok: false }); ok(!!(await until(() => main.lidFx.native === false && main.lidFx.why === 'permission')), 'without Screen Recording the helper says so');
    angle(80); ok(!!(await until(() => lidWin())), 'and the 1.2 ink fold plays instead');
    angle(118); await wait(300); main.dropLid();
    ok(!!(await until(() => sj(`document.getElementById('lidgrantrow').classList.contains('show')`))), 'Settings offers Grant Screen Recording');
    await s.webContents.executeJavaScript('document.getElementById("lidsec").scrollIntoView({block:"center"})'); await wait(400);
    fs.mkdirSync('/tmp/ypd-lid14', { recursive: true }); fs.writeFileSync('/tmp/ypd-lid14/settings-grant.png', (await s.webContents.capturePage()).toPNG());
    main.lidPreview(); ok(!!(await until(() => lidWin())), 'Preview without Screen Recording plays the ink fold');
    main.dropLid();
    // grant
    angle(80); await until(() => lidWin());
    await sj(`document.getElementById('lidgrant').click()`);
    ok(!!(await until(() => got().some(o => o.cmd === 'lidfx' && o.grant === true))), 'Grant asks the helper for Screen Recording (and opens the pane on a Mac)');
    main.helper.send({ cmd: 'lidfx' });
    ok(!!(await until(() => main.lidFx.native === true)), 'once granted the glass fold is back');
    ok(!!(await until(() => !lidWin())), 'and the ink overlay goes');
    angle(118); await wait(200);
    // a Mac without the sensor
    main.helper.send({ cmd: 'fake:nolid' }); main.patch({ lidAnimation: false }); await wait(150); main.patch({ lidAnimation: true });
    ok(!!(await until(() => main.lidSupported === false)), 'a Mac without the sensor');
    ok(!!(await until(() => sj(`document.getElementById('lidmode').textContent.startsWith('Plays when you open the lid')`))), 'Settings says it plays when you open the lid (no lid sensor)');
    ok(await sj(`getComputedStyle(document.getElementById('lidna')).display === 'none' && !document.querySelector('#lidsec .tg').disabled`), 'and keeps the switch, since the unfold plays there');
    await wait(300); fs.writeFileSync('/tmp/ypd-lid14/settings-nosensor.png', (await s.webContents.capturePage()).toPNG());
    main.patch({ lidAnimation: false }); ok(!!(await until(() => got().some(o => o.cmd === 'lidfx' && o.on === false))), 'Lid animation off tells the helper to stop');
    // the candidates land in the log
    main.helper.send({ cmd: 'fake:lidprobe' }); await wait(300);
    const logTxt = fs.readFileSync(path.join(T.DIR, 'logs', 'yourperdock.log'), 'utf8');
    ok(/lid: sensor candidates .*"product":33028/.test(logTxt), 'every sensor candidate the helper saw is in the log');
    ok(!/UNCAUGHT|UNHANDLED/.test(logTxt), 'no errors in the log');
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); setTimeout(() => app.exit(fails ? 1 : 0), 400);
});
