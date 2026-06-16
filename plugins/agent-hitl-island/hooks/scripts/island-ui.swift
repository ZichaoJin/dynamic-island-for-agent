import AppKit
import SwiftUI

struct Request: Decodable {
    let agentName: String?
    let title: String?
    let subtitle: String?
    let details: String?
    let target: String?
    let risk: String?
    let mode: String?
    let choices: [String]?
}

struct NotchMetrics {
    let hasNotch: Bool
    let width: CGFloat
    let height: CGFloat
}

extension NSScreen {
    var agentIslandNotchMetrics: NotchMetrics {
        if #available(macOS 12.0, *), safeAreaInsets.top > 0 {
            let left = auxiliaryTopLeftArea?.width ?? 0
            let right = auxiliaryTopRightArea?.width ?? 0
            let measuredWidth = frame.width - left - right + 4
            return NotchMetrics(
                hasNotch: true,
                width: measuredWidth > 80 ? measuredWidth : 224,
                height: max(32, min(44, safeAreaInsets.top))
            )
        }
        return NotchMetrics(hasNotch: false, width: 224, height: 36)
    }
}

enum NotchAnimation {
    static let open = Animation.spring(response: 0.42, dampingFraction: 0.82, blendDuration: 0)
    static let close = Animation.spring(response: 0.38, dampingFraction: 1.0, blendDuration: 0)
    static let pop = Animation.spring(response: 0.30, dampingFraction: 0.65, blendDuration: 0)
    static let micro = Animation.easeOut(duration: 0.12)
}

// Geometry adapted from CodeIsland's MIT-licensed NotchPanelShape.
private struct NotchPanelShape: Shape {
    var topExtension: CGFloat
    var bottomRadius: CGFloat
    var minHeight: CGFloat = 0

    var animatableData: AnimatablePair<CGFloat, CGFloat> {
        get { AnimatablePair(topExtension, bottomRadius) }
        set {
            topExtension = newValue.first
            bottomRadius = newValue.second
        }
    }

    func path(in rect: CGRect) -> Path {
        let ext = max(0, topExtension)
        let maxY = max(rect.maxY, rect.minY + minHeight)
        let height = max(1, maxY - rect.minY)
        let br = min(bottomRadius, rect.width / 4, height / 2)
        let k: CGFloat = 0.62

        var p = Path()
        p.move(to: CGPoint(x: rect.minX - ext, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX + ext, y: rect.minY))
        p.addCurve(
            to: CGPoint(x: rect.maxX, y: rect.minY + ext),
            control1: CGPoint(x: rect.maxX + ext * 0.35, y: rect.minY),
            control2: CGPoint(x: rect.maxX, y: rect.minY + ext * 0.35)
        )
        p.addLine(to: CGPoint(x: rect.maxX, y: maxY - br))
        p.addCurve(
            to: CGPoint(x: rect.maxX - br, y: maxY),
            control1: CGPoint(x: rect.maxX, y: maxY - br * (1 - k)),
            control2: CGPoint(x: rect.maxX - br * (1 - k), y: maxY)
        )
        p.addLine(to: CGPoint(x: rect.minX + br, y: maxY))
        p.addCurve(
            to: CGPoint(x: rect.minX, y: maxY - br),
            control1: CGPoint(x: rect.minX + br * (1 - k), y: maxY),
            control2: CGPoint(x: rect.minX, y: maxY - br * (1 - k))
        )
        p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + ext))
        p.addCurve(
            to: CGPoint(x: rect.minX - ext, y: rect.minY),
            control1: CGPoint(x: rect.minX, y: rect.minY + ext * 0.35),
            control2: CGPoint(x: rect.minX - ext * 0.35, y: rect.minY)
        )
        p.closeSubpath()
        return p
    }
}

private final class KeyablePanel: NSPanel {
    override var canBecomeKey: Bool { true }

    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
}

private final class OverlaySpace {
    private let identifier: UInt64

    var windows: Set<NSWindow> = [] {
        didSet {
            let removed = oldValue.subtracting(windows).map(\.windowNumber)
            let added = windows.subtracting(oldValue).map(\.windowNumber)
            if !removed.isEmpty {
                CGSRemoveWindowsFromSpaces(CGSDefaultConnection(), removed as NSArray, [identifier] as NSArray)
            }
            if !added.isEmpty {
                CGSAddWindowsToSpaces(CGSDefaultConnection(), added as NSArray, [identifier] as NSArray)
            }
        }
    }

