import Capacitor
// Swift Package Manager: pintiv's iOS SDK is its own package. CocoaPods: the SDK's sources are compiled
// into this pod's module (ios/PintivSDK), so there is nothing to import.
#if canImport(FeedbackUI)
@_spi(PintivWrapper) import FeedbackUI
#endif
import UIKit
import WebKit

/// The iOS half of `@pintiv/capacitor`: the page's calls, passed to pintiv's iOS SDK, and the SDK's
/// capture-time question about the Capacitor web view, passed to the page.
///
/// Every method resolves at once with nothing and never rejects: values are checked here, the iOS
/// SDK's calls are safe from any thread and never throw, and UI work goes to the main thread's next
/// turn. Nothing runs at load but storing the plugin's place in the web view (the page script for
/// password fields in closed shadow roots, before the first page loads).
@objc(PintivPlugin)
public final class PintivPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PintivPlugin"
    public let jsName = "Pintiv"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "feedback", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pinHere", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pointOut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFloatingButtonEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHoldsPrompts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "excludeScreens", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setScreen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "identify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setContext", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setEventsEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLayoutAnswers", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "layoutAnswer", returnType: CAPPluginReturnPromise),
    ]

    /// This package's version, named in every request's `User-Agent` when the page doesn't say
    /// (`pintiv-capacitor/0.2.0 pintiv-ios/<version>`).
    static let version = "0.2.0"

    /// Answers the iOS SDK's question about the web view with the page's answer. Held here (the
    /// SDK holds providers weakly). Main thread only.
    private var content: PageContent?

    override public func load() {
        let webView = bridge?.webView
        DispatchQueue.main.async { [weak self] in
            guard let self, let webView else { return }
            // Before the first page loads: the page script that keeps closed shadow roots.
            Pintiv.prepareWebView(webView)
            let content = PageContent(plugin: self)
            self.content = content
            Pintiv.setContentProvider(content, for: webView)
        }
    }

    // MARK: The page's calls

    @objc func configure(_ call: CAPPluginCall) {
        call.resolve()
        guard let key = call.getString("projectKey"), !key.isEmpty, key.count <= 256 else { return }
        let apiHost: PintivAPIHost = call.getString("apiHost") == "staging" ? .staging : .production
        let wrapperVersion = call.getString("wrapperVersion").flatMap { $0.count <= 32 ? $0 : nil } ?? Self.version
        // Named before configure, so the config request already carries the wrapper.
        Pintiv.identifyWrapper(platform: "capacitor", version: wrapperVersion)
        Pintiv.configure(projectKey: key, apiHost: apiHost, haptics: Self.optionalBool(call, "haptics"),
                         usageAnalytics: Self.optionalBool(call, "usageAnalytics"),
                         diagnostics: Self.optionalBool(call, "diagnostics"))
    }

    @objc func feedback(_ call: CAPPluginCall) {
        call.resolve()
        let box = call.getObject("from")
        let placement = call.getString("placement").flatMap { $0.count <= 40 ? $0 : nil }
        onMain { plugin in Pintiv.feedback(from: plugin.originView(box), placement: placement) }
    }

    @objc func open(_ call: CAPPluginCall) {
        call.resolve()
        Pintiv.open()
    }

    @objc func pinHere(_ call: CAPPluginCall) {
        call.resolve()
        let box = call.getObject("from")
        onMain { plugin in Pintiv.pinHere(from: plugin.originView(box)) }
    }

    @objc func pointOut(_ call: CAPPluginCall) {
        call.resolve()
        let box = call.getObject("from")
        onMain { plugin in Pintiv.pointOut(from: plugin.originView(box)) }
    }

    @objc func setFloatingButtonEnabled(_ call: CAPPluginCall) {
        call.resolve()
        guard let enabled = call.getBool("enabled") else { return }
        Pintiv.showsFloatingButton = enabled
    }

    @objc func setEnabled(_ call: CAPPluginCall) {
        call.resolve()
        guard let enabled = call.getBool("enabled") else { return }
        Pintiv.isEnabled = enabled
    }

    /// `holdsPrompts`: memory only, false at each launch; it can be set before `configure`.
    @objc func setHoldsPrompts(_ call: CAPPluginCall) {
        call.resolve()
        guard let held = call.getBool("held") else { return }
        Pintiv.holdsPrompts = held
    }

    @objc func setTheme(_ call: CAPPluginCall) {
        call.resolve()
        guard let values = call.getObject("theme") else { return }
        Pintiv.theme = ThemeValues.theme(from: values)
    }

    @objc func excludeScreens(_ call: CAPPluginCall) {
        call.resolve()
        guard let names = call.getArray("names") else { return }
        Pintiv.excludedScreens = names.prefix(100).compactMap { ($0 as? String).flatMap { $0.count <= 100 ? $0 : nil } }
    }

    @objc func setScreen(_ call: CAPPluginCall) {
        call.resolve()
        let name = call.getString("name").flatMap { $0.isEmpty || $0.count > 100 ? nil : $0 }
        Pintiv.screen = name
        onMain { plugin in plugin.content?.screen = name }
    }

    @objc func identify(_ call: CAPPluginCall) {
        call.resolve()
        let token = call.getString("token").flatMap { $0.isEmpty || $0.count > 16_384 ? nil : $0 }
        Pintiv.identify(token: token)
    }

    @objc func setContext(_ call: CAPPluginCall) {
        call.resolve()
        var context: [String: String] = [:]
        for (key, value) in (call.getObject("context") ?? [:]).prefix(100) {
            guard key.count <= 100, let text = value as? String, text.count <= 100 else { continue }
            context[key] = text
        }
        Pintiv.context = context
    }

    @objc func reset(_ call: CAPPluginCall) {
        call.resolve()
        Pintiv.reset()
    }

    @objc func setEventsEnabled(_ call: CAPPluginCall) {
        call.resolve()
        guard let enabled = call.getBool("enabled") else { return }
        if enabled {
            Pintiv.onEventWithProperties { [weak self] event, properties in
                self?.notifyListeners("pintivEvent", data: ["name": event.rawValue,
                                                            "properties": EventValues.dictionary(properties)])
            }
        } else {
            Pintiv.onEventWithProperties(nil)
        }
    }

    @objc func setLayoutAnswers(_ call: CAPPluginCall) {
        call.resolve()
        guard let enabled = call.getBool("enabled") else { return }
        onMain { plugin in plugin.content?.answers = enabled }
    }

    @objc func layoutAnswer(_ call: CAPPluginCall) {
        call.resolve()
        guard let requestId = call.getInt("requestId") else { return }
        let answer = call.getObject("answer")
        onMain { plugin in plugin.content?.receive(requestId: requestId, answer: answer) }
    }

    // MARK: Helpers

    /// Runs `body` on the main thread's next turn, with the plugin if it's still there.
    private func onMain(_ body: @escaping @MainActor (PintivPlugin) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            MainActor.assumeIsolated { body(self) }
        }
    }

    /// A view over the page's box (CSS pixels of the viewport: the web view's points when it isn't
    /// zoomed), for the iOS SDK to read its frame: pin mode spreads from it, the pin flies from it.
    /// It draws nothing, takes no touch and is removed a second later. Nil for no box or a bad one.
    @MainActor
    private func originView(_ box: JSObject?) -> UIView? {
        guard let box, let webView = bridge?.webView, let rect = PageGeometry.rect(box),
              let local = PageGeometry.webViewRect(forViewportRect: rect, in: webView) else { return nil }
        let view = UIView(frame: local)
        view.isUserInteractionEnabled = false
        view.backgroundColor = .clear
        view.isAccessibilityElement = false
        view.accessibilityElementsHidden = true
        webView.addSubview(view)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { view.removeFromSuperview() }
        return view
    }

    private static func optionalBool(_ call: CAPPluginCall, _ key: String) -> Bool? {
        call.options[key] is NSNull ? nil : call.getBool(key)
    }

    /// Sends the iOS SDK's question to the page. Main thread.
    @MainActor
    fileprivate func ask(requestId: Int, reason: PintivContentReason) {
        notifyListeners("pintivLayoutRequest", data: ["requestId": requestId, "reason": reason.rawValue])
    }
}

