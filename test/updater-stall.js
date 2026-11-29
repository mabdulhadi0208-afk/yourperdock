// YourperDock updater stall test (from Surge 3.1.3): the download that never hangs. A fake GitHub (local server) publishes v1.0.1 and its CDN misbehaves
// the way GitHub's did for the owner (a hand-run curl froze at 56.2%): it stalls mid-way, drops the connection, trickles,
// ignores the Range, redirects every download to a short-lived signed CDN link, or dies for good. The real updater
// (modules/00-updater.js, in a child process standing in for YourperDock 1.0.0) must resume with HTTP Range from the bytes on disk,
// say Reconnecting with the attempt number, finish with exactly the right bytes (size and sha256), and, when the server is
// dead, end on the error state with Try again and Download in browser instead of a spinner. Also: a check against a server
// that never answers ends as "could not check" within its time limit.
// Run: xvfb-run -a npx electron test/updater-stall.js --no-sandbox   (or plain: node test/updater-stall.js). Writes /tmp/ypd-updater-stall.log.
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const REPO = 'mabdulhadi0208-afk/yourperdock', ZIP = 'YourperDock-mac-arm64.zip';
const UPDATER = path.join(__dirname, '..', 'lib', 'updater.js');

/* ------------------------------------------------------------ child: "YourperDock 1.0.0" running the real updater */
if (process.env.YPD_STALL_CHILD) {
  const Module = require('module'), orig = Module._load;
  Module._load = function (r, ...a) { return r === 'electron' ? { BrowserWindow: function () {}, screen: {}, powerMonitor: { on() {} } } : orig.call(this, r, ...a); };
  const U = require(UPDATER), dir = process.env.YPD_STALL_CHILD, say = o => process.stdout.write(JSON.stringify(o) + '\n');
  let last = '';
  const ctx = { app: { getPath: k => (k === 'logs' ? path.join(dir, 'logs') : dir), getVersion: () => '1.0.0', isPackaged: false, exit: c => { say({ exit: c }); process.exit(c); } },
    broadcast: (_c, s) => { const k = [s.status, s.reconnecting, s.attempt, s.errorKind].join('|'); if (k !== last) { last = k; say({ st: s.status, reconnecting: !!s.reconnecting, attempt: s.attempt, tries: s.tries, bytes: s.bytes, size: s.size, errorKind: s.errorKind, error: s.error, browserUrl: s.browserUrl }); } },
    mod: () => ({ auto: false, popup: false, pollSeconds: 1800 }), setTray() {}, fireGlow() {}, notify() {}, uiSound() {}, applyPatch() {}, markCleanExit() {}, stopHook() {} };
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  U.start(ctx);
  const st = () => U.actions.state().status;
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms && !fn()) await new Promise(r => setTimeout(r, 50)); return fn(); };
  (async () => {
    const t0 = Date.now();
    if (process.env.YPD_STALL_MODE === 'checkonly') {
      await U._check(ctx, true); say({ checked: st(), errorKind: U.actions.state().errorKind, ms: Date.now() - t0 }); setTimeout(() => process.exit(0), 200); return;
    }
    await U._check(ctx, true);
    say({ afterCheck: st(), size: U.actions.state().size });
    U.actions.download();
    await until(() => ['ready', 'error'].includes(st()), 50000);
    const s = U.actions.state();
    say({ afterDownload: st(), ms: Date.now() - t0, errorKind: s.errorKind, error: s.error, browserUrl: s.browserUrl, browser: st() === 'error' ? U.actions.browser() : null });
    if (process.env.YPD_STALL_RETRY && st() === 'error') {
      await new Promise(r => http.get(process.env.YPD_UPDATE_BASE + '/flip', res => { res.resume(); res.on('end', r); }).on('error', r));
      U.actions.retry();
      await until(() => ['ready', 'error'].includes(st()), 30000);
      say({ afterRetry: st(), error: U.actions.state().error });
    }
    setTimeout(() => process.exit(0), 300);
  })();
  return;
}

