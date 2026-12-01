// ypd-dock: YourperDock's helper for macOS (adapted from Surge 3.0.5's surge-dock).
//
// YourperDock starts it from YourperDock.app/Contents/MacOS/ypd-dock and talks to it over stdin/stdout, one JSON object
// per line. It does what Electron cannot:
//   1. Keeps windows clear of the dock, the way macOS keeps them clear of Apple's Dock (Accessibility, optional).
//   2. Says when the app in front is fullscreen, so the dock can hide and slide up from the edge there.
//   3. Says when apps launch, quit or come to the front, so the dock never polls for running apps.
//   4. Guards Apple's Dock: it holds the defaults commands that put the owner's Dock back, and runs them the moment
//      its stdin closes (YourperDock quit, crashed or was killed), then restarts the Dock.
//   5. Window actions for the dock icons: show or hide an app, cycle its windows, open a new window.
//
// In:  {"cmd":"zone","x":0,"y":1040,"w":1920,"h":76,"edge":"bottom","sx":0,"sy":0,"sw":1920,"sh":1080}
//      {"cmd":"keepclear","on":true}
//      {"cmd":"check"}                                  report fullscreen state now
//      {"cmd":"guard","restore":[["write","com.apple.dock","autohide","-bool","false"],["delete","com.apple.dock","tilesize"]]}
//                                                       an empty list drops the guard
//      {"cmd":"toggle","pid":123}                       hide the app if it is in front, else bring it forward
//      {"cmd":"cycle","pid":123,"dir":1}                raise the app's next (or previous) window
//      {"cmd":"newwin","pid":123}                       bring the app forward and press Command N (Accessibility)
//      {"cmd":"spaces","on":true}                       1.1: report the desktops now, and (on) whenever the Space changes
//      {"cmd":"spacego","id":42}                        1.1: switch to that Space with the Mission Control shortcuts
//      {"cmd":"dropzones","rects":[{"id":1,"x":0,"y":900,"w":800,"h":180}]}
//                                                       1.1: where the docks are, for file drags (an empty list stops watching)
//      {"cmd":"lid","on":true}                          1.2: read the hinge angle (on) or stop reading it (off)
//      {"cmd":"lid","grant":true}                       1.5.1: ask macOS for Input Monitoring (IOHIDRequestAccess) and open
//                                                       its pane in System Settings; answers lid (and lidprobe) again
//      {"cmd":"haptic","kind":"alignment"}              1.3: a Force Touch trackpad tap: alignment, level or generic
//                                                       (macOS plays it only while a finger is on the trackpad)
//      {"cmd":"lidfx","on":true}                        1.4: the glass fold on (needs the lid command on too); answers lidfx
//      {"cmd":"lidfx","preview":true}                   1.4: play a whole close and open on the real overlay (Settings, Preview)
//      {"cmd":"lidfx","grant":true}                     1.4: ask macOS for Screen Recording (adds YourperDock to the list)
//      {"cmd":"edges","rects":[{"id":1,"edge":"bottom","x":0,"y":0,"w":1512,"h":982}]}
//                                                       1.3: the displays whose dock is hidden; an empty list stops watching
// Out: {"ev":"ready","ax":true,"protocol":6,"fps":120,"spaces":true,"lid":true,"lidfx":true}
//      {"ev":"fullscreen","on":true}  {"ev":"apps","why":"launch"}  {"ev":"guarded","n":10}  {"ev":"ax","on":false}
//      {"ev":"spaces","ok":true,"displays":[{"display":"Main","spaces":[{"id":4,"n":1,"full":false,"current":true}]}],"switch":"number"}
//      {"ev":"spacego","ok":false,"why":"ax"}       {"ev":"filedrag","id":1}  ({"id":null} when it leaves or ends)
//      {"ev":"lid","supported":true,"angle":104}    1.2: each new hinge angle ({"supported":false} on a Mac without the sensor)
//      {"ev":"lid","supported":false,"why":"permission","access":"denied"}
//                                                       1.5.1: why is nodevice, permission (no sensor could be read and
//                                                       Input Monitoring is not granted) or read; access is the Input
//                                                       Monitoring state (granted, denied, unknown)
//      {"ev":"lidclose","why":"clamshell"}           {"ev":"lidwake","why":"screens"}   the real close, and the wake after it
//      {"ev":"edge","id":1}                          1.3: the pointer touched the edge of a display whose dock is hidden
//      {"ev":"lidfx","native":true,"why":"","sensor":true}   1.4: can the glass fold play (why: os, screen, permission)
//      {"ev":"lidfx","state":"start","mode":"glass"}  1.4: start (mode ink: YourperDock plays the 1.2 fold), cancel, end,
//                                                       unfold (no sensor, on wake), preview (ok true or false)
//      {"ev":"lidprobe","candidates":[{"product":33028,"page":32,"usage":138,"via":"manager","open":"ok","report":1,"angle":118,"ok":true}],
//       "manager":"ok","access":"granted","why":""}
//                                                       1.4: every sensor-page device looked at, for the log. 1.5.1: via
//                                                       (manager or service), open (IOHIDDeviceOpen: ok or the hex code),
//                                                       manager (IOHIDManagerOpen: ok or the hex code), access, why
//
// Why file drags need the helper: the dock window lets the pointer through to the apps behind it except while the pointer
// is over the dock, and Electron only learns that from forwarded mouse moves. During a drag from Finder macOS sends no
// mouse moves to the dock at all, so the window would never start catching the drop. The helper watches the system's
// drags (a global mouse monitor, which needs no permission), and while a drag carrying files is over a dock it says so;
// YourperDock then lets that dock window catch the pointer, so the drop lands on the icon under it.
//
// Idle cost: none. No display links, and no timers except the lid reader while the lid animation is on (1.2, see below) and, while it is on but Input Monitoring is missing, one look every 10 s (1.5.1); only Accessibility observers, workspace notifications, and (while a
// dock exists) a mouse monitor that wakes only while a mouse button is held and dragged, plus (1.3, only while a dock is
// hidden by auto-hide) one that wakes when the mouse moves, to bring the dock back from the edge.
// "fps" is the main screen's maximumFramesPerSecond, for Settings; nothing here is paced by it.
//
// CLI: ypd-dock --selftest   print {"ok":true,"ax":bool,"fullscreen":bool,"protocol":6,"fps":N,"spaces":{...},"lid":{...},"checks":{...}}
//      and exit 0 when every built-in check passes (exit 1 otherwise)
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import IOKit
import IOKit.hid
import IOKit.hidsystem    // 1.5.1: IOHIDCheckAccess and IOHIDRequestAccess (Input Monitoring)
import QuartzCore
import CoreImage
import ScreenCaptureKit   // weak-linked (native/build.sh); used only on macOS 14 or later

let PROTOCOL = 6
func emit(_ obj: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(obj), let d = try? JSONSerialization.data(withJSONObject: obj, options: []) else { return }
    var bytes = [UInt8](d); bytes.append(10)
    bytes.withUnsafeBufferPointer { p in
        var off = 0
        while off < p.count { let n = write(1, p.baseAddress! + off, p.count - off); if n <= 0 { return }; off += n }
    }
}

// MARK: - Accessibility helpers

func axCopy(_ el: AXUIElement, _ attr: String) -> CFTypeRef? {
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(el, attr as CFString, &v) == .success ? v : nil
}
func axFrame(_ w: AXUIElement) -> CGRect? {
    guard let p = axCopy(w, kAXPositionAttribute as String), let s = axCopy(w, kAXSizeAttribute as String),
          CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
    var pt = CGPoint.zero, sz = CGSize.zero
    guard AXValueGetValue(p as! AXValue, .cgPoint, &pt), AXValueGetValue(s as! AXValue, .cgSize, &sz) else { return nil }
    return CGRect(origin: pt, size: sz)
}
func axSetFrame(_ w: AXUIElement, _ r: CGRect) {
    var pt = r.origin, sz = r.size
    if let v = AXValueCreate(.cgPoint, &pt) { AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, v) }
    if let v = AXValueCreate(.cgSize, &sz) { AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, v) }
}
func axBool(_ el: AXUIElement, _ attr: String) -> Bool { (axCopy(el, attr) as? Bool) ?? false }
func axString(_ el: AXUIElement, _ attr: String) -> String? { axCopy(el, attr) as? String }

// MARK: - state

struct Zone { var band: CGRect; var screen: CGRect; var edge: String }
var zone: Zone? = nil
var keepClear = false
var axOn = AXIsProcessTrusted()
var observers: [pid_t: AXObserver] = [:]
var pending: [Int: DispatchWorkItem] = [:]
var created = Set<Int>()            // windows that just opened: placed like Apple's Dock places new windows
var lastFullscreen: Bool? = nil
let myPid = ProcessInfo.processInfo.processIdentifier
let parentPid = getppid()

// MARK: - keeping windows clear of the Dock

