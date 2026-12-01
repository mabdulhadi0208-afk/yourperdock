// 1.5.1, in the real main process with the fake helper (test/fake-helper.js, YPD_FAKE_LID=permission):
//   - the lid sensor is there but Input Monitoring is not granted: main keeps the reason, Settings says Waiting for
//     Input Monitoring and offers Allow Input Monitoring (never "Not available on this Mac"), the button asks the helper
//     ({"cmd":"lid","grant":true}), Settings coming back into focus asks it to look again, and once allowed the lid follows
//   - choosing the dock's apps: Settings, Apps in the dock lists them; Remove (with Undo), drag a row to move it, Option
//     and the arrow keys, Add apps (a sheet of installed apps with search) and Reset to my Mac's Dock all change the
//     dock at once, and nothing is written to the macOS Dock
//   - the dock's own right-click menu offers Choose Apps...
//   - screenshots of the new Settings parts, light and dark (/tmp/ypd-apps151/)
// Run: xvfb-run -a npx electron test/apps151.js --no-sandbox   (writes /tmp/ypd-apps151.log)
const fs = require('fs'), path = require('path'), os = require('os');
const LOGF = '/tmp/ypd-apps151.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const node = process.env.YPD_NODE || 'node';
const FLOG = path.join(os.tmpdir(), `ypd-apps151-${process.pid}.log`); try { fs.unlinkSync(FLOG); } catch {}
// installed apps: a throwaway Applications folder
const APPS = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-apps-'));
const NAMES = ['Arc', 'Calculator', 'Figma', 'Keynote', 'Notion', 'Pages', 'Preview', 'Safari', 'Terminal', 'Xcode'];
for (const n of NAMES) fs.mkdirSync(path.join(APPS, n + '.app'), { recursive: true });
const P = n => path.join(APPS, n + '.app');
const MACDOCK = `(\n${[P('Safari'), P('Terminal'), '/Users/you/Downloads', P('Notion')].map(p => `    { "tile-data" = { "file-data" = { "_CFURLString" = "file://${encodeURI(p)}${p.endsWith('.app') ? '/' : '/'}"; "_CFURLStringType" = 15; }; }; },`).join('\n')}\n)`;
Object.assign(process.env, { YPD_HELPER: `${node} ${path.join(__dirname, 'fake-helper.js')}`, YPD_FAKE_LOG: FLOG, YPD_NO_FILMS: '1', YPD_FAKE_LID: 'permission', YPD_FAKE_CAPTURE: 'none',
  YPD_APP_DIRS: APPS, YPD_FAKE_MACDOCK: MACDOCK, YPD_FAKE_RUNNING: JSON.stringify([{ path: P('Xcode'), name: 'Xcode', pid: 4343, front: true }]) });
