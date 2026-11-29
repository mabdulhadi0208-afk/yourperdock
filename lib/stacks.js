// Stacks: the newest items of a folder (Downloads by default, any folder you add), read without blocking, plus the Trash.
const fs = require('fs'), path = require('path'), os = require('os');
const { expand } = require('./settings.js');

const KIND = [[/\.(png|jpe?g|gif|heic|webp|tiff?|bmp|svg)$/i, 'image'], [/\.(mp4|mov|m4v|mkv|avi|webm)$/i, 'video'], [/\.(mp3|m4a|wav|aiff?|flac)$/i, 'audio'],
  [/\.(zip|dmg|pkg|tar|gz|tgz|rar|7z|xip)$/i, 'archive'], [/\.(pdf|docx?|pages|txt|rtf|md|key|numbers|xlsx?|pptx?|csv)$/i, 'doc'], [/\.app$/i, 'app']];
const kindOf = (name, dir) => (dir && !/\.app$/i.test(name) ? 'folder' : (KIND.find(([re]) => re.test(name)) || [, 'file'])[1]);

// newest first, by when it arrived (birth time on a Mac, else modified); hidden files and .part downloads left out
function sortEntries(list) {
  return list.filter(e => e && e.name && !e.name.startsWith('.') && !/\.(crdownload|part|download)$/i.test(e.name)).sort((a, b) => (b.t - a.t) || a.name.localeCompare(b.name));
}
async function list(folder, limit = 40) {
  const dir = expand(folder);
  let names = []; try { names = await fs.promises.readdir(dir); } catch (e) { return { path: dir, name: path.basename(dir), items: [], error: e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : 'missing' }; }
  names = names.filter(n => !n.startsWith('.')).slice(0, 400);
  const items = await Promise.all(names.map(async n => { const p = path.join(dir, n); try { const st = await fs.promises.stat(p); return { name: n, path: p, t: +(st.birthtimeMs || st.mtimeMs) || 0, dir: st.isDirectory(), kind: kindOf(n, st.isDirectory()) }; } catch { return null; } }));
  return { path: dir, name: path.basename(dir), items: sortEntries(items.filter(Boolean)).slice(0, limit), total: names.length };
}
const trashDir = () => path.join(os.homedir(), '.Trash');
async function trashCount() { try { return (await fs.promises.readdir(trashDir())).filter(n => n !== '.DS_Store').length; } catch { return -1; } }   // -1: macOS did not let us look

// 1.1: files dropped on a stack go into its folder: moved (the default) or copied (Option held). A name already in the
// folder gets " 2", " 3"... like Finder. A file already in the folder, a folder dropped into itself and anything that is
// not there are skipped. Returns what happened, with the pairs Undo needs.
function freeName(dir, name, taken) {
  const ext = path.extname(name), stem = ext && ext !== name ? name.slice(0, -ext.length) : name, fx = ext && ext !== name ? ext : '';
  let n = 1, cand = name;
  while (taken.has(cand.toLowerCase()) || fs.existsSync(path.join(dir, cand))) cand = `${stem} ${++n}${fx}`;
  taken.add(cand.toLowerCase()); return cand;
}
async function moveOne(from, to) {
  try { await fs.promises.rename(from, to); }
  catch (e) { if (e.code !== 'EXDEV') throw e; await fs.promises.cp(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true }); await fs.promises.rm(from, { recursive: true, force: true }); }
}
async function dropInto(folder, files, copy) {
  const dir = expand(folder), out = { ok: false, copy: !!copy, done: [], skipped: 0, failed: 0 };
  try { if (!(await fs.promises.stat(dir)).isDirectory()) return { ...out, error: 'missing' }; } catch { return { ...out, error: 'missing' }; }
  const taken = new Set();
  for (const f of files) {
    const src = path.resolve(String(f));
    if (!copy && path.dirname(src) === dir) { out.skipped++; continue; }                     // already there
    if (dir === src || dir.startsWith(src + path.sep)) { out.skipped++; continue; }           // a folder into itself
    try { await fs.promises.lstat(src); } catch { out.skipped++; continue; }
    const to = path.join(dir, freeName(dir, path.basename(src), taken));
    try { if (copy) await fs.promises.cp(src, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true }); else await moveOne(src, to); out.done.push([src, to]); }
    catch (e) { out.failed++; out.error = e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : 'failed'; }
  }
  out.ok = out.done.length > 0; return out;
}
// Undo a drop: moved files go back where they came from (when that place is still free), copies go to the Trash
async function undoDrop(res, trash) {
  let n = 0;
  for (const [from, to] of (res && res.done) || []) {
    try { if (res.copy) { await trash(to); n++; } else if (!fs.existsSync(from)) { await moveOne(to, from); n++; } } catch {}
  }
  return n;
}
module.exports = { list, sortEntries, kindOf, trashDir, trashCount, dropInto, undoDrop, freeName };
