# YourperDock

The perfect dock for your Mac, in the family look of Lumen: warm paper or deep ink, one emerald accent, Instrument Serif
and Geist, hairlines, and Lumen's jelly springs on everything that moves.

**Download:** [YourperDock-mac-arm64.dmg](https://github.com/mabdulhadi0208-afk/yourperdock/releases/latest/download/YourperDock-mac-arm64.dmg)
(Apple silicon). Open the DMG, drag YourperDock to Applications, and open it from there. It updates itself after that.
Since 1.5.2 it is signed with an Apple Developer ID and notarized by Apple, so macOS opens it without a warning and keeps
Screen Recording, Input Monitoring and Accessibility granted across updates.

## What it does

- **Magnification on springs.** Icons swell under the pointer and their neighbours slide apart, following the cursor
  continuously. Transform only, no layout per frame, and it runs at your display's own refresh rate (120 Hz on ProMotion,
  up to 240 Hz on external displays). The physics integrate real elapsed time, so it looks the same at every rate.
- **Running apps.** A dot under running apps, an emerald bar under the app in front, badge counts from the system, and
  an icon that hops while its app opens (it swells and fades into the launch). Click a running app to show or hide it,
  middle-click for a new window, scroll on it to cycle its windows. Up to three recent apps after the running ones.
- **Drag to arrange.** Live gaps open as you drag; drag off the dock to remove (a poof, and Undo); drop an app from Finder
  to keep it, a file on an app to open it there, or on the Trash to throw it away.
- **Your apps, your choice (1.5.1).** Settings, Apps and stacks, Apps in the dock lists the apps the dock keeps: drag a
  row to move it (the others make room on springs), Remove with Undo, or Option and the arrow keys. Add apps opens a sheet
  of everything in Applications, System Applications and ~/Applications with a search. Reset to my Mac's Dock copies the
  macOS Dock's apps (`defaults read com.apple.dock persistent-apps`, read only; Finder first). The list lives in
  YourperDock's own settings; the macOS Dock is never edited. Running apps not on the list still show while they run.
- **Stacks.** Downloads and any folder, fanned out on a curve or as a grid, springing out of the icon while the rest of the
  dock dims and recedes. Scroll on a stack to browse it. Drag a stack to reorder it or off the dock to remove it. Drop files
  on a stack to move them into its folder (hold Option to copy), with Undo; whatever a drag is over swells and says what
  will happen. The Trash, with Empty Trash.
- **Desktops.** An optional strip of your Spaces with the current one marked (Settings, Widgets). Click one to go there:
  YourperDock presses your Mission Control shortcut for it (Switch to Desktop N when it is on, else Move left or right a
  space), which needs Accessibility. If macOS does not say which Spaces you have, the strip hides.
- **The glass fold (1.4).** Close your MacBook and your desktop seems to stay where it was while the glass tilts away
  over it: the native helper takes one ScreenCaptureKit picture of the built-in screen as the lid starts to fall (kept in
  memory only, dropped when the lid opens), shows it on a click-through overlay turned about the hinge by the inverse of
  the lid's tilt, with perspective, frosting and dark glass from the top. It learns the angle you sit at and starts only
  when the lid drops more than 4 degrees below it and keeps falling. Needs macOS 14 and Screen Recording (Settings, Lid,
  Grant Screen Recording); without them the ink fold below plays. Macs without a lid sensor play it as an unfold when
  the lid opens. The sensor is now matched on any Apple product on the Sensor usage page. Since 1.5.1 the helper also
  finds it through the I/O Registry when the HID manager will not open, opens it with `IOHIDDeviceOpen`, and when macOS
  blocks the read it asks for Input Monitoring (Settings, Lid, Allow Input Monitoring) instead of saying Not available.
- **The floating shelf (1.4).** The dock lifts off the edge onto glass paper with an inner hairline, a soft shadow
  beneath and a baseline; Settings, Look and motion, Shelf: Floating or Classic.
- **The lid fold (1.2).** Close your MacBook and the screen folds shut along a hinge line: two ink panels sweep in from
  the top and the bottom with an emerald hairline on their edges, the desktop dims and recedes, and "Good night" settles on
  the ink just before the lid shuts. It follows the real hinge angle (the native helper reads the lid sensor on Apple
  silicon MacBooks that have one), finishes cleanly when the Mac actually sleeps, and parts again when you open the lid.
  The overlay window only exists while the lid is closing. Settings, Look and motion, Lid turns it off, and Preview plays
  it on any Mac. Macs without the sensor show Not available on this Mac.
- **Haptics and the shelf (1.3).** On a Force Touch trackpad the dock taps back: a light alignment tap as magnification
  settles on each icon, a level change when you open an app, and a generic tap when a drag crosses into or out of the
  dock or a stack, when a drop lands and when a reorder snaps (macOS plays them only while your finger is on the
  trackpad; Settings, Look and motion, Haptic feedback). The shelf has one hairline, one soft shadow and a baseline;
  icons lift as they swell and the name glides between them.