// What Apple's Dock does: a window that reaches the Dock's edge of the screen (zoomed, filled, or opened that big)
// is fitted to the space beside the Dock. A window you drag partly under the Dock is not touched.
func fit(_ w: AXUIElement, isNew: Bool) {
    guard keepClear, axOn, let z = zone else { return }
    if axBool(w, "AXFullScreen") || axBool(w, kAXMinimizedAttribute as String) { return }
    if let sub = axString(w, kAXSubroleAttribute as String), sub != (kAXStandardWindowSubrole as String) { return }
    guard var f = axFrame(w), f.width > 80, f.height > 80 else { return }
    guard f.intersects(z.band), f.midX >= z.screen.minX, f.midX <= z.screen.maxX else { return }
    let gap: CGFloat = 6
    if z.edge == "top" {
        let reachesEdge = f.minY <= z.band.minY + 4 || isNew
        guard reachesEdge, f.minY < z.band.maxY else { return }
        let newTop = z.band.maxY + gap
        let bottom = isNew ? min(f.maxY + (newTop - f.minY), z.screen.maxY) : f.maxY
        guard bottom - newTop >= 160 else { return }
        f = CGRect(x: f.minX, y: newTop, width: f.width, height: bottom - newTop)
    } else {
        let reachesEdge = f.maxY >= z.screen.maxY - 4 || isNew
        guard reachesEdge, f.maxY > z.band.minY else { return }
        let limit = z.band.minY - gap
        if isNew && f.height <= limit - z.screen.minY - 30 {
            f.origin.y = max(z.screen.minY + 25, limit - f.height)       // a new window that fits: move it up instead
        } else {
            guard limit - f.minY >= 160 else { return }
            f.size.height = limit - f.minY
        }
    }
    axSetFrame(w, f)
    if let app = NSRunningApplication(processIdentifier: pidOf(w)) { emit(["ev": "cleared", "app": app.localizedName ?? ""]) }
}
func pidOf(_ el: AXUIElement) -> pid_t { var p: pid_t = 0; AXUIElementGetPid(el, &p); return p }

// Zooming sends a burst of moved and resized notifications: act once it has settled.
func schedule(_ w: AXUIElement, isNew: Bool) {
    let key = Int(CFHash(w))
    if isNew { created.insert(key) }
    pending[key]?.cancel()
    let item = DispatchWorkItem {
        pending[key] = nil
        let wasNew = created.remove(key) != nil
        fit(w, isNew: wasNew)
    }
    pending[key] = item
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: item)
}

let callback: AXObserverCallback = { _, element, notification, _ in
    let n = notification as String
    if n == (kAXWindowCreatedNotification as String) {
        watchWindow(element)
        schedule(element, isNew: true)
    } else if n == (kAXWindowResizedNotification as String) || n == (kAXWindowMovedNotification as String) {
        schedule(element, isNew: false)
    } else if n == (kAXFocusedWindowChangedNotification as String) {
        if let w = axCopy(element, kAXFocusedWindowAttribute as String), CFGetTypeID(w) == AXUIElementGetTypeID() { watchWindow(w as! AXUIElement) }
        else { watchWindow(element) }
    }
}

func watchWindow(_ w: AXUIElement) {
    let pid = pidOf(w)
    guard let o = observers[pid] else { return }
    for n in [kAXWindowResizedNotification, kAXWindowMovedNotification] { AXObserverAddNotification(o, w, n as CFString, nil) }
}

func watchApp(_ pid: pid_t) {
    guard keepClear, axOn, pid != myPid, pid != parentPid, observers[pid] == nil else { return }
    var obs: AXObserver?
    guard AXObserverCreate(pid, callback, &obs) == .success, let o = obs else { return }
    observers[pid] = o
    let app = AXUIElementCreateApplication(pid)
    for n in [kAXWindowCreatedNotification, kAXFocusedWindowChangedNotification] { AXObserverAddNotification(o, app, n as CFString, nil) }
    CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode)
    if let ws = axCopy(app, kAXWindowsAttribute as String) as? [AXUIElement] { for w in ws { watchWindow(w) } }
}

func unwatchAll() {
    for (_, o) in observers { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode) }
    observers.removeAll()
}

// MARK: - fullscreen

// The app in front is fullscreen when one of its normal windows covers the whole Dock screen, menu bar included.
func frontIsFullscreen() -> Bool {
    guard let app = NSWorkspace.shared.frontmostApplication else { return false }
    let pid = app.processIdentifier
    // YourperDock itself in front (Settings, the intro) is never a fullscreen app
    if pid == parentPid || pid == myPid { return lastFullscreen ?? false }
    let screen: CGRect = zone?.screen ?? {
        guard let s = NSScreen.screens.first else { return .zero }
        return CGRect(x: 0, y: 0, width: s.frame.width, height: s.frame.height)
    }()
    guard screen.width > 0, let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return false }
    for w in list {
        guard (w[kCGWindowOwnerPID as String] as? Int32) == pid, (w[kCGWindowLayer as String] as? Int) == 0,
              let bd = w[kCGWindowBounds as String] as? NSDictionary, let b = CGRect(dictionaryRepresentation: bd) else { continue }
        if abs(b.minX - screen.minX) < 2 && abs(b.minY - screen.minY) < 2 && abs(b.width - screen.width) < 2 && abs(b.height - screen.height) < 2 { return true }
    }
    return false
}
func reportFullscreen(force: Bool = false) {
    let fs = frontIsFullscreen()
    if force || fs != lastFullscreen { lastFullscreen = fs; emit(["ev": "fullscreen", "on": fs]) }
}
// entering or leaving fullscreen is an animated Space switch: look again as it settles
func reportFullscreenSoon() { for t in [0.15, 0.7, 1.4] { DispatchQueue.main.asyncAfter(deadline: .now() + t) { reportFullscreen() } } }


// MARK: - Apple's Dock guard

var guardCmds: [[String]] = []
var signalSources: [DispatchSourceSignal] = []
func run(_ exe: String, _ args: [String]) {
    let p = Process(); p.executableURL = URL(fileURLWithPath: exe); p.arguments = args
    p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
    do { try p.run(); p.waitUntilExit() } catch {}
}
func restoreMacDock() {
    if guardCmds.isEmpty { return }
    for c in guardCmds { run("/usr/bin/defaults", c) }
    run("/usr/bin/killall", ["Dock"])
    guardCmds = []
}

// MARK: - window actions

func axWindows(_ pid: pid_t) -> [AXUIElement] {
    let app = AXUIElementCreateApplication(pid)
    guard let ws = axCopy(app, kAXWindowsAttribute as String) as? [AXUIElement] else { return [] }
    return ws.filter { !axBool($0, kAXMinimizedAttribute as String) }
}
func cycleWindows(_ pid: pid_t, _ dir: Int) {
    guard axOn, let app = NSRunningApplication(processIdentifier: pid) else { return }
    let ws = axWindows(pid)
    if ws.count < 2 { app.activate(options: []); return }
    // the list is front to back: forward raises the backmost, backward the second
    let w = dir >= 0 ? ws[ws.count - 1] : ws[1]
    AXUIElementPerformAction(w, kAXRaiseAction as CFString)
    app.activate(options: [])
}
func toggleApp(_ pid: pid_t) {
    guard let app = NSRunningApplication(processIdentifier: pid) else { return }
    if app.isActive && !app.isHidden { app.hide() } else { app.unhide(); app.activate(options: []) }
}
func newWindow(_ pid: pid_t) {
    guard let app = NSRunningApplication(processIdentifier: pid) else { return }
    app.activate(options: [])
    guard axOn else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
        let src = CGEventSource(stateID: .hidSystemState)
        let down = CGEvent(keyboardEventSource: src, virtualKey: 45, keyDown: true)   // N
        let up = CGEvent(keyboardEventSource: src, virtualKey: 45, keyDown: false)
        down?.flags = .maskCommand; up?.flags = .maskCommand
        down?.postToPid(pid); up?.postToPid(pid)
    }
}
func screenFps() -> Int {
    if #available(macOS 12.0, *) { return NSScreen.main?.maximumFramesPerSecond ?? 60 }
    return 60
}


// MARK: - Spaces (1.1)

// macOS has no public API that lists the desktops. Every dock and window manager uses the same CoreGraphics Services
// call (CGSCopyManagedDisplaySpaces). It is looked up at run time, so if a future macOS drops it the strip just hides.
typealias CGSMainConnFn = @convention(c) () -> Int32
typealias CGSCopySpacesFn = @convention(c) (Int32) -> Unmanaged<CFArray>?
func lookup<T>(_ name: String, _: T.Type) -> T? {
    guard let h = dlopen(nil, RTLD_NOW), let p = dlsym(h, name) else { return nil }
    return unsafeBitCast(p, to: T.self)
}
let cgsMain = lookup("CGSMainConnectionID", CGSMainConnFn.self) ?? lookup("_CGSDefaultConnection", CGSMainConnFn.self)
let cgsCopySpaces = lookup("CGSCopyManagedDisplaySpaces", CGSCopySpacesFn.self)
var spacesOn = false

struct SpaceInfo { var id: Int; var full: Bool; var current: Bool }
// one display's spaces, from the dictionaries CGSCopyManagedDisplaySpaces returns (pure, so the self test can check it)
func parseSpaces(_ d: [String: Any]) -> [SpaceInfo] {
    let cur = ((d["Current Space"] as? [String: Any])?["ManagedSpaceID"] as? NSNumber)?.intValue ?? -1
    return ((d["Spaces"] as? [[String: Any]]) ?? []).map { (s: [String: Any]) -> SpaceInfo in
        let id = (s["ManagedSpaceID"] as? NSNumber)?.intValue ?? 0
        let type = (s["type"] as? NSNumber)?.intValue ?? 0           // 0 a desktop, 4 a fullscreen app
        return SpaceInfo(id: id, full: type == 4, current: id == cur)
    }
}
func rawSpaces() -> [[String: Any]]? {
    guard let conn = cgsMain, let copy = cgsCopySpaces, let arr = copy(conn())?.takeRetainedValue() as? [[String: Any]] else { return nil }
    return arr
}
func spacesReport() -> [String: Any] {
    guard let arr = rawSpaces(), !arr.isEmpty else { return ["ev": "spaces", "ok": false, "why": "unreadable"] }
    var displays: [[String: Any]] = []
    for d in arr {
        var n = 0
        let list: [[String: Any]] = parseSpaces(d).map { (s: SpaceInfo) -> [String: Any] in
            if !s.full { n += 1 }
            return ["id": s.id, "n": s.full ? 0 : n, "full": s.full, "current": s.current]
        }
        if !list.isEmpty { displays.append(["display": (d["Display Identifier"] as? String) ?? "", "spaces": list]) }
    }
    return ["ev": "spaces", "ok": !displays.isEmpty, "displays": displays, "switch": switchMode()]
}

