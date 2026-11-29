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
module.exports = { list, sortEntries, kindOf, trashDir, trashCount };
