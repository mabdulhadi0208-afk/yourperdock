# YourperDock: standing rules

YourperDock is an Electron dock for macOS: the perfect dock, in Lumen's Maison look and jelly springs. It replaced Surge's
dock (Surge is retired) and depends on nothing in Surge. Repo `mabdulhadi0208-afk/yourperdock`, branch `main`. Spell the
name exactly YourperDock.

- Mac download: https://github.com/mabdulhadi0208-afk/yourperdock/releases/latest/download/YourperDock-mac-arm64.dmg

## Rules (never break these)

1. No emojis anywhere in the app, the README or the release notes. Plain words only (`test/unit.js` checks).
2. Talk to the owner in Gen Z slang with emojis (chat only, never in the app).
3. Every update rewrites `WHATS_NEW` in `lib/whatsnew.js` with ONLY that version's changes (set its `version` to the new
   version), and makes the intro (`ui/intro.js`) and the update card (`ui/update.html`, `ui/update.js`) better than the
   last version. `test/whatsnew.js` must pass.
4. Run long commands in the background.
5. Never commit signing keys, `.p12` files, tokens or other secrets.
6. Release = bump `version` in `package.json` (and `package-lock.json`), rewrite `RELEASE_NOTES.md` for users, push to `main`.
7. Motion: transform and opacity only, driven by `requestAnimationFrame` at the display's own rate (never a fixed 16 ms
   step, never a frame-rate cap, no `--disable-frame-rate-limit`). Springs integrate real elapsed time (`ui/magnify.js`).
   Every loop stops when it settles; nothing runs at rest or while the dock is hidden. Frame work stays at most 4 ms p95
   (`test/dockfeel.js`, `test/lag.js`).
8. Apple's Dock must always come back: on quit, crash, kill and next start (`lib/macdock.js`, the helper's guard,
   `test/macdock.js`, and the CI release gate).
9. `npm test` must pass before every release, and look at fresh screenshots (`npm run shots`, 2x, `test/shots2x.js`), light and dark.

## Code map

- `main.js`: the main process: settings, the dock windows (one per display), the helper, Apple's Dock, widgets data,
  IPC (timed by the lag watch), the Settings, intro, What's new and update card windows, the menu-bar icon, shortcuts,
  and the release gate's self test (`YPD_SELFTEST=1`).
- `preload.js`: the only bridge (`window.ypd`).
- `lib/`: `settings.js` (defaults, sanitize, export and import), `macdock.js`, `native.js` (helper and add-on),
  `apps.js` (running apps, icons, badges), `stacks.js`, `updater.js` (from Surge 3.1.3), `whatsnew.js`, `procs.js`.
- `ui/`: `dock.html/.css/.js` (the dock), `magnify.js` (springs and magnification, shared with the tests), `lid.*` and `lidmath.js` (1.2, the lid fold),
  `settings.*`, `intro.*`, `whatsnew.*`, `update.*`, `film.css`, `maison.css`, `flow.js`, `uisounds.js`, `spring.js`.
- `native/`: `ypd-dock.swift` (the helper: fullscreen, app events, keep windows clear, window actions, the Dock guard,
  and since 1.1 Spaces (`CGSCopyManagedDisplaySpaces`, looked up at run time) with switching through the Mission Control
  shortcuts, and file drags over the dock (a global mouse monitor; `dropzones` in, `filedrag` out), since 1.2 the lid angle (`lid` in and out), since 1.3 haptics (`haptic` in) and the edge watch (`edges` in, `edge` out), since 1.4 the glass fold (`lidfx` in and out, `lidprobe` out), protocol 6,
  `--selftest` runs built-in checks), `dockwin.mm` (window add-on: `makeDock`, `catchesPointer`), `build.sh`.
- 1.1: the dock window is click-through, and a drag from Finder sends it no mouse moves, so file drops only work because
  the helper says when a file drag is over a dock and `main.js` (`fileDragOver`) lets that window catch the pointer.
  Spaces: `syncSpaces`, `spaces:update`; stack drops: `lib/stacks.js` `dropInto`/`undoDrop`, `stack:drop`; per-app Open
  at Login: `loginItems`/`setLoginItem` (System Events login items).
