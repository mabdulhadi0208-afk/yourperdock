// Renders YourperDock's icon: build/icon.svg, build/icon.png (1024), build/icon.icns (via scripts/icns.py), and the
// menu-bar template icons assets/trayTemplate.png and @2x. Ink and paper, a calm dock: a paper shelf on deep ink with
// four tiles, the one under the pointer swollen and emerald.  Run: node scripts/icon.js   (needs Playwright's Chromium)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
// macOS icon grid: an 824 squircle centred on 1024
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs><clipPath id="sq"><path d="M512 100c236 0 300 0 356 56s56 120 56 356 0 300-56 356-120 56-356 56-300 0-356-56-56-120-56-356 0-300 56-356 120-56 356-56z"/></clipPath>
  <filter id="sh" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#000" flood-opacity=".45"/></filter></defs>
  <g clip-path="url(#sq)">
    <rect width="1024" height="1024" fill="#0d0c0a"/>
    <circle cx="596" cy="420" r="250" fill="#15130f"/>
  </g>
  <path d="M512 100c236 0 300 0 356 56s56 120 56 356 0 300-56 356-120 56-356 56-300 0-356-56-56-120-56-356 0-300 56-356 120-56 356-56z" fill="none" stroke="rgba(242,238,229,.14)" stroke-width="3"/>
  <g filter="url(#sh)"><rect x="196" y="606" width="632" height="166" rx="62" fill="#f6f3ed"/></g>
  <rect x="234" y="636" width="96" height="96" rx="26" fill="#d8d0c1"/>
  <rect x="352" y="622" width="110" height="110" rx="30" fill="#15130f"/>
  <rect x="486" y="512" width="220" height="220" rx="58" fill="#1f6b52"/>
    <rect x="728" y="636" width="66" height="96" rx="24" fill="#c9bfae"/>
  <rect x="568" y="747" width="56" height="9" rx="4.5" fill="#1f6b52"/>
  <circle cx="407" cy="751" r="6" fill="#857e71"/>
</svg>`;
const tray = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 22 22"><rect x="2" y="13" width="18" height="6" rx="3" fill="#000"/><rect x="4" y="9.5" width="3.5" height="3" rx="1" fill="#000"/><rect x="9" y="5" width="6" height="7.5" rx="1.8" fill="#000"/><rect x="16.5" y="9.5" width="2.5" height="3" rx="1" fill="#000"/></svg>`;
(async () => {
  fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true }); fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.svg'), icon);
  const b = await chromium.launch();
  const shot = async (svg, w, file) => { const p = await b.newPage({ viewport: { width: w, height: w } }); await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${w}px}</style>${svg}`); await p.screenshot({ path: file, omitBackground: true }); await p.close(); };
  await shot(icon, 1024, path.join(ROOT, 'build', 'icon.png'));
  await shot(tray(22), 22, path.join(ROOT, 'assets', 'trayTemplate.png'));
  await shot(tray(44), 44, path.join(ROOT, 'assets', 'trayTemplate@2x.png'));
  await b.close();
  execFileSync('python3', ['-I', path.join(__dirname, 'icns.py'), path.join(ROOT, 'build', 'icon.png'), path.join(ROOT, 'build', 'icon.icns')], { stdio: 'inherit' });
  console.log('icon written');
})();