// The Mission Control shortcuts (System Settings, Keyboard, Keyboard Shortcuts, Mission Control): 118 to 126 are
// "Switch to Desktop 1 to 9" (off unless the owner turned them on), 79 and 81 "Move left / right a space" (on by default,
// Control Left and Control Right). Their keys are read from com.apple.symbolichotkeys, so a rebound shortcut still works.
struct Hotkey { var key: CGKeyCode; var flags: CGEventFlags }
func hotkeyFlags(_ m: UInt64) -> CGEventFlags {
    var f: CGEventFlags = []
    if m & (1 << 17) != 0 { f.insert(.maskShift) }
    if m & (1 << 18) != 0 { f.insert(.maskControl) }
    if m & (1 << 19) != 0 { f.insert(.maskAlternate) }
    if m & (1 << 20) != 0 { f.insert(.maskCommand) }
    if m & (1 << 23) != 0 { f.insert(.maskSecondaryFn) }
    return f
}
func hotkey(_ id: Int) -> Hotkey? {
    let all = UserDefaults(suiteName: "com.apple.symbolichotkeys")?.dictionary(forKey: "AppleSymbolicHotKeys")
    let e = all?[String(id)] as? [String: Any]
    if e == nil {   // never changed: macOS's own defaults
        if id == 79 { return Hotkey(key: 123, flags: [.maskControl, .maskSecondaryFn]) }
        if id == 81 { return Hotkey(key: 124, flags: [.maskControl, .maskSecondaryFn]) }
        return nil
    }
    guard (e?["enabled"] as? NSNumber)?.boolValue == true, let v = e?["value"] as? [String: Any],
          let p = v["parameters"] as? [NSNumber], p.count >= 3 else { return nil }
    let code = p[1].intValue
    guard code >= 0, code < 0xFFFF else { return nil }
    return Hotkey(key: CGKeyCode(code), flags: hotkeyFlags(p[2].uint64Value))
}
func switchMode() -> String {
    if !AXIsProcessTrusted() { return "ax" }
    if hotkey(118) != nil { return "number" }
    if hotkey(79) != nil && hotkey(81) != nil { return "arrows" }
    return "none"
}
func press(_ k: Hotkey) {
    let src = CGEventSource(stateID: .hidSystemState)
    let down = CGEvent(keyboardEventSource: src, virtualKey: k.key, keyDown: true), up = CGEvent(keyboardEventSource: src, virtualKey: k.key, keyDown: false)
    down?.flags = k.flags; up?.flags = k.flags
    down?.post(tap: .cghidEventTap); up?.post(tap: .cghidEventTap)
}
// how many arrow presses from one space to another on the same display (fullscreen apps count, they sit in the row too)
func arrowSteps(_ list: [SpaceInfo], to id: Int) -> Int? {
    guard let a = list.firstIndex(where: { $0.current }), let b = list.firstIndex(where: { $0.id == id }) else { return nil }
    return b - a
}
func goSpace(_ id: Int) {
    guard AXIsProcessTrusted() else { emit(["ev": "spacego", "ok": false, "why": "ax"]); return }
    guard let arr = rawSpaces() else { emit(["ev": "spacego", "ok": false, "why": "unreadable"]); return }
    for d in arr {
        let list = parseSpaces(d)
        guard let target = list.first(where: { $0.id == id }) else { continue }
        if target.current { emit(["ev": "spacego", "ok": true, "how": "here"]); return }
        let desktops = list.filter { !$0.full }
        if !target.full, let n = desktops.firstIndex(where: { $0.id == id }), n < 9, let k = hotkey(118 + n) {
            press(k); emit(["ev": "spacego", "ok": true, "how": "number"]); return
        }
        if let steps = arrowSteps(list, to: id), steps != 0, let k = hotkey(steps > 0 ? 81 : 79) {
            for i in 0..<min(abs(steps), 16) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.06 * Double(i)) { press(k) } }
            emit(["ev": "spacego", "ok": true, "how": "arrows", "steps": steps]); return
        }
        emit(["ev": "spacego", "ok": false, "why": "shortcut"]); return
    }
    emit(["ev": "spacego", "ok": false, "why": "gone"])
}

// MARK: - file drags over the dock (1.1)

var dropRects: [(id: Int, r: CGRect)] = []
var dragMonitor: Any? = nil
var dragPb = -1, dragIsFiles = false, dragOver: Int? = nil, dragChecked = false
// the dock under a point (global top-left coordinates, like Electron's), or nil (pure, checked by the self test)
func hitDrop(_ p: CGPoint, _ rects: [(id: Int, r: CGRect)]) -> Int? { rects.first(where: { $0.r.contains(p) })?.id }
func topLeft(_ p: NSPoint) -> CGPoint {
    let h = NSScreen.screens.first?.frame.height ?? 0
    return CGPoint(x: p.x, y: h - p.y)
}
func setDragOver(_ id: Int?) {
    if id == dragOver { return }
    dragOver = id
    emit(["ev": "filedrag", "id": id.map { NSNumber(value: $0) as Any } ?? (NSNull() as Any)])
}
func watchDrags(_ on: Bool) {
    if on, dragMonitor == nil {
        dragMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp]) { e in
            switch e.type {
            case .leftMouseDown:
                dragPb = NSPasteboard(name: .drag).changeCount; dragIsFiles = false; dragChecked = false
            case .leftMouseDragged:
                // a new drag writes the drag pasteboard: look once per drag whether it carries files
                if !dragChecked {
                    let pb = NSPasteboard(name: .drag)
                    if pb.changeCount != dragPb {
                        dragChecked = true
                        dragIsFiles = pb.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true])
                    }
                }
                if dragIsFiles { setDragOver(hitDrop(topLeft(NSEvent.mouseLocation), dropRects)) }
            case .leftMouseUp:
                // let the drop land before the window goes back to letting the pointer through
                if dragOver != nil { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { if NSEvent.pressedMouseButtons & 1 == 0 { setDragOver(nil) } } }
                dragIsFiles = false; dragChecked = false
            default: break
            }
        }
    } else if !on, let m = dragMonitor {
        NSEvent.removeMonitor(m); dragMonitor = nil; setDragOver(nil)
    }
}

// MARK: - haptics and the edge watch (1.3)

// the pattern for a kind (pure, checked by the self test); nil for anything unknown
func hapticPattern(_ kind: String) -> NSHapticFeedbackManager.FeedbackPattern? {
    switch kind {
    case "alignment": return .alignment
    case "level": return .levelChange
    case "generic": return .generic
    default: return nil
    }
}
// the kind in a command line, or nil when it is not a haptic command (pure, checked by the self test)
func hapticKind(_ line: String) -> String? {
    guard let d = line.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
          (o["cmd"] as? String) == "haptic", let k = o["kind"] as? String, hapticPattern(k) != nil else { return nil }
    return k
}
// always on the main thread (handle runs there)
func playHaptic(_ kind: String) {
    guard let p = hapticPattern(kind) else { return }
    NSHapticFeedbackManager.defaultPerformer.perform(p, performanceTime: .now)
}

var edgeRects: [(id: Int, edge: String, r: CGRect)] = []
var edgeMonitor: Any? = nil
var edgeIn: Int? = nil
// which hidden dock's edge a point (global top-left) touches, within 2 points of the edge (pure, checked by the self test)
func hitEdge(_ p: CGPoint, _ rects: [(id: Int, edge: String, r: CGRect)]) -> Int? {
    for e in rects {
        let r = e.r
        switch e.edge {
        case "left": if p.x <= r.minX + 2 && p.x >= r.minX - 1 && p.y >= r.minY && p.y <= r.maxY { return e.id }
        case "right": if p.x >= r.maxX - 3 && p.x <= r.maxX + 1 && p.y >= r.minY && p.y <= r.maxY { return e.id }
        default: if p.y >= r.maxY - 3 && p.y <= r.maxY + 1 && p.x >= r.minX && p.x <= r.maxX { return e.id }
        }
    }
    return nil
}
func watchEdges(_ on: Bool) {
    if on, edgeMonitor == nil {
        // a global monitor wakes only when the mouse moves, and only while some dock is hidden
        edgeMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved]) { _ in
            let hit = hitEdge(topLeft(NSEvent.mouseLocation), edgeRects)
            if hit != edgeIn { edgeIn = hit; if let id = hit { emit(["ev": "edge", "id": id]) } }
        }
    } else if !on, let m = edgeMonitor {
        NSEvent.removeMonitor(m); edgeMonitor = nil; edgeIn = nil
    }
}

// MARK: - the lid angle (1.2)

