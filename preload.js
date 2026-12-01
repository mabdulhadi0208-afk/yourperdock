// The one bridge between YourperDock's pages and the main process (window.ypd).
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const CH = ['settings:update', 'settings:section', 'apps:update', 'widgets:data', 'dock:fullscreen', 'dock:keyfocus', 'trash:changed', 'updater:state', 'spaces:update', 'spaces:result', 'dock:filedrag', 'stack:changed', 'lid:angle', 'lid:close', 'lid:support', 'dock:edge', 'lid:fx'];
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a), snd = (c, ...a) => ipcRenderer.send(c, ...a);
contextBridge.exposeInMainWorld('ypd', {
  on: (ch, cb) => { if (CH.includes(ch)) ipcRenderer.on(ch, (_e, p) => cb(p)); },
  getSettings: () => inv('settings:get'), setSettings: (p) => inv('settings:set', p), resetSettings: () => inv('settings:reset'),
  exportSettings: () => inv('settings:export'), importSettings: (text) => inv('settings:import', text), info: () => inv('app:info'),
  appsRunning: () => inv('apps:running'), appsInstalled: () => inv('apps:installed'), appIcon: (p) => inv('apps:icon', p), fileIcon: (p) => inv('file:icon', p),
  appOpen: (p) => snd('apps:open', p), appToggle: (a) => snd('apps:toggle', a), appCycle: (pid, dir) => snd('apps:cycle', pid, dir), appNewWindow: (a) => snd('apps:newwin', a),
  appQuit: (a) => snd('apps:quit', a), appForceQuit: (pid) => snd('apps:forcequit', pid), reveal: (p) => snd('apps:reveal', p), openWith: (p, files) => snd('apps:openwith', p, files),
  openFile: (p) => snd('file:open', p), trashFiles: (f) => inv('file:trash', f), stack: (p) => inv('stack:list', p),
  trashCount: () => inv('trash:count'), trashOpen: () => snd('trash:open'), trashEmpty: () => inv('trash:empty'),
  pin: (p, i) => inv('dock:pin', p, i), unpin: (p) => inv('dock:unpin', p),
  hover: (over) => snd('dock:hover', over), rect: (r) => snd('dock:rect', r), shown: (v) => snd('dock:shown', v), focusDock: (on) => snd('dock:focus', on), haptic: (kind) => snd('dock:haptic', kind),
  volume: (v) => snd('widget:volume', v), media: (c) => snd('widget:media', c), calendar: () => snd('widget:calendar'), widgetsNow: () => inv('widgets:now'),
  openSettings: (s) => snd('open:settings', s), quit: () => snd('app:quit'), openExternal: (u) => snd('open:external', u),
  introData: () => inv('intro:data'), introDone: () => snd('intro:done'), playIntro: () => snd('intro:play'),
  whatsNew: () => inv('whatsnew:data'), whatsNewDone: () => snd('whatsnew:done'), playWhatsNew: () => snd('whatsnew:play'),
  updater: (name, arg) => inv('updater:action', name, arg), updHeight: (h) => snd('update:height', h),
  confirmMacDock: () => inv('macdock:confirm'), pickFolder: () => inv('dialog:folder'), lagStats: () => inv('lag:stats'),
  spacesNow: () => inv('spaces:now'), spaceGo: (id) => snd('spaces:go', id),
  stackDrop: (dest, files, copy) => inv('stack:drop', dest, files, !!copy), stackUndo: () => inv('stack:undo'),
  loginItems: () => inv('login:items'), setLoginItem: (p, on) => inv('login:set', p, !!on),
  pathFor: (f) => { try { return webUtils.getPathForFile(f); } catch { return null; } },
  liveUI: () => inv('liveui:state'), liveUIBuiltIn: (on) => inv('liveui:builtin', !!on),
  lidIdle: () => snd('lid:idle'), lidPreview: () => inv('lid:preview'), lidState: () => inv('lid:state'), lidGrant: () => inv('lid:grant'),
  lidGrantInput: () => inv('lid:grantinput'), resetToMacDock: () => inv('dock:resetmac'),
  platform: process.platform,
});