/* ------------------------------------------------------------ parent */
const LOGF = '/tmp/ypd-updater-stall.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const out = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { if (!c) fails++; out((c ? 'PASS ' : 'FAIL ') + m); };
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-stall-'));
const plist = v => `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>YourperDock</string><key>CFBundleIdentifier</key><string>app.yourperdock</string><key>CFBundleShortVersionString</key><string>${v}</string><key>CFBundleVersion</key><string>${v}</string></dict></plist>`;
const SHIM = path.join(T, 'shim'); fs.mkdirSync(SHIM);
fs.writeFileSync(path.join(SHIM, 'ditto'), '#!/bin/bash\nif [ "$1" = "-x" ]; then unzip -q -o "$3" -d "$4" -x "__MACOSX/*"; else cp -R "$1" "$2"; fi\n', { mode: 0o755 });
fs.writeFileSync(path.join(SHIM, 'xattr'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
// the v1.0.1 release: YourperDock.app with 3 MB of random filler so the download takes a while, zipped like CI does
const build = path.join(T, 'build'), app = path.join(build, 'YourperDock.app');
fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true }); fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist('1.0.1'));
fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'YourperDock'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
fs.writeFileSync(path.join(app, 'Contents', 'filler.bin'), crypto.randomBytes(3 * 1048576));
const zipFile = path.join(T, ZIP); execFileSync('zip', ['-qry', zipFile, 'YourperDock.app'], { cwd: build });
const zipBuf = fs.readFileSync(zipFile), digest = crypto.createHash('sha256').update(zipBuf).digest('hex'), N = zipBuf.length;

// how the CDN behaves, per scenario. `hits` records every download request that reached the CDN.
let mode = 'ok', hits = [], sig = 0, flipped = false;
const sockets = new Set();
function serveBody(q, s, a, b, how) {
  const head = a > 0 || q.headers.range ? { code: 206, h: { 'Content-Range': `bytes ${a}-${b}/${N}`, 'Content-Length': b - a + 1 } } : { code: 200, h: { 'Content-Length': N } };
  s.writeHead(head.code, { ...head.h, 'Accept-Ranges': 'bytes', 'Content-Type': 'application/octet-stream' });
  const body = zipBuf.subarray(a, b + 1);
  if (how === 'all') return s.end(body);
  if (how === 'stall') { s.write(body.subarray(0, Math.floor(N * .4) - a > 0 ? Math.floor(N * .4) - a : 1)); return; }        // stops sending, keeps the socket open
  if (how === 'drop') { const k = Math.max(1, Math.floor(body.length * .35)); s.write(body.subarray(0, k), () => setTimeout(() => s.socket?.destroy(), 30)); return; }
  if (how === 'trickle') { let i = 0; const t = setInterval(() => { if (s.destroyed || i >= body.length) return clearInterval(t); s.write(body.subarray(i, i + 256)); i += 256; }, 250); s.on('close', () => clearInterval(t)); return; }
}
const server = http.createServer((q, s) => {
  const u = q.url.split('?')[0], host = `http://127.0.0.1:${server.address().port}`;
  if (u === '/flip') { flipped = true; s.writeHead(200); return s.end('ok'); }
  if (u === `/${REPO}/releases/latest`) { s.writeHead(302, { Location: `${host}/${REPO}/releases/tag/v1.0.1` }); return s.end(); }
  if (u === `/api/repos/${REPO}/releases/tags/v1.0.1`) { s.writeHead(200, { 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ tag_name: 'v1.0.1', draft: false, assets: [{ name: ZIP, size: N, digest: 'sha256:' + digest }] })); }
  // GitHub: the release URL redirects to a signed CDN link that only works once it was just issued (a stale one is 403)
  if (u === `/${REPO}/releases/download/v1.0.1/${ZIP}`) { sig++; s.writeHead(302, { Location: `${host}/cdn/asset?sig=${sig}` }); return s.end(); }
  if (u === '/cdn/asset') {
    if (+new URL(q.url, host).searchParams.get('sig') !== sig) { s.writeHead(403); return s.end('expired'); }
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : N - 1;
    if (m && a === 0 && b === 0) return serveBody(q, s, 0, 0, 'all');                               // the size probe
    hits.push({ range: q.headers.range || null, from: a });
    const n = hits.length;
    if (mode === 'ok') return serveBody(q, s, a, b, 'all');
    if (mode === 'stall') return serveBody(q, s, a, b, n === 1 ? 'stall' : 'all');
    if (mode === 'drop') return serveBody(q, s, a, b, n <= 3 ? 'drop' : 'all');
    if (mode === 'trickle') return serveBody(q, s, a, b, n === 1 ? 'trickle' : 'all');
    if (mode === 'norange') { if (n === 1) return serveBody(q, s, a, b, 'stall'); s.writeHead(200, { 'Content-Length': N }); return s.end(zipBuf); }   // ignores the Range: a full 200
    if (mode === 'dead') { if (flipped) return serveBody(q, s, a, b, 'all'); if (n === 1) return serveBody(q, s, a, b, 'drop'); return s.socket.destroy(); }
  }
  s.writeHead(404); s.end();
});
server.on('connection', c => { sockets.add(c); c.on('close', () => sockets.delete(c)); });
// a server that accepts and never answers: for the check time limit
const hang = http.createServer(() => {}); hang.on('connection', c => sockets.add(c));

