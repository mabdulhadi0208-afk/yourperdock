// What's new: after an update the film plays once, shows only this version's items (WHATS_NEW in lib/whatsnew.js),
// Skip closes it, it does not play again, and it replays from Settings. The update card lists the same items.
// Also the intro's tutorial: four steps, Next walks them, and the last one ends the film.
// Run: xvfb-run -a npx electron test/whatsnew.js --no-sandbox   (writes /tmp/ypd-whatsnew.log)
const fs = require('fs'), path = require('path');
const LOGF = '/tmp/ypd-whatsnew.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
process.env.YPD_TEST_SETTINGS = JSON.stringify({ introSeen: true, whatsNewSeen: '0.9.0' });
const T = require('./boot.js'); const { app, main, DIR } = T;
const { BrowserWindow } = require('electron');
const WN = require('../lib/whatsnew.js');
const find = re => BrowserWindow.getAllWindows().find(b => !b.isDestroyed() && re.test(b.webContents.getURL()));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(100); } return null; };
setTimeout(() => { log('TIMEOUT'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  try {
    const w = await until(() => find(/whatsnew\.html/), 8000); ok(!!w, 'the What\'s new film plays after an update');
    await until(() => w.webContents.executeJavaScript('document.querySelectorAll("#list li").length > 0'));
    const items = await w.webContents.executeJavaScript('[...document.querySelectorAll("#list li")].map(l=>l.textContent)');
    ok(items.length === WN.WHATS_NEW.items.length && items.every((t, i) => t === WN.WHATS_NEW.items[i].text), `it shows exactly this version's ${items.length} items`);
    ok(await w.webContents.executeJavaScript(`document.getElementById("vn").textContent === ${JSON.stringify(require('../package.json').version.split('.').slice(0, 2).join('.'))}`), 'the version number is this version');
    await wait(2600); fs.mkdirSync('/tmp/ypd-whatsnew', { recursive: true }); fs.writeFileSync('/tmp/ypd-whatsnew/whatsnew.png', (await w.webContents.capturePage()).toPNG());
    const st = JSON.parse(fs.readFileSync(path.join(DIR, 'settings.json'), 'utf8')); ok(st.whatsNewSeen === require('../package.json').version, 'it is marked seen as it starts, so a crash can never make it loop');
    await w.webContents.executeJavaScript('document.getElementById("skip").click()');
    ok(!!(await until(() => !find(/whatsnew\.html/), 3000)), 'Skip closes it');
    ok(!WN.wantsWhatsNew(require('../package.json').version, main.S.whatsNewSeen), 'it will not play again for this version');
    main.Updater._test('available'); const card = await until(() => find(/update\.html/));
    const news = await until(() => card.webContents.executeJavaScript('document.querySelectorAll("#news li").length'));
    ok(news === WN.WHATS_NEW.items.length, `the update card lists the same items (${news})`); main.Updater.actions.close();
    main.playWhatsNew('replay'); ok(!!(await until(() => find(/whatsnew\.html/), 4000)), 'it replays from Settings, About');
    find(/whatsnew\.html/)?.destroy();
    // the intro's tutorial
    main.playIntro('test'); const i = await until(() => find(/intro\.html/), 5000); ok(!!i, 'the intro plays on demand');
    await until(() => i.webContents.executeJavaScript('!!window.__intro'));
    await i.webContents.executeJavaScript('__intro.showStep(0)'); await wait(200);
    for (let k = 0; k < 3; k++) { await i.webContents.executeJavaScript('document.getElementById("next").click()'); await wait(150); }
    const step = await i.webContents.executeJavaScript('[__intro.step, document.getElementById("next").textContent, document.getElementById("th").textContent]');
    ok(step[0] === 3 && /Start using YourperDock/.test(step[1]), `the tutorial walks its four steps (${step[2]})`);
    await i.webContents.executeJavaScript('document.getElementById("next").click()');
    ok(!!(await until(() => !find(/intro\.html/), 3000)), 'the last step ends the intro');
  } catch (e) { ok(false, 'crashed: ' + e.stack); }
  log(fails ? `FAILED ${fails}` : 'ALL PASS'); main.cleanExit(); app.exit(fails ? 1 : 0);
});