const START = [P('Safari'), P('Calculator'), P('Pages'), P('Preview')];
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: require('../package.json').version, pinned: START, recents: false });
const T = require('./boot.js'); const { app, main } = T;
const { BrowserWindow } = require('electron');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(50); } return null; };
const got = () => { try { return fs.readFileSync(FLOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(o => o.got).map(o => o.got); } catch { return []; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 150000);
app.whenReady().then(async () => {
  try {
    ok(!!(await until(() => main.helper && main.helper.running && main.helperProtocol >= 6)), `the fake helper speaks protocol ${main.helperProtocol}`);
    /* ---------------------------------------------------------------- the lid without Input Monitoring */
    ok(!!(await until(() => main.lidSupported === false && main.lidWhy === 'permission')), 'without Input Monitoring the helper says permission, and main keeps that reason');
    const s = main.openSettings('look'); await until(() => !s.webContents.isLoading()); await wait(900);
    const sj = c => s.webContents.executeJavaScript(c);
    const serrs = []; s.webContents.on('console-message', (_e, lvl, msg) => { if (lvl >= 3) serrs.push(msg); });
    ok(!!(await until(() => sj(`document.getElementById('lidinputrow').classList.contains('show')`))), 'Settings offers Allow Input Monitoring');
    ok(await sj(`/needs Input Monitoring to read the hinge angle/.test(document.getElementById('lidinputrow').textContent) && document.getElementById('lidinput').textContent === 'Allow Input Monitoring'`), 'with the plain reason and the button');
    ok(await sj(`document.getElementById('lidmode').textContent === 'Waiting for Input Monitoring' && getComputedStyle(document.getElementById('lidna')).display === 'none' && !document.getElementById('lidsec').classList.contains('off') && !document.querySelector('#lidsec .tg').disabled`),
      'it never says Not available on this Mac, and the switch stays on');
    await sj('document.getElementById("lidsec").scrollIntoView({block:"center"})'); await wait(400);
    fs.mkdirSync('/tmp/ypd-apps151', { recursive: true }); fs.writeFileSync('/tmp/ypd-apps151/lid-input-light.png', (await s.webContents.capturePage()).toPNG());
    // Settings back in focus (from System Settings) asks the helper to look again
    const n0 = got().filter(o => o.cmd === 'lid' && o.check).length;
    await sj('ypd.lidState()'); ok(!!(await until(() => got().filter(o => o.cmd === 'lid' && o.check).length > n0)), 'coming back to Settings asks the helper to look again');
    await sj(`document.getElementById('lidinput').click()`);
    ok(!!(await until(() => got().some(o => o.cmd === 'lid' && o.grant === true))), 'Allow Input Monitoring asks the helper (IOHIDRequestAccess and the pane on a Mac)');
    ok(!!(await until(() => main.lidSupported === true && main.lidWhy === '')), 'once allowed the sensor is read');
    ok(!!(await until(() => sj(`!document.getElementById('lidinputrow').classList.contains('show') && document.getElementById('lidmode').textContent === 'Follows your lid'`))), 'and Settings says Follows your lid');
    let logTxt = fs.readFileSync(path.join(T.DIR, 'logs', 'yourperdock.log'), 'utf8');
    ok(/lid: angle sensor needs Input Monitoring \(denied\)/.test(logTxt) && /lid: sensor candidates .*"open":"0xe00002e2".* manager 0xe00002e2 input monitoring denied why permission/.test(logTxt) && /lid: asked for Input Monitoring/.test(logTxt),
      'the log says why, with every candidate, the manager and the Input Monitoring state');

    /* ---------------------------------------------------------------- the apps in the dock */
    const dock = await until(() => find(/dock\.html/)); const dj = c => dock.webContents.executeJavaScript(c);
    const dockPaths = () => dj(`[...document.querySelectorAll('#row .slot[data-path]')].map(e => e.dataset.path)`);
    ok(!!(await until(async () => same((await dockPaths()).filter(p => START.includes(p)), START))), 'the dock starts with the kept apps');
    await sj(`__settings.go('apps')`); await wait(900);
    const rows = () => sj(`[...document.querySelectorAll('#pins .pin .p')].map(e => e.firstChild.textContent.trim())`);
    ok(same(await rows(), ['Safari', 'Calculator', 'Pages', 'Preview']) && /4 apps/.test(await sj(`document.getElementById('npins').textContent`)), 'Settings, Apps in the dock lists them in order, with a count');
    ok(!!(await until(() => sj(`document.querySelectorAll('#pins .pin .ico img, #pins .pin .ico .ph').length === 4`))), 'each row has its icon (or a lettered tile while it loads)');
    // Remove, then Undo
    await sj(`document.querySelector('#pins .pin[data-i="1"] .rm').click()`);
    ok(!!(await until(() => same(main.S.pinned, [P('Safari'), P('Pages'), P('Preview')]))), 'Remove takes it off the list');
    ok(!!(await until(async () => !(await dockPaths()).includes(P('Calculator')))), 'and off the dock at once');
    ok(!!(await until(() => sj(`document.querySelector('#toast.on.act button')?.textContent === 'Undo'`))), 'with Undo');
    await sj(`document.querySelector('#toast button').click()`); ok(!!(await until(() => same(main.S.pinned, START))), 'Undo puts it back where it was');
    await wait(400);
    // drag a row: Safari (first) to the third place
    const geo = await sj(`(() => { const r = [...document.querySelectorAll('#pins .pin')].map(e => e.getBoundingClientRect()); return r.map(b => [Math.round(b.left + 90), Math.round(b.top + b.height / 2), Math.round(b.height)]); })()`);
    const [x, y0, h] = geo[0];
    s.webContents.sendInputEvent({ type: 'mouseMove', x, y: y0 }); await wait(50);
    s.webContents.sendInputEvent({ type: 'mouseDown', x, y: y0, button: 'left', clickCount: 1 }); await wait(50);
    let lifted = false;
    for (let i = 1; i <= 12; i++) { s.webContents.sendInputEvent({ type: 'mouseMove', x, y: y0 + Math.round(2 * h * i / 12), button: 'left', modifiers: ['leftButtonDown'] }); await wait(30); if (i === 6) lifted = await sj(`!!document.querySelector('#pins .pin.lift')`); }
    const others = await sj(`[...document.querySelectorAll('#pins .pin')].slice(1, 3).map(e => e.style.transform)`);
    s.webContents.sendInputEvent({ type: 'mouseUp', x, y: y0 + 2 * h, button: 'left', clickCount: 1 });
    ok(lifted, 'a dragged row lifts and follows the pointer');
    ok(others.every(t => /translate3d\(0px?, -/.test(t)), `the rows it passes make room on springs (${others.join(', ')})`);
    ok(!!(await until(() => same(main.S.pinned, [P('Calculator'), P('Pages'), P('Safari'), P('Preview')]))), `dropping it moves it (${main.S.pinned.map(p => path.basename(p, '.app')).join(', ')})`);
    ok(!!(await until(async () => same((await dockPaths()).filter(p => START.includes(p)), main.S.pinned))), 'and the dock shows the new order');
    ok(!!(await until(() => sj(`!document.querySelector('#pins .pin.lift') && [...document.querySelectorAll('#pins .pin')].every(e => !e.style.transform)`))), 'and every row settles back to rest');
    // Option and the arrow keys
    await sj(`document.querySelector('#pins .pin[data-i="0"]').focus()`);
    s.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down', modifiers: ['alt'] }); s.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Down', modifiers: ['alt'] });
    ok(!!(await until(() => same(main.S.pinned, [P('Pages'), P('Calculator'), P('Safari'), P('Preview')]))), 'Option and Down moves the focused app one place');
    ok(await sj(`document.activeElement.matches('#pins .pin[data-i="1"]')`), 'and focus moves with it');
    // Add apps: the sheet
    await sj(`document.getElementById('addApps').click()`);
    ok(!!(await until(() => sj(`!!__settings.picker && document.querySelectorAll('#plist .pk').length >= ${NAMES.length}`))), 'Add apps opens a sheet with every installed app');
    ok(await sj(`document.activeElement.id === 'pkq'`), 'with the search field ready');
    ok(await sj(`(() => { const m = {}; document.querySelectorAll('#plist .pk').forEach(b => m[b.dataset.p] = b.classList.contains('in')); return m[${JSON.stringify(P('Pages'))}] && !m[${JSON.stringify(P('Figma'))}]; })()`), 'apps already on the dock are marked In the dock');
    await wait(700);
    for (const th of ['light', 'dark']) { main.patch({ theme: th === 'light' ? 'paper' : 'ink' }); await wait(500); fs.writeFileSync(`/tmp/ypd-apps151/picker-${th}.png`, (await s.webContents.capturePage()).toPNG()); }
    main.patch({ theme: 'paper' });
    s.webContents.focus(); await sj(`document.getElementById('pkq').focus()`);
    for (const c of 'fig') { s.webContents.sendInputEvent({ type: 'char', keyCode: c }); await wait(30); }
    ok(!!(await until(() => sj(`[...document.querySelectorAll('#plist .pk')].filter(b => !b.hidden).map(b => b.dataset.p).join() === ${JSON.stringify(P('Figma'))}`))), 'typing narrows the list (fig: Figma)');
    s.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); s.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    ok(!!(await until(() => main.S.pinned[main.S.pinned.length - 1] === P('Figma'))), 'Return keeps the first match on the dock, at the end');
    ok(!!(await until(async () => (await dockPaths()).includes(P('Figma')))), 'and the dock shows it at once');
    await sj(`document.getElementById('pkq').value = 'nothing like it'; document.getElementById('pkq').dispatchEvent(new Event('input'))`);
    ok(await sj(`!document.querySelector('#plist .none').hidden`), 'a search with no match says so');
    await sj(`document.getElementById('pkq').value = ''; document.getElementById('pkq').dispatchEvent(new Event('input'))`);
    await sj(`document.querySelector('#plist .pk[data-p=${JSON.stringify(JSON.stringify(P('Figma'))).slice(1, -1)}]').click()`);
    ok(!!(await until(() => !main.S.pinned.includes(P('Figma')))), 'choosing it again takes it off');
    s.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); s.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    ok(!!(await until(() => sj(`!document.getElementById('picker')`))), 'Escape closes the sheet');
    // Reset to my Mac's Dock
    const before = [...main.S.pinned];
    await sj(`document.getElementById('resetMac').click()`);
    ok(!!(await until(() => same(main.S.pinned, ['/System/Library/CoreServices/Finder.app', P('Safari'), P('Terminal'), P('Notion')]))), `Reset to my Mac's Dock copies the Mac's apps, Finder first, folders left out (${main.S.pinned.map(p => path.basename(p, '.app')).join(', ')})`);
    ok(!!(await until(async () => (await rows()).join() === 'Finder,Safari,Terminal,Notion')), 'Settings shows the new list');
    ok(!got().some(o => o.cmd === 'guard') && !fs.readFileSync(FLOG, 'utf8').includes('"run"'), 'nothing was written to the macOS Dock');
    await sj(`document.querySelector('#toast button').click()`); ok(!!(await until(() => same(main.S.pinned, before))), 'Undo brings the list from before the reset back');
    // screenshots of the section, light and dark
    for (const th of ['light', 'dark']) { main.patch({ theme: th === 'light' ? 'paper' : 'ink' }); await wait(500); await sj(`document.getElementById('main').scrollTop = 0`); await wait(200); fs.writeFileSync(`/tmp/ypd-apps151/apps-${th}.png`, (await s.webContents.capturePage()).toPNG()); }
    main.patch({ theme: 'ink' }); await sj(`__settings.go('look')`); await wait(700); await sj('document.getElementById("lidsec").scrollIntoView({block:"center"})'); await wait(300);
    main.patch({ theme: 'auto' });
    // an empty list
    main.patch({ pinned: [] }); ok(!!(await until(() => sj(`__settings.go('apps'), !!document.querySelector('#pins .pins-empty')`))), 'an empty list says so, kindly');
    main.patch({ pinned: START });
    // the dock's own menu
    const pt = await dj(`(() => { const d = document.querySelector('#dock').getBoundingClientRect(), s = [...document.querySelectorAll('#row .slot')].map(e => e.getBoundingClientRect()); const r = s[s.length - 1]; return [Math.round(Math.min(d.right - 4, r.right + 6)), Math.round(r.top + r.height / 2)]; })()`);
    await dj(`document.elementFromPoint(${pt[0]}, ${pt[1]}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${pt[0]}, clientY: ${pt[1]} }))`); await wait(400);
    const items = await dj(`[...document.querySelectorAll('#ctx .it span')].map(e => e.textContent)`);
    ok(items.includes('Choose Apps...'), `the dock's menu offers Choose Apps... (${items.join(', ')})`);
    if (items.includes('Choose Apps...')) {
      await dj(`[...document.querySelectorAll('#ctx .it')].find(e => e.textContent.trim() === 'Choose Apps...').click()`);
      ok(!!(await until(() => sj(`document.querySelector('.page.on').dataset.s === 'apps'`))), 'and it opens Settings on Apps in the dock');
    }
    logTxt = fs.readFileSync(path.join(T.DIR, 'logs', 'yourperdock.log'), 'utf8');
    ok(/apps: reset to the Mac's Dock, 4 apps/.test(logTxt) && !/UNCAUGHT|UNHANDLED/.test(logTxt), 'the log has the reset and no errors');
    ok(!serrs.length, `Settings logged no errors ${serrs.slice(0, 2).join(' | ')}`);
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); setTimeout(() => app.exit(fails ? 1 : 0), 400);
});