/// The page's side of the content hook: the iOS SDK asks, the page answers with `layoutAnswer`.
/// Main thread only.
@MainActor
final class PageContent: PintivContentProvider {
    /// At most this many questions wait for the page; the oldest is dropped first.
    static let maxPending = 8
    /// A question unanswered after this long is dropped (the iOS SDK stopped waiting long before).
    static let pendingLifetime: TimeInterval = 1

    private weak var plugin: PintivPlugin?
    /// True once the page said it answers (`setLayoutAnswers`). Until then nothing is asked: the
    /// web view is covered by the iOS SDK's own rules.
    var answers = false
    /// The screen the page set, sent with each answer.
    var screen: String?

    private var nextId = 1
    private var pending: [(id: Int, view: UIView?, reply: @MainActor (PintivContentAnswer?) -> Void)] = []

    init(plugin: PintivPlugin) {
        self.plugin = plugin
    }

    func pintivContent(of view: UIView, reason: PintivContentReason,
                       reply: @escaping @MainActor (PintivContentAnswer?) -> Void) {
        guard answers, let plugin else { return reply(nil) }
        let id = nextId
        nextId = nextId >= 1_000_000_000 ? 1 : nextId + 1
        pending.append((id, view, reply))
        if pending.count > Self.maxPending {
            let dropped = pending.removeFirst()
            dropped.reply(nil)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.pendingLifetime) { [weak self] in
            MainActor.assumeIsolated { self?.expire(id) }
        }
        plugin.ask(requestId: id, reason: reason)
    }

