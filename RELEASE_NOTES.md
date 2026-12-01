## YourperDock 1.5.3: lighter, and the bugs are gone

- Smoother magnification: each frame now restyles one layer per icon instead of everything inside each icon, about a third of the work it was, so the swell keeps up easily at 120 Hz
- When your pointer leaves the dock onto another display, the dock now settles, drops its label and hides as it should, instead of staying magnified with the name up
- The dock always fits your screen: with many apps the icons shrink until the whole dock is on screen, like Apple's Dock, and grow back to your size when there is room
- File drops onto the dock work again after you switch apps while it is hidden (the dock told the helper it was below the screen)
- The battery and volume widgets fill in at start-up every time, and the widgets no longer repaint every 5 seconds when nothing changed
- A scroll on a stack opens it once, instead of opening it over and over while the folder is read; the fan also springs smoothly when you scroll it or close it
- Pictures in stacks no longer travel to the dock as megabytes of text, so a Downloads stack full of photos opens quicker and uses far less memory
- Settings, Apps in the dock: pressing Remove on two apps quickly removes both (the first used to come back)
- The dock keeps taking clicks after keyboard focus ends while your pointer is on it, and Hide YourperDock stops watching the screen edge while it is hidden
- The update card turns over the last digit of the version when a fix release like this one arrives, and the intro and What's new show the lighter frames

## YourperDock 1.5.2: signed, sealed, and it remembers

- YourperDock is now signed with its Apple Developer ID and notarized by Apple, so macOS opens it without a warning and knows every update comes from the same developer
- Screen Recording, Input Monitoring and Accessibility now stay granted across updates. This one update still changes how macOS recognises YourperDock, so turn them on once more in System Settings, Privacy and Security (Settings in YourperDock has a button for each). From now on they stick
- The update card checks who signed each update: a signed one gets a seal and says Apple notarized, and the restart says your permissions come along
- The intro and What's new show the permissions ticking on and staying lit while the dock updates under them

## YourperDock 1.5.1: your apps, your dock

- Choose the apps on your dock: Settings, Apps and stacks, Apps in the dock lists every app your dock keeps, in order. Drag a row to move it, press Remove (with Undo), or use Option and the arrow keys
- Add apps opens a sheet with every app in Applications, System Applications and your own Applications folder, with a search: choose one to keep it on your dock, choose it again to take it off
- Reset to my Mac's Dock copies the apps in the macOS Dock, Finder first. YourperDock only reads that list; your Mac's Dock itself never changes
- Right-click the dock for Choose Apps..., and any app for Keep in Dock or Remove from Dock. Apps you open that are not on your list still show up while they run
- The lid animation on the newest MacBook Pro: when macOS will not let YourperDock read the hinge sensor, Settings now says it needs Input Monitoring and offers Allow Input Monitoring, instead of "Not available on this Mac". Once you allow it, the lid follows within a few seconds
- YourperDock now looks for the hinge sensor two ways and opens it the way it needs to be opened, and its log says exactly what macOS answered
- Because YourperDock is not signed with an Apple developer certificate, macOS can forget the Screen Recording and Input Monitoring permissions after an update. If the lid stops following or the glass fold goes, turn YourperDock on again in System Settings, Privacy and Security

## YourperDock 1.5.0: live interface updates