- 1.2, the lid fold: the helper (protocol 4) reads the hinge angle through IOKit HID (Apple 0x05AC/0x8104, usage page 0x20,
  usage 0x8A, feature report 1, angle = bytes 1 and 2 little-endian; undocumented by Apple, so every read is checked and
  anything odd means unsupported) only while `{"cmd":"lid","on":true}`: 4 Hz at rest, 15 Hz under 110 degrees, display
  rate while it moves. Out: `lid` (angle or supported:false), `lidclose` (clamshell, screens or Mac asleep), `lidwake`.
  `ui/lidmath.js` (pure, shared) maps angle to progress (0 at 100 degrees, 1 at 15, smoothstep); `main.js` (`onLidAngle`,
  `ensureLid`, `dropLid`, `lidPreview`) opens the click-through overlay `ui/lid.html/.css/.js` on the built-in display only
  under 98 degrees and destroys it when the fold is open again (`lid:idle`, plus a guard). Setting `lidAnimation`
  (Settings, Look and motion, Lid, with Preview). `test/lid.js` covers it with the fake helper (`fake:lid`, `fake:lidclose`,
  `fake:lidwake`, `fake:nolid`) and writes shots of the fold.
- 1.3, quick hide and haptics: auto-hide is on by default and turned on once for updates (`Settings.migrate`, local flag
  `autohide13`); `hideDelay` (0, 200, 500, 1000 ms) counts from the moment the pointer leaves (`autoHideCheck` in
  `ui/dock.js`, on the swappable clock `CLK`); resting on the screen edge holds the dock up (no flicker); springs
  `leave`, `rise` and `glide` (the label) in `ui/magnify.js`. While a dock is hidden `main.js` (`sendEdges`) has the
  helper watch that display's edge (a global mouse-moved monitor, only while hidden) and its `edge` event reveals it.
  Haptics: the renderer's `haptic(kind)` (alignment rate limited to one per 60 ms) -> `dock:haptic` -> `haptic()` in
  main (setting `haptics`, protocol 5, 50 ms limit) -> `{"cmd":"haptic","kind":...}` -> `NSHapticFeedbackManager` on
  the helper's main thread. `test/hide13.js` (timing on a fake clock, the edge, no flicker, haptic kinds in the dock) and
  `test/haptics13.js` (main and the fake helper) cover it.
- 1.4, the glass fold (all native, in the helper): `LidTracker` (pure: rest angle = median of angles while open and still
  over 2 s; starts more than 4 degrees below rest while falling; cancels above rest minus 2; checked by `--selftest`
  `lidTracker`), `glassLook` (tilt to turn, frost, dark), `snapshot` (ScreenCaptureKit `SCScreenshotManager`, macOS 14,
  built-in display, memory only; ScreenCaptureKit is weak-linked in `native/build.sh`), `GlassFold` (borderless click-through
  window at the screen-saver level; a layer turned about the bottom edge with m34 perspective, three CIGaussianBlur copies
  cross-faded, a CAGradientLayer for dark glass; CADisplayLink on macOS 14 else a 120 Hz timer, only while it moves).
  `fxFeed` runs on every lid reading; `fxWake` drops it (or plays the unfold on Macs without a sensor); `fxPreview` plays
  Settings' Preview. Sensor detection (`lidOpen`): any Apple product on usage page 0x20, usage 0x8A first, else a steady
  plausible angle; report IDs 1, 0, 2; every candidate goes to `--selftest` (`lid.candidates`) and the log (`lidprobe`).
  `main.js`: `onLidFx`, `glassOn()` (then the Electron ink overlay stays out), `lidGrant` (Screen Recording pane),
  `lid:state`/`lid:grant`/`lid:fx`; without Screen Recording or macOS 14 the 1.2 ink fold is the fallback. Settings
  shows "Follows your lid" or "Plays when you open the lid" and a Grant button. `test/lid14.js` covers it (fake helper
  `fake:capture`, `fake:lidprobe`); `test/lid.js` runs with `YPD_FAKE_CAPTURE=none` (the ink fallback).
- 1.4, the floating shelf: setting `shelfStyle` (floating, default, or classic) puts `floating` or `classic` on the dock's
  body; the "1.4" block at the end of `ui/dock.css` (`#ground` is the one shadow under the shelf). New installs get size 56.
- `test/`: `run.js` runs everything; `fakeapi.js` and `fake-helper.js` stand in for the main process and the helper.
  `gestures.js` and `helper11.js` cover 1.1, `lid.js` covers 1.2. `npm run shots` takes the 2x screenshots (`shots2x.js`), `shots:1x` the 1x.
