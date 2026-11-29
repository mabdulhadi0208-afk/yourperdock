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
// Out: {"ev":"ready","ax":true,"protocol":2,"fps":120}
//      {"ev":"fullscreen","on":true}  {"ev":"apps","why":"launch"}  {"ev":"guarded","n":10}  {"ev":"ax","on":false}
//
// Idle cost: none. No timers and no display links; only Accessibility observers and workspace notifications.
// "fps" is the main screen's maximumFramesPerSecond, for Settings; nothing here is paced by it.
//
// CLI: ypd-dock --selftest   print {"ok":true,"ax":bool,"fullscreen":bool,"protocol":2,"fps":N} and exit 0
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

let PROTOCOL = 2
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
    default: break
    }
}

// MARK: - main

if CommandLine.arguments.contains("--selftest") {
    emit(["ok": true, "ax": AXIsProcessTrusted(), "fullscreen": frontIsFullscreen(), "protocol": PROTOCOL, "fps": screenFps()])
    exit(0)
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
nc.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { _ in reportFullscreenSoon() }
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

emit(["ev": "ready", "ax": axOn, "protocol": PROTOCOL, "fps": screenFps()])
reportFullscreen(force: true)
RunLoop.main.run()