- **Placement.** Bottom, left or right; the main display, one display or all of them; size and magnification sliders;
  auto-hide (on by default since 1.3) that slides away 0.2 s after you leave (Hide delay: none, 0.2, 0.5 or 1 s) and
  is back the instant you touch the screen edge. Optionally hides the macOS Dock while it runs, and always puts it
  back exactly as it was: on quit, on a crash or kill (the native helper holds the way back), and on the next start.
- **Widgets.** Clock (click for a calendar), battery (click for details), volume (scroll to change) and now playing (play,
  pause, skip). They rest whenever the dock is hidden.
- **Menus.** Right-click, or press and hold, for Open or Show, Show in Finder, Keep in Dock, Options (with Open at Login
  for that app) and Quit, drawn in the Maison style with the flow hover. Right-click the shelf for the dock's own menu.
- **Keyboard.** Option Command F focuses the dock: arrows move, Return opens, Escape leaves. Option Command D shows or
  hides it. Shortcuts can be changed in Settings.
- **Settings.** Calm sections with a sliding selection, the flow hover on every control, a live preview, Paper, Ink and
  Automatic themes, motion and sound settings, shortcuts, and export and import of every setting.
- **First launch and updates.** A short intro film where the dock assembles itself, then a four-step tutorial. After each
  update a What's new film plays once. The updater resumes and retries stalled downloads (from Surge 3.1.3).

## Speed

Everything that moves is transform and opacity. One `requestAnimationFrame` loop drives the dock and stops the moment
every spring settles: at rest nothing runs, and a hidden dock rests completely. Running apps arrive as events from the
native helper instead of being polled. Every helper process starts on a worker thread (`lib/procs.js`), and the lag
watch in `main.js` times every IPC handler and the main event loop.

## Run, test, build

```bash
npm install
npm start
npm test                                                 # everything below, one summary line each
node test/unit.js                                        # settings, springs at 60/120/240 Hz, Apple's Dock commands, parsing (badges too)
node test/macdock.js                                     # Apple's Dock restore with a fake helper, including kill -9 of the app
node test/updater-stall.js                               # a fake GitHub that stalls, drops, trickles and dies
xvfb-run -a npx electron test/smoke.js --no-sandbox      # the real app, plus the release gate's self test
xvfb-run -a npx electron test/dockfeel.js --no-sandbox   # magnification work per frame, layout, menus, drag, stacks, keyboard
xvfb-run -a npx electron test/gestures.js --no-sandbox   # 1.1: desktops strip, stack reorder and drops, Open at Login
xvfb-run -a npx electron test/helper11.js --no-sandbox   # 1.1: Spaces, file drags and stack drops through the main process
xvfb-run -a npx electron test/lag.js --no-sandbox        # start-up blocks, IPC times, idle CPU, frame work in the real window
xvfb-run -a npx electron test/flow.js --no-sandbox       # the flow hover clipped and readable, light and dark
xvfb-run -a npx electron test/whatsnew.js --no-sandbox   # What's new plays once, the intro's tutorial
node test/liveui.js                                      # 1.5: live UI manifests (hash, minShell, older n), zip, a fake ui-live release
xvfb-run -a npx electron test/liveui-e2e.js --no-sandbox # 1.5: download, verify, switch, Use the built-in interface, a broken bundle falls back
xvfb-run -a npx electron test/apps151.js --no-sandbox    # 1.5.1: Apps in the dock (remove, drag, keys, Add apps, Reset to my Mac's Dock), Allow Input Monitoring
SHOTS=/some/dir npm run shots                            # screenshots at 2x (test/shots2x.js), light and dark
SHOTS=/some/dir npm run shots:1x                         # the same at 1x (test/shots.js)
node scripts/icon.js                                     # the icon (needs Playwright's Chromium and Pillow)
bash native/build.sh                                     # the native helper and window add-on (macOS)
npx electron-builder --mac dir --arm64
```

YourperDock starts on Linux too (for tests): the Mac-only parts stay quiet.

## Releasing

Bump `version` in `package.json` (and `package-lock.json`), rewrite `WHATS_NEW` in `lib/whatsnew.js` and
`RELEASE_NOTES.md`, and push to `main`. `.github/workflows/build.yml` runs `npm test`, builds the native helper, packages
and signs the app (1.5.2: with the Developer ID in the `CSC_LINK` and `CSC_KEY_PASSWORD` secrets, hardened runtime and
notarization with `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`; ad-hoc when `CSC_LINK` is empty), runs the
release gate (self test, launch, a real self-update swap and relaunch, Apple's Dock restored after `kill -9` and after a
normal quit) and publishes `YourperDock-mac-arm64.dmg` and `YourperDock-mac-arm64.zip`. The in-app updater downloads
exactly those names.