- Fixes and touches to the dock, Settings, the intro, What's new and the update card can now reach you between releases, the way a website updates: no download to wait for and no restart
- A new interface is used the next time a screen opens. The dock swaps to it quietly while auto-hide has it tucked away, and never while you are using it
- Every few hours YourperDock asks GitHub whether a new interface is out. It sends nothing about you or your Mac
- Each interface is checked against its fingerprint before it is used, only screens ever change this way (never the parts that run your Mac's Dock), and full releases still come through the updater as before
- If a new interface ever fails to open or misbehaves, YourperDock sets it aside and the built-in interface comes back on its own
- Settings, About shows which interface runs, and Use the built-in interface takes you back to the one that came with the app at any time
- The intro shows a new interface arriving in place, and the update card says when one came in since your release

## YourperDock 1.4.0: the glass fold

- Close your MacBook and your desktop seems to stay right where it was while the glass tilts away over it: the picture keeps its place in space, frosts over as the lid comes down and darkens from the top, like glass. Open the lid and it is gone
- It takes one picture of your built-in screen as the lid starts to close and keeps it only in memory; nothing is written to disk, and it is dropped the moment the lid opens
- It needs Screen Recording (macOS 14 or later): Settings, Look and motion, Lid, Grant Screen Recording. Until you allow it, the ink fold from 1.2 plays instead
- It learns the angle you normally sit at, and only starts when the lid really closes: a small nudge of the screen does nothing
- The lid sensor is now found on more MacBooks, including the newest MacBook Pro, and YourperDock's log lists what it looked at if it still cannot find one
- Macs without a lid sensor play the fold the other way round when you open the lid or wake the Mac, and Preview plays the whole close and open on any Mac
- A floating shelf: the dock lifts off the screen edge on glass paper with an inner hairline, a soft shadow beneath and a baseline the icons stand on. Settings, Look and motion, Shelf: Floating or Classic
- Bigger icons for new docks, a richer name label whose pointer stays on the icon, an emerald pill under the app in front, finer separators, the clock in serif, and refined battery and volume gauges
- The intro and What's new show the glass fold, and the update card now tilts up into place like the lid opening

## YourperDock 1.3.0: quick to hide, and you can feel it

- Auto-hide is on now, for new and updated docks alike: the dock slides away 0.2 seconds after your pointer leaves it, and comes back the instant you touch the screen edge. Resting on the edge keeps it up, with no flicker
- Settings, Dock, Hide delay: none, 0.2 s, 0.5 s or 1 s. Turn auto-hide off there if you prefer it always on screen
- Haptic feedback on Force Touch trackpads: a light tap as magnification settles on each icon, a firmer one when you open an app, and one when a drag crosses into or out of the dock or a stack, when a drop lands and when a reorder snaps. Settings, Look and motion, Haptic feedback (macOS plays these only while your finger is on the trackpad)
- A refined shelf: a crisp hairline, one soft shadow, a lip of light along the top and a baseline the icons stand on
- Magnification retuned for 120 Hz ProMotion: icons lift a touch as they swell, neighbours part smoothly, no wobble, and the name glides from icon to icon as one label
- Launching an app is a calm bounce (two at most), its emerald dot breathes once, and icons give a little under your click
- Stacks open with depth: the grid springs out of its own icon, and the screen behind dims slightly
- The dock comes back from the edge even when macOS does not pass the pointer to it, because the helper now watches the edge while the dock is hidden
- The intro and What's new show the new shelf, the quick hide and the haptics, and the update card has a small shelf of its own

## YourperDock 1.2.2: stays open on macOS 27

- Fixes a crash about a second after launch on macOS 27, set off by the file icons in your stacks (the Downloads stack is there by default)
- Files in stacks now show as calm paper tiles with their type, and pictures show their own thumbnail
- The lid fold from 1.2 is waiting in Settings, Look and motion, Lid

## YourperDock 1.2.1: opens on every Mac

- YourperDock opens again on the newest macOS, where 1.2.0 and earlier could close right after starting: it now runs on a much newer engine, the same one Lumen uses
- A safe start: if a launch ever crashes, the next one opens a plain, steady dock instead of closing, and tries the full dock again later
- If you could not open 1.2, the lid fold is waiting for you in Settings, Look and motion, Lid

## YourperDock 1.2.0: the lid fold

- Close your MacBook and the screen folds shut along a hinge line, following the real angle of the lid degree by degree, and says good night as it closes
- Open the lid again and the fold parts and slides away; nothing stays on screen
- It reads the hinge sensor on Apple silicon MacBooks that have one, only while the lid animation is on, and rests when the lid does
- Settings, Look and motion, Lid: turn it on or off, and press Preview to watch the whole close and open on any Mac (Macs without the sensor say so)
- With reduced motion it is a calm fade to ink
- The intro and What's new now close the way the lid does, and the update card unfolds as it arrives and folds shut as YourperDock restarts

## YourperDock 1.1.0: desktops and stacks that take your files

- Desktops on the dock: turn on Settings, Widgets, Show your desktops to see your Spaces with the one you are on marked, and click one to go there (uses your Mission Control shortcuts and Accessibility; hidden if macOS does not say which Spaces you have)
- Drop files on a stack to move them into its folder, or hold Option to copy them, with Undo
- Drag a stack along the dock to reorder it, or drag it off to remove it, with Undo
- Whatever a file drag is over swells and says what will happen: Move to, Copy to, Open with, Move to Trash
- Dropping files on the dock now works straight from Finder, even though the dock lets clicks through everywhere else
- Open at Login for any app, from its right-click menu under Options
- Badge counts read more reliably, including large counts and dot badges
- The update card flips to the new version number and shows each beat of the restart
- The intro shows a file dropping into a stack and the desktops strip moving along

## YourperDock 1.0.0: the perfect dock

- Meet YourperDock: a dock that swells under your pointer on real springs, at your display's full refresh rate
- Running apps wear a dot, the app in front an emerald bar, badges show their counts, and launching an app makes it hop
- Click a running app to show or hide it, middle-click for a new window, scroll on it to cycle its windows
- Stacks for Downloads and any folder, fanned out or as a grid, plus a Trash you can empty
- Drag to arrange with live gaps, drag off to remove with Undo, and drop apps from Finder to keep them
- Bottom, left or right, on one display or all of them, with a calm auto-hide
- Can hide the macOS Dock while it runs, and always puts it back, even after a crash
- Clock, battery, volume and now playing widgets that rest while the dock is hidden
- Press and hold or right-click for quick actions, and drive the dock from the keyboard
- A calm Settings window with paper, ink and automatic themes, shortcuts, and export and import
- A short intro film and tutorial, and a What's new film after every update