function runChild(name, env) {
  const dir = path.join(T, name); fs.mkdirSync(dir, { recursive: true });
  const base = env.BASE || `http://127.0.0.1:${server.address().port}`;
  const e = { ...process.env, ELECTRON_RUN_AS_NODE: '1', YPD_TEST: '1', YPD_STALL_CHILD: dir, PATH: SHIM + ':' + process.env.PATH,
    YPD_UPDATE_BASE: base, YPD_UPDATE_API: base + '/api', YPD_DL_STALL_MS: '1500', YPD_DL_SLOW_MS: '2500', YPD_DL_SLOW_BPS: '4096', YPD_DL_BACKOFF_MS: '150', YPD_DL_TRIES: '6', ...env };
  for (const k of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY']) delete e[k];
  e.no_proxy = e.NO_PROXY = '127.0.0.1,localhost';
  return new Promise(res => {
    const c = spawn(process.execPath, [__filename], { env: e, stdio: ['ignore', 'pipe', 'pipe'] }); const msgs = []; let buf = '', err = '';
    c.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { msgs.push(JSON.parse(l)); } catch {} } });
    c.stderr.on('data', d => (err += d));
    const kill = setTimeout(() => c.kill('SIGKILL'), 90000);
    c.on('exit', code => { clearTimeout(kill); res({ code, msgs, err, dir }); });
  });
}
const get = (msgs, k) => msgs.find(m => k in m);
const readLog = dir => { try { return fs.readFileSync(path.join(dir, 'logs', 'yourperdock.log'), 'utf8'); } catch { return ''; } };
const stagedOK = dir => { try { const f = path.join(dir, 'update', 'YourperDock.app', 'Contents', 'filler.bin'); return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === crypto.createHash('sha256').update(fs.readFileSync(path.join(app, 'Contents', 'filler.bin'))).digest('hex'); } catch { return false; } };
const dump = r => out('  child log:\n' + readLog(r.dir).split('\n').map(l => '    ' + l).join('\n') + '\n  messages: ' + JSON.stringify(r.msgs).slice(0, 1500) + (r.err.trim() ? '\n  stderr: ' + r.err.slice(0, 600) : ''));

async function scenario(name, m, extra = {}) { mode = m; hits = []; flipped = false; const r = await runChild(name, extra); return r; }

