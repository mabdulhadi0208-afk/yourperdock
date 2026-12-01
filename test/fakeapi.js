// A fake window.ypd for rendering YourperDock's pages without the main process (feel tests and screenshots).
// FAKE_SETTINGS (JSON) is merged over the sample settings; FAKE_UPDATER (JSON) is the update card's state.
const { contextBridge, ipcRenderer } = require('electron');
// calm sample icons: flat ink, paper and emerald squircles with a serif letter (no real brand logos)
const names = ['Finder', 'Safari', 'Messages', 'Mail', 'Music', 'Notes', 'Calendar', 'Settings', 'Terminal', 'Photos', 'Maps', 'Books'];
const tones = [['#1f6b52', '#f6f3ed'], ['#15130f', '#f6f3ed'], ['#e4ded2', '#15130f'], ['#5fae8f', '#0d0c0a'], ['#a8323f', '#fcfbf8'], ['#f2eee5', '#1f6b52'],
  ['#2b2925', '#e4ded2'], ['#c9bfae', '#15130f'], ['#0d0c0a', '#5fae8f'], ['#1f6b52', '#e4ded2'], ['#857e71', '#fcfbf8'], ['#eeeae1', '#a8323f']];
const paths = names.map(n => '/Applications/' + n + '.app');
const svgIcon = (i) => { const [bg, fg] = tones[i % tones.length]; return 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect x="10" y="10" width="236" height="236" rx="56" fill="${bg}"/><rect x="10.5" y="10.5" width="235" height="235" rx="55.5" fill="none" stroke="rgba(0,0,0,.12)"/><text x="128" y="168" font-family="Georgia,serif" font-size="128" text-anchor="middle" fill="${fg}">${names[i][0]}</text></svg>`); };
const fileSvg = (k) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path d="M28 8h52l24 24v88H28z" fill="#fcfbf8" stroke="#857e71" stroke-width="3"/><path d="M80 8v24h24" fill="none" stroke="#857e71" stroke-width="3"/><rect x="40" y="70" width="52" height="22" rx="5" fill="${['#1f6b52', '#15130f', '#a8323f', '#5fae8f'][k % 4]}"/></svg>`);
const listeners = {}; let acts = [];
let S = { edge: 'bottom', display: 'primary', size: 56, shelfStyle: 'floating', magnify: true, magnification: 1.7, autohide: false, hideDelay: 200, haptics: true, hideMacDock: false, theme: 'auto', sounds: false, motion: 'jelly', recents: true,
  pinned: paths.slice(0, 8), stacks: [{ path: '/Users/you/Downloads', view: 'fan' }, { path: '/Users/you/Documents', view: 'grid' }], trash: true,
  widgets: { clock: true, battery: true, volume: true, media: false }, shortcuts: { toggle: 'Alt+Command+D', focus: 'Alt+Command+F', settings: 'Alt+Command+,' }, updater: { auto: true, popup: true }, introSeen: true };