    init(level: Int) {
        identifier = CGSSpaceCreate(CGSDefaultConnection(), 0x1, nil)
        CGSSpaceSetAbsoluteLevel(CGSDefaultConnection(), identifier, level)
        CGSShowSpaces(CGSDefaultConnection(), [identifier] as NSArray)
    }

    deinit {
        CGSHideSpaces(CGSDefaultConnection(), [identifier] as NSArray)
        CGSSpaceDestroy(CGSDefaultConnection(), identifier)
    }
}

@_silgen_name("_CGSDefaultConnection")
private func CGSDefaultConnection() -> UInt
@_silgen_name("CGSSpaceCreate")
private func CGSSpaceCreate(_ cid: UInt, _ flag: Int, _ options: NSDictionary?) -> UInt64
@_silgen_name("CGSSpaceDestroy")
private func CGSSpaceDestroy(_ cid: UInt, _ space: UInt64)
@_silgen_name("CGSSpaceSetAbsoluteLevel")
private func CGSSpaceSetAbsoluteLevel(_ cid: UInt, _ space: UInt64, _ level: Int)
@_silgen_name("CGSAddWindowsToSpaces")
private func CGSAddWindowsToSpaces(_ cid: UInt, _ windows: NSArray, _ spaces: NSArray)
@_silgen_name("CGSRemoveWindowsFromSpaces")
private func CGSRemoveWindowsFromSpaces(_ cid: UInt, _ windows: NSArray, _ spaces: NSArray)
@_silgen_name("CGSHideSpaces")
private func CGSHideSpaces(_ cid: UInt, _ spaces: NSArray)
@_silgen_name("CGSShowSpaces")
private func CGSShowSpaces(_ cid: UInt, _ spaces: NSArray)

private final class NotchHostingView<Content: View>: NSHostingView<Content> {
    private var applyingDeferred = false

    override var safeAreaInsets: NSEdgeInsets {
        NSEdgeInsets(top: 0, left: 0, bottom: 0, right: 0)
    }

    override var safeAreaRect: NSRect {
        bounds
    }

    override func mouseDown(with event: NSEvent) {
        window?.makeKey()
        super.mouseDown(with: event)
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override var needsUpdateConstraints: Bool {
        get { super.needsUpdateConstraints }
        set {
            if applyingDeferred {
                super.needsUpdateConstraints = newValue
                return
            }
            DispatchQueue.main.async { [weak self] in
                self?.applySuperNeedsUpdateConstraints(newValue)
            }
        }
    }

    private func applySuperNeedsUpdateConstraints(_ value: Bool) {
        applyingDeferred = true
        super.needsUpdateConstraints = value
        applyingDeferred = false
    }

    override var needsLayout: Bool {
        get { super.needsLayout }
        set {
            if applyingDeferred {
                super.needsLayout = newValue
                return
            }
            DispatchQueue.main.async { [weak self] in
                self?.applySuperNeedsLayout(newValue)
            }
        }
    }

    private func applySuperNeedsLayout(_ value: Bool) {
        applyingDeferred = true
        super.needsLayout = value
        applyingDeferred = false
    }
}

final class DecisionStore: ObservableObject {
    let request: Request
    let decisionPath: String
    @Published var isOpen = true

    init(request: Request, decisionPath: String) {
        self.request = request
        self.decisionPath = decisionPath
    }

    func collapse() {
        withAnimation(NotchAnimation.close) {
            isOpen = false
        }
    }

    func expand() {
        withAnimation(NotchAnimation.open) {
            isOpen = true
        }
    }

    func finish(action: String, value: String? = nil, index: Int? = nil) {
        var payload: [String: Any] = ["action": action]
        if let value { payload["value"] = value }
        if let index { payload["index"] = index }
        if let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
           let text = String(data: data, encoding: .utf8) {
            try? text.write(toFile: decisionPath, atomically: true, encoding: .utf8)
        }
        NSApp.terminate(nil)
    }
}

struct IslandRootView: View {
    @ObservedObject var store: DecisionStore
    let metrics: NotchMetrics
    let screenWidth: CGFloat
    @State private var hoverTask: DispatchWorkItem?
    @State private var textAnswer = ""

    private var choices: [String] {
        store.request.choices ?? []
    }

    private var isApproval: Bool {
        store.request.mode == "approval"
    }

    private var wingWidth: CGFloat {
        metrics.hasNotch ? 76 : 0
    }

