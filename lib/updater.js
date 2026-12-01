// Auto Update — GitHub Releases → zip → staged .app → swap → relaunch.
// State machine: idle → checking → available → downloading → unpacking → ready → installing  (error → retry with backoff)
// What it reads: the redirect of github.com/<repo>/releases/latest (→ the newest tag), then the release asset
// YourperDock-mac-arm64.zip (macOS) or YourperDock-win-x64.exe (Windows) that .github/workflows/build.yml uploads. No latest-mac.yml needed.
// Zero lag: one tiny HEAD request every 30 minutes (and on wake, and when you open the menu, at most once a minute).
// Never freezes: every network and disk step is async (curl, ditto, hdiutil run as child processes), and a failure only
// ever leaves the current YourperDock running with a calm "Update paused" and a retry later.
// 3.1.3: never hangs either. Every check has a time limit, and the download (fetchResumable below) is watched for stalls,
// resumes with HTTP Range, retries with backoff, and ends on a clear error with Try again and Download in browser.
const { spawn } = require('child_process');
const { execFile } = require('./procs.js');   // every helper process (curl, ditto, hdiutil, codesign) starts on a worker thread, never the main one
const fs = require('fs'); const path = require('path');
const REPO = 'mabdulhadi0208-afk/yourperdock', ZIP = 'YourperDock-mac-arm64.zip', DMG = 'YourperDock-mac-arm64.dmg', EXE = 'YourperDock-win-x64.exe';
const IS_WIN = process.platform === 'win32';
// Release asset names are a contract: every YourperDock since 2.x downloads exactly these names (2.x cannot be changed on users' Macs).
let timer = null, popup = null, snoozedUntil = 0, skipVersion = null, polling = false, misses = 0, lastTag = null, lastCheck = 0, lastPeek = 0, retryT = null, fails = 0;
let checkP = null, dlP = null, dlCancelled = false;   // single-flight: one check and one download at a time (a second one used to wipe the first one's file)
// shown on the card right after an update lands (keep it to this version's changes)
// (one list for the card and the What's new film: whatsnew.js)
const WHATS_NEW = require('./whatsnew.js').WHATS_NEW.items.map(i => i.text);
// only an Apple silicon build is published. An Intel Mac gets updates from the website; an Apple silicon Mac running an x64 copy
// under Rosetta CAN run the arm64 build, so it is not blocked (set in start(), where app is known).
let NO_BUILD = false;
const state = { status: 'idle', latest: null, url: null, size: 0, progress: 0, bytes: 0, speed: 0, eta: 0, error: null, errorKind: null, staged: null, isZip: true, attempt: 0, tries: 0, reconnecting: false, browserUrl: null };