    func receive(requestId: Int, answer: JSObject?) {
        guard let index = pending.firstIndex(where: { $0.id == requestId }) else { return }
        let entry = pending.remove(at: index)
        guard let view = entry.view, let answer else { return entry.reply(nil) }
        entry.reply(PageAnswer.parse(answer, in: view, screen: screen))
    }

    private func expire(_ id: Int) {
        guard let index = pending.firstIndex(where: { $0.id == id }) else { return }
        pending.remove(at: index).reply(nil)
    }
}

/// The page's viewport and the web view.
enum PageGeometry {
    /// The box as a rect, when its numbers are finite, its sides not negative and its size sane.
    static func rect(_ box: JSObject) -> CGRect? {
        guard let left = number(box["left"]), let top = number(box["top"]), let width = number(box["width"]),
              let height = number(box["height"]), width >= 0, height >= 0, width <= 100_000, height <= 100_000,
              abs(left) <= 100_000, abs(top) <= 100_000 else { return nil }
        return CGRect(x: left, y: top, width: width, height: height)
    }

    static func number(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber, !(value is Bool) else { return nil }
        let double = number.doubleValue
        return double.isFinite ? double : nil
    }

    /// The viewport's rect in the web view's points: the same numbers while the page isn't zoomed
    /// and the web view's content isn't inset. Nil otherwise (the answer can't be placed for sure).
    @MainActor
    static func webViewRect(forViewportRect rect: CGRect, in webView: UIView) -> CGRect? {
        guard isUnscaled(webView) else { return nil }
        return rect
    }

    /// Whether the viewport's CSS pixels are the web view's points: zoom 1 and no content inset.
    @MainActor
    static func isUnscaled(_ webView: UIView) -> Bool {
        guard let scrollView = (webView as? WKWebView)?.scrollView else { return false }
        let insets = scrollView.adjustedContentInset
        return abs(scrollView.zoomScale - 1) < 0.0001 && insets.top == 0 && insets.left == 0 &&
            insets.bottom == 0 && insets.right == 0
    }
}

/// The page's answer, read from the bridge's JSON.
enum PageAnswer {
    static let maxMasks = 500
    static let maxAnchors = 200

    /// The answer, or nil when it can't be read, its viewport isn't where the web view is, or it
    /// holds more masks than the iOS SDK takes (each nil covers the web view whole).
    @MainActor
    static func parse(_ object: JSObject, in view: UIView, screen: String?) -> PintivContentAnswer? {
        guard PageGeometry.isUnscaled(view),
              let version = object["protocolVersion"] as? Int,
              let complete = object["complete"] as? Bool, let settled = object["settled"] as? Bool,
              let width = PageGeometry.number(object["viewWidth"]), let height = PageGeometry.number(object["viewHeight"]),
              let ratio = PageGeometry.number(object["devicePixelRatio"]),
              let maskObjects = object["masks"] as? [Any], maskObjects.count <= maxMasks,
              let anchorObjects = object["anchors"] as? [Any] else { return nil }
        var masks: [PintivContentMask] = []
        masks.reserveCapacity(maskObjects.count)
        for item in maskObjects {
            // A mask that can't be read can't be covered: the whole answer goes.
            guard let mask = item as? JSObject, let box = (mask["rect"] as? JSObject).flatMap(PageGeometry.rect) else { return nil }
            let kind: PintivContentMaskKind = (mask["kind"] as? String) == "app" ? .app : .secure
            masks.append(PintivContentMask(box: contentBox(box), kind: kind))
        }
        var anchors: [PintivContentAnchor] = []
        for item in anchorObjects.prefix(maxAnchors) {
            guard let anchor = item as? JSObject, let id = anchor["id"] as? String, !id.isEmpty, id.count <= 1024,
                  let box = (anchor["rect"] as? JSObject).flatMap(PageGeometry.rect) else { continue }
            let route = (anchor["route"] as? String).flatMap { $0.count <= 100 ? $0 : nil }
            anchors.append(PintivContentAnchor(id: id, route: route, box: contentBox(box),
                                               visible: anchor["visible"] as? Bool ?? false))
        }
        let pageScreen = (object["screen"] as? String).flatMap { $0.count <= 100 ? $0 : nil }
        return PintivContentAnswer(protocolVersion: version, complete: complete, settled: settled, viewWidth: width,
                                   viewHeight: height, devicePixelRatio: ratio, masks: masks, anchors: anchors,
                                   screen: pageScreen ?? screen)
    }