// Apple silicon MacBooks have a hinge sensor that shows up as a HID device: Apple's vendor ID, product 0x8104 (1.4: any product), usage page
// 0x0020 (Sensor), usage 0x008A (Orientation). Its feature report 1 carries the angle in degrees as a little-endian 16-bit
// number after the report ID (the layout the open-source LidAngleSensor tool found; Apple does not document it, so every
// read is checked and anything odd means "unsupported"). Desktop Macs, Intel Macs and MacBooks without the sensor answer
// "unsupported" and nothing here runs. It polls only while YourperDock asks (Settings, Lid animation): 4 times a second at
// rest, 15 while the lid is under 110 degrees, and at the display's rate while the angle is moving.
// (1.4: the constants and lidAngle moved down to lidOpen, which now matches any product on the Sensor page)
// seconds until the next read (pure): fast while it moves, a little faster near closed, slow at rest
func lidInterval(angle: Int, movedAgo: Double, fps: Int) -> Double {
    if movedAgo < 1.0 { return 1.0 / Double(max(30, min(240, fps))) }
    if angle < 110 { return 1.0 / 15.0 }
    return 0.25
}
var lidMgr: IOHIDManager? = nil
var lidDev: IOHIDDevice? = nil
var lidOn = false
var lidTimer: Timer? = nil
var lidLast = -1
var lidMovedAt = -100.0
var lidFails = 0
var lidSupportedOnce = false