const semver = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const A = semver(a), B = semver(b); for (let i = 0; i < 3; i++) { if ((A[i] || 0) > (B[i] || 0)) return true; if ((A[i] || 0) < (B[i] || 0)) return false; } return false; };
const same = (a, b) => semver(a).join('.') === semver(b).join('.');
function sh(cmd, args, opts = {}) { return new Promise((res, rej) => execFile(cmd, args, { timeout: 600000, maxBuffer: 1 << 24, ...opts }, (e, out, err) => e ? rej(new Error((err || e.message).trim())) : res(out))); }
// Tests point these at a local fixture server (never honoured in a packaged build).
const testing = () => !!process.env.YPD_TEST || !(C && C.app && C.app.isPackaged);
const WEB = () => (testing() && process.env.YPD_UPDATE_BASE) || 'https://github.com';
const API = () => (testing() && process.env.YPD_UPDATE_API) || (testing() && process.env.YPD_UPDATE_BASE ? null : 'https://api.github.com');
const tagOf = u => { const t = (/\/tag\/([^\/\s?#]+)/.exec(u || '') || [])[1]; return t && /^v?\d+\.\d+/.test(decodeURIComponent(t)) ? decodeURIComponent(t) : null; };
// how long one check request may take (seconds); a server that accepts and never answers can no longer hold a check open
const CT = () => { const v = testing() && +process.env.YPD_CHECK_SECS; return v > 0 ? v : 8; };
async function releaseJSON(tag) { const api = API(); if (!api) return null;
  const out = await sh('curl', ['-sfL', '--max-time', String(CT()), '-H', 'Accept: application/vnd.github+json', `${api}/repos/${REPO}/releases/${tag ? 'tags/' + encodeURIComponent(tag) : 'latest'}`], { timeout: CT() * 1000 + 2000 }).catch(() => null);
  try { return out ? JSON.parse(out) : null; } catch { return null; } }
// The newest tag: the redirect of /releases/latest (no rate limit to speak of), and if that fails the REST API (a separate limit).
async function latestTag() {
  const u = await sh('curl', ['-sI', '-o', '/dev/null', '--max-time', String(CT()), '-w', '%{redirect_url}', `${WEB()}/${REPO}/releases/latest`], { timeout: CT() * 1000 + 2000 }).catch(() => '');
  const t = tagOf(u); if (t) return t;
  const r = await releaseJSON(null); return r && !r.draft && !r.prerelease && typeof r.tag_name === 'string' ? r.tag_name : null; }
// Is the asset really downloadable, and how big is it? A 1-byte ranged GET follows exactly the redirect a download follows
// (GitHub can answer HEAD with a different redirect than GET), with a HEAD as the fallback.
async function probe(url) {
  const last = (h, re) => { const m = [...h.matchAll(re)]; return m.length ? m[m.length - 1][1] : null; };
  const g = await sh('curl', ['-sL', '-r', '0-0', '-o', '/dev/null', '-D', '-', '--max-time', String(CT() * 2), url], { timeout: CT() * 2000 + 2000 }).catch(() => '');
  const gc = +last(g, /^HTTP\/[\d.]+ (\d{3})/gm), total = +last(g, /^content-range:\s*bytes\s+\d+-\d+\/(\d+)/gmi);
  if (gc === 206 && total > 0) return { ok: true, size: total };
  const h = await sh('curl', ['-sIL', '--max-time', String(CT() * 2), url], { timeout: CT() * 2000 + 2000 }).catch(() => '');
  const hc = +last(h, /^HTTP\/[\d.]+ (\d{3})/gm), len = +last(h, /^content-length:\s*(\d+)/gmi);
  return { ok: hc === 200, size: len || 0 }; }
// sha256 of the asset as GitHub reports it ("sha256:..."); null when GitHub does not say (then size + version still guard the install)
async function assetDigest(tag, name) { const r = await releaseJSON(tag); const a = r?.assets?.find?.(x => x.name === name); const d = /^sha256:([0-9a-f]{64})$/i.exec(a?.digest || ''); return d ? d[1].toLowerCase() : null; }
// the asset's exact size as GitHub reports it: the finished download must be exactly this long
async function assetSize(tag, name) { const r = await releaseJSON(tag); const a = r?.assets?.find?.(x => x.name === name); return a && +a.size > 0 ? +a.size : 0; }
// 1.5.2: who signed a staged update, read from `codesign -dvv` (it writes to stderr). Information for the update card
// only, never a gate: 1.5.1 and before were ad-hoc signed, 1.5.2 and later are signed with the Developer ID of team
// F44TV4P765 and notarized, and the update installs either way (version, size and the sha256 GitHub reports guard it).
// Only a Developer ID signature keeps one designated requirement across versions, which is what lets macOS keep
// Screen Recording, Input Monitoring and Accessibility granted across updates.
const TEAM = 'F44TV4P765';
function signerOf(text) {
  const t = String(text || ''), team = (/^TeamIdentifier=(.+)$/m.exec(t) || [])[1], tm = team && team.trim() !== 'not set' ? team.trim() : null;
  const devid = new RegExp(`^Authority=Developer ID Application: .*\\(${TEAM}\\)\\s*$`, 'm').test(t) && tm === TEAM;
  const adhoc = /^Signature=adhoc\s*$/m.test(t) || /flags=0x[0-9a-f]+\([^)]*\badhoc\b/.test(t);
  return { kind: devid ? 'developer-id' : adhoc ? 'adhoc' : tm ? 'other' : 'unknown', team: tm };
}
function signer(app) { return new Promise(res => { try { execFile('codesign', ['-dvv', app], { timeout: 15000 }, (e, out, err) => res(signerOf(String(err || '') + '\n' + String(out || '')))); } catch { res({ kind: 'unknown', team: null }); } }); }
// where Download in browser goes: the newest release's installer, straight from GitHub
const browserUrl = () => `https://github.com/${REPO}/releases/latest/download/${IS_WIN ? EXE : DMG}`;
function sha256(file) { return new Promise((res, rej) => { const h = require('crypto').createHash('sha256'); fs.createReadStream(file).on('error', rej).on('data', b => h.update(b)).on('end', () => res(h.digest('hex'))); }); }
function stagedVersion(appPath) { try { const pl = fs.readFileSync(path.join(appPath, 'Contents', 'Info.plist'), 'utf8'); const v = /CFBundleShortVersionString<\/key>\s*<string>([^<]+)/.exec(pl)?.[1]; if (v) return v; } catch {} try { return require('child_process').execFileSync('defaults', ['read', path.join(appPath, 'Contents', 'Info.plist'), 'CFBundleShortVersionString']).toString().trim(); } catch { return null; } }
function bundlePath() { if (testing() && process.env.YPD_UPDATE_BUNDLE) return process.env.YPD_UPDATE_BUNDLE; const p = process.execPath; const i = p.indexOf('.app/Contents/MacOS/'); return i > 0 ? p.slice(0, i + 4) : null; }
// Can this copy of YourperDock replace itself? Not from the DMG or a read-only App Translocation path, and not without write access to Applications.
function cannotSwap(target) {
  if (!target) return 'YourperDock is not running from an app bundle.';
  if (target.includes('/AppTranslocation/') || target.startsWith('/Volumes/')) return 'YourperDock is running from the download, not from Applications. Move YourperDock to Applications, open it from there, and it will update itself.';
  try { fs.accessSync(path.dirname(target), fs.constants.W_OK); fs.accessSync(target, fs.constants.W_OK); } catch { return `YourperDock cannot write to ${path.dirname(target)}. Download the new version from the website, or ask an admin to update YourperDock.`; }
  return null; }
const fmtMB = b => (b / 1048576).toFixed(1) + ' MB';

// 3.1.3: the download that never hangs. GitHub's CDN sometimes stops sending partway (a hand-run curl froze at 56.2%), and
// the old curl call could sit on Downloading for many minutes. Now every attempt is watched: no bytes for 15 s, or under
// 4 KB/s for 20 s, ends it; the next attempt resumes from the bytes already on disk (HTTP Range, through the redirect to the
// CDN, which is followed again each time because its signed link expires); up to 6 attempts with a growing pause, each with
// its own overall time limit. A server that ignores the Range (200) starts the file over. The caller then checks the size
// against what the GitHub API reports, then the sha256, and only then unpacks.
const T = (k, d) => { const v = testing() && +process.env[k]; return v > 0 ? v : d; };
const DL = () => ({ stallMs: T('YPD_DL_STALL_MS', 15000), slowMs: T('YPD_DL_SLOW_MS', 20000), slowBps: T('YPD_DL_SLOW_BPS', 4096),
  tries: T('YPD_DL_TRIES', 6), backoffMs: T('YPD_DL_BACKOFF_MS', 2000), attemptMs: T('YPD_DL_ATTEMPT_MS', 15 * 60000) });
let dlAbort = null;                                    // ends the attempt in flight (Cancel, or the watchdog)
function fileSize(f) { try { return fs.statSync(f).size; } catch { return 0; } }
// One HTTP attempt from byte `from`: follows redirects itself (so the Range reaches the CDN), appends on 206, starts over on 200.
// Resolves { done } when the server finished the body; rejects with a reason ('stalled', 'too slow', 'timed out', 'HTTP 503', ...).
function attempt(url, file, from, total, onBytes, cfg) {
  return new Promise((resolve, reject) => {
    let req = null, out = null, finished = false, hops = 0;
    const samples = [[Date.now(), 0]]; let got = 0, lastByte = Date.now(); const t0 = Date.now();
    const end = (err, val) => { if (finished) return; finished = true; clearInterval(dog); clearTimeout(cap); dlAbort = null;
      try { req?.destroy(); } catch {} const fin = () => err ? reject(err) : resolve(val); if (out) { out.end(fin); out.on('error', fin); } else fin(); };
    dlAbort = why => end(new Error(why || 'cancelled'));
    const cap = setTimeout(() => end(new Error('timed out')), cfg.attemptMs);
    // the watchdog: once a second, is anything still arriving, and fast enough?
    const dog = setInterval(() => { const now = Date.now();
      if (now - lastByte > cfg.stallMs) return end(new Error('stalled'));
      samples.push([now, got]); while (samples.length > 2 && now - samples[1][0] >= cfg.slowMs) samples.shift();
      if (now - t0 >= cfg.slowMs && now - samples[0][0] >= cfg.slowMs * .95 && (got - samples[0][1]) / ((now - samples[0][0]) / 1000) < cfg.slowBps) end(new Error('too slow')); }, 1000);
    const go = u => {
      let mod; try { mod = require(new URL(u).protocol === 'http:' ? 'http' : 'https'); } catch (e) { return end(e); }
      const headers = { 'User-Agent': 'YourperDock-Updater', Accept: 'application/octet-stream' }; if (from > 0) headers.Range = `bytes=${from}-`;
      req = mod.get(u, { headers }, res => {
        const sc = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(sc) && res.headers.location) { res.resume(); if (++hops > 8) return end(new Error('too many redirects')); lastByte = Date.now(); return go(new URL(res.headers.location, u).toString()); }
        if (sc === 416 && total && from === total) { res.resume(); return end(null, { done: true }); }   // we already have it all
        if (sc === 416) { res.resume(); try { fs.truncateSync(file, 0); } catch {} return end(new Error('range refused, starting over')); }
        let mode = 'a';
        if (sc === 206) { const st = +(/bytes\s+(\d+)-/.exec(res.headers['content-range'] || '') || [])[1];
          if (st !== from) { res.resume(); try { fs.truncateSync(file, 0); } catch {} return end(new Error(`server resumed at ${st}, not ${from}`)); } }
        else if (sc === 200) { mode = 'w'; if (from > 0) log('server ignored the range, starting the file over'); onBytes(0, true); }
        else { res.resume(); return end(new Error('HTTP ' + sc)); }
        out = fs.createWriteStream(file, { flags: mode }); out.on('error', e => end(e));
        res.on('data', b => { got += b.length; lastByte = Date.now(); if (!out.write(b)) { res.pause(); out.once('drain', () => res.resume()); } onBytes(b.length); });
        res.on('end', () => end(res.complete === false ? new Error('connection closed') : null, { done: true }));
        res.on('aborted', () => end(new Error('connection dropped'))); res.on('error', e => end(e));
      });
      req.on('error', e => end(new Error(e.code === 'ECONNRESET' ? 'connection dropped' : e.code || e.message)));
    };
    go(url);
  });
}
// The whole fetch: attempts with backoff until the file has `total` bytes. Attempts that moved the file forward by a good
// amount do not use up a try (a slow CDN that keeps stalling still finishes), but the total is capped, so it always ends.
async function fetchResumable(url, file, total, onEvent) {
  const cfg = DL(); let used = 0, n = 0;
  if (total && fileSize(file) > total) fs.truncateSync(file, 0);
  while (true) {
    if (dlCancelled) throw new Error('cancelled');
    const from = fileSize(file); n++;
    if (total && from === total) return { attempts: n - 1 };
    onEvent({ kind: 'attempt', n, from, tries: cfg.tries });
    try { await attempt(url, file, from, total, (b, restart) => onEvent({ kind: restart ? 'restart' : 'bytes', b }), cfg);
      const have = fileSize(file);
      if (!total || have === total) return { attempts: n };
      if (have > total) { fs.truncateSync(file, 0); throw new Error('more bytes than the release has'); }
      throw new Error('ended early'); }
    catch (e) {
      if (dlCancelled) throw e;
      const gained = fileSize(file) - from; if (gained < 262144) used++;
      log(`download attempt ${n} stopped at ${fileSize(file)} of ${total || '?'} bytes: ${e.message}`);
      if (used >= cfg.tries || n >= cfg.tries * 4) throw new Error(`the download kept stopping (${e.message})`);
      const pause = Math.min(30000, cfg.backoffMs * 2 ** Math.max(0, used - 1));
      onEvent({ kind: 'reconnecting', n: n + 1, why: e.message, pause, tries: cfg.tries, used });
      await new Promise(r => { const t = setTimeout(r, pause); dlAbort = () => { clearTimeout(t); r(); }; }); dlAbort = null;
      continue;
    }
  }
}


let C = null; // ctx
let adhoc = false, migrate = false;
const migratedFlag = () => path.join(C.app.getPath('userData'), 'migrated-' + C.app.getVersion());
const log = (...a) => { try { fs.appendFileSync(path.join(C.app.getPath('logs'), 'yourperdock.log'), `[${new Date().toISOString()}] updater: ${a.join(' ')}\n`); } catch {} };
const updDir = () => path.join(C.app.getPath('userData'), 'update');
function clearStaged() { try { fs.rmSync(updDir(), { recursive: true, force: true }); } catch {} state.staged = null; }
function push() { const s = { ...state, current: C.app.getVersion(), lastCheck, whatsNew: WHATS_NEW, noBuild: NO_BUILD }; C.broadcast('updater:state', s); if (popup && !popup.isDestroyed()) { try { popup.webContents.send('updater:state', s); } catch {} } }
function set(patch) { if (['available', 'ready'].includes(patch.status)) fails = 0; Object.assign(state, patch); push(); }

// the card itself is a window main.js owns (ui/update.html); the updater only asks for it
function showCard() { if (!C.mod('updater').popup && !['installing', 'updated'].includes(state.status)) return; try { C.showCard?.(); } catch {} push(); try { C.uiSound?.('update'); } catch {} }
function hideCard() { try { C.hideCard?.(); } catch {} }
// a failed check or download never shows as a red error on its own: it waits and tries again (1, 5, 15, 30 min)
function retryLater() { clearTimeout(retryT); const mins = [1, 5, 15, 30][Math.min(fails++, 3)]; retryT = setTimeout(() => { retryT = null; lastTag = null; check(false); }, mins * 60000); log('will retry in', mins, 'min'); }

// One check at a time: the menu, the timer, wake and the retry can all ask at once; they share the one in flight.
function check(manual) {
  if (['downloading', 'unpacking', 'installing'].includes(state.status)) return Promise.resolve(state);
  if (checkP) return checkP;
  // the whole check has a time limit too: when it runs out, the card says it could not check instead of Checking forever
  let capT = null; const cap = T('YPD_CHECK_CAP_MS', 60000);
  const limit = new Promise(res => { capT = setTimeout(() => { log('check took longer than', cap / 1000, 's: giving up for now');
    if (state.status === 'checking') { if (manual) set({ status: 'error', errorKind: 'check', error: CHECK_ERR, browserUrl: browserUrl() }); else set({ status: state.staged ? 'ready' : 'idle' }); retryLater(); }
    res(state); }, cap); });
  const p = checkP = Promise.race([doCheck(manual).catch(e => { log('check crashed:', e.message); return state; }), limit]).finally(() => { clearTimeout(capT); if (checkP === p) checkP = null; });
  return p;
}
const CHECK_ERR = 'YourperDock could not reach GitHub to check for updates. Nothing changed, and it will look again on its own.';
async function doCheck(manual) {
  const was = state.status;
  set({ status: 'checking', error: null, errorKind: null, reconnecting: false }); lastCheck = Date.now();
  if (NO_BUILD) { set({ status: 'uptodate', latest: null, note: 'Updates for Intel Macs come from the website' }); return state; }
  try {
    const latest = await latestTag(); if (!latest) throw new Error('GitHub did not answer');
    const cur = C.app.getVersion();
    if (!newer(latest, cur) && adhoc && same(latest, cur) && !fs.existsSync(migratedFlag())) { migrate = true; log('identity switch: fetching the cert-signed build of', latest); }
    else if (!newer(latest, cur)) { if (state.staged) clearStaged(); fails = 0; set({ status: 'uptodate', latest }); C.setTray('updater', { title: '' }); if (manual) C.fireGlow('hud', { hud: { text: `YourperDock ${cur} is up to date`, color: '#19D69A' } }); return state; }
    if (!manual && !migrate && skipVersion === latest) { set({ status: was === 'ready' && state.staged ? 'ready' : 'uptodate', latest }); return state; }
    // staged copy must be exactly this version, otherwise it's stale
    if (state.staged) { const sv = stagedVersion(state.staged); if (!sv || !same(sv, latest)) { log('discard stale staged', sv); clearStaged(); } }
    if (state.staged) { set({ status: 'ready', latest }); showCardIfAllowed(manual); return state; }
    let url = `${WEB()}/${REPO}/releases/download/${latest}/${IS_WIN ? EXE : ZIP}`, isZip = !IS_WIN, p = await probe(url);
    if (!p.ok && !IS_WIN) { url = `${WEB()}/${REPO}/releases/download/${latest}/${DMG}`; isZip = false; p = await probe(url); }
    if (!p.ok) { log(latest, 'is published but its file is not up yet'); set({ status: 'uptodate', latest: 'v' + cur }); lastTag = null; retryLater(); return state; }   // CI still uploading: quietly look again soon
    const apiSize = await assetSize(latest, url.split('/').pop()).catch(() => 0);
    if (apiSize && p.size && apiSize !== p.size) log('size: GitHub API says', apiSize, 'the download says', p.size, '(using the API)');
    set({ status: 'available', latest, url, isZip, signed: null, size: apiSize || p.size, progress: 0, bytes: 0, attempt: 0, reconnecting: false, browserUrl: browserUrl() });
    log('available', latest, isZip ? 'zip' : 'dmg', fmtMB(p.size));
    if (migrate) { download().then(() => { if (state.staged) { try { fs.writeFileSync(migratedFlag(), '1'); } catch {} install(); } }); return state; }
    C.setTray('updater', { title: '↑', menu: [{ label: `Update to ${latest}`, click: () => install() }] });
    showCardIfAllowed(manual);
    if (C.mod('updater').auto) download();
  } catch (e) { log('check failed:', e.message); lastTag = null; if (manual) { set({ status: 'error', errorKind: 'check', error: CHECK_ERR, browserUrl: browserUrl() }); C.fireGlow('hud', { hud: { text: 'Could not reach GitHub', color: '#FFA514' } }); } else set({ status: state.staged ? 'ready' : was === 'error' ? 'error' : 'idle' }); retryLater(); }
  return state;
}
function showCardIfAllowed(manual) { if (manual || Date.now() > snoozedUntil) showCard(); }

// One download at a time. A second call while one runs joins it instead of deleting its half-written file.
// Update now must always do something. Before a check has found the file to fetch (the card or the menu opened right after
// YourperDock started, while the first check was still waiting, or after a check that failed), it used to return without a
// word, so the button looked dead. Now it looks first, then fetches what it found; with nothing newer the card says so.
function download() {
  if (dlP) return dlP;
  if (['downloading', 'unpacking', 'installing'].includes(state.status)) return Promise.resolve();
  if (!state.url) {
    log('update asked for before a check found the file: checking first');
    dlP = check(true).then(() => (state.status === 'available' && state.url ? doDownload() : null)).catch(e => log('download crashed:', e.message)).finally(() => { dlP = null; });
    return dlP;
  }
  dlP = doDownload().catch(e => log('download crashed:', e.message)).finally(() => { dlP = null; });
  return dlP;
}
async function doDownload() {
  if (state.staged) { const sv = stagedVersion(state.staged); if (sv && same(sv, state.latest)) { set({ status: 'ready' }); return; } clearStaged(); }
  dlCancelled = false; clearTimeout(retryT); retryT = null;
  const dir = updDir(), name = IS_WIN ? EXE : state.isZip ? ZIP : DMG;
  const file = path.join(dir, name), part = file + '.part', metaF = path.join(dir, 'partial.json'), mnt = path.join(dir, 'mnt');
  // keep a half-finished download of this exact release (so Try again, a retry later or a relaunch resumes it); anything else goes
  let meta = null; try { meta = JSON.parse(fs.readFileSync(metaF, 'utf8')); } catch {}
  const keep = meta && meta.latest === state.latest && meta.name === name && meta.size === state.size && fs.existsSync(part);
  if (keep) { for (const f of fs.readdirSync(dir)) if (f !== path.basename(part) && f !== 'partial.json') fs.rmSync(path.join(dir, f), { recursive: true, force: true }); log('resuming the download at', fileSize(part), 'bytes'); }
  else { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(metaF, JSON.stringify({ latest: state.latest, name, size: state.size })); }
  const have0 = fileSize(part);
  // progress: bytes on disk, speed over the last 3 seconds, at most four repaints a second
  let bytes = have0, win = [[Date.now(), have0]], lastPush = 0;
  const paint = (force) => { const now = Date.now(); win.push([now, bytes]); while (win.length > 2 && now - win[0][0] > 3000) win.shift();
    if (!force && now - lastPush < 250) return; lastPush = now;
    const dt = (now - win[0][0]) / 1000, sp = dt > .4 ? (bytes - win[0][1]) / dt : state.speed;
    set({ bytes, speed: Math.max(0, sp), progress: state.size ? Math.min(99, Math.floor(bytes / state.size * 100)) : 0, eta: sp > 0 && state.size ? Math.round((state.size - bytes) / sp) : 0 }); };
  try {
    set({ status: 'downloading', bytes: have0, progress: state.size ? Math.min(99, Math.floor(have0 / state.size * 100)) : 0, speed: 0, eta: 0, attempt: 1, tries: DL().tries, reconnecting: false, error: null, errorKind: null });
    const r = await fetchResumable(state.url, part, state.size, ev => {
      if (ev.kind === 'bytes') { bytes += ev.b; if (state.reconnecting) set({ reconnecting: false }); paint(false); }
      else if (ev.kind === 'restart') { bytes = 0; win = [[Date.now(), 0]]; paint(true); }
      else if (ev.kind === 'attempt') { bytes = ev.from; win = [[Date.now(), ev.from]]; set({ attempt: ev.n, tries: ev.tries }); }
      else if (ev.kind === 'reconnecting') { set({ reconnecting: true, attempt: ev.n, speed: 0, eta: 0, bytes: fileSize(part) }); }
    });
    if (dlCancelled || state.status !== 'downloading') { log('download cancelled'); return; }
    const got = fileSize(part);
    if (state.size && got !== state.size) { fs.rmSync(part, { force: true }); throw new Error(`download incomplete (${got} of ${state.size} bytes)`); }
    fs.renameSync(part, file); fs.rmSync(metaF, { force: true });
    log('downloaded', fmtMB(got), 'in', r.attempts, r.attempts === 1 ? 'attempt' : 'attempts');
    set({ progress: 100, bytes: got, status: 'unpacking', reconnecting: false });
    const want = await assetDigest(state.latest, path.basename(file)).catch(() => null);
    if (want) { const g = await sha256(file); if (g !== want) { fs.rmSync(file, { force: true }); throw new Error(`checksum mismatch (${g.slice(0, 12)} is not ${want.slice(0, 12)})`); } log('sha256 verified', want.slice(0, 12)); }
    if (IS_WIN) { set({ staged: file, status: 'ready' }); log('staged installer', state.latest); C.setTray('updater', { title: '↑', menu: [{ label: `Restart to update to ${state.latest}`, click: () => install() }] }); showCardIfAllowed(false); C.notify(`YourperDock ${String(state.latest).replace(/^v/, '')} is ready`, 'Restart from the update card or the YourperDock menu. It takes about 3 seconds.'); return; }
    if (state.isZip) { await sh('ditto', ['-x', '-k', file, dir]); const app = fs.readdirSync(dir).find(f => f.endsWith('.app')); if (!app) throw new Error('No .app in zip'); if (app !== 'YourperDock.app') fs.renameSync(path.join(dir, app), path.join(dir, 'YourperDock.app')); }
    else { fs.mkdirSync(mnt, { recursive: true }); await sh('hdiutil', ['attach', '-nobrowse', '-quiet', '-mountpoint', mnt, file]); const app = fs.readdirSync(mnt).find(f => f.endsWith('.app')); if (!app) throw new Error('No .app in DMG'); await sh('ditto', [path.join(mnt, app), path.join(dir, 'YourperDock.app')]); await sh('hdiutil', ['detach', '-quiet', mnt]).catch(() => {}); }
    fs.rmSync(file, { force: true });
    const staged = path.join(dir, 'YourperDock.app'); const sv = stagedVersion(staged);
    if (!sv || !same(sv, state.latest)) throw new Error(`unpacked version mismatch (${sv})`);
    await sh('xattr', ['-cr', staged]).catch(() => {});
    const sig = await signer(staged).catch(() => ({ kind: 'unknown', team: null }));
    set({ staged, status: 'ready', signed: sig.kind }); log('staged', state.latest, 'signature', sig.kind + (sig.team ? ' ' + sig.team : ''));
    if (migrate) return;
    C.setTray('updater', { title: '↑', menu: [{ label: `Restart to update to ${state.latest}`, click: () => install() }] });
    showCardIfAllowed(false); C.notify(`YourperDock ${String(state.latest).replace(/^v/, '')} is ready`, 'Restart from the update card or the YourperDock menu. It takes about 3 seconds.');
  } catch (e) {
    if (dlCancelled) { log('download cancelled'); return; }
    log('download failed:', e.message); if (!state.isZip && !IS_WIN) { try { await sh('hdiutil', ['detach', '-quiet', mnt]); } catch {} }
    // never an endless spinner: the card says what happened and offers Try again (it resumes) and Download in browser
    if (state.status === 'downloading' || state.status === 'unpacking') {
      const was = state.status, kept = fileSize(part);
      const msg = /checksum|version mismatch|No \.app/.test(e.message) ? 'The download did not match the release, so YourperDock threw it away. Nothing was installed.'
        : was === 'unpacking' ? 'YourperDock could not open the download. Nothing was installed.'
        : `GitHub stopped sending the update${kept && state.size ? ` at ${Math.floor(kept / state.size * 100)}%` : ''}. YourperDock kept what it has, so Try again picks up where it left off.`;
      set({ status: 'error', errorKind: 'download', error: msg, reconnecting: false, speed: 0, eta: 0, browserUrl: browserUrl() }); retryLater(); } }
}

async function install() {
  if (state.status === 'installing') return state;              // a second click (card + menu) must not start a second swap
  if (!state.staged) { if (state.status !== 'downloading' && state.status !== 'unpacking') await download(); if (!state.staged) return state; }
  if (IS_WIN) {
    // NSIS one-click installer: /S = silent; it replaces the app in place and relaunches it. Marker makes the new build show the "Updated" glow.
    try { fs.writeFileSync(path.join(C.app.getPath('userData'), 'just-updated'), ''); } catch {}
    set({ status: 'installing' }); log('installing (windows)', state.latest);
    try { C.markCleanExit?.(); } catch {}
    // The installer occasionally crashes on its first try (seen on clean Windows machines: exit 0xC0000005). Never leave the user without YourperDock:
    // a tiny script retries it up to 4 times, makes sure YourperDock is running afterwards, and reopens the old version if every try failed.
    const exe = process.execPath, cmd = path.join(updDir(), 'update.cmd'), wl = path.join(C.app.getPath('logs'), 'update.log');
    fs.writeFileSync(cmd, ['@echo off', 'setlocal', `set "LOG=${wl}"`, `echo === %DATE% %TIME% installing ${state.latest} >> "%LOG%"`, 'timeout /t 2 /nobreak >nul', 'set N=0', ':try',
      `"${state.staged}" /S --force-run`, 'set RC=%ERRORLEVEL%', 'echo installer exit %RC% >> "%LOG%"', 'if "%RC%"=="0" goto ok', 'set /a N+=1', 'if %N% GEQ 4 goto fail', 'timeout /t 3 /nobreak >nul', 'goto try',
      ':ok', 'timeout /t 6 /nobreak >nul', `tasklist /FI "IMAGENAME eq YourperDock.exe" | find /I "YourperDock.exe" >nul || start "" "${exe}"`, 'echo done >> "%LOG%"', 'exit /b 0',
      ':fail', 'echo all attempts failed, reopening the current version >> "%LOG%"', `start "" "${exe}"`, 'exit /b 1'].join('\r\n'));
    const child = spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }); child.unref();
    setTimeout(() => C.app.exit(0), 400);
    return state;
  }
  const sv = stagedVersion(state.staged); if (!sv || !(newer(sv, C.app.getVersion()) || (migrate && same(sv, C.app.getVersion())))) { clearStaged(); set({ status: 'error', error: 'staged copy was not newer — fetching again' }); return check(true); }
  // never quit unless the swap can work: a failed swap after quitting used to leave no YourperDock running at all
  const target = bundlePath(), why = cannotSwap(target); if (why) { log('cannot install:', why); set({ status: 'error', error: why }); showCard(); return state; }
  const logf = path.join(C.app.getPath('logs'), 'update.log'); const script = path.join(updDir(), 'swap.sh');
  fs.writeFileSync(script, `#!/bin/bash
exec >> "${logf}" 2>&1
unset YPD_SELFTEST YPD_RELAUNCH
echo "=== $(date) swap ${C.app.getVersion()} -> ${sv}"
NEW="${state.staged}"; APP="${target}"; OLDPID=${process.pid}
# wait for the old YourperDock (this exact pid) to be gone; escalate to SIGKILL if it hangs on exit so the new one can take the single-instance lock
for i in $(seq 1 40); do kill -0 $OLDPID 2>/dev/null || break; sleep 0.1; done
kill -0 $OLDPID 2>/dev/null && { echo "old pid $OLDPID still alive, SIGTERM"; kill -TERM $OLDPID 2>/dev/null; sleep 1; }
kill -0 $OLDPID 2>/dev/null && { echo "old pid $OLDPID stuck, SIGKILL"; kill -KILL $OLDPID 2>/dev/null; sleep 0.5; }
pkill -x YourperDock 2>/dev/null; sleep 0.3
MARK="${path.join(C.app.getPath('userData'), 'just-updated')}"
launch() { open -a "$APP" 2>/dev/null || ("$APP/Contents/MacOS/YourperDock" >/dev/null 2>&1 & disown); }
# whatever happens below, YourperDock must end up running: a failed move reopens the version that is still in place
rm -rf "$APP.old"; mv "$APP" "$APP.old" || { echo "mv failed, reopening the current version"; launch; exit 1; }
if mv "$NEW" "$APP" 2>/dev/null || ditto "$NEW" "$APP"; then xattr -cr "$APP" 2>/dev/null; echo "swapped"; echo "${sv}" > "$MARK"; else echo "swap failed, rolling back"; rm -rf "$APP"; mv "$APP.old" "$APP"; fi
launch
for i in $(seq 1 40); do pgrep -f "$APP/Contents/MacOS/YourperDock" >/dev/null && break; sleep 0.25; done
if pgrep -f "$APP/Contents/MacOS/YourperDock" >/dev/null; then echo "launched OK"; rm -rf "$APP.old" "$NEW"; else echo "launch failed, restoring old"; rm -f "$MARK"; rm -rf "$APP"; mv "$APP.old" "$APP" 2>/dev/null; launch; fi
# belt and braces: if 8s later there's still no YourperDock in the menu bar, launch it again
sleep 8; pgrep -f "$APP/Contents/MacOS/YourperDock" >/dev/null || { echo "no YourperDock running after swap, relaunching"; launch; }
echo "=== done"
`); fs.chmodSync(script, 0o755);
  set({ status: 'installing' }); log('installing', sv); showCard();
  await new Promise(r => setTimeout(r, process.env.YPD_SELFTEST ? 0 : 900));        // let the card say "Restarting" before YourperDock goes
  const child = spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }); child.unref();
  try { C.markCleanExit?.(); C.stopHook?.(); } catch {}              // marker: the watchdog must not fight the swap; the native hook is what makes exit hang
  setTimeout(() => C.app.exit(0), 150);
  setTimeout(() => { try { process.kill(process.pid, 'SIGKILL'); } catch {} }, 2500);   // if Electron won't die, make it
  return state;
}