try { Object.assign(S, JSON.parse(process.env.FAKE_SETTINGS || '{}')); } catch {}
const files = ['Quarterly notes.pdf', 'Paper studies.png', 'Sketch 04.png', 'Invoice 1182.pdf', 'Lecture.m4a', 'Release.dmg', 'Mood board.jpg', 'Draft v3.docx', 'Archive.zip', 'Interview.mov', 'Readme.txt', 'Plan.key', 'Map.pdf', 'Photo 2211.heic'];
const UPD = JSON.parse(process.env.FAKE_UPDATER || '{"status":"available","current":"1.0.0","latest":"v1.1.0","size":104857600,"whatsNew":["Desktops on the dock","Drop files on a stack to move or copy them in","Open at Login for any app"]}');
// 1.1: four desktops (the second is a fullscreen app), the first one current; FAKE_SPACES=none: Spaces cannot be read
let SPACES = process.env.FAKE_SPACES === 'none' ? { ok: false, list: [] } : { ok: true, switch: process.env.FAKE_SPACES_SWITCH || 'number', list: [{ id: 3, n: 1, full: false, current: true }, { id: 8, n: 0, full: true, current: false }, { id: 4, n: 2, full: false, current: false }, { id: 5, n: 3, full: false, current: false }] };
let LOGIN = [paths[3]];
const emit = (ch, p) => (listeners[ch] || []).forEach(f => f(p));
const api = {
  on: (ch, cb) => { (listeners[ch] = listeners[ch] || []).push(cb); },
  getSettings: async () => S, setSettings: async p => { S = { ...S, ...p }; acts.push(['set', p]); setTimeout(() => emit('settings:update', S), 0); return S; },
  resetSettings: async () => S, exportSettings: async () => ({ ok: true, data: '{}' }), importSettings: async () => ({ ok: false }),
  info: async () => ({ version: '1.1.0', platform: 'darwin', fps: 120, lid: process.env.FAKE_LID ? process.env.FAKE_LID === 'true' : true, helper: true, displays: [{ id: 1, label: 'Built-in Retina Display', primary: true, size: '1512 x 982', hz: 120 }, { id: 2, label: 'Studio Display', primary: false, size: '2560 x 1440', hz: 60 }] }),
  appsRunning: async () => [], appsInstalled: async () => names.map((n, i) => ({ path: paths[i], name: n })),
  appIcon: async p => { const i = paths.indexOf(p); return i < 0 ? null : svgIcon(i); },
  fileIcon: async p => fileSvg(files.findIndex(f => p.endsWith(f)) + 0),
  stack: async p => (process.env.FAKE_STACK_MS && await new Promise(r => setTimeout(r, +process.env.FAKE_STACK_MS)), { path: p, name: p.split('/').pop(), total: files.length, items: files.map((f, i) => ({ name: f, path: p + '/' + f, t: 1e12 - i, kind: 'file' })) }),
  trashCount: async () => 3, trashEmpty: async () => { acts.push(['trashEmpty']); return true; }, trashFiles: async (f) => f.length,
  pin: async (p, i) => { const pins = S.pinned.filter(x => x !== p); pins.splice(i == null ? pins.length : i, 0, p); S.pinned = pins; acts.push(['pin', p, i]); return pins; },
  unpin: async p => { S.pinned = S.pinned.filter(x => x !== p); acts.push(['unpin', p]); return S.pinned; },
  updater: async (name) => { if (name === 'state') return UPD; acts.push(['updater', name]); return UPD; },
  whatsNew: async () => ({ version: process.env.FAKE_WN_V || '1.1.0', forVersion: process.env.FAKE_WN_V || '1.1.0', items: JSON.parse(process.env.FAKE_WN || 'null') || [{ icon: 'dock', text: 'Desktops on the dock: your Spaces with the one you are on marked, click one to go there' }, { icon: 'stack', text: 'Drop files on a stack to move them into its folder, or hold Option to copy them, with Undo' }, { icon: 'move', text: 'Drag a stack along the dock to reorder it, or drag it off to remove it' }, { icon: 'power', text: 'Open at Login for any app, from its right-click menu, under Options' }] }),
  // 1.4: the lid's state as Settings sees it (FAKE_LIDFX JSON, FAKE_LID true|false)
  lidState: async () => JSON.parse(process.env.FAKE_LIDFX || '{"native":true,"why":"","sensor":true}'), lidGrant: async () => { acts.push(['lidGrant']); return true; }, lidGrantInput: async () => { acts.push(['lidGrantInput']); return true; },
  // 1.5.1: Reset to my Mac's Dock (FAKE_MACDOCK: a JSON list of the Mac's apps, or "none" when it cannot be read)
  resetToMacDock: async () => { const before = [...S.pinned], mac = process.env.FAKE_MACDOCK === 'none' ? null : JSON.parse(process.env.FAKE_MACDOCK || 'null') || [paths[1], paths[2], paths[3], paths[9]];
    S.pinned = mac ? ['/System/Library/CoreServices/Finder.app', ...mac] : paths.slice(0, 8); acts.push(['resetToMacDock']); setTimeout(() => emit('settings:update', S), 0); return { ok: !!mac, pinned: S.pinned, before }; }, lidPreview: async () => { acts.push(['lidPreview']); return true; },
  introData: async () => ({ version: '1.1.0', fps: 120 }), lagStats: async () => ({}), confirmMacDock: async () => true, widgetsNow: async () => {},
  pathFor: (f) => (f && f.name ? '/Users/you/Desktop/' + f.name : null), platform: 'darwin',
  // 1.1
  spacesNow: async () => SPACES, spaceGo: (id) => { acts.push(['spaceGo', id]); SPACES = { ...SPACES, list: SPACES.list.map(x => ({ ...x, current: x.id === id })) }; setTimeout(() => emit('spaces:update', SPACES), 30); },
  stackDrop: async (dest, files, copy) => { acts.push(['stackDrop', dest, files, !!copy]); setTimeout(() => emit('stack:changed', dest), 20); return { ok: true, n: files.length, copy: !!copy, skipped: 0, failed: 0, stack: dest }; },
  stackUndo: async () => { acts.push(['stackUndo']); return 1; },
  loginItems: async () => ({ ok: true, list: [...LOGIN] }), setLoginItem: async (p, on) => { acts.push(['setLoginItem', p, !!on]); LOGIN = LOGIN.filter(x => x !== p); if (on) LOGIN.push(p); return { ok: true, on: !!on, list: [...LOGIN] }; },
};
for (const k of ['appOpen', 'appToggle', 'appCycle', 'appNewWindow', 'appQuit', 'appForceQuit', 'reveal', 'openWith', 'openFile', 'trashOpen', 'hover', 'rect', 'shown', 'focusDock', 'volume', 'media', 'calendar', 'openSettings', 'quit', 'openExternal', 'introDone', 'playIntro', 'whatsNewDone', 'playWhatsNew', 'updHeight', 'haptic'])
  api[k] = (...a) => { acts.push([k, ...a]); };
contextBridge.exposeInMainWorld('ypd', api);
contextBridge.exposeInMainWorld('__fake', { acts: () => JSON.parse(JSON.stringify(acts)), reset: () => { acts = []; }, emit, paths, names });
ipcRenderer.on('fake:emit', (_e, ch, p) => emit(ch, p));
// sample running apps and widget data, as the main process would send them
setTimeout(() => {
  emit('apps:update', { running: [0, 1, 2, 4, 8].map(i => ({ path: paths[i], name: names[i], pid: 100 + i, front: i === 1, badge: i === 2 ? '3' : null })), recent: [paths[10]] });
  emit('widgets:data', { battery: { level: 82, state: 'charging', remaining: '0:41', source: 'Power adapter' }, volume: 64, media: { app: 'Music', name: 'Clair de lune', artist: 'Debussy', playing: true } });
}, 300);