server.listen(0, '127.0.0.1', () => hang.listen(0, '127.0.0.1', async () => {
  try {
    out(`fake release: ${N} bytes, sha256 ${digest.slice(0, 12)}`);
    // 1. the CDN stops sending at 40% and keeps the socket open (what froze the owner's curl at 56.2%)
    let r = await scenario('stall', 'stall'); let d = get(r.msgs, 'afterDownload');
    ok(get(r.msgs, 'afterCheck')?.size === N, `size comes from the GitHub API (${get(r.msgs, 'afterCheck')?.size} = ${N})`);
    ok(d?.afterDownload === 'ready' && stagedOK(r.dir), `stalled at 40%: watchdog ended the attempt and the update finished, bytes intact (${d?.afterDownload}, ${d?.ms} ms)`);
    ok(/stopped at \d+ of \d+ bytes: stalled/.test(readLog(r.dir)), 'the watchdog called it a stall (no bytes for 1.5 s in the test, 15 s for real)');
    ok(hits.length === 2 && hits[1].from > 0 && hits[1].from === Math.floor(N * .4) && /^bytes=\d+-$/.test(hits[1].range), `resumed with Range: ${hits[1]?.range} (40% is ${Math.floor(N * .4)})`);
    ok(r.msgs.some(x => x.st === 'downloading' && x.reconnecting && x.attempt === 2), 'the card was told Reconnecting, attempt 2');
    ok(/sha256 verified/.test(readLog(r.dir)), 'sha256 verified after the resumed download');
    if (d?.afterDownload !== 'ready') dump(r);

    // 2. the connection drops three times, each after a third of what is left; through GitHub's redirect each time
    r = await scenario('drop', 'drop'); d = get(r.msgs, 'afterDownload');
    ok(d?.afterDownload === 'ready' && stagedOK(r.dir), `connection dropped 3 times: finished with the right bytes (${d?.afterDownload}, ${hits.length} requests)`);
    ok(hits.length === 4 && hits.slice(1).every((h, i) => h.from > hits[i].from && h.range === `bytes=${h.from}-`), `each retry resumed further on: ${hits.map(h => h.from).join(' -> ')}`);
    ok(/connection (dropped|closed)/.test(readLog(r.dir)), 'the drop was seen as a dropped connection');
    ok(!/403/.test(readLog(r.dir)), 'every retry followed the release redirect again to a fresh CDN link (a stale signed link would be 403)');
    if (d?.afterDownload !== 'ready') dump(r);

    // 3. the CDN trickles at 1 KB/s: too slow ends the attempt, the next one resumes
    r = await scenario('trickle', 'trickle'); d = get(r.msgs, 'afterDownload');
    ok(d?.afterDownload === 'ready' && stagedOK(r.dir) && /too slow/.test(readLog(r.dir)), `a 1 KB/s trickle is cut as too slow and resumed (${d?.afterDownload}, ${hits.map(h => h.from).join(' -> ')})`);
    if (d?.afterDownload !== 'ready') dump(r);

    // 4. a server that ignores the Range answers 200 with the whole file: the updater starts the file over, not appends
    r = await scenario('norange', 'norange'); d = get(r.msgs, 'afterDownload');
    ok(d?.afterDownload === 'ready' && stagedOK(r.dir) && /ignored the range/.test(readLog(r.dir)), `200 to a Range request: file started over, right bytes (${d?.afterDownload})`);
    if (d?.afterDownload !== 'ready') dump(r);

    // 5. the server dies for good after 35%: the updater gives up after its tries and shows the error, never a spinner
    r = await scenario('dead', 'dead', { YPD_STALL_RETRY: '1' }); d = get(r.msgs, 'afterDownload');
    ok(d?.afterDownload === 'error' && d.errorKind === 'download' && d.ms < 20000, `dead server: error state after ${hits.length} requests in ${d?.ms} ms ("${(d?.error || '').slice(0, 70)}...")`);
    ok(/YourperDock-mac-arm64\.dmg$/.test(d?.browserUrl || '') && d?.browser === d?.browserUrl, `Download in browser opens ${d?.browserUrl}`);
    ok(r.msgs.filter(x => x.st === 'downloading' && x.reconnecting).length >= 3, `the card showed Reconnecting on each attempt (${r.msgs.filter(x => x.st === 'downloading' && x.reconnecting).map(x => x.attempt).join(', ')})`);
    ok(/kept what it has/.test(d?.error || '') && /at \d+%/.test(d?.error || ''), 'the error says where it stopped and that Try again resumes');
    const ar = get(r.msgs, 'afterRetry');
    ok(ar?.afterRetry === 'ready' && stagedOK(r.dir) && hits[hits.length - 1].from > 0, `Try again after the server came back resumed from ${hits[hits.length - 1]?.from} and finished (${ar?.afterRetry})`);
    if (ar?.afterRetry !== 'ready') dump(r);

    // 6. a check against a GitHub that accepts and never answers ends as "could not check" within its time limit
    const hb = `http://127.0.0.1:${hang.address().port}`;
    r = await runChild('hang', { BASE: hb, YPD_STALL_MODE: 'checkonly', YPD_CHECK_SECS: '1' }); d = get(r.msgs, 'checked');
    ok(d?.checked === 'error' && d.errorKind === 'check' && d.ms < 9000, `check against a silent server: ${d?.checked} (${d?.errorKind}) after ${d?.ms} ms`);
    // and the overall cap holds even if every single request were slow
    r = await runChild('cap', { BASE: hb, YPD_STALL_MODE: 'checkonly', YPD_CHECK_SECS: '5', YPD_CHECK_CAP_MS: '1500' }); d = get(r.msgs, 'checked');
    ok(d?.checked === 'error' && d.errorKind === 'check' && d.ms < 3000, `the check's overall limit: gave up after ${d?.ms} ms`);
  } catch (e) { ok(false, 'test crashed: ' + e.stack); }
  out(fails ? `${fails} FAILED` : 'ALL PASS');
  for (const c of sockets) c.destroy(); server.close(); hang.close(); try { fs.rmSync(T, { recursive: true, force: true }); } catch {}
  try { require('electron').app?.exit?.(fails ? 1 : 0); } catch {}
  process.exit(fails ? 1 : 0);
}));
