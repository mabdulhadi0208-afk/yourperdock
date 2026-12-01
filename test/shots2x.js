// Screenshots of every surface at 2x (Retina), light and dark, with sample data (test/fakeapi.js): the dock at rest (with
// the 1.1 desktops strip), magnified, a stack fanned and as a grid, a file drag over a stack (Move to, and Copy to with
// Option), the right-click menu with Options open (Open at Login), Settings, the intro (with the 1.1 beat: a file falling
// into a stack), What's new and the update card (available, downloading, ready, and the restart track).
// `npm run shots` runs this one; `npm run shots:1x` runs test/shots.js, the same at 1x.
// Run: SHOTS=<dir> xvfb-run -a npx electron test/shots2x.js --no-sandbox   (default /tmp/ypd-shots)
const { app, BrowserWindow, nativeTheme } = require('electron');
app.commandLine.appendSwitch('force-device-scale-factor','2');
const fs = require('fs'), path = require('path');
const OUT = process.env.SHOTS || '/tmp/ypd-shots'; fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const UI = f => path.join(__dirname, '..', 'ui', f);
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 300000);
// 1.5.3: a step that throws ends the run with a FAIL line at once, instead of waiting five minutes for the timeout
process.on('unhandledRejection', (e) => { console.log('FAIL shots: ' + (e && e.message || e)); app.exit(1); });
app.on('window-all-closed', () => {});
let n = 0;
const save = async (w, name, theme) => { fs.writeFileSync(path.join(OUT, `${name}-${theme}.png`), (await w.webContents.capturePage()).toPNG()); n++; console.log('PASS shot ' + name + '-' + theme); };
const win = (W, H, bg, extra = {}) => new BrowserWindow({ width: W, height: H, show: true, frame: false, backgroundColor: bg, webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false }, ...extra });
const DESK = { light: '#cfc8bb', dark: '#3a3732' };
async function shots(theme) {
  nativeTheme.themeSource = theme;
  // the dock
  process.env.FAKE_SETTINGS = JSON.stringify({ spaces: true });
  let w = win(1400, 620, DESK[theme]); await w.loadFile(UI('dock.html')); await wait(1600); process.env.FAKE_SETTINGS = '';
  { const b = w.getContentBounds(); if (b.width < 1400 || b.height < 620) throw new Error(`the screen is too small for 2x shots (${b.width} x ${b.height}); run it through npm run shots, or xvfb-run -s "-screen 0 3200x2000x24"`); }
  const js = c => w.webContents.executeJavaScript(c);
  await save(w, 'dock-rest', theme);
  const pos = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
  await js('__ypd.work(true)'); const y = Math.round(pos[0][1]);
  for (let i = 0; i <= 60; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[0][0] - 30 + (pos[4][0] - pos[0][0] + 30) * i / 60), y }); await wait(14); }
  await wait(600); const work = await js('__ypd.work(false)'); const s = [...work].sort((a, b) => a - b), p95 = s[Math.floor(s.length * .95)] || 0;
  // no stamp
  await wait(100); await save(w, 'dock-magnified', theme); 
  w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[1][0]), y }); await wait(200);
  w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(pos[1][0]), y, button: 'right', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(pos[1][0]), y, button: 'right', clickCount: 1 });
  w.webContents.sendInputEvent({ type: 'contextMenu', x: Math.round(pos[1][0]), y }); await wait(800);
  await js(`[...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Options').dispatchEvent(new MouseEvent('mouseenter'))`).catch(() => { throw new Error('the right-click menu did not open'); }); await wait(600);
  await save(w, 'menu', theme);
  await js(`[...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Options')?.dispatchEvent(new MouseEvent('mouseleave'))`);
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); w.webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 60 }); await wait(700);
  // a file drag from Finder over the Downloads stack, then with Option held
  const drag = (alt) => js(`(()=>{const el=document.querySelector('.slot.stack .ic'); const r=el.getBoundingClientRect(); const dt=new DataTransfer(); dt.items.add(new File(['x'],'Report.pdf'));
    el.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,dataTransfer:dt,altKey:${alt}}))})()`);
  await drag(false); await wait(900); await save(w, 'stack-drop', theme); await drag(true); await wait(500); await save(w, 'stack-drop-copy', theme);
  await js(`window.dispatchEvent(new DragEvent('dragleave',{bubbles:true}))`); await wait(1200);
  await js('__ypd.openStack(0)'); await wait(1400); await save(w, 'stack-fan', theme);
  await js('__ypd.closePop()'); await wait(900); await js('__ypd.openStack(1)'); await wait(1200); await save(w, 'stack-grid', theme);
  await js('__ypd.closePop()'); await wait(600); w.destroy();
  // left edge
  process.env.FAKE_SETTINGS = JSON.stringify({ edge: 'left' }); w = win(620, 900, DESK[theme]); await w.loadFile(UI('dock.html')); await wait(1500); await save(w, 'dock-left', theme); w.destroy(); process.env.FAKE_SETTINGS = '';
  // Settings
  w = win(860, 640, theme === 'dark' ? '#0d0c0a' : '#f6f3ed'); await w.loadFile(UI('settings.html')); await wait(1500); await save(w, 'settings-dock', theme);
  await w.webContents.executeJavaScript(`__settings.go('look')`); await wait(1200); await save(w, 'settings-look', theme);
  await w.webContents.executeJavaScript(`__settings.go('widgets')`); await wait(1200); await save(w, 'settings-widgets', theme);
  // 1.5.1: Apps in the dock, and the Add apps sheet
  await w.webContents.executeJavaScript(`__settings.go('apps')`); await wait(1200); await save(w, 'settings-apps', theme);
  await w.webContents.executeJavaScript(`__settings.openPicker()`); await wait(1300); await save(w, 'settings-addapps', theme); w.destroy();
  // the intro: the title, the assembled dock mid-sweep, the cards, the tutorial
  w = win(980, 620, '#00000000', { transparent: true }); await w.loadFile(UI('intro.html'));
  await wait(2600); await save(w, 'intro-title', theme); await wait(3000); await save(w, 'intro-dock', theme); await wait(3550); await save(w, 'intro-drop', theme);
  await wait(2350); await save(w, 'intro-hide13', theme); await wait(1500); await save(w, 'intro-glass14', theme); await wait(3500); await save(w, 'intro-apps151', theme); await wait(2700); await save(w, 'intro-signed152', theme); await wait(2900); await save(w, 'intro-lite153', theme); await wait(3000); await save(w, 'intro-cards', theme); await wait(3700); await save(w, 'intro-tutorial', theme); w.destroy();
  process.env.FAKE_WN = JSON.stringify(require('../lib/whatsnew.js').WHATS_NEW.items); process.env.FAKE_WN_V = require('../package.json').version;
  w = win(980, 620, '#00000000', { transparent: true }); await w.loadFile(UI('whatsnew.html')); await wait(3200); await save(w, 'whatsnew', theme); await wait(1400); await save(w, 'whatsnew-glass14', theme); await wait(2300); await save(w, 'whatsnew-signed152', theme); await wait(2800); await save(w, 'whatsnew-lite153', theme); w.destroy();
  // the update card
  for (const [name, st] of [['update-available', { status: 'available', current: '1.5.2', latest: 'v1.5.3', size: 104857600, whatsNew: ['The glass fold: your desktop stays as the lid closes', 'A floating shelf with bigger icons', 'The lid sensor is found on more MacBooks'] }],
    ['update-downloading', { status: 'downloading', current: '1.5.2', latest: 'v1.5.3', size: 104857600, bytes: 64487424, speed: 9.2 * 1048576, eta: 4, attempt: 1 }],
    ['update-ready', { status: 'ready', current: '1.5.2', latest: 'v1.5.3', signed: 'developer-id', whatsNew: ['Lighter on every frame: magnification restyles one layer per icon', 'The dock settles and hides when your pointer leaves for another display', 'It always fits your screen, with any number of apps'] }]]) {
    process.env.FAKE_UPDATER = JSON.stringify(st); w = win(660, 420, DESK[theme]); await w.loadFile(UI('update.html')); await wait(1200); await save(w, name, theme); w.destroy();
  }
  // the restart track, mid-swap
  process.env.FAKE_UPDATER = JSON.stringify({ status: 'installing', current: '1.5.2', latest: 'v1.5.3' }); w = win(660, 420, DESK[theme]); await w.loadFile(UI('update.html')); await wait(2300); await save(w, 'update-restarting', theme); w.destroy();
  process.env.FAKE_UPDATER = '';
}
app.whenReady().then(async () => { for (const t of ['light', 'dark']) await shots(t); console.log(`${n} shots in ${OUT}`); app.exit(0); });