// 1.4: any Apple device on the Sensor usage page (0x20), not only product 0x8104 (the owner's 2026 MacBook Pro reported
// "not available" with the 1.2 match). Orientation (usage 0x8A) is preferred; another usage on that page is taken only if
// its feature report reads as a steady, plausible lid angle twice in a row. Report IDs 1, then 0, then 2. Every device
// looked at is listed (product, usage page, usage, report, angle) in the self test and in YourperDock's log.
let LID_VENDOR = 0x05AC, LID_USAGE_PAGE = 0x0020, LID_USAGE = 0x008A
// the angle from a feature report (pure, checked by the self test). With a report ID the angle follows it; report 0
// (a device without report IDs) starts with the angle. Little-endian 16-bit degrees.
func lidAngle(_ b: [UInt8], _ n: Int, report: Int = 1) -> Int? {
    let o = report == 0 ? 0 : 1
    guard n >= o + 2, b.count >= o + 2 else { return nil }
    let a = Int(UInt16(b[o]) | (UInt16(b[o + 1]) << 8))
    return a <= 360 ? a : nil
}
// is this device's reading good enough to be the lid? (pure, checked by the self test)
func lidPlausible(usage: Int, first: Int?, second: Int?) -> Bool {
    guard let a = first, let b = second else { return false }
    if usage == LID_USAGE { return true }
    return a >= 15 && a <= 200 && abs(a - b) <= 2
}
var lidReportID = 1
var lidCandidates: [[String: Any]] = []
func lidRead(_ d: IOHIDDevice, _ id: Int) -> Int? {
    var buf = [UInt8](repeating: 0, count: 16)
    var len = CFIndex(buf.count)
    let r = IOHIDDeviceGetReport(d, kIOHIDReportTypeFeature, CFIndex(id), &buf, &len)
    guard r == kIOReturnSuccess else { return nil }
    return lidAngle(buf, Int(len), report: id)
}
func lidReport(_ d: IOHIDDevice) -> Int? { lidRead(d, lidReportID) }
func hidInt(_ d: IOHIDDevice, _ k: String) -> Int { (IOHIDDeviceGetProperty(d, k as CFString) as? NSNumber)?.intValue ?? -1 }
// 1.5.1: the owner's MacBook Pro (M5 Pro, macOS 27.2) failed IOHIDManagerOpen outright, which stopped the 1.4 search
// before it looked at a single device. Now a failing open is only written down: the devices are taken from the manager
// either way, and when it has none they are found in the I/O Registry (IOServiceGetMatchingServices on IOHIDDevice,
// Apple's vendor ID with the Sensor page as primary or device usage page, or product 0x8104) and made with
// IOHIDDeviceCreate. Each one is opened with IOHIDDeviceOpen (the way the open-source LidAngleSensor tool reads it), and
// its feature report is tried even when that open fails. If nothing could be read and Input Monitoring is not granted,
// the answer is "permission": Settings then offers Allow Input Monitoring, and while the lid is wanted the helper looks
// again every 10 seconds until it reads the angle or the lid animation is turned off.
let LID_PRODUCT = 0x8104
var lidMgrOpen = ""             // IOHIDManagerOpen's answer, "ok" or the hex code (for the log and the self test)
var lidDevOpened = false        // lidDev was opened with IOHIDDeviceOpen (closed again in lidClose)
var lidWhyNow = ""              // why the last lidOpen found nothing: nodevice or permission ("" when it found the lid)
var lidWanted = false           // the lid animation is on, even while the sensor cannot be read yet
var lidRetryT: Timer? = nil
// an IOReturn for the log (pure, checked by the self test)
func hexCode(_ r: IOReturn) -> String { r == kIOReturnSuccess ? "ok" : String(format: "0x%08x", UInt32(bitPattern: r)) }
// Input Monitoring (TCC ListenEvent), which macOS can ask for before a HID device may be opened or read
func hidAccess() -> String {
    let a = IOHIDCheckAccess(kIOHIDRequestTypeListenEvent)
    if a == kIOHIDAccessTypeGranted { return "granted" }
    if a == kIOHIDAccessTypeDenied { return "denied" }
    return "unknown"
}
// is this I/O Registry entry worth trying as the lid sensor? (pure, checked by the self test)
func lidServiceMatch(vendor: Int, product: Int, page: Int, pages: [Int]) -> Bool {
    guard vendor == LID_VENDOR else { return false }
    return page == LID_USAGE_PAGE || pages.contains(LID_USAGE_PAGE) || product == LID_PRODUCT
}
// why nothing was found (pure, checked by the self test). Permission only when nothing could be read, Input Monitoring
// is not granted, and there was something to read (a sensor-page device, or a manager that could not even open);
// a Mac with no such device at all just has no sensor.
func lidWhy(found: Bool, anyRead: Bool, candidates: Int, managerOK: Bool, access: String) -> String {
    if found { return "" }
    if !anyRead && access != "granted" && (candidates > 0 || !managerOK) { return "permission" }
    return "nodevice"
}
func regInt(_ s: io_service_t, _ k: String) -> Int {
    guard let v = IORegistryEntryCreateCFProperty(s, k as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() else { return -1 }
    return (v as? NSNumber)?.intValue ?? -1
}
// the I/O Registry way in, for when the HID manager hands back nothing
func lidServiceDevices() -> [IOHIDDevice] {
    var out: [IOHIDDevice] = []
    guard let dict = IOServiceMatching("IOHIDDevice") else { return out }
    var iter: io_iterator_t = 0
    guard IOServiceGetMatchingServices(mach_port_t(0), dict, &iter) == kIOReturnSuccess else { return out }
    defer { IOObjectRelease(iter) }
    while out.count < 16 {
        let svc = IOIteratorNext(iter)
        if svc == 0 { break }
        var pages: [Int] = []
        if let pairs = IORegistryEntryCreateCFProperty(svc, "DeviceUsagePairs" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? [[String: Any]] {
            pages = pairs.compactMap { ($0["DeviceUsagePage"] as? NSNumber)?.intValue }
        }
        if lidServiceMatch(vendor: regInt(svc, "VendorID"), product: regInt(svc, "ProductID"), page: regInt(svc, "PrimaryUsagePage"), pages: pages),
           let d = IOHIDDeviceCreate(kCFAllocatorDefault, svc) { out.append(d) }
        IOObjectRelease(svc)
    }
    return out
}
func lidOpen() -> Bool {
    if lidDev != nil { return true }
    lidCandidates = []
    let m = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(0))
    let match: [[String: Any]] = [["VendorID": LID_VENDOR, "ProductID": LID_PRODUCT, "PrimaryUsagePage": LID_USAGE_PAGE, "PrimaryUsage": LID_USAGE],
                                  ["VendorID": LID_VENDOR, "PrimaryUsagePage": LID_USAGE_PAGE], ["VendorID": LID_VENDOR, "DeviceUsagePage": LID_USAGE_PAGE]]
    IOHIDManagerSetDeviceMatchingMultiple(m, match as CFArray)
    let mr = IOHIDManagerOpen(m, IOOptionBits(0))
    lidMgrOpen = hexCode(mr)
    var devs: [IOHIDDevice] = []
    if let set = IOHIDManagerCopyDevices(m) { devs = (set as NSSet).allObjects.map { $0 as! IOHIDDevice } }
    var via = "manager"
    if devs.isEmpty { devs = lidServiceDevices(); via = "service" }
    var found: [(d: IOHIDDevice, usage: Int, id: Int, opened: Bool)] = []
    var anyRead = false
    for d in devs.prefix(16) {
        let pid = hidInt(d, kIOHIDProductIDKey), page = hidInt(d, kIOHIDPrimaryUsagePageKey), usage = hidInt(d, kIOHIDPrimaryUsageKey)
        var entry: [String: Any] = ["product": pid, "page": page, "usage": usage, "via": via]
        let orc = IOHIDDeviceOpen(d, IOOptionBits(0))
        let opened = orc == kIOReturnSuccess
        entry["open"] = hexCode(orc)
        var good = false
        for id in [1, 0, 2] {
            let a = lidRead(d, id)
            if a == nil { continue }
            anyRead = true
            usleep(30000)
            let b = lidRead(d, id)
            entry["report"] = id; entry["angle"] = a ?? -1
            if lidPlausible(usage: usage, first: a, second: b) { found.append((d: d, usage: usage, id: id, opened: opened)); entry["ok"] = true; good = true }
            break
        }
        if !good && opened { IOHIDDeviceClose(d, IOOptionBits(0)) }
        lidCandidates.append(entry)
    }
    // Orientation first, then anything else that read as a steady angle
    if let best = found.first(where: { $0.usage == LID_USAGE }) ?? found.first {
        for f in found where f.d !== best.d && f.opened { IOHIDDeviceClose(f.d, IOOptionBits(0)) }
        lidMgr = m; lidDev = best.d; lidDevOpened = best.opened; lidReportID = best.id; lidWhyNow = ""
        return true
    }
    IOHIDManagerClose(m, IOOptionBits(0))
    lidWhyNow = lidWhy(found: false, anyRead: anyRead, candidates: lidCandidates.count, managerOK: mr == kIOReturnSuccess, access: hidAccess())
    return false
}
func lidProbeEvent() -> [String: Any] {
    ["ev": "lidprobe", "candidates": lidCandidates, "report": lidReportID, "manager": lidMgrOpen, "access": hidAccess(), "why": lidWhyNow]
}

func lidClose() {
    lidTimer?.invalidate(); lidTimer = nil
    if let d = lidDev, lidDevOpened { IOHIDDeviceClose(d, IOOptionBits(0)) }
    if let m = lidMgr { IOHIDManagerClose(m, IOOptionBits(0)) }
    lidMgr = nil; lidDev = nil; lidDevOpened = false; lidLast = -1; lidFails = 0; lidReportID = 1
}
func lidSchedule(_ s: Double) {
    if let t = lidTimer, abs(t.timeInterval - s) < 0.0001 { return }
    lidTimer?.invalidate()
    let t = Timer(timeInterval: s, repeats: true) { _ in lidTick() }
    t.tolerance = s >= 0.2 ? 0.05 : 0
    RunLoop.main.add(t, forMode: .common)
    lidTimer = t
}
func lidTick() {
    guard lidOn, let d = lidDev else { return }
    guard let a = lidReport(d) else {
        lidFails += 1
        if lidFails >= 8 { lidClose(); lidOn = false; emit(["ev": "lid", "supported": false, "why": "read"]) }
        return
    }
    lidFails = 0
    fxFeed(Double(a))
    let now = ProcessInfo.processInfo.systemUptime
    if a != lidLast {
        if lidLast >= 0 { lidMovedAt = now }
        lidLast = a
        emit(["ev": "lid", "supported": true, "angle": a])
    }
    lidSchedule(lidInterval(angle: a, movedAgo: now - lidMovedAt, fps: screenFps()))
}
// 1.5.1: while the lid is wanted but Input Monitoring is missing, look again every 10 s (one open and two small reads)
func lidRetry(_ on: Bool) {
    if !on { lidRetryT?.invalidate(); lidRetryT = nil; return }
    if lidRetryT != nil { return }
    let t = Timer(timeInterval: 10, repeats: true) { _ in
        guard lidWanted, !lidOn else { lidRetry(false); return }
        if lidOpen() { lidRetry(false); emit(lidProbeEvent()); lidStart(); return }
        if lidWhyNow != "permission" { lidRetry(false); emit(lidProbeEvent()); emit(["ev": "lid", "supported": false, "why": lidWhyNow, "access": hidAccess()]) }
    }
    t.tolerance = 1
    RunLoop.main.add(t, forMode: .common)
    lidRetryT = t
}
func lidStart() {
    lidOn = true; lidSupportedOnce = true; watchClamshell()
    lidLast = -1; lidTick()
}
func lidSet(_ on: Bool) {
    if !on {
        // off: stop reading. Settings still needs to know whether this Mac has the sensor, so look once (open, close).
        lidWanted = false; lidRetry(false)
        lidOn = false; lidClose()
        if !lidSupportedOnce { lidSupportedOnce = lidOpen(); lidClose(); emit(lidProbeEvent()) }
        var o: [String: Any] = ["ev": "lid", "supported": lidSupportedOnce, "on": false]
        if !lidSupportedOnce { o["why"] = lidWhyNow; o["access"] = hidAccess() }
        emit(o); return
    }
    lidWanted = true
    if lidOn { lidLast = -1; lidTick(); return }
    let found = lidOpen()
    emit(lidProbeEvent())
    if found { lidRetry(false); lidStart() }
    else {
        emit(["ev": "lid", "supported": false, "why": lidWhyNow, "access": hidAccess()])
        lidRetry(lidWhyNow == "permission")
    }
}
// 1.5.1: {"cmd":"lid","grant":true}: macOS shows its Input Monitoring prompt (or adds YourperDock to the list), and the
// pane opens so the switch is one click away. A moment later the helper looks again and says what it found.
func lidGrant() {
    _ = IOHIDRequestAccess(kIOHIDRequestTypeListenEvent)
    if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent") { _ = NSWorkspace.shared.open(u) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { lidRecheck() }
}
// look again now (Settings came back into focus, or after the grant): start reading if the sensor answers
func lidRecheck() {
    if lidOn { return }
    if lidWanted { lidSet(true); return }
    lidSupportedOnce = false; lidSet(false)
}

// The real close: macOS says the clamshell closed (IOPMrootDomain's kIOPMMessageClamshellStateChange, bit 0 of the
// argument), or the displays go to sleep, or the Mac goes to sleep. YourperDock then finishes the fold; on wake it resets.
let kClamshellMsg: UInt32 = 0xE0034100   // iokit_family_msg(sub_iokit_powermanagement, 0x100)
var pmPort: IONotificationPortRef? = nil
var pmNotifier: io_object_t = 0
func clamshell(_ closed: Bool) {
    guard lidOn else { return }
    if closed { emit(["ev": "lidclose", "why": "clamshell"]) } else { lidWake("clamshell") }
}
func lidWake(_ why: String) {
    fxWake(why)
    guard lidOn else { return }
    emit(["ev": "lidwake", "why": why])
    lidLast = -1; lidMovedAt = ProcessInfo.processInfo.systemUptime; lidTick()
}
func watchClamshell() {
    if pmPort != nil { return }
    let root = IOServiceGetMatchingService(mach_port_t(0), IOServiceMatching("IOPMrootDomain"))
    if root == 0 { return }
    defer { IOObjectRelease(root) }
    guard let port = IONotificationPortCreate(mach_port_t(0)) else { return }
    IONotificationPortSetDispatchQueue(port, DispatchQueue.main)
    let cb: IOServiceInterestCallback = { _, _, type, arg in
        if type != kClamshellMsg { return }
        let closed = (UInt(bitPattern: arg) & 1) != 0
        DispatchQueue.main.async { clamshell(closed) }
    }
    var n: io_object_t = 0
    if IOServiceAddInterestNotification(port, root, "IOGeneralInterest", cb, nil, &n) == kIOReturnSuccess { pmPort = port; pmNotifier = n }
    else { IONotificationPortDestroy(port) }
}

// MARK: - the glass fold (1.4)
//
// The lid closes and the desktop seems to stay where it was in space while the glass tilts away over it. At the moment
// the lid starts to fall, ONE ScreenCaptureKit snapshot of the built-in display is taken (macOS 14 or later, with Screen
// Recording allowed; it lives only in memory and is dropped when the overlay goes). A borderless, click-through window at
// the screen-saver level shows it on a layer turned about the hinge (the bottom edge) by the inverse of the lid's tilt from
// where you normally sit, with perspective, so the picture keystones against the motion. As the lid comes down the picture
// frosts over (three blurred copies made once, on a background queue, cross-faded by angle) and the top shades to dark
// glass (a gradient whose opacity follows the angle). It is gone, and the snapshot with it, the moment the lid opens
// again. Without Screen Recording YourperDock plays the 1.2 ink fold instead. Macs without the sensor play it the other way
// round when you open the lid (an unfold from frosted and dark to clear, about 600 ms).

// The lid tracker (pure, checked by the self test): learns where you normally sit (the median of the angles it saw while
// the lid was open and still for over 2 s), starts when the lid drops more than 4 degrees below that and keeps falling,
// cancels when it comes back above rest minus 2, and follows the tilt in between.
struct LidTracker {
    var rest: Double? = nil
    var samples: [Double] = []          // rest samples, at most one a second, the last 15
    var lastAngle: Double? = nil
    var stillSince: Double = 0
    var lastSampleAt: Double = -10
    var closing = false
    enum Out: Equatable { case idle, start(tilt: Double), tilt(Double), cancel }
    static func median(_ a: [Double]) -> Double? {
        if a.isEmpty { return nil }
        let s = a.sorted(); let n = s.count
        return n % 2 == 1 ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
    }
    mutating func feed(_ angle: Double, at t: Double) -> Out {
        defer { lastAngle = angle }
        let prev = lastAngle ?? angle
        if abs(angle - prev) > 0.75 { stillSince = t }
        if closing {
            guard let r = rest else { closing = false; return .cancel }
            if angle >= r - 2 { closing = false; stillSince = t; return .cancel }
            return .tilt(max(0, r - angle))
        }
        // open and still for over 2 s: one rest sample a second (only sensible open angles)
        if t - stillSince > 2, t - lastSampleAt >= 1, angle > 60, angle < 200 {
            samples.append(angle); if samples.count > 15 { samples.removeFirst(samples.count - 15) }
            lastSampleAt = t; rest = LidTracker.median(samples)
        }
        if let r = rest, angle < r - 4, angle < prev - 0.1 { closing = true; return .start(tilt: r - angle) }
        return .idle
    }
    mutating func wake() { closing = false; lastAngle = nil }
}
// the tracker on a fake series (for the self test): open and still, a small wobble, a drop that comes back, a real close
func lidTrackerCheck() -> Bool {
    var k = LidTracker(); var t = 0.0; var outs: [LidTracker.Out] = []
    for _ in 0..<40 { outs.append(k.feed(118, at: t)); t += 0.1 }          // 4 s still at 118: rest learnt
    guard let r = k.rest, abs(r - 118) < 0.01, !outs.contains(where: { $0 != .idle }) else { return false }
    if k.feed(116, at: t) != .idle { return false }; t += 0.1             // a 2 degree wobble: nothing
    if k.feed(117, at: t) != .idle { return false }; t += 0.1
    guard case .start = k.feed(113, at: t) else { return false }; t += 0.1  // 5 below and falling: start
    guard case .tilt(let d) = k.feed(110, at: t), abs(d - 8) < 0.01 else { return false }; t += 0.1
    if k.feed(117, at: t) != .cancel { return false }; t += 0.1           // back above rest - 2: cancel
    if k.feed(112, at: t) != .start(tilt: 6) { return false }; t += 0.1  // falls again
    var last = 0.0
    for a in stride(from: 108.0, through: 5.0, by: -6.0) { guard case .tilt(let d) = k.feed(a, at: t) else { return false }; if d < last { return false }; last = d; t += 0.033 }
    k.wake(); return !k.closing && LidTracker.median([3, 1, 2]) == 2 && LidTracker.median([1, 2, 3, 4]) == 2.5
}
// how the overlay looks at a tilt (pure): the turn about the hinge (radians, the inverse of the tilt), the frost (0 to
// 3, which blurred copy and how far into the next) and the dark glass opacity
func glassLook(tilt: Double) -> (turn: Double, frost: Double, dark: Double) {
    let d = max(0, min(110, tilt))
    let turn = -d * Double.pi / 180 * 0.92
    let frost = min(3, d / 22)
    let dark = min(0.92, pow(d / 95, 1.3))
    return (turn, frost, dark)
}

// the built-in display (the MacBook's own screen), or nil
func builtInScreen() -> NSScreen? {
    NSScreen.screens.first { s in
        guard let n = s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return false }
        return CGDisplayIsBuiltin(CGDirectDisplayID(n.uint32Value)) != 0
    }
}
func screenID(_ s: NSScreen) -> CGDirectDisplayID { CGDirectDisplayID((s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0) }
// Screen Recording: asked without a prompt (preflight); the prompt only comes from Settings' Grant button
func canCapture() -> Bool { CGPreflightScreenCaptureAccess() }

// one snapshot of a display, in memory only (macOS 14 or later), then on the main thread
func snapshot(_ display: CGDirectDisplayID, _ done: @escaping (CGImage?) -> Void) {
    guard #available(macOS 14.0, *) else { done(nil); return }
    let scale = NSScreen.screens.first(where: { screenID($0) == display })?.backingScaleFactor ?? 2   // read here, on the main thread
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, err in
        guard err == nil, let content = content, let d = content.displays.first(where: { $0.displayID == display }) else { DispatchQueue.main.async { done(nil) }; return }
        let filter = SCContentFilter(display: d, excludingWindows: [])
        let cfg = SCStreamConfiguration()
        cfg.width = Int(CGFloat(d.width) * scale); cfg.height = Int(CGFloat(d.height) * scale)
        cfg.showsCursor = false
        SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg) { img, _ in DispatchQueue.main.async { done(img) } }
    }
}
// three frosted copies, made once on a background queue
func frosted(_ img: CGImage, _ done: @escaping ([CGImage]) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
        // at half size: a blur hides the difference and it is four times less work
        let ci = CIImage(cgImage: img).transformed(by: CGAffineTransform(scaleX: 0.5, y: 0.5)), ctx = CIContext(options: [.cacheIntermediates: false])
        var out: [CGImage] = []
        for r in [4.0, 10.0, 22.0] {
            guard let f = CIFilter(name: "CIGaussianBlur") else { break }
            f.setValue(ci.clampedToExtent(), forKey: kCIInputImageKey); f.setValue(r, forKey: kCIInputRadiusKey)
            if let o = f.outputImage, let cg = ctx.createCGImage(o, from: ci.extent) { out.append(cg) }
        }
        DispatchQueue.main.async { done(out) }
    }
}