async function poll() {
  if (NO_BUILD) return;
  if (polling || ['downloading', 'unpacking', 'installing', 'checking'].includes(state.status)) return; polling = true;
  const tag = await latestTag().finally(() => (polling = false));
  if (!tag) { misses++; return; } misses = 0;
  if (tag === lastTag) return; lastTag = tag;
  if (newer(tag, C.app.getVersion())) check(false); else if (state.status === 'idle') set({ status: 'uptodate', latest: tag });
}

module.exports = {
  id: 'updater', name: 'Auto Update', icon: 'refresh', group: 'System', defaultEnabled: true,
  desc: 'Watches GitHub for new versions, downloads them in the background, verifies them, and installs in one click.',
  defaults: { auto: true, popup: true, pollSeconds: 1800, skipped: null },
  schema: [
    { k: 'auto', t: 'toggle', label: 'Download automatically', hint: 'New versions download in the background; you choose when to restart' },
    { k: 'popup', t: 'toggle', label: 'Show the update card', hint: 'A floating card appears on top of whatever you\'re doing' },
    { k: 'pollSeconds', t: 'seg', label: 'Check every', opts: [[1800,'30 min'],[3600,'1 hour'],[21600,'6 hours']] },
  ],
  actions: {
    check: () => check(true), install: () => install(), download: () => download(),
    later: () => { snoozedUntil = Date.now() + 2 * 3600000; hideCard(); }, skip: () => { skipVersion = state.latest; C.applyPatch({ modules: { updater: { skipped: skipVersion } } }); hideCard(); },
    cancel: () => { if (state.status !== 'downloading') return state; dlCancelled = true; set({ status: 'available', progress: 0, bytes: 0, reconnecting: false }); try { dlAbort?.('cancelled'); } catch {} return state; },
    // Try again: a download that stopped resumes from what is on disk; a check that failed checks again (and then downloads)
    retry: () => { clearTimeout(retryT); retryT = null;
      if (state.errorKind === 'download' && state.url && !state.staged) { set({ status: 'available', error: null, errorKind: null }); return download(); }
      return check(true).then(() => (state.status === 'available' ? download() : state)); },
    browser: () => { const u = state.browserUrl || browserUrl(); log('opening the download in the browser:', u); try { require('electron').shell.openExternal(u); } catch {} return u; },
    card: () => { showCard(); return true; }, close: () => { hideCard(); if (state.status === 'updated') set({ status: 'uptodate' }); },
    state: () => ({ ...state, current: C.app.getVersion(), lastCheck, whatsNew: WHATS_NEW, noBuild: NO_BUILD }),
  },
  start(ctx) {
    C = ctx; skipVersion = ctx.mod('updater').skipped || null;
    NO_BUILD = process.platform === 'darwin' && process.arch !== 'arm64' && !ctx.app.runningUnderARM64Translation;
    // the swap writes the version it installed; an empty marker comes from YourperDock 2.x. If the version does not match, the swap was rolled back.
    try { const f = path.join(ctx.app.getPath('userData'), 'just-updated'); let want = ''; try { want = fs.readFileSync(f, 'utf8').trim(); } catch {}
      if (fs.existsSync(f) && want && !same(want, ctx.app.getVersion())) { fs.rmSync(f, { force: true }); log('update to', want, 'did not stick; still on', ctx.app.getVersion()); }
      else if (fs.existsSync(f)) { fs.rmSync(f); setTimeout(() => ctx.fireGlow?.('updated'), 1500); log('updated to', ctx.app.getVersion());
        // the restart flow ends on a "you're on the new version" card with what changed; it hides itself after 12 s
        // 3.0.4: when the What's new film plays for this version, it is the welcome, so the card stays away
        setTimeout(() => { if (process.env.YPD_SELFTEST || ctx.whatsNewPending?.()) return; set({ status: 'updated', latest: 'v' + ctx.app.getVersion() }); showCard(); setTimeout(() => { if (state.status === 'updated') { hideCard(); set({ status: 'uptodate' }); } }, 12000); }, 2600);
        setTimeout(() => { try { const { systemPreferences } = require('electron'); if (process.platform === 'darwin') log('after update: accessibility trusted =', systemPreferences.isTrustedAccessibilityClient(false)); } catch {} }, 2500); } } catch {}
    // A fresh DMG install is ad-hoc signed (so Gatekeeper opens it). Updates are cert-signed (so permissions survive). Switch to the cert build
    // of the SAME version right away, before the user grants anything, so no later update ever changes the app's identity.
    // 1.0: the zip and the DMG carry the same signature, so there is no identity switch to make (Surge 3 had one)
    if (process.env.YPD_SELFTEST === 'swap') setTimeout(async () => { try { log('SELFTEST swap: staging a copy of myself'); const dir = updDir(); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); await sh('ditto', [bundlePath(), path.join(dir, 'YourperDock.app')]); state.staged = path.join(dir, 'YourperDock.app'); state.latest = 'v' + ctx.app.getVersion(); migrate = true; await install(); } catch (e) { log('SELFTEST failed', e.message); } }, 5000);
    const staged = path.join(updDir(), 'YourperDock.app');
    if (fs.existsSync(staged)) { const sv = stagedVersion(staged); if (sv && newer(sv, ctx.app.getVersion())) { state.staged = staged; state.status = 'ready'; state.latest = 'v' + sv; } else clearStaged(); }
    setTimeout(() => check(false), 3000);
    // every 30 minutes by default (never more often than every 15); the interval remembers its length, so saving any other
    // setting no longer throws the clock away and starts a fresh 30 minutes
    { const ms = Math.max(900, ctx.mod('updater').pollSeconds || 1800) * 1000; timer = setInterval(poll, ms); timer._ms = ms; }
    try { const { powerMonitor } = require('electron'); powerMonitor.on('resume', () => setTimeout(() => check(false), 8000)); } catch {}
  },
  onSettings(ctx) { const ms = Math.max(900, ctx.mod('updater').pollSeconds || 1800) * 1000; if (timer && timer._ms === ms) return; clearInterval(timer); timer = setInterval(poll, ms); timer._ms = ms; },
  stop(ctx) { clearInterval(timer); clearTimeout(retryT); ctx.setTray('updater', { title: '' }); hideCard(); },
  _check: (ctx, manual) => check(!!manual),
  _semver: { newer, same, semver },
  _signerOf: signerOf,
  _peek: () => { if (Date.now() - lastPeek < 60000) return; lastPeek = Date.now(); poll(); },
  // tests and screenshots: put the card in any state without the network
  _test: (status, extra = {}) => { if (status === 'idle') { Object.assign(state, { status: 'idle', latest: null, staged: null }); hideCard(); push(); return state; }
    Object.assign(state, { status, latest: 'v' + C.app.getVersion().replace(/^(\d+)\.(\d+).*/, (m, a, b) => a + '.' + (+b + 1) + '.0'), url: 'test', size: 96 * 1048576, bytes: 60 * 1048576, speed: 8.4 * 1048576, eta: 4, attempt: 1, tries: 6, reconnecting: false, error: status === 'error' ? 'GitHub stopped sending the update at 62%. YourperDock kept what it has, so Try again picks up where it left off.' : null, errorKind: status === 'error' ? 'download' : null, browserUrl: browserUrl(), ...extra });
    if (status === 'downloading') state.bytes = Math.round(state.size * (state.progress || 0) / 100);
    showCard(); push(); return state; },
  _migrating: () => adhoc && !fs.existsSync(migratedFlag()),
};