    private var closedWidth: CGFloat {
        metrics.hasNotch ? metrics.width + wingWidth * 2 : 252
    }

    private var expandedWidth: CGFloat {
        min(520, max(440, metrics.width + 260), screenWidth - 40)
    }

    private var panelWidth: CGFloat {
        store.isOpen ? expandedWidth : closedWidth
    }

    var body: some View {
        ZStack(alignment: .top) {
            Color.clear
                .allowsHitTesting(false)

            VStack(spacing: 0) {
                compactBar
                    .frame(height: metrics.height)

                if store.isOpen {
                    Rectangle()
                        .fill(Color.white.opacity(0.12))
                        .frame(height: 0.5)
                        .padding(.horizontal, 14)
                        .transition(.opacity)

                    expandedContent
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .top)))
                }
            }
            .frame(width: panelWidth)
            .background(
                NotchPanelShape(
                    topExtension: store.isOpen ? 14 : 3,
                    bottomRadius: store.isOpen ? 24 : 12,
                    minHeight: metrics.height
                )
                .fill(Color.black)
            )
            .shadow(color: Color.black.opacity(store.isOpen ? 0.36 : 0.20), radius: store.isOpen ? 18 : 8, y: store.isOpen ? 9 : 3)
            .contentShape(
                NotchPanelShape(
                    topExtension: store.isOpen ? 14 : 3,
                    bottomRadius: store.isOpen ? 24 : 12,
                    minHeight: metrics.height
                )
            )
            .onTapGesture {
                if !store.isOpen {
                    store.expand()
                }
            }
            .onHover { hovering in
                hoverTask?.cancel()
                guard hovering else { return }
                let task = DispatchWorkItem {
                    store.expand()
                }
                hoverTask = task
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: task)
            }
            .animation(store.isOpen ? NotchAnimation.open : NotchAnimation.close, value: store.isOpen)
        }
        .frame(width: screenWidth, height: 760, alignment: .top)
    }

    private var compactBar: some View {
        HStack(spacing: 0) {
            HStack(spacing: 6) {
                Circle()
                    .fill(riskColor)
                    .frame(width: 7, height: 7)
                Text(store.request.agentName ?? "Agent")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(.white.opacity(store.isOpen ? 0.82 : 0.72))
                    .lineLimit(1)
            }
            .frame(width: store.isOpen ? nil : wingWidth, alignment: .center)

            if metrics.hasNotch && !store.isOpen {
                Spacer(minLength: metrics.width)
            } else {
                Spacer(minLength: 12)
                Text(store.request.subtitle ?? statusLabel)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(.white.opacity(0.46))
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer(minLength: 12)
            }

            Text(statusLabel)
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.white.opacity(0.76))
                .lineLimit(1)
                .frame(width: store.isOpen ? nil : wingWidth, alignment: .center)
        }
        .padding(.horizontal, store.isOpen ? 14 : 0)
    }

    @ViewBuilder
    private var expandedContent: some View {
        if isApproval {
            approvalContent
        } else {
            questionContent
        }
    }

    private var approvalContent: some View {
        VStack(alignment: .leading, spacing: 10) {
            headerRow(icon: "!", title: store.request.title ?? "Agent needs approval", accent: riskColor)

            detailBlock(
                headline: store.request.target ?? store.request.details ?? "Agent action",
                body: store.request.details ?? store.request.subtitle ?? ""
            )

            if choices.isEmpty {
                actionButton(title: "Dismiss", role: .neutral) {
                    store.finish(action: "pass")
                }
            } else {
                HStack(spacing: 8) {
                    ForEach(Array(choices.enumerated()), id: \.offset) { index, choice in
                        actionButton(title: choice, role: actionRole(for: choice, index: index)) {
                            store.finish(action: "choose", value: choice, index: index)
                        }
                    }
                }
            }
        }
    }

    private var questionContent: some View {
        VStack(alignment: .leading, spacing: 10) {
            headerRow(icon: "?", title: store.request.title ?? "Agent needs input", accent: Color(red: 0.40, green: 0.70, blue: 1.0))

            detailBlock(
                headline: store.request.details ?? store.request.target ?? "Choose an option",
                body: store.request.subtitle ?? ""
            )

            if choices.isEmpty {
                HStack(spacing: 8) {
                    TextField("Type an answer", text: $textAnswer)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.white)
                        .padding(.horizontal, 10)
                        .frame(height: 34)
                        .background(RoundedRectangle(cornerRadius: 7).fill(Color.white.opacity(0.08)))
                    actionButton(title: "Send", role: .primary) {
                        store.finish(action: "answer", value: textAnswer)
                    }
                    .frame(width: 96)
                }
            } else {
                VStack(spacing: 6) {
                    ForEach(Array(choices.enumerated()), id: \.offset) { index, choice in
                        optionRow(index: index, title: choice) {
                            store.finish(action: "answer", value: choice, index: index)
                        }
                    }
                }
            }
        }
    }

    private func headerRow(icon: String, title: String, accent: Color) -> some View {
        HStack(spacing: 7) {
            Text(icon)
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(accent)
                .frame(width: 17, height: 17)
                .overlay(Circle().stroke(accent.opacity(0.80), lineWidth: 1.1))
            Text(title)
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(accent)
                .lineLimit(1)
            Spacer(minLength: 8)
            if let subtitle = store.request.subtitle {
                Text(subtitle)
                    .font(.system(size: 10, weight: .medium))
                    .foregroundColor(.white.opacity(0.44))
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
    }

    private func detailBlock(headline: String, body: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(headline)
                .font(.system(size: 13, weight: .semibold, design: .monospaced))
                .foregroundColor(.white.opacity(0.92))
                .lineLimit(2)
                .truncationMode(.middle)
            if !body.isEmpty && body != headline {
                Text(body)
                    .font(.system(size: 11, weight: .regular))
                    .foregroundColor(.white.opacity(0.56))
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 7).fill(Color.white.opacity(0.055)))
    }

    private func optionRow(index: Int, title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Text("\(index + 1)")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(.black.opacity(0.80))
                    .frame(width: 18, height: 18)
                    .background(Circle().fill(Color.white.opacity(0.88)))
                Text(title)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(.white.opacity(0.92))
                    .lineLimit(2)
                Spacer()
            }
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity)
            .frame(minHeight: 36)
            .background(RoundedRectangle(cornerRadius: 7).fill(Color.white.opacity(0.08)))
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color.white.opacity(0.08), lineWidth: 0.8))
        }
        .buttonStyle(.plain)
    }

    private enum ActionRole {
        case primary
        case neutral
        case destructive
    }

    private func actionRole(for title: String, index: Int) -> ActionRole {
        let value = title.lowercased()
        if value.contains("deny") || value.contains("reject") || value.contains("cancel") || value.contains("no") {
            return .destructive
        }
        if value.contains("allow") || value.contains("approve") || value.contains("yes") || index == choices.count - 1 {
            return .primary
        }
        return .neutral
    }

    private func actionButton(title: String, role: ActionRole, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(buttonForeground(role))
                .lineLimit(1)
                .minimumScaleFactor(0.76)
                .frame(maxWidth: .infinity)
                .frame(height: 34)
                .background(RoundedRectangle(cornerRadius: 7).fill(buttonBackground(role)))
                .overlay(RoundedRectangle(cornerRadius: 7).stroke(buttonBorder(role), lineWidth: 0.8))
        }
        .buttonStyle(.plain)
    }

    private func buttonBackground(_ role: ActionRole) -> Color {
        switch role {
        case .primary:
            return Color(red: 0.28, green: 0.62, blue: 0.38)
        case .destructive:
            return Color(red: 0.50, green: 0.16, blue: 0.16)
        case .neutral:
            return Color.white.opacity(0.12)
        }
    }

    private func buttonBorder(_ role: ActionRole) -> Color {
        switch role {
        case .primary:
            return Color(red: 0.45, green: 0.82, blue: 0.54).opacity(0.70)
        case .destructive:
            return Color(red: 0.85, green: 0.30, blue: 0.30).opacity(0.70)
        case .neutral:
            return Color.white.opacity(0.12)
        }
    }

    private func buttonForeground(_ role: ActionRole) -> Color {
        switch role {
        case .primary, .destructive:
            return .white
        case .neutral:
            return .white.opacity(0.90)
        }
    }

    private var statusLabel: String {
        isApproval ? "HITL" : "INPUT"
    }

    private var riskColor: Color {
        switch store.request.risk {
        case "high":
            return Color(red: 0.95, green: 0.36, blue: 0.36)
        case "low":
            return Color(red: 0.40, green: 0.84, blue: 0.60)
        default:
            return Color(red: 1.0, green: 0.62, blue: 0.18)
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    let request: Request
    let decisionPath: String
    var window: NSPanel?
    var store: DecisionStore?
    private var overlaySpace: OverlaySpace?
    var localClickMonitor: Any?
    var globalClickMonitor: Any?
    var localMoveMonitor: Any?
    var globalMoveMonitor: Any?

    init(request: Request, decisionPath: String) {
        self.request = request
        self.decisionPath = decisionPath
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        guard let screen = NSScreen.main else {
            finishPass()
            return
        }

        let screenFrame = screen.frame
        let height: CGFloat = 760
        let frame = NSRect(
            x: screenFrame.minX,
            y: screenFrame.maxY - height,
            width: screenFrame.width,
            height: height
        )
        let panel = KeyablePanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.maximumWindow)) + 1)
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.isFloatingPanel = true
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.ignoresMouseEvents = false
        panel.acceptsMouseMovedEvents = true
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.sharingType = .readOnly

        let store = DecisionStore(request: request, decisionPath: decisionPath)
        let view = IslandRootView(store: store, metrics: screen.agentIslandNotchMetrics, screenWidth: screenFrame.width)
            .ignoresSafeArea()
        panel.contentView = NotchHostingView(rootView: view)
        self.window = panel
        self.store = store
        installClickMonitors()
        panel.orderFrontRegardless()
        let privateSpace = OverlaySpace(level: Int(CGWindowLevelForKey(.maximumWindow)) + 16)
        privateSpace.windows.insert(panel)
        self.overlaySpace = privateSpace
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let localClickMonitor {
            NSEvent.removeMonitor(localClickMonitor)
        }
        if let globalClickMonitor {
            NSEvent.removeMonitor(globalClickMonitor)
        }
        if let localMoveMonitor {
            NSEvent.removeMonitor(localMoveMonitor)
        }
        if let globalMoveMonitor {
            NSEvent.removeMonitor(globalMoveMonitor)
        }
    }

    private func installClickMonitors() {
        localClickMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] event in
            self?.handlePointerEvent(event: event)
            return event
        }
        globalClickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] event in
            self?.handlePointerEvent(event: event)
        }
        localMoveMonitor = NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved]) { [weak self] event in
            self?.expandIfPointerIsOnClosedIsland(event: event)
            return event
        }
        globalMoveMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved]) { [weak self] event in
            self?.expandIfPointerIsOnClosedIsland(event: event)
        }
    }

    private func handlePointerEvent(event: NSEvent) {
        guard let store else { return }
        if store.isOpen {
            if !eventIsInsideIsland(event, expanded: true) {
                DispatchQueue.main.async {
                    store.collapse()
                }
            }
        } else if eventIsInsideIsland(event, expanded: false) {
            DispatchQueue.main.async {
                store.expand()
            }
        }
    }

    private func expandIfPointerIsOnClosedIsland(event: NSEvent) {
        guard let store, !store.isOpen, eventIsInsideIsland(event, expanded: false) else { return }
        DispatchQueue.main.async {
            store.expand()
        }
    }

    private func eventIsInsideIsland(_ event: NSEvent, expanded: Bool) -> Bool {
        guard let window, let screen = window.screen else { return false }
        let point: NSPoint
        if event.window === window {
            point = event.locationInWindow
        } else {
            let screenPoint = NSEvent.mouseLocation
            point = NSPoint(x: screenPoint.x - window.frame.minX, y: screenPoint.y - window.frame.minY)
        }

        let metrics = screen.agentIslandNotchMetrics
        let width: CGFloat = expanded
            ? min(520, max(440, metrics.width + 260), window.frame.width - 40)
            : (metrics.hasNotch ? metrics.width + 152 : 252)
        let height: CGFloat = expanded ? metrics.height + (request.mode == "approval" ? 146 : 220) : metrics.height + 10
        let rect = NSRect(
            x: (window.frame.width - width) / 2 - 10,
            y: window.frame.height - height - 6,
            width: width + 20,
            height: height + 12
        )
        return rect.contains(point)
    }

    func finishPass() {
        try? "{\"action\":\"pass\"}".write(toFile: decisionPath, atomically: true, encoding: .utf8)
        NSApp.terminate(nil)
    }
}

let args = CommandLine.arguments
guard args.count >= 3 else { exit(2) }
let requestURL = URL(fileURLWithPath: args[1])
let decisionPath = args[2]
let data = try Data(contentsOf: requestURL)
let request = try JSONDecoder().decode(Request.self, from: data)
let app = NSApplication.shared
let delegate = AppDelegate(request: request, decisionPath: decisionPath)
app.delegate = delegate
app.run()