final class GlassFold: NSObject {
    let win: NSWindow
    let stage = CALayer(), plane = CALayer(), dark = CAGradientLayer()
    var frost: [CALayer] = []
    var target = 0.0, shown = 0.0, vel = 0.0, k = 900.0, c = 60.0
    var link: AnyObject? = nil, timer: Timer? = nil, lastT = 0.0
    var leaving = false, onGone: (() -> Void)? = nil
    init(screen: NSScreen, image: CGImage) {
        // with a screen given, the content rect is relative to that screen's origin
        win = NSWindow(contentRect: NSRect(origin: .zero, size: screen.frame.size), styleMask: [.borderless], backing: .buffered, defer: false, screen: screen)
        super.init()
        win.setFrame(screen.frame, display: false)
        win.level = .screenSaver; win.isOpaque = false; win.backgroundColor = .black; win.hasShadow = false
        win.ignoresMouseEvents = true; win.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        win.isReleasedWhenClosed = false
        // a layer-hosting view: the layers below are ours, AppKit draws nothing into them
        let v = NSView(frame: NSRect(origin: .zero, size: screen.frame.size)); let root = CALayer()
        v.layer = root; v.wantsLayer = true
        win.contentView = v
        root.frame = v.bounds; root.backgroundColor = NSColor.black.cgColor
        CATransaction.begin(); CATransaction.setDisableActions(true)
        stage.frame = root.bounds
        var p = CATransform3DIdentity; p.m34 = -1.0 / 1400.0; stage.sublayerTransform = p
        // the plane turns about the hinge: its anchor is the bottom edge (layer y grows upward on macOS)
        plane.anchorPoint = CGPoint(x: 0.5, y: 0); plane.frame = root.bounds
        plane.contents = image; plane.contentsGravity = .resizeAspectFill; plane.contentsScale = screen.backingScaleFactor
        stage.addSublayer(plane); root.addSublayer(stage)
        dark.frame = root.bounds; dark.colors = [NSColor(white: 0.02, alpha: 1).cgColor, NSColor(white: 0.02, alpha: 0.35).cgColor, NSColor(white: 0.02, alpha: 0).cgColor]
        dark.locations = [0, 0.55, 1]; dark.startPoint = CGPoint(x: 0.5, y: 1); dark.endPoint = CGPoint(x: 0.5, y: 0); dark.opacity = 0
        plane.addSublayer(dark)
        CATransaction.commit()
        frosted(image) { [weak self] imgs in
            guard let self = self else { return }
            CATransaction.begin(); CATransaction.setDisableActions(true)
            for im in imgs { let l = CALayer(); l.frame = self.plane.bounds; l.contents = im; l.contentsGravity = .resizeAspectFill; l.opacity = 0; self.plane.insertSublayer(l, below: self.dark); self.frost.append(l) }
            CATransaction.commit(); self.apply()
        }
        apply()
        win.orderFrontRegardless()
    }
    // draw the current tilt (no implicit animations)
    func apply() {
        let g = glassLook(tilt: shown)
        CATransaction.begin(); CATransaction.setDisableActions(true)
        plane.transform = CATransform3DMakeRotation(CGFloat(g.turn), 1, 0, 0)
        for (i, l) in frost.enumerated() { l.opacity = Float(max(0, min(1, g.frost - Double(i)))) }
        dark.opacity = Float(g.dark)
        CATransaction.commit()
    }
    func set(tilt: Double) { target = tilt; run() }
    // follows the sensor at the display's rate, on a spring; stops when it has caught up (no work at rest)
    func run() {
        if link != nil || timer != nil { return }
        lastT = CACurrentMediaTime()
        if #available(macOS 14.0, *), let v = win.contentView {
            let l = v.displayLink(target: self, selector: #selector(step(_:))); l.add(to: .main, forMode: .common); link = l
        } else {
            let t = Timer(timeInterval: 1.0 / 120.0, repeats: true) { [weak self] _ in self?.tick() }
            RunLoop.main.add(t, forMode: .common); timer = t
        }
    }
    @objc func step(_ l: AnyObject) { tick() }
    func tick() {
        let now = CACurrentMediaTime(), dt = min(0.05, max(0, now - lastT)); lastT = now
        let n = max(1, Int(ceil(dt / (1.0 / 480.0)))), h = dt / Double(n)
        for _ in 0..<n { let a = -k * (shown - target) - c * vel; vel += a * h; shown += vel * h }
        if abs(shown - target) < 0.05 && abs(vel) < 0.5 { shown = target; vel = 0; stop() }
        apply()
        if leaving && shown <= 0.05 && vel == 0 { gone() }
    }
    func stop() {
        if #available(macOS 14.0, *), let l = link as? CADisplayLink { l.invalidate() }
        link = nil; timer?.invalidate(); timer = nil
    }
    // fade out and drop everything, the snapshot included
    func leave(fade: Double = 0.28) {
        if leaving { return }; leaving = true; stop()
        NSAnimationContext.runAnimationGroup({ ctx in ctx.duration = fade; self.win.animator().alphaValue = 0 }, completionHandler: { [weak self] in self?.gone() })
    }
    func gone() {
        stop(); win.orderOut(nil)
        CATransaction.begin(); CATransaction.setDisableActions(true)
        plane.contents = nil; for l in frost { l.contents = nil }; frost = []
        CATransaction.commit()
        let cb = onGone; onGone = nil; cb?()
    }
}

