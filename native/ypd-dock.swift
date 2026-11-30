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
//      {"cmd":"haptic","kind":"alignment"}              1.3: a Force Touch trackpad tap: alignment, level or generic
//                                                       (macOS plays it only while a finger is on the trackpad)
//      {"cmd":"edges","rects":[{"id":1,"edge":"bottom","x":0,"y":0,"w":1512,"h":982}]}
//                                                       1.3: the displays whose dock is hidden; an empty list stops watching
// Out: {"ev":"ready","ax":true,"protocol":5,"fps":120,"spaces":true,"lid":true}   ("lid": this helper knows the lid command)
//      {"ev":"fullscreen","on":true}  {"ev":"apps","why":"launch"}  {"ev":"guarded","n":10}  {"ev":"ax","on":false}
//      {"ev":"spaces","ok":true,"displays":[{"display":"Main","spaces":[{"id":4,"n":1,"full":false,"current":true}]}],"switch":"number"}
//      {"ev":"spacego","ok":false,"why":"ax"}       {"ev":"filedrag","id":1}  ({"id":null} when it leaves or ends)
//      {"ev":"lid","supported":true,"angle":104}    1.2: each new hinge angle ({"supported":false} on a Mac without the sensor)
//      {"ev":"lidclose","why":"clamshell"}           {"ev":"lidwake","why":"screens"}   the real close, and the wake after it
//      {"ev":"edge","id":1}                          1.3: the pointer touched the edge of a display whose dock is hidden
//
// Why file drags need the helper: the dock window lets the pointer through to the apps behind it except while the pointer
// is over the dock, and Electron only learns that from forwarded mouse moves. During a drag from Finder macOS sends no
// mouse moves to the dock at all, so the window would never start catching the drop. The helper watches the system's
// drags (a global mouse monitor, which needs no permission), and while a drag carrying files is over a dock it says so;
// YourperDock then lets that dock window catch the pointer, so the drop lands on the icon under it.
//
// Idle cost: none. No display links, and no timers except the lid reader while the lid animation is on (1.2, see below); only Accessibility observers, workspace notifications, and (while a
// dock exists) a mouse monitor that wakes only while a mouse button is held and dragged, plus (1.3, only while a dock is
// hidden by auto-hide) one that wakes when the mouse moves, to bring the dock back from the edge.
// "fps" is the main screen's maximumFramesPerSecond, for Settings; nothing here is paced by it.
//
// CLI: ypd-dock --selftest   print {"ok":true,"ax":bool,"fullscreen":bool,"protocol":4,"fps":N,"spaces":{...},"lid":{...},"checks":{...}}
//      and exit 0 when every built-in check passes (exit 1 otherwise)
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import IOKit
import IOKit.hid

let PROTOCOL = 5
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

// Apple silicon MacBooks have a hinge sensor that shows up as a HID device: Apple's vendor ID, product 0x8104, usage page
// 0x0020 (Sensor), usage 0x008A (Orientation). Its feature report 1 carries the angle in degrees as a little-endian 16-bit
// number after the report ID (the layout the open-source LidAngleSensor tool found; Apple does not document it, so every
// read is checked and anything odd means "unsupported"). Desktop Macs, Intel Macs and MacBooks without the sensor answer
// "unsupported" and nothing here runs. It polls only while YourperDock asks (Settings, Lid animation): 4 times a second at
// rest, 15 while the lid is under 110 degrees, and at the display's rate while the angle is moving.
let LID_VENDOR = 0x05AC, LID_PRODUCT = 0x8104, LID_USAGE_PAGE = 0x0020, LID_USAGE = 0x008A
// the angle from a feature report (pure, checked by the self test): report ID first, then the angle, low byte first
func lidAngle(_ b: [UInt8], _ n: Int) -> Int? {
    guard n >= 3, b.count >= 3 else { return nil }
    let a = Int(UInt16(b[1]) | (UInt16(b[2]) << 8))
    return a <= 360 ? a : nil
}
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

func lidReport(_ d: IOHIDDevice) -> Int? {
    var buf = [UInt8](repeating: 0, count: 8)
    var len = CFIndex(buf.count)
    let r = IOHIDDeviceGetReport(d, kIOHIDReportTypeFeature, CFIndex(1), &buf, &len)
    guard r == kIOReturnSuccess else { return nil }
    return lidAngle(buf, Int(len))
}
func lidOpen() -> Bool {
    if lidDev != nil { return true }
    let m = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(0))
    let match: [String: Any] = ["VendorID": LID_VENDOR, "ProductID": LID_PRODUCT, "PrimaryUsagePage": LID_USAGE_PAGE, "PrimaryUsage": LID_USAGE]
    IOHIDManagerSetDeviceMatching(m, match as CFDictionary)
    guard IOHIDManagerOpen(m, IOOptionBits(0)) == kIOReturnSuccess else { return false }
    guard let set = IOHIDManagerCopyDevices(m) else { IOHIDManagerClose(m, IOOptionBits(0)); return false }
    for any in (set as NSSet).allObjects {
        let d = any as! IOHIDDevice
        if lidReport(d) != nil { lidMgr = m; lidDev = d; return true }
    }
    IOHIDManagerClose(m, IOOptionBits(0))
    return false
}
func lidClose() {
    lidTimer?.invalidate(); lidTimer = nil
    if let m = lidMgr { IOHIDManagerClose(m, IOOptionBits(0)) }
    lidMgr = nil; lidDev = nil; lidLast = -1; lidFails = 0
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
    let now = ProcessInfo.processInfo.systemUptime
    if a != lidLast {
        if lidLast >= 0 { lidMovedAt = now }
        lidLast = a
        emit(["ev": "lid", "supported": true, "angle": a])
    }
    lidSchedule(lidInterval(angle: a, movedAgo: now - lidMovedAt, fps: screenFps()))
}
func lidSet(_ on: Bool) {
    if !on {
        // off: stop reading. Settings still needs to know whether this Mac has the sensor, so look once (open, close).
        lidOn = false; lidClose()
        if !lidSupportedOnce { lidSupportedOnce = lidOpen(); lidClose() }
        emit(["ev": "lid", "supported": lidSupportedOnce, "on": false]); return
    }
    if lidOn { lidLast = -1; lidTick(); return }
    if lidOpen() {
        lidOn = true; lidSupportedOnce = true; watchClamshell()
        lidLast = -1; lidTick()
    } else { emit(["ev": "lid", "supported": false, "why": "nodevice"]) }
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
        lidSet((o["on"] as? Bool) ?? false)
    case "haptic":
        playHaptic((o["kind"] as? String) ?? "")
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
    if lidOpen() { lid = ["supported": true, "angle": lidDev.flatMap { lidReport($0) } ?? -1]; lidClose() }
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

emit(["ev": "ready", "ax": axOn, "protocol": PROTOCOL, "fps": screenFps(), "spaces": cgsMain != nil && cgsCopySpaces != nil, "lid": true])
reportFullscreen(force: true)
// 1.1: an NSApplication event loop (never shown: no Dock icon, no menu bar) instead of a bare run loop, because global
// mouse monitors are delivered through the application's event queue. Notifications and observers run the same way.
let nsApp = NSApplication.shared
nsApp.setActivationPolicy(.prohibited)
nsApp.run()