    private static func contentBox(_ rect: CGRect) -> PintivContentBox {
        PintivContentBox(left: Double(rect.minX), top: Double(rect.minY), width: Double(rect.width), height: Double(rect.height))
    }
}

/// `setTheme`'s values: ARGB integers to colors.
enum ThemeValues {
    static func theme(from values: JSObject) -> PintivTheme {
        var theme = PintivTheme()
        func color(_ key: String) -> UIColor? {
            guard let number = PageGeometry.number(values[key]), number >= 0, number <= 0xFFFF_FFFF,
                  number == number.rounded() else { return nil }
            let argb = UInt32(number)
            return UIColor(red: CGFloat((argb >> 16) & 0xFF) / 255, green: CGFloat((argb >> 8) & 0xFF) / 255,
                           blue: CGFloat(argb & 0xFF) / 255, alpha: CGFloat((argb >> 24) & 0xFF) / 255)
        }
        if let value = color("primary") { theme.primary = value }
        if let value = color("onPrimary") { theme.onPrimary = value }
        if let value = color("primaryContainer") { theme.primaryContainer = value }
        if let value = color("onPrimaryContainer") { theme.onPrimaryContainer = value }
        if let value = color("surface") { theme.surface = value }
        if let value = color("onSurface") { theme.onSurface = value }
        if let value = color("onSurfaceVariant") { theme.onSurfaceVariant = value }
        if let value = color("surfaceContainer") { theme.surfaceContainer = value }
        if let value = color("outline") { theme.outline = value }
        if let value = color("outlineVariant") { theme.outlineVariant = value }
        if let value = color("inverseSurface") { theme.inverseSurface = value }
        if let value = color("onInverseSurface") { theme.onInverseSurface = value }
        if let value = color("errorContainer") { theme.errorContainer = value }
        if let value = color("onErrorContainer") { theme.onErrorContainer = value }
        if let dim = PageGeometry.number(values["screenshotDim"]) { theme.screenshotDim = CGFloat(min(1, max(0, dim))) }
        return theme
    }
}

/// An event's properties as the page gets them: counts and short labels only, a property the
/// event doesn't have left out. The names are the React Native package's (BRIDGE.md's `pintivEvent`).
enum EventValues {
    /// Every property the page gets: every one the iOS SDK's events have, `axis` (`pinModeScrolled`,
    /// from the SDK's release that scrolls the app in pin mode), and `answer`
    /// (`reporterAskAnswered`, "Is this fixed for you?"), which came after 0.7.0: read by name, as when this
    /// half built against 0.7.0 (0.9.1, its minimum now, has both).
    static let names: Set<String> = [
        "count", "anchored", "byScroll", "byScreen", "offscreen", "sent", "imagesCount", "waitSeconds",
        "scope", "tool", "entry", "side", "tip", "reason", "charsBucket", "screenshot", "source", "via", "emoji",
        "from", "haptics", "drew", "updates", "on", "placementNamed", "filters", "target", "sample", "size",
        "answer", "axis",
    ]
    /// The most labels passed on in a list (`filters`: the SDK names five).
    static let maxListLabels = 20

    /// The properties set, read by name, so a property the iOS SDK names is passed on as it is.
    static func dictionary(_ properties: PintivEventProperties) -> [String: Any] { dictionary(reflecting: properties) }

    /// The same, for any value with the SDK's property names and types (the tests' stand-in: the SDK's
    /// properties can't be made outside it).
    static func dictionary(reflecting subject: Any) -> [String: Any] {
        var out: [String: Any] = [:]
        for child in Mirror(reflecting: subject).children {
            guard let name = child.label, names.contains(name) else { continue }
            switch child.value {
            case let value as Int?: if let value { out[name] = value }
            case let value as String?: if let value { out[name] = value }
            case let value as Bool?: if let value { out[name] = value }
            case let value as [String]?: if let value { out[name] = Array(value.prefix(maxListLabels)) }
            default: break
            }
        }
        return out
    }
}
