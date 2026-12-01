// Packs the live interface bundle for .github/workflows/live-ui.yml (and the tests):
//   node scripts/liveui-pack.js <n> <outdir> [--base-check]
// writes <outdir>/ui-<n>.zip and <outdir>/manifest.json. With --base-check it first makes sure that everything changed
// since the release tag of package.json's version is interface (or docs and tests); otherwise it prints why and exits 3,
// so a bundle never carries a screen that needs main-process code users do not have yet.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const Live = require('../lib/liveui.js'), API = require('../lib/uiapi.js');
const ROOT = path.join(__dirname, '..');
const [n, out] = [parseInt(process.argv[2], 10), process.argv[3]];
if (!Number.isInteger(n) || n < 1 || !out) { console.error('usage: liveui-pack.js <n> <outdir> [--base-check]'); process.exit(2); }
const version = require('../package.json').version;
const isLive = (f) => API.LIVE_PATHS.some(p => f === p || f.startsWith(p + '/'));
const harmless = (f) => /\.md$/i.test(f) || f.startsWith('test/') || f.startsWith('.github/') || f === 'scripts/liveui-pack.js';
if (process.argv.includes('--base-check')) {
  const tag = 'v' + version; let changed;
  try { execFileSync('git', ['rev-parse', '-q', '--verify', 'refs/tags/' + tag], { cwd: ROOT, stdio: 'ignore' }); } catch { console.log(`skip: ${tag} is not released yet, so the interface ships with that release`); process.exit(3); }
  changed = execFileSync('git', ['diff', '--name-only', tag, 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const other = changed.filter(f => !isLive(f) && !harmless(f));
  if (other.length) { console.log(`skip: since ${tag} these app files changed too, so this waits for a full release: ${other.slice(0, 20).join(', ')}`); process.exit(3); }
  if (!changed.some(isLive)) { console.log(`skip: no interface change since ${tag}`); process.exit(3); }
}
const files = [];
function walk(rel) {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isDirectory()) { for (const x of fs.readdirSync(abs).sort()) if (!x.startsWith('.')) walk(rel + '/' + x); }
  else if (Live.safeEntry(rel, API.LIVE_PATHS)) files.push(rel);
}
for (const p of API.LIVE_PATHS) walk(p);
for (const f of API.REQUIRED) if (!files.includes(f)) { console.error('missing ' + f); process.exit(1); }
const zip = Live.writeZip(files.map(f => [f, fs.readFileSync(path.join(ROOT, f))]));
let commit = process.env.GITHUB_SHA || ''; if (!commit) try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch {}
const manifest = { n, zip: `ui-${n}.zip`, sha256: Live.sha256(zip), size: zip.length, minShell: API.UI_API, appVersion: version, commit, builtAt: new Date().toISOString(), files };
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, manifest.zip), zip);
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`packed interface ${n}: ${files.length} files, ${zip.length} bytes, minShell ${manifest.minShell}, for ${version}+`);
