// 1.1 in the real main process, with the fake helper (test/fake-helper.js, protocol 3) standing in for native/ypd-dock:
//   - Spaces: off by default (the helper is told so and reports nothing), on from Settings, the strip appears in the real
//     dock window, a click asks the helper to switch, and the mark follows; unreadable Spaces hide the strip
//   - file drags: the dock tells the helper where it catches drags (dropzones), and while the helper says a file drag is
//     over it, that dock window catches the pointer (setIgnoreMouseEvents(false)), then lets it through again
//   - files dropped on a stack really move into its folder (or copy with Option), with Undo; only into a stack's folder
//   - per-app Open at Login through the login:items / login:set IPC (a fake list: YPD_FAKE_LOGIN)
// Run: xvfb-run -a npx electron test/helper11.js --no-sandbox   (writes /tmp/ypd-helper11.log)
const fs = require('fs'), path = require('path'), os = require('os');
const LOGF = '/tmp/ypd-helper11.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const FLOG = path.join(os.tmpdir(), `ypd-helper11-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-h11-')), STACK = path.join(TMP, 'Inbox'), SRC = path.join(TMP, 'Desk');
fs.mkdirSync(STACK); fs.mkdirSync(SRC); fs.writeFileSync(path.join(SRC, 'Notes.txt'), 'n'); fs.writeFileSync(path.join(SRC, 'Photo.png'), 'p'); fs.writeFileSync(path.join(STACK, 'Photo.png'), 'old');
process.env.YPD_HELPER = `${node} ${path.join(__dirname, 'fake-helper.js')}`; process.env.YPD_FAKE_LOG = FLOG; process.env.YPD_NO_FILMS = '1';
process.env.YPD_FAKE_LOGIN = JSON.stringify(['/Applications/Mail.app']);
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version, stacks: [{ path: STACK, view: 'fan' }] });
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(80); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  try {
    const dock = await until(() => find(/dock\.html/)); ok(!!dock, 'the dock is up');
    const js = c => dock.webContents.executeJavaScript(c);
    ok(!!(await until(() => main.helper && main.helper.running)), 'the fake helper runs');
    ok(!!(await until(() => got().some(o => o.cmd === 'spaces' && o.on === false))), 'Spaces are off by default and the helper is told so (it reports nothing)');
    ok(!(await js('!!document.querySelector(".slot.sp")')), 'no desktops strip while it is off');
    // file drags: the dock says where it catches them
    const dz = await until(() => got().filter(o => o.cmd === 'dropzones' && o.rects.length).pop());
    const r0 = [...main.docks.values()][0], b = r0.win.getBounds();
    ok(!!dz && dz.rects[0].w > 200 && dz.rects[0].y > b.y && dz.rects[0].y + dz.rects[0].h <= b.y + b.height + 1, `the dock hands the helper its drop zone (${dz && JSON.stringify(dz.rects[0])})`);
    const calls = []; const orig = r0.win.setIgnoreMouseEvents.bind(r0.win); r0.win.setIgnoreMouseEvents = (v, o) => { calls.push(v); return orig(v, o); };
    main.helper.send({ cmd: 'fake:filedrag', id: dz.rects[0].id });
    ok(!!(await until(() => calls.includes(false) && r0.fileDrag)), 'a file drag over the dock makes its window catch the pointer');
    await js('ypd.hover(false)'); await wait(150);
    ok(calls[calls.length - 1] === false, 'and it keeps catching it for the whole drag, whatever the pointer says');
    main.helper.send({ cmd: 'fake:filedrag', id: null });
    ok(!!(await until(() => calls[calls.length - 1] === true && !r0.fileDrag)), 'when the drag leaves or ends the window lets the pointer through again');
    // Spaces on
    main.patch({ spaces: true });
    ok(!!(await until(() => got().some(o => o.cmd === 'spaces' && o.on === true))), 'turning Desktops on tells the helper');
    ok(!!(await until(() => js('document.querySelectorAll(".slot.sp .spc").length === 4'))), 'the strip shows every Space (three desktops and a fullscreen app)');
    ok(await js('document.querySelector(".slot.sp .spc.cur").dataset.id === "11" && document.querySelector(".slot.sp .spc.cur").textContent === "1"'), 'the current desktop is marked');
    await js('document.querySelector(\'.slot.sp .spc[data-id="13"]\').click()');
    ok(!!(await until(() => got().some(o => o.cmd === 'spacego' && o.id === 13))), 'clicking a desktop asks the helper to switch to it');
    ok(!!(await until(() => js('document.querySelector(".slot.sp .spc.cur").dataset.id === "13"'))), 'the mark moves to the new desktop when the helper reports it');
    ok(main.spaces.ok && main.spaces.list.length === 4 && main.spaces.switch === 'number', 'the main process keeps the cleaned report');
    const asked = got().filter(o => o.cmd === 'spaces' && o.on === undefined).length; await js('ypd.hover(true)'); await wait(200);
    ok(got().filter(o => o.cmd === 'spaces' && o.on === undefined).length === asked + 1, 'visiting the dock asks again once (desktops added in Mission Control show up)');
    await js('ypd.hover(true)'); await wait(200);
    ok(got().filter(o => o.cmd === 'spaces' && o.on === undefined).length === asked + 1, 'but not on every visit (at most every 3 s)');
    await js('ypd.hover(false)');
    main.patch({ spaces: false });
    ok(!!(await until(() => js('!document.querySelector(".slot.sp")'))), 'turning it off takes the strip away');
    // stack drops, for real
    const res = await js(`ypd.stackDrop(${JSON.stringify(STACK)}, ${JSON.stringify([path.join(SRC, 'Notes.txt'), path.join(SRC, 'Photo.png')])}, false)`);
    ok(res.ok && res.n === 2 && fs.existsSync(path.join(STACK, 'Notes.txt')) && fs.existsSync(path.join(STACK, 'Photo 2.png')) && !fs.existsSync(path.join(SRC, 'Notes.txt')), `files dropped on a stack move into its folder, a taken name gets " 2" (${JSON.stringify(res)})`);
    const un = await js('ypd.stackUndo()');
    ok(un === 2 && fs.existsSync(path.join(SRC, 'Notes.txt')) && fs.existsSync(path.join(SRC, 'Photo.png')) && !fs.existsSync(path.join(STACK, 'Notes.txt')) && fs.readFileSync(path.join(STACK, 'Photo.png'), 'utf8') === 'old', 'Undo puts them back where they were');
    const cp = await js(`ypd.stackDrop(${JSON.stringify(STACK)}, ${JSON.stringify([path.join(SRC, 'Notes.txt')])}, true)`);
    ok(cp.ok && cp.copy && fs.existsSync(path.join(STACK, 'Notes.txt')) && fs.existsSync(path.join(SRC, 'Notes.txt')), 'with Option it copies instead');
    const bad = await js(`ypd.stackDrop(${JSON.stringify(SRC)}, ${JSON.stringify([path.join(STACK, 'Notes.txt')])}, false)`);
    ok(!bad.ok && fs.existsSync(path.join(STACK, 'Notes.txt')), 'a folder that is not a stack is refused');
    // per-app Open at Login
    const li = await js('ypd.loginItems()'); ok(li.ok && li.list.includes('/Applications/Mail.app'), 'login items are read');
    const on = await js('ypd.setLoginItem("/Applications/Safari.app", true)'); ok(on.ok && on.on && (await js('ypd.loginItems()')).list.includes('/Applications/Safari.app'), 'an app can be set to open at login');
    const off = await js('ypd.setLoginItem("/Applications/Safari.app", false)'); ok(off.ok && !off.on, 'and back');
    const evil = await js('ypd.setLoginItem("/etc/passwd", true)'); ok(!evil.ok, 'only apps can be login items');
    const logTxt = fs.readFileSync(path.join(T.DIR, 'logs', 'yourperdock.log'), 'utf8'); ok(!/UNCAUGHT|UNHANDLED/.test(logTxt), 'no errors in the log');
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); setTimeout(() => app.exit(fails ? 1 : 0), 400);
});