// the helper's side of it: on while Settings, Lid animation is on (YourperDock sends {"cmd":"lidfx","on":true})
var fxOn = false
var fxTracker = LidTracker()
var fxFold: GlassFold? = nil
var fxCapturing = false
var fxLatest = 0.0
var fxPreviewT: Timer? = nil
// can the glass fold play here? (macOS 14, a built-in screen, Screen Recording allowed)
func fxNative() -> (ok: Bool, why: String) {
    guard #available(macOS 14.0, *) else { return (false, "os") }
    if builtInScreen() == nil { return (false, "screen") }
    if !canCapture() { return (false, "permission") }
    return (true, "")
}
func fxReport() {
    let n = fxNative()
    emit(["ev": "lidfx", "native": n.ok, "why": n.why, "sensor": lidDev != nil || lidSupportedOnce])
}
// show the fold from a fresh snapshot; `then` runs with it (on the main thread), or with nil when it cannot
func fxShow(_ then: @escaping (GlassFold?) -> Void) {
    guard fxNative().ok, let scr = builtInScreen(), !fxCapturing else { then(nil); return }
    fxCapturing = true
    snapshot(screenID(scr)) { img in
        fxCapturing = false
        guard let img = img else { then(nil); return }
        fxFold?.gone()
        let f = GlassFold(screen: scr, image: img); f.onGone = { if fxFold === f { fxFold = nil } }
        fxFold = f; then(f)
    }
}
// every lid reading while the effect is on
func fxFeed(_ angle: Double) {
    guard fxOn else { return }
    let out = fxTracker.feed(angle, at: ProcessInfo.processInfo.systemUptime)
    switch out {
    case .start(let tilt):
        fxLatest = tilt
        let n = fxNative()
        if !n.ok { emit(["ev": "lidfx", "state": "start", "mode": "ink", "why": n.why]); return }
        fxShow { f in
            guard let f = f else { emit(["ev": "lidfx", "state": "start", "mode": "ink", "why": "capture"]); return }
            if !fxTracker.closing { f.leave(fade: 0.15); return }
            f.set(tilt: fxLatest); emit(["ev": "lidfx", "state": "start", "mode": "glass"])
        }
    case .tilt(let d):
        fxLatest = d; fxFold?.set(tilt: d)
    case .cancel:
        fxFold?.leave(); emit(["ev": "lidfx", "state": "cancel"])
    case .idle: break
    }
}
// the lid opened or the Mac woke: the overlay goes (with a sensor), or (without one) the unfold plays once
func fxWake(_ why: String) {
    fxTracker.wake()
    if let f = fxFold { f.leave(fade: 0.2); emit(["ev": "lidfx", "state": "end", "why": why]); return }
    if fxOn && lidDev == nil && !lidSupportedOnce { fxUnfold() }
}
var fxUnfoldAt = -100.0
func fxUnfold() {
    let now = ProcessInfo.processInfo.systemUptime
    if now - fxUnfoldAt < 5 { return }; fxUnfoldAt = now   // the screens wake and the Mac wakes together: once
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
        fxShow { f in
            guard let f = f else { return }
            f.k = 150; f.c = 24.5; f.shown = 70; f.apply(); f.leaving = true; f.set(tilt: 0)
            emit(["ev": "lidfx", "state": "unfold", "mode": "glass"])
        }
    }
}
// Settings, Lid, Preview: a whole close and open, simulated at 120 Hz on the real overlay
func fxPreview() -> Bool {
    if !fxNative().ok { return false }
    fxShow { f in
        guard let f = f else { emit(["ev": "lidfx", "state": "preview", "ok": false]); return }
        emit(["ev": "lidfx", "state": "preview", "ok": true])
        let t0 = ProcessInfo.processInfo.systemUptime
        fxPreviewT?.invalidate()
        let t = Timer(timeInterval: 1.0 / 120.0, repeats: true) { tm in
            let s = ProcessInfo.processInfo.systemUptime - t0
            // close over 1.5 s (eased), hold 0.5 s, open over 0.9 s
            let tilt: Double = s < 1.5 ? 105 * (0.5 - 0.5 * cos(Double.pi * s / 1.5)) : s < 2.0 ? 105 : s < 2.9 ? 105 * (0.5 + 0.5 * cos(Double.pi * (s - 2.0) / 0.9)) : 0
            f.set(tilt: tilt)
            if s >= 2.9 { tm.invalidate(); fxPreviewT = nil; f.leave(fade: 0.2) }
        }
        RunLoop.main.add(t, forMode: .common); fxPreviewT = t
    }
    return true
}
func fxSet(_ on: Bool) {
    fxOn = on
    if !on { fxTracker = LidTracker(); fxFold?.leave(fade: 0.1); fxPreviewT?.invalidate(); fxPreviewT = nil }
    fxReport()
}

// MARK: - self test (CI runs it on the Mac runner)

func selfChecks() -> [String: Bool] {
    var c: [String: Bool] = [:]
    let rects: [(id: Int, r: CGRect)] = [(id: 1, r: CGRect(x: 100, y: 800, width: 600, height: 100)), (id: 2, r: CGRect(x: 2000, y: 0, width: 80, height: 900))]
    c["dropHit"] = hitDrop(CGPoint(x: 120, y: 850), rects) == 1 && hitDrop(CGPoint(x: 2040, y: 10), rects) == 2 && hitDrop(CGPoint(x: 50, y: 850), rects) == nil
    let sample: [String: Any] = ["Current Space": ["ManagedSpaceID": 5], "Spaces": [["ManagedSpaceID": 3, "type": 0], ["ManagedSpaceID": 9, "type": 4], ["ManagedSpaceID": 5, "type": 0]]]
    let sp = parseSpaces(sample)
    c["spacesParse"] = sp.count == 3 && sp[1].full && sp[2].current && !sp[0].current
    c["arrowSteps"] = arrowSteps(sp, to: 3) == -2 && arrowSteps(sp, to: 5) == 0 && arrowSteps(sp, to: 77) == nil
    c["lidAngle"] = lidAngle([1, 0x5A, 0x00, 0, 0, 0, 0, 0], 3) == 90 && lidAngle([1, 0x2C, 0x01], 3) == 300 && lidAngle([1, 0xFF, 0xFF], 3) == nil && lidAngle([1, 5], 2) == nil
    c["lidPace"] = lidInterval(angle: 120, movedAgo: 10, fps: 120) == 0.25 && lidInterval(angle: 80, movedAgo: 10, fps: 120) == 1.0 / 15.0
        && abs(lidInterval(angle: 130, movedAgo: 0.1, fps: 120) - 1.0 / 120.0) < 1e-9 && abs(lidInterval(angle: 40, movedAgo: 0.1, fps: 1000) - 1.0 / 240.0) < 1e-9
    c["hotkeyFlags"] = hotkeyFlags(262144) == [.maskControl] && hotkeyFlags(8650752) == [.maskControl, .maskSecondaryFn]
    c["hapticParse"] = hapticKind("{\"cmd\":\"haptic\",\"kind\":\"alignment\"}") == "alignment" && hapticKind("{\"cmd\":\"haptic\",\"kind\":\"level\"}") == "level"
        && hapticKind("{\"cmd\":\"haptic\",\"kind\":\"generic\"}") == "generic" && hapticKind("{\"cmd\":\"haptic\",\"kind\":\"boom\"}") == nil
        && hapticKind("{\"cmd\":\"zone\"}") == nil && hapticPattern("alignment") == .alignment && hapticPattern("level") == .levelChange
    let er: [(id: Int, edge: String, r: CGRect)] = [(id: 1, edge: "bottom", r: CGRect(x: 0, y: 0, width: 1512, height: 982)), (id: 2, edge: "bottom", r: CGRect(x: 1512, y: 0, width: 2560, height: 1440))]
    c["edgeHit"] = hitEdge(CGPoint(x: 700, y: 981), er) == 1 && hitEdge(CGPoint(x: 700, y: 900), er) == nil && hitEdge(CGPoint(x: 2000, y: 1439.5), er) == 2
        && hitEdge(CGPoint(x: 0.5, y: 400), [(id: 3, edge: "left", r: CGRect(x: 0, y: 0, width: 1512, height: 982))]) == 3
    // 1.4: the lid tracker on a fake angle series, the looks along the close, and the broader sensor reading
    c["lidTracker"] = lidTrackerCheck()
    var mono = true, prev = glassLook(tilt: 0)
    for d in stride(from: 1.0, through: 110.0, by: 1.0) { let g = glassLook(tilt: d); if g.turn > prev.turn || g.frost < prev.frost || g.dark < prev.dark { mono = false }; prev = g }
    c["glassLook"] = mono && glassLook(tilt: 0).turn == 0 && glassLook(tilt: 0).dark == 0 && glassLook(tilt: 200).frost == 3
    c["lidReports"] = lidAngle([0x5A, 0x00], 2, report: 0) == 90 && lidAngle([2, 0x78, 0x00], 3, report: 2) == 120 && lidAngle([0x5A], 1, report: 0) == nil
        && lidPlausible(usage: 0x8A, first: 3, second: 90) && lidPlausible(usage: 0x73, first: 118, second: 117) && !lidPlausible(usage: 0x73, first: 300, second: 300)
        && !lidPlausible(usage: 0x73, first: 100, second: 140) && !lidPlausible(usage: 0x8A, first: nil, second: 90)
    // 1.5.1: the I/O Registry match, why nothing was found, and how an IOReturn is written in the log
    c["lidMatch"] = lidServiceMatch(vendor: 0x05AC, product: 0x8104, page: 0x20, pages: []) && lidServiceMatch(vendor: 0x05AC, product: 0x1234, page: 0xFF00, pages: [0x01, 0x20])
        && lidServiceMatch(vendor: 0x05AC, product: 0x8104, page: 0xFF00, pages: []) && !lidServiceMatch(vendor: 0x046D, product: 0x8104, page: 0x20, pages: [0x20])
        && !lidServiceMatch(vendor: 0x05AC, product: 0x0342, page: 0x01, pages: [0x01, 0x0C])
    c["lidWhy"] = lidWhy(found: true, anyRead: false, candidates: 0, managerOK: false, access: "denied") == ""
        && lidWhy(found: false, anyRead: false, candidates: 2, managerOK: true, access: "unknown") == "permission"
        && lidWhy(found: false, anyRead: false, candidates: 0, managerOK: false, access: "denied") == "permission"
        && lidWhy(found: false, anyRead: false, candidates: 0, managerOK: true, access: "unknown") == "nodevice"
        && lidWhy(found: false, anyRead: false, candidates: 2, managerOK: false, access: "granted") == "nodevice"
        && lidWhy(found: false, anyRead: true, candidates: 1, managerOK: true, access: "denied") == "nodevice"
    c["hexCode"] = hexCode(IOReturn(kIOReturnSuccess)) == "ok" && hexCode(IOReturn(bitPattern: 0xE00002E2)) == "0xe00002e2"
    return c
}

