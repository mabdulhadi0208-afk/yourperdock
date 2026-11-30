// 1.3 in the real main process, with the fake helper (test/fake-helper.js, protocol 5) standing in for native/ypd-dock:
//   - haptics: the dock's taps reach the helper as {"cmd":"haptic","kind":...} with the right kinds; alignment is also
//     rate limited here (one per 50 ms); unknown kinds are dropped; nothing is sent with Settings, Haptic feedback off, or
//     to a helper older than protocol 5
//   - the edge watch: while the dock is hidden the helper is told to watch that display's edge, and its {"ev":"edge"}
//     brings the dock back; once it is back the watch stops
//   - settings: auto-hide is on for a new install and turned on once for an update, the hide delay is clamped
// Run: xvfb-run -a npx electron test/haptics13.js --no-sandbox   (writes /tmp/ypd-haptics13.log)
const fs = require('fs'), path = require('path'), os = require('os');
const LOGF = '/tmp/ypd-haptics13.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const FLOG = path.join(os.tmpdir(), `ypd-haptics13-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
process.env.YPD_HELPER = `${node} ${path.join(__dirname, 'fake-helper.js')}`; process.env.YPD_FAKE_LOG = FLOG; process.env.YPD_NO_FILMS = '1';
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version });
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow } = require('electron');
const Settings = require('../lib/settings.js');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(60); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
const haps = () => got().filter(o => o.cmd === 'haptic').map(o => o.kind);
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 90000);
// settings, pure
{
  const fresh = Settings.sanitize({}); ok(fresh.autohide === true && fresh.hideDelay === 200 && fresh.haptics === true, 'a new install: auto-hide on, 0.2 s delay, haptics on');
  const old = Settings.sanitize({ autohide: false }); ok(Settings.migrate(old) && old.autohide === true && old.autohide13 === true, 'updating from 1.2 turns auto-hide on once');
  const chose = Settings.sanitize({ autohide: false, autohide13: true }); ok(!Settings.migrate(chose) && chose.autohide === false, 'after that, turning it off stays off');
  ok(Settings.sanitize({ hideDelay: 333 }).hideDelay === 200 && Settings.sanitize({ hideDelay: '500' }).hideDelay === 500 && Settings.sanitize({ hideDelay: 0 }).hideDelay === 0, 'the hide delay is one of 0, 200, 500, 1000 ms');
  ok(!('autohide13' in Settings.exportSettings({ autohide13: true }, '1.3.0').settings), 'the one-time flag stays on this Mac (never exported)');
}
app.whenReady().then(async () => {
  try {
    const dock = await until(() => find(/dock\.html/)); ok(!!dock, 'the dock is up');
    const js = c => dock.webContents.executeJavaScript(c);
    ok(!!(await until(() => main.helper && main.helper.running && main.helperProtocol >= 5)), `the fake helper runs, protocol ${main.helperProtocol}`);
    await until(() => js('document.querySelectorAll("#row .slot.app").length > 3'));
    // the dock's own taps, through the preload and main
    await js(`ypd.haptic('alignment'); ypd.haptic('level'); ypd.haptic('generic'); ypd.haptic('boom'); 1`);
    ok(!!(await until(() => haps().length >= 3)), 'taps reach the helper');
    let h = haps(); ok(h.join() === 'alignment,level,generic', `the right kinds, and an unknown one is dropped (${h})`);
    await js(`for (let i = 0; i < 10; i++) ypd.haptic('alignment'); 1`); await wait(400);
    const burst = haps().length - h.length; ok(burst <= 1, `alignment is rate limited in main too (${burst} of 10 sent at once)`);
    // a click on an app in the real dock: level
    const n0 = haps().length;
    await js(`(()=>{ const el = document.querySelectorAll('#row .slot.app')[2]; el.dispatchEvent(new MouseEvent('click', { bubbles: true })); })()`);
    ok(!!(await until(() => haps().slice(n0).includes('level'))), 'a click on an app in the dock taps level');
    // off
    main.patch({ haptics: false }); await wait(200); const n1 = haps().length;
    await js(`ypd.haptic('level'); ypd.haptic('generic'); document.querySelectorAll('#row .slot.app')[2].dispatchEvent(new MouseEvent('click', { bubbles: true })); 1`); await wait(500);
    ok(haps().length === n1, 'with Haptic feedback off, nothing reaches the helper');
    ok(main.haptic('level') === false, 'and main refuses on its own too');
    main.patch({ haptics: true }); await wait(150);
    // the edge watch while hidden
    main.patch({ autohide: true }); await wait(200);
    await js('__ypd.hide()');
    const ed = await until(() => got().filter(o => o.cmd === 'edges' && o.rects.length).pop(), 5000);
    ok(!!ed && ed.rects[0].edge === 'bottom', `hidden, the helper watches that display's edge (${ed && JSON.stringify(ed.rects[0])})`);
    main.helper.send({ cmd: 'fake:edge', id: ed.rects[0].id });
    ok(!!(await until(() => js('!__ypd.hidden'), 3000)), "the helper's edge event brings the dock back");
    ok(!!(await until(() => { const e = got().filter(o => o.cmd === 'edges').pop(); return e && e.rects.length === 0; }, 3000)), 'shown again, the edge watch stops');
    main.patch({ autohide: false }); await wait(150);
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); app.exit(fails ? 1 : 0);
});
