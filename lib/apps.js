// Apps for the dock: what is running (lsappinfo), what is installed, app icons and badge counts.
// From Surge 3.1.4: every helper process is started on a worker thread (procs.js), callers that arrive together share
// one run, answers under a second old are reused, and nothing here blocks the main thread.
const fs = require('fs'), path = require('path'), os = require('os');
const { execFile } = require('./procs.js');
const IS_MAC = process.platform === 'darwin';

function parseLsappinfo(o) {
  const out = []; let cur = null;
  for (const line of String(o || '').split('\n')) {
    const h = /^\s*\d+\)\s+"([^"]+)"/.exec(line);
    if (h) { if (cur) out.push(cur); cur = { name: h[1], bundleId: null, path: null, pid: null, front: /\(in front\)/.test(line), bg: false }; continue; }
    if (!cur) continue;
    let m;
    if ((m = /bundleID="([^"]+)"/.exec(line))) cur.bundleId = m[1];
    if ((m = /bundle path="([^"]+)"/.exec(line))) cur.path = m[1];
    if ((m = /\bpid\s*=\s*(\d+)/.exec(line))) cur.pid = +m[1];
    if (/type="BackgroundOnly"|type="UIElement"/.test(line)) cur.bg = true;
    if (/\(in front\)/.test(line)) cur.front = true;
  }
  if (cur) out.push(cur);
  return out.filter(a => a.path && /\.app\/?$/.test(a.path) && !a.bg && a.name !== 'YourperDock').map(a => ({ ...a, path: a.path.replace(/\/$/, '') }));
}
// `lsappinfo info -only StatusLabel <pid>` prints the Dock badge an app has set. What it prints varies by macOS version
// and by app, so the parser takes every shape seen in the wild:
//   "StatusLabel"={ "label"="3" }           a count
//   "StatusLabel"={ "label"="" }            no badge (an app that cleared it)
//   "StatusLabel"={ "label"="1,024" }       a count with a thousands separator
//   "StatusLabel"={ "label"=" 7 " ; }       padding, or a trailing ";" inside the braces
//   "StatusLabel"={ "label"="\u2022" }      a dot badge (some apps set a bullet, or a word such as "New")
//   "StatusLabel"={ "label"="say \"hi\"" }  escaped quotes
//   "StatusLabel"=[ NULL ]  or  "StatusLabel"=NULL  or nothing at all   no badge
// with \r\n line ends, the answer split over several lines, or printed on the same line as the "@<pid>" marker.
// The loop below prints "@<pid>" before each answer, so one process reads every running app's badge. A single
// answer without markers belongs to `pid` when one is given.
const unescape = (x) => x.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(["\\])/g, '$1');
function badgeText(raw) {
  let t = unescape(String(raw || '')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!t || /^(null|\(null\)|0)$/i.test(t)) return null;
  const digits = t.replace(/[\s,.\u00a0\u2009\u202f']/g, '');
  if (/^\d+$/.test(digits)) { const n = parseInt(digits, 10); if (!n) return null; return n > 999 ? '999+' : String(n); }
  if (/^\d+\+$/.test(digits)) return digits.length > 4 ? '999+' : digits;
  return [...t].slice(0, 4).join('').trim();   // a word or a dot, kept short (whole characters, never half a pair)
}
function parseBadges(o, pid0) {
  const out = {}; let pid = Number.isInteger(pid0) ? pid0 : null;
  const text = String(o || '').replace(/\r\n?/g, '\n');
  // split at every "@<pid>" marker, wherever it sits, then read the first label in each part
  const parts = text.split(/(?:^|\n)\s*@(\d+)\b/);
  const take = (p, chunk) => {
    if (!p) return;
    const m = /"StatusLabel"\s*=\s*\{[^}]*?"label"\s*=\s*"((?:[^"\\]|\\.)*)"/s.exec(chunk) || /"label"\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(chunk);
    if (!m) return; const b = badgeText(m[1]); if (b) out[p] = b;
  };
  take(pid, parts[0]);
  for (let i = 1; i < parts.length; i += 2) take(+parts[i] || null, parts[i + 1] || '');
  return out;
}

let job = null, at = 0, last = [];
function running() {
  if (process.env.YPD_FAKE_RUNNING) { try { return Promise.resolve(JSON.parse(process.env.YPD_FAKE_RUNNING)); } catch { return Promise.resolve([]); } }
  if (!IS_MAC) return Promise.resolve([]);
  if (Date.now() - at < 1000) return Promise.resolve(last);
  if (job) return job;
  job = new Promise(res => execFile('lsappinfo', ['list'], { timeout: 4000, maxBuffer: 8 << 20 }, (e, o) => {
    job = null; if (!e) { last = parseLsappinfo(o); at = Date.now(); } res(last);
  }));
  return job;
}
function badges(pids) {
  if (!IS_MAC || !pids.length) return Promise.resolve({});
  const list = pids.filter(p => Number.isInteger(p) && p > 1).slice(0, 40).join(' ');
  return new Promise(res => execFile('/bin/sh', ['-c', `for p in ${list}; do echo "@$p"; lsappinfo info -only StatusLabel "$p" 2>/dev/null; done`], { timeout: 4000 }, (e, o) => res(e ? {} : parseBadges(o))));
}

const collator = new Intl.Collator();
let installedList = null, installedAt = 0, installedJob = null; const watches = [];
const appDirs = () => process.env.YPD_APP_DIRS ? process.env.YPD_APP_DIRS.split(path.delimiter) : ['/Applications', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')];
function installed() {
  if (installedList && Date.now() - installedAt < 600000) return Promise.resolve(installedList);
  if (installedJob) return installedJob;
  const dirs = appDirs();
  if (!watches.length) for (const d of dirs) { try { const w = fs.watch(d, { persistent: false }, () => { installedList = null; }); w.on('error', () => {}); watches.push(w); } catch {} }
  installedJob = Promise.all(dirs.map(d => fs.promises.readdir(d).catch(() => []).then(l => l.filter(f => f.endsWith('.app')).map(f => ({ name: f.replace(/\.app$/, ''), path: path.join(d, f) })))))
    .then(ls => { const out = ls.flat().sort((a, b) => collator.compare(a.name, b.name)); installedList = out; installedAt = Date.now(); installedJob = null; return out; }, e => { installedJob = null; throw e; });
  return installedJob;
}

// icons: the converted PNG is looked up on disk first; only a missing one runs plutil + sips (or Quick Look) off the main thread
const iconCache = new Map(), iconJobs = new Map();
function icon(appPath, dir, electronApp) {
  if (iconCache.has(appPath)) return Promise.resolve(iconCache.get(appPath));
  if (iconJobs.has(appPath)) return iconJobs.get(appPath);
  const job = new Promise((resolve) => {
    const done = (v) => { iconCache.set(appPath, v); iconJobs.delete(appPath); resolve(v); };
    if (!IS_MAC) { if (!electronApp) return done(null); return electronApp.getFileIcon(appPath, { size: 'large' }).then(i => done(i && !i.isEmpty() ? i.toDataURL() : null), () => done(null)); }
    const key = Buffer.from(appPath).toString('base64url').slice(-40), out = path.join(dir, key + '.png');
    const fromDisk = (orElse) => fs.readFile(out, (e, buf) => (!e && buf.length ? done('data:image/png;base64,' + buf.toString('base64')) : orElse()));
    const fallback = () => { const tmp = path.join(dir, 'ql-' + key);
      fs.mkdir(tmp, { recursive: true }, () => execFile('qlmanage', ['-t', '-s', '256', '-o', tmp, appPath], { timeout: 8000 }, () => {
        fs.readdir(tmp, (de, list) => { const f = !de && (list || []).find(x => x.endsWith('.png'));
          if (!f) { fs.rm(tmp, { recursive: true, force: true }, () => {}); return done(null); }
          fs.rename(path.join(tmp, f), out, (rn) => { fs.rm(tmp, { recursive: true, force: true }, () => {}); if (rn) return done(null); fromDisk(() => done(null)); }); }); })); };
    fromDisk(() => {
      fs.readFile(path.join(appPath, 'Contents', 'Info.plist'), 'utf8', (re, plist) => {
        const go = (icns) => {
          if (icns && !icns.endsWith('.icns')) icns += '.icns';
          const src = icns && !icns.includes('..') && path.join(appPath, 'Contents', 'Resources', icns);
          fs.access(src || '', (ae) => { if (!src || ae) return fallback();
            fs.mkdir(dir, { recursive: true }, () => execFile('sips', ['-s', 'format', 'png', '--resampleWidth', '256', src, '--out', out], { timeout: 8000 }, (e) => (e ? fallback() : fromDisk(fallback)))); });
        };
        const x = !re && /CFBundleIconFile<\/key>\s*<string>([^<]+)/.exec(plist || '');
        if (x) return go(x[1]);
        execFile('plutil', ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', path.join(appPath, 'Contents', 'Info.plist')], { timeout: 3000 }, (pe, po) => go(pe ? null : String(po || '').trim()));
      });
    });
  });
  iconJobs.set(appPath, job); return job;
}
const isApp = (p) => typeof p === 'string' && p.length < 1024 && (IS_MAC ? /\.app$/i.test(p) : true);
module.exports = { parseLsappinfo, parseBadges, badgeText, running, badges, installed, icon, isApp, appDirs };