// MARK: - commands

func handle(_ line: String) {
    guard let d = line.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], let cmd = o["cmd"] as? String else { return }
    func num(_ k: String) -> CGFloat { CGFloat((o[k] as? NSNumber)?.doubleValue ?? 0) }
    let pid = pid_t((o["pid"] as? NSNumber)?.int32Value ?? 0)
    switch cmd {
    case "zone":
        zone = Zone(band: CGRect(x: num("x"), y: num("y"), width: num("w"), height: num("h")),
                    screen: CGRect(x: num("sx"), y: num("sy"), width: num("sw"), height: num("sh")),
                    edge: (o["edge"] as? String) ?? "bottom")
    case "keepclear":
        keepClear = (o["on"] as? Bool) ?? false
        if keepClear { if let a = NSWorkspace.shared.frontmostApplication { watchApp(a.processIdentifier) } } else { unwatchAll() }
    case "check":
        reportFullscreen(force: true)
    case "guard":
        guardCmds = ((o["restore"] as? [[Any]]) ?? []).map { $0.compactMap { $0 as? String } }.filter { !$0.isEmpty }
        emit(["ev": "guarded", "n": guardCmds.count])
    case "toggle":
        if pid > 0 { toggleApp(pid) }
    case "cycle":
        if pid > 0 { cycleWindows(pid, (o["dir"] as? NSNumber)?.intValue ?? 1) }
    case "newwin":
        if pid > 0 { newWindow(pid) }
    case "spaces":
        if let on = o["on"] as? Bool { spacesOn = on }
        if spacesOn || o["on"] == nil { emit(spacesReport()) }
    case "spacego":
        goSpace((o["id"] as? NSNumber)?.intValue ?? -1)
    case "dropzones":
        dropRects = ((o["rects"] as? [[String: Any]]) ?? []).compactMap { (r: [String: Any]) -> (id: Int, r: CGRect)? in
            guard let id = (r["id"] as? NSNumber)?.intValue else { return nil }
            func n(_ k: String) -> CGFloat { CGFloat((r[k] as? NSNumber)?.doubleValue ?? 0) }
            let rect = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
            return rect.width > 0 && rect.height > 0 ? (id: id, r: rect) : nil
        }
        watchDrags(!dropRects.isEmpty)
    case "lid":
        if (o["grant"] as? Bool) == true { lidGrant() }
        else if (o["check"] as? Bool) == true { lidRecheck() }
        else { lidSet((o["on"] as? Bool) ?? false) }
    case "haptic":
        playHaptic((o["kind"] as? String) ?? "")
    case "lidfx":
        if let on = o["on"] as? Bool { fxSet(on) }
        if (o["grant"] as? Bool) == true { _ = CGRequestScreenCaptureAccess(); DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { fxReport() } }
        if (o["preview"] as? Bool) == true, !fxPreview() { emit(["ev": "lidfx", "state": "preview", "ok": false, "why": fxNative().why]) }
        if o["on"] == nil && o["grant"] == nil && o["preview"] == nil { fxReport() }
    case "edges":
        edgeRects = ((o["rects"] as? [[String: Any]]) ?? []).compactMap { (r: [String: Any]) -> (id: Int, edge: String, r: CGRect)? in
            guard let id = (r["id"] as? NSNumber)?.intValue else { return nil }
            func n(_ k: String) -> CGFloat { CGFloat((r[k] as? NSNumber)?.doubleValue ?? 0) }
            let rect = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
            return rect.width > 0 && rect.height > 0 ? (id: id, edge: (r["edge"] as? String) ?? "bottom", r: rect) : nil
        }
        edgeIn = nil
        watchEdges(!edgeRects.isEmpty)
    default: break
    }
}

// MARK: - main

if CommandLine.arguments.contains("--selftest") {
    let checks = selfChecks(), allOk = !checks.values.contains(false)
    let sp = spacesReport()
    let spaces: [String: Any] = ["api": cgsMain != nil && cgsCopySpaces != nil, "readable": (sp["ok"] as? Bool) ?? false,
                                 "count": ((sp["displays"] as? [[String: Any]])?.first?["spaces"] as? [Any])?.count ?? 0, "switch": switchMode()]
    var lid: [String: Any] = ["supported": false]
    if lidOpen() { lid = ["supported": true, "angle": lidDev.flatMap { lidReport($0) } ?? -1, "report": lidReportID] }
    lid["candidates"] = lidCandidates; lid["manager"] = lidMgrOpen; lid["access"] = hidAccess(); lid["why"] = lidWhyNow; lidClose()
    let nat = fxNative(); lid["glass"] = nat.ok; lid["glassWhy"] = nat.why
    emit(["ok": allOk, "ax": AXIsProcessTrusted(), "fullscreen": frontIsFullscreen(), "protocol": PROTOCOL, "fps": screenFps(), "spaces": spaces, "lid": lid, "checks": checks])
    exit(allOk ? 0 : 1)
}

signal(SIGPIPE, SIG_IGN)
let nc = NSWorkspace.shared.notificationCenter
nc.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { n in
    if let a = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication { watchApp(a.processIdentifier) }
    emit(["ev": "apps", "why": "front"])
    reportFullscreenSoon()
}
nc.addObserver(forName: NSWorkspace.didLaunchApplicationNotification, object: nil, queue: .main) { _ in emit(["ev": "apps", "why": "launch"]) }
nc.addObserver(forName: NSWorkspace.didHideApplicationNotification, object: nil, queue: .main) { _ in emit(["ev": "apps", "why": "hide"]) }
nc.addObserver(forName: NSWorkspace.didUnhideApplicationNotification, object: nil, queue: .main) { _ in emit(["ev": "apps", "why": "unhide"]) }
nc.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { _ in
    reportFullscreenSoon()
    if spacesOn { emit(spacesReport()) }
}
// 1.2: the real close and the wake, for the lid animation (only while it is on)
nc.addObserver(forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main) { _ in if lidOn { emit(["ev": "lidclose", "why": "screens"]) } }
nc.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { _ in if lidOn { emit(["ev": "lidclose", "why": "sleep"]) } }
nc.addObserver(forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main) { _ in lidWake("screens") }
nc.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in lidWake("wake") }
nc.addObserver(forName: NSWorkspace.didTerminateApplicationNotification, object: nil, queue: .main) { n in
    if let a = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication, let o = observers.removeValue(forKey: a.processIdentifier) {
        CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode)
    }
    emit(["ev": "apps", "why": "quit"])
}
// Accessibility can be switched on or off while YourperDock runs
DistributedNotificationCenter.default().addObserver(forName: NSNotification.Name("com.apple.accessibility.api"), object: nil, queue: .main) { _ in
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
        let now = AXIsProcessTrusted()
        if now != axOn { axOn = now; emit(["ev": "ax", "on": now]); if !now { unwatchAll() } else if keepClear, let a = NSWorkspace.shared.frontmostApplication { watchApp(a.processIdentifier) } }
    }
}
// a polite kill (SIGTERM, SIGHUP) runs the guard too
for s in [SIGTERM, SIGHUP, SIGINT] {
    signal(s, SIG_IGN)
    let src = DispatchSource.makeSignalSource(signal: s, queue: .main)
    src.setEventHandler { restoreMacDock(); exit(0) }
    src.resume()
    signalSources.append(src)
}

Thread {
    while let line = readLine(strippingNewline: true) { DispatchQueue.main.async { handle(line) } }
    // YourperDock closed stdin: it quit, crashed or was killed. Put Apple's Dock back if we were holding it.
    DispatchQueue.main.async { restoreMacDock(); exit(0) }
}.start()

emit(["ev": "ready", "ax": axOn, "protocol": PROTOCOL, "fps": screenFps(), "spaces": cgsMain != nil && cgsCopySpaces != nil, "lid": true, "lidfx": true])
reportFullscreen(force: true)
// 1.1: an NSApplication event loop (never shown: no Dock icon, no menu bar) instead of a bare run loop, because global
// mouse monitors are delivered through the application's event queue. Notifications and observers run the same way.
let nsApp = NSApplication.shared
nsApp.setActivationPolicy(.prohibited)
nsApp.run()
