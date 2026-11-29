// Screenshots of every surface, light and dark, with sample data (test/fakeapi.js): the dock at rest, magnified (with its
// measured frame work stamped on), a stack fanned and as a grid, the right-click menu, Settings, the intro, What's new and
// the update card.  Run: xvfb-run -a npx electron test/shots.js --no-sandbox   (SHOTS=<dir>, default /tmp/ypd-shots)
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path');
const OUT = process.env.SHOTS || '/tmp/ypd-shots'; fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const UI = f => path.join(__dirname, '..', 'ui', f);
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 300000);
app.on('window-all-closed', () => {});
let n = 0;
const save = async (w, name, theme) => { fs.writeFileSync(path.join(OUT, `${name}-${theme}.png`), (await w.webContents.capturePage()).toPNG()); n++; console.log('PASS shot ' + name + '-' + theme); };
const win = (W, H, bg, extra = {}) => new BrowserWindow({ width: W, height: H, show: true, frame: false, backgroundColor: bg, webPreferences: { preload: path.join(__dirname, 'fakeapi.js'), contextIsolation: true, backgroundThrottling: false }, ...extra });
const DESK = { light: '#cfc8bb', dark: '#3a3732' };
async function shots(theme) {
  nativeTheme.themeSource = theme;
  // the dock
  let w = win(1400, 620, DESK[theme]); await w.loadFile(UI('dock.html')); await wait(1600);
  const js = c => w.webContents.executeJavaScript(c);
  await save(w, 'dock-rest', theme);
  const pos = await js(`__ypd.measure(); __ypd.items.filter(i=>i.kind==='app').map(i=>{const r=i.el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})`);
  await js('__ypd.work(true)'); const y = Math.round(pos[0][1]);
  for (let i = 0; i <= 60; i++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[0][0] - 30 + (pos[4][0] - pos[0][0] + 30) * i / 60), y }); await wait(14); }
  await wait(600); const work = await js('__ypd.work(false)'); const s = [...work].sort((a, b) => a - b), p95 = s[Math.floor(s.length * .95)] || 0;
  await js(`(()=>{const d=document.createElement('div');d.id='stamp';d.style.cssText='position:fixed;left:18px;top:16px;padding:8px 12px;border-radius:10px;background:var(--m-card);color:var(--m-fg);font:550 12px/1.4 var(--m-font);box-shadow:0 0 0 1px var(--m-line)';d.innerHTML='<b style="font:400 20px var(--m-serif)">Magnified</b><br>${work.length} frames, work per frame p95 ${p95.toFixed(2)} ms, worst ${Math.max(...work).toFixed(2)} ms<br>budget at 240 Hz: 4.17 ms';document.body.appendChild(d)})()`);
  await wait(100); await save(w, 'dock-magnified', theme); await js(`document.getElementById('stamp').remove()`);
  w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pos[1][0]), y }); await wait(200);
  w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(pos[1][0]), y, button: 'right', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(pos[1][0]), y, button: 'right', clickCount: 1 });
  w.webContents.sendInputEvent({ type: 'contextMenu', x: Math.round(pos[1][0]), y }); await wait(800);
  await js(`[...document.querySelectorAll('#ctx > .it')].find(n=>n.textContent==='Options').dispatchEvent(new MouseEvent('mouseenter'))`); await wait(600);
  await save(w, 'menu', theme);
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); w.webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 60 }); await wait(700);
  await js('__ypd.openStack(0)'); await wait(1400); await save(w, 'stack-fan', theme);
  await js('__ypd.closePop()'); await wait(900); await js('__ypd.openStack(1)'); await wait(1200); await save(w, 'stack-grid', theme);
  await js('__ypd.closePop()'); await wait(600); w.destroy();
  // left edge
  process.env.FAKE_SETTINGS = JSON.stringify({ edge: 'left' }); w = win(620, 900, DESK[theme]); await w.loadFile(UI('dock.html')); await wait(1500); await save(w, 'dock-left', theme); w.destroy(); process.env.FAKE_SETTINGS = '';
  // Settings
  w = win(860, 640, theme === 'dark' ? '#0d0c0a' : '#f6f3ed'); await w.loadFile(UI('settings.html')); await wait(1500); await save(w, 'settings-dock', theme);
  await w.webContents.executeJavaScript(`__settings.go('look')`); await wait(1200); await save(w, 'settings-look', theme); w.destroy();
  // the intro: the title, the assembled dock mid-sweep, the cards, the tutorial
  w = win(980, 620, '#00000000', { transparent: true }); await w.loadFile(UI('intro.html'));
  await wait(2600); await save(w, 'intro-title', theme); await wait(3000); await save(w, 'intro-dock', theme); await wait(3700); await save(w, 'intro-cards', theme);
  await wait(4400); await save(w, 'intro-tutorial', theme); w.destroy();
  w = win(980, 620, '#00000000', { transparent: true }); await w.loadFile(UI('whatsnew.html')); await wait(3200); await save(w, 'whatsnew', theme); w.destroy();
  // the update card
  for (const [name, st] of [['update-available', { status: 'available', current: '1.0.0', latest: 'v1.1.0', size: 104857600, whatsNew: ['Spaces on the dock', 'Stacks that remember where you were', 'A calmer restart'] }],
    ['update-downloading', { status: 'downloading', current: '1.0.0', latest: 'v1.1.0', size: 104857600, bytes: 64487424, speed: 9.2 * 1048576, eta: 4, attempt: 1 }],
    ['update-ready', { status: 'ready', current: '1.0.0', latest: 'v1.1.0', whatsNew: ['Spaces on the dock', 'Stacks that remember where you were', 'A calmer restart'] }]]) {
    process.env.FAKE_UPDATER = JSON.stringify(st); w = win(660, 420, DESK[theme]); await w.loadFile(UI('update.html')); await wait(1200); await save(w, name, theme); w.destroy();
  }
  process.env.FAKE_UPDATER = '';
}
app.whenReady().then(async () => { for (const t of ['light', 'dark']) await shots(t); console.log(`${n} shots in ${OUT}`); app.exit(0); });
