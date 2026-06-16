#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const demoRequest = {
  agentName: "Codex",
  title: "Permission Request",
  subtitle: "codex - fix-auth-bug",
  details: "Edit src/auth/middleware.ts",
  target: "Edit src/auth/middleware.ts",
  risk: "medium",
  mode: "approval",
  choices: ["Deny", "Allow"]
};

const request = process.argv.includes("--demo") ? demoRequest : parseRequest(process.argv[2]);
process.stdout.write(showRequest(request));

function parseRequest(raw) {
  if (!raw) return demoRequest;
  try {
    return JSON.parse(raw);
  } catch {
    return { ...demoRequest, target: raw };
  }
}

function showRequest(request) {
  if (process.platform === "darwin" && commandExists("swift")) {
    const decision = showSwiftIsland(request);
    if (decision) return decision;
  }

  if (process.platform === "darwin" && commandExists("osascript")) {
    const decision = showAppleScriptDialog(request);
    if (decision) return decision;
  }

  return JSON.stringify({ action: "pass" });
}

function commandExists(command) {
  const result = spawnSync("sh", ["-lc", `command -v ${quoteShell(command)}`], { stdio: "ignore" });
  return result.status === 0;
}

function showSwiftIsland(request) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-hitl-island-"));
  const requestPath = path.join(dir, "request.json");
  const decisionPath = path.join(dir, "decision.txt");
  const swiftPath = path.join(dir, "Island.swift");

  fs.writeFileSync(requestPath, JSON.stringify(request, null, 2));
  const uiSourcePath = path.join(path.dirname(new URL(import.meta.url).pathname), "island-ui.swift");
  fs.writeFileSync(swiftPath, fs.readFileSync(uiSourcePath, "utf8"), { mode: 0o600 });

  const result = spawnSync("swift", [swiftPath, requestPath, decisionPath], {
    encoding: "utf8",
    timeout: Number.parseInt(process.env.AGENT_HITL_UI_TIMEOUT_MS || "580000", 10),
    stdio: ["ignore", "pipe", "pipe"]
  });

  let decision = "";
  try {
    decision = fs.readFileSync(decisionPath, "utf8").trim();
  } catch {
    decision = result.stdout.trim();
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return decision || JSON.stringify({ action: "pass" });
}

function showAppleScriptDialog(request) {
  const choices = Array.isArray(request.choices) ? request.choices : [];
  if (choices.length > 0) {
    const list = choices.map(quoteAppleScript).join(", ");
    const script = [
      `set selectedChoice to choose from list {${list}} with title "Agent HITL Island" with prompt ${quoteAppleScript(request.details || request.title || "Choose an option")}`,
      "if selectedChoice is false then",
      "  return \"{\\\"action\\\":\\\"pass\\\"}\"",
      "else",
      "  return \"{\\\"action\\\":\\\"answer\\\",\\\"value\\\":\\\"\" & item 1 of selectedChoice & \"\\\"}\"",
      "end if"
    ].join("\n");
    return spawnSync("osascript", ["-e", script], { encoding: "utf8" }).stdout.trim();
  }
  return JSON.stringify({ action: "pass" });
}

function quoteShell(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function quoteAppleScript(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function swiftSource() {
  return String.raw`
import Cocoa
import Foundation
import QuartzCore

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

final class IslandView: NSView {
    var onOpen: (() -> Void)?
    var onHover: ((Bool) -> Void)?
    var hasNotch = false {
        didSet { needsDisplay = true }
    }
    var notchWidth: CGFloat = 190 {
        didSet { needsDisplay = true }
    }
    var capDepth: CGFloat = 42 {
        didSet { needsDisplay = true }
    }
    var isExpanded = false {
        didSet { needsDisplay = true }
    }
    var isHovered = false {
        didSet { needsDisplay = true }
    }
    var progress: CGFloat = 0 {
        didSet { needsDisplay = true }
    }

    override var isOpaque: Bool { false }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.black.setFill()
        if hasNotch {
            drawNotchPanel(progress: ease(progress))
        } else if isExpanded {
            drawFloatingPanel()
        } else {
            let radius = bounds.height / 2
            NSBezierPath(roundedRect: bounds, xRadius: radius, yRadius: radius).fill()
        }
    }

    func drawFloatingPanel() {
        let radius: CGFloat = 30
        let rect = bounds
        let path = NSBezierPath()
        path.move(to: NSPoint(x: rect.minX, y: rect.maxY))
        path.line(to: NSPoint(x: rect.maxX, y: rect.maxY))
        path.line(to: NSPoint(x: rect.maxX, y: rect.minY + radius))
        path.curve(
            to: NSPoint(x: rect.maxX - radius, y: rect.minY),
            controlPoint1: NSPoint(x: rect.maxX, y: rect.minY + radius * 0.45),
            controlPoint2: NSPoint(x: rect.maxX - radius * 0.45, y: rect.minY)
        )
        path.line(to: NSPoint(x: rect.minX + radius, y: rect.minY))
        path.curve(
            to: NSPoint(x: rect.minX, y: rect.minY + radius),
            controlPoint1: NSPoint(x: rect.minX + radius * 0.45, y: rect.minY),
            controlPoint2: NSPoint(x: rect.minX, y: rect.minY + radius * 0.45)
        )
        path.close()
        path.fill()
    }

    func drawNotchPanel(progress rawProgress: CGFloat) {
        let expandedRect = bounds
        let compactWidth = min(expandedRect.width, max(330, notchWidth + 170))
        let compactHeight = min(expandedRect.height, capDepth + 28)
        let compactRect = NSRect(
            x: expandedRect.midX - compactWidth / 2,
            y: expandedRect.maxY - compactHeight,
            width: compactWidth,
            height: compactHeight
        )
        let p = max(0, min(1, rawProgress))
        let rect = NSRect(
            x: lerp(compactRect.minX, expandedRect.minX, p),
            y: lerp(compactRect.minY, expandedRect.minY, p),
            width: lerp(compactRect.width, expandedRect.width, p),
            height: lerp(compactRect.height, expandedRect.height, p)
        )
        let topInset: CGFloat = 0
        let bodyInset: CGFloat = lerp(6, 4, p)
        let bottomRadius: CGFloat = lerp(14, 16, p)
        let shoulderY = rect.maxY - max(20, capDepth + 1)
        let path = NSBezierPath()
        path.move(to: NSPoint(x: rect.minX + topInset, y: rect.maxY))
        path.line(to: NSPoint(x: rect.maxX - topInset, y: rect.maxY))
        path.curve(
            to: NSPoint(x: rect.maxX - bodyInset, y: shoulderY),
            controlPoint1: NSPoint(x: rect.maxX - 2, y: rect.maxY),
            controlPoint2: NSPoint(x: rect.maxX - bodyInset, y: shoulderY + 4)
        )
        path.line(to: NSPoint(x: rect.maxX - bodyInset, y: rect.minY + bottomRadius))
        path.curve(
            to: NSPoint(x: rect.maxX - bodyInset - bottomRadius, y: rect.minY),
            controlPoint1: NSPoint(x: rect.maxX - bodyInset, y: rect.minY + bottomRadius * 0.45),
            controlPoint2: NSPoint(x: rect.maxX - bodyInset - bottomRadius * 0.45, y: rect.minY)
        )
        path.line(to: NSPoint(x: rect.minX + bodyInset + bottomRadius, y: rect.minY))
        path.curve(
            to: NSPoint(x: rect.minX + bodyInset, y: rect.minY + bottomRadius),
            controlPoint1: NSPoint(x: rect.minX + bodyInset + bottomRadius * 0.45, y: rect.minY),
            controlPoint2: NSPoint(x: rect.minX + bodyInset, y: rect.minY + bottomRadius * 0.45)
        )
        path.line(to: NSPoint(x: rect.minX + bodyInset, y: shoulderY))
        path.curve(
            to: NSPoint(x: rect.minX + topInset, y: rect.maxY),
            controlPoint1: NSPoint(x: rect.minX + bodyInset, y: shoulderY + 4),
            controlPoint2: NSPoint(x: rect.minX + 2, y: rect.maxY)
        )
        path.close()
        path.fill()
    }

    func ease(_ value: CGFloat) -> CGFloat {
        let t = max(0, min(1, value))
        return 1 - pow(1 - t, 3)
    }

    func lerp(_ a: CGFloat, _ b: CGFloat, _ t: CGFloat) -> CGFloat {
        return a + (b - a) * t
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        for area in trackingAreas { removeTrackingArea(area) }
        addTrackingArea(NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways],
            owner: self,
            userInfo: nil
        ))
    }

    override func mouseEntered(with event: NSEvent) {
        onHover?(true)
    }

    override func mouseDown(with event: NSEvent) {
        onOpen?()
    }

    override func mouseExited(with event: NSEvent) {
        onHover?(false)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    let request: Request
    let decisionPath: String
    let root = IslandView(frame: .zero)
    var window: NSWindow?
    var expanded = false
    var hovered = false
    var textField: NSTextField?
    var clickMonitor: Any?
    var animationTimer: Timer?

    init(request: Request, decisionPath: String) {
        self.request = request
        self.decisionPath = decisionPath
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        buildWindow()
    }

    func applicationDidResignActive(_ notification: Notification) {
        if expanded {
            expanded = false
            render()
        }
    }

    func buildWindow() {
        let size = compactSize()
        guard let screen = NSScreen.main else { return finish(action: "pass") }
        let frame = frameFor(size: size, screen: screen)
        let panel = NSPanel(
            contentRect: frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .screenSaver
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.ignoresMouseEvents = false
        panel.isReleasedWhenClosed = false
        root.frame = NSRect(origin: .zero, size: size)
        root.onHover = { [weak self] inside in
            guard let self = self, !self.expanded else { return }
            if self.hovered == inside { return }
            self.hovered = inside
            if inside {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in
                    guard let self = self, self.hovered, !self.expanded else { return }
                    self.expand()
                }
            }
        }
        root.onOpen = { [weak self] in
            guard let self = self, !self.expanded else { return }
            self.expand()
        }
        panel.contentView = root
        window = panel
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            guard let self = self, let panel = self.window else { return }
            if !panel.frame.contains(NSEvent.mouseLocation) {
                self.collapse()
            }
        }
        render()
        panel.makeKeyAndOrderFront(nil)
        panel.orderFrontRegardless()
    }

    func collapse() {
        guard expanded || hovered else { return }
        animationTimer?.invalidate()
        animationTimer = nil
        expanded = false
        hovered = false
        render()
    }

    func expand() {
        guard !expanded else { return }
        expanded = true
        hovered = false
        render(animated: true)
    }

    func render(animated: Bool = false) {
        let size = expanded ? expandedSize() : compactSize()
        guard let screen = NSScreen.main, let panel = window else { return }
        let metrics = displayMetrics(screen: screen)
        panel.setFrame(frameFor(size: size, screen: screen), display: true, animate: false)
        root.frame = NSRect(origin: .zero, size: size)
        root.subviews.forEach { $0.removeFromSuperview() }
        root.wantsLayer = false
        root.hasNotch = metrics.hasNotch
        root.notchWidth = metrics.notchWidth
        root.capDepth = metrics.capDepth
        root.isExpanded = expanded
        root.isHovered = hovered
        root.progress = expanded ? (animated ? 0 : 1) : 0
        root.needsDisplay = true
        textField = nil
        if expanded {
            renderExpanded(size: size)
            setContentAlpha(animated ? 0 : 1)
            if animated { animateExpansion() }
        } else {
            renderCompact(size: size)
        }
    }

    func animateExpansion() {
        animationTimer?.invalidate()
        let startedAt = CACurrentMediaTime()
        let duration: CFTimeInterval = 0.20
        animationTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 60.0, repeats: true) { [weak self] timer in
            guard let self else {
                timer.invalidate()
                return
            }
            let elapsed = CACurrentMediaTime() - startedAt
            let t = min(1, max(0, elapsed / duration))
            self.root.progress = CGFloat(t)
            self.setContentAlpha(CGFloat(max(0, min(1, (t - 0.55) / 0.45))))
            self.root.needsDisplay = true
            if t >= 1 {
                timer.invalidate()
                self.animationTimer = nil
            }
        }
    }

    func setContentAlpha(_ alpha: CGFloat) {
        for view in root.subviews {
            view.alphaValue = alpha
        }
    }

    func compactSize() -> NSSize {
        let metrics = displayMetrics()
        if metrics.hasNotch {
            return NSSize(width: max(330, metrics.notchWidth + 170), height: metrics.capDepth + 28)
        }
        return NSSize(width: 248, height: 36)
    }

    func hoverSize() -> NSSize {
        let metrics = displayMetrics()
        if metrics.hasNotch {
            return NSSize(width: max(370, metrics.notchWidth + 210), height: metrics.capDepth + 32)
        }
        return NSSize(width: 288, height: 42)
    }

    func expandedSize() -> NSSize {
        let metrics = displayMetrics()
        let width = max(620, metrics.notchWidth + 420)
        if request.mode == "text" { return NSSize(width: width, height: notchSafeInset() + 142) }
        if request.mode == "approval" && (request.choices ?? []).count == 2 {
            return NSSize(width: width, height: notchSafeInset() + 146)
        }
        let choiceCount = CGFloat(min(max((request.choices ?? []).count, 1), 5))
        let rowsHeight = choiceCount * rowHeight() + max(0, choiceCount - 1) * rowGap()
        return NSSize(width: width, height: notchSafeInset() + 78 + rowsHeight + 28)
    }

    func frameFor(size: NSSize, screen: NSScreen) -> NSRect {
        NSRect(
            x: notchCenterX(screen: screen) - size.width / 2,
            y: screen.frame.maxY - size.height,
            width: size.width,
            height: size.height
        )
    }

    func renderCompact(size: NSSize) {
        let metrics = displayMetrics()
        if metrics.hasNotch {
            let text = label(text: "HITL", size: 14, weight: .semibold, color: .white)
            text.alignment = .center
            text.frame = NSRect(x: size.width / 2 - 52, y: 13, width: 104, height: 22)
            root.addSubview(text)
            root.addSubview(statusDot(x: size.width / 2 - 66, y: 20, size: 8))
            return
        }

        let dot = statusDot(x: 24, y: 14, size: 8)
        root.addSubview(dot)
        let mark = label(text: "HITL", size: 10, weight: .bold, color: NSColor(calibratedWhite: 0.64, alpha: 1))
        mark.alignment = .center
        mark.frame = NSRect(x: size.width - 68, y: 9, width: 42, height: 18)
        root.addSubview(mark)
    }

    func renderExpanded(size: NSSize) {
        let choices = request.choices ?? []
        if request.mode == "approval" && choices.count == 2 {
            renderApprovalContent(size: size, choices: choices)
            return
        }

        let inset = sideInset()
        let contentTop = size.height - notchSafeInset()
        root.addSubview(statusDot(x: inset, y: contentTop - 18, size: 9))

        let title = label(text: request.title ?? "Agent needs input", size: 16, weight: .semibold, color: .white)
        title.frame = NSRect(x: inset + 18, y: contentTop - 23, width: size.width - inset * 2 - 18, height: 22)
        root.addSubview(title)

        let subtitle = label(text: request.subtitle ?? request.agentName ?? "Local agent", size: 12, weight: .medium, color: NSColor(calibratedWhite: 0.62, alpha: 1))
        subtitle.frame = NSRect(x: inset, y: contentTop - 45, width: size.width - inset * 2, height: 18)
        root.addSubview(subtitle)

        let detailText = request.details ?? request.target ?? ""
        if !detailText.isEmpty {
            let details = label(text: detailText, size: 12, weight: .regular, color: NSColor(calibratedWhite: 0.78, alpha: 1))
            details.frame = NSRect(x: inset, y: contentTop - 66, width: size.width - inset * 2, height: 18)
            root.addSubview(details)
        }

        if request.mode == "text" {
            addTextInput(size: size)
            return
        }

        if choices.isEmpty {
            let note = label(text: "No explicit choices were provided by the client.", size: 12, weight: .medium, color: NSColor(calibratedWhite: 0.72, alpha: 1))
            note.alignment = .center
            note.frame = NSRect(x: sideInset(), y: 66, width: size.width - sideInset() * 2, height: 20)
            root.addSubview(note)
            let b = secondaryButton(title: "Dismiss", action: #selector(passAction))
            b.frame = NSRect(x: size.width / 2 - 48, y: 22, width: 96, height: 34)
            root.addSubview(b)
            return
        }
        addChoiceButtons(choices: choices, size: size)
    }

    func renderApprovalContent(size: NSSize, choices: [String]) {
        let inset = sideInset() + 10
        let contentTop = size.height - notchSafeInset()
        let metaDot = statusDot(x: inset, y: contentTop - 14, size: 7)
        root.addSubview(metaDot)

        let meta = label(text: "Permission Request", size: 13, weight: .medium, color: NSColor(calibratedWhite: 0.48, alpha: 1))
        meta.frame = NSRect(x: inset + 22, y: contentTop - 20, width: size.width - inset * 2, height: 18)
        root.addSubview(meta)

        let warning = label(text: "!", size: 13, weight: .bold, color: NSColor(calibratedRed: 1.0, green: 0.52, blue: 0.08, alpha: 1))
        warning.alignment = .center
        warning.wantsLayer = true
        warning.layer?.cornerRadius = 7
        warning.layer?.borderWidth = 1.2
        warning.layer?.borderColor = NSColor(calibratedRed: 1.0, green: 0.52, blue: 0.08, alpha: 1).cgColor
        warning.frame = NSRect(x: inset, y: contentTop - 50, width: 16, height: 16)
        root.addSubview(warning)

        let actionText = request.target ?? request.details ?? request.title ?? "Agent action"
        let action = label(text: actionText, size: 15, weight: .semibold, color: .white)
        action.font = NSFont.monospacedSystemFont(ofSize: 15, weight: .semibold)
        action.frame = NSRect(x: inset + 28, y: contentTop - 54, width: size.width - inset * 2 - 28, height: 22)
        root.addSubview(action)

        let preview = NSView(frame: NSRect(x: inset, y: 74, width: size.width - inset * 2, height: 42))
        preview.wantsLayer = true
        preview.layer?.cornerRadius = 7
        preview.layer?.backgroundColor = NSColor(calibratedWhite: 1, alpha: 0.055).cgColor
        root.addSubview(preview)

        let line1 = label(text: "12 const verify = (token) =>", size: 11, weight: .regular, color: NSColor(calibratedWhite: 0.48, alpha: 1))
        line1.font = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
        line1.frame = NSRect(x: 16, y: 22, width: preview.frame.width - 32, height: 14)
        preview.addSubview(line1)

        let line2 = label(text: "13 - jwt.verify(token);", size: 11, weight: .regular, color: NSColor(calibratedRed: 1, green: 0.58, blue: 0.58, alpha: 1))
        line2.font = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
        line2.frame = NSRect(x: 16, y: 6, width: preview.frame.width - 32, height: 14)
        preview.addSubview(line2)

        addApprovalButtons(choices: choices, size: size)
    }

    func addApprovalButtons(choices: [String], size: NSSize) {
        let inset = sideInset()
        let gap: CGFloat = 12
        let buttonWidth = (size.width - inset * 2 - gap) / 2
        let y: CGFloat = 24
        for (index, choice) in choices.prefix(2).enumerated() {
            let button = index == 0
                ? secondaryButton(title: choice, action: #selector(choiceAction(_:)))
                : primaryButton(title: choice, action: #selector(choiceAction(_:)))
            button.tag = index
            button.font = NSFont.systemFont(ofSize: 14, weight: .medium)
            button.layer?.cornerRadius = 11
            button.frame = NSRect(x: inset + CGFloat(index) * (buttonWidth + gap), y: y, width: buttonWidth, height: 38)
            root.addSubview(button)
        }
    }

    func addChoiceButtons(choices: [String], size: NSSize) {
        let visible = Array(choices.prefix(5))
        let inset = sideInset()
        if visible.count <= 4 {
            let gap: CGFloat = 10
            let available = size.width - inset * 2 - gap * CGFloat(max(visible.count - 1, 0))
            let buttonWidth = min(150, available / CGFloat(max(visible.count, 1)))
            let totalWidth = buttonWidth * CGFloat(visible.count) + gap * CGFloat(max(visible.count - 1, 0))
            let startX = (size.width - totalWidth) / 2
            for (index, choice) in visible.enumerated() {
                let b = commandButton(title: choice, index: index, action: #selector(choiceAction(_:)))
                b.tag = index
                b.frame = NSRect(x: startX + CGFloat(index) * (buttonWidth + gap), y: 24, width: buttonWidth, height: 38)
                root.addSubview(b)
            }
        } else {
            let rowWidth = size.width - inset * 2
            let firstY = 26 + CGFloat(max(visible.count - 1, 0)) * (rowHeight() + rowGap())
            for (index, choice) in visible.enumerated() {
                let b = commandButton(title: choice, index: index, action: #selector(choiceAction(_:)))
                b.tag = index
                b.frame = NSRect(x: inset, y: firstY - CGFloat(index) * (rowHeight() + rowGap()), width: rowWidth, height: rowHeight())
                root.addSubview(b)
            }
        }
    }

    func addTextInput(size: NSSize) {
        let inset = sideInset()
        let field = NSTextField(frame: NSRect(x: inset, y: 48, width: size.width - inset * 2 - 86, height: 36))
        field.placeholderString = "Type answer"
        field.isBordered = false
        field.focusRingType = .none
        field.font = NSFont.systemFont(ofSize: 13, weight: .regular)
        field.textColor = .white
        field.backgroundColor = NSColor(calibratedWhite: 1, alpha: 0.13)
        field.wantsLayer = true
        field.layer?.cornerRadius = 12
        textField = field
        root.addSubview(field)

        let send = primaryButton(title: "Send", action: #selector(submitTextAction))
        send.frame = NSRect(x: size.width - inset - 74, y: 48, width: 74, height: 36)
        root.addSubview(send)
        window?.makeFirstResponder(field)
    }

    func statusDot(x: CGFloat, y: CGFloat, size: CGFloat) -> NSView {
        let dot = NSView(frame: NSRect(x: x, y: y, width: size, height: size))
        dot.wantsLayer = true
        dot.layer?.cornerRadius = size / 2
        dot.layer?.backgroundColor = riskColor().cgColor
        return dot
    }

    func label(text: String, size: CGFloat, weight: NSFont.Weight, color: NSColor) -> NSTextField {
        let field = NSTextField(labelWithString: text)
        field.font = NSFont.systemFont(ofSize: size, weight: weight)
        field.textColor = color
        field.lineBreakMode = .byTruncatingTail
        return field
    }

    func commandButton(title: String, index: Int, action: Selector) -> NSButton {
        let button = secondaryButton(title: title, action: action)
        button.alignment = .center
        button.font = NSFont.systemFont(ofSize: 13, weight: .medium)
        button.contentTintColor = .white
        button.layer?.cornerRadius = 12
        button.layer?.backgroundColor = NSColor(calibratedWhite: 1, alpha: 0.12).cgColor
        button.layer?.borderColor = NSColor(calibratedWhite: 1, alpha: 0.10).cgColor
        button.layer?.borderWidth = 0.8
        button.cell?.lineBreakMode = .byTruncatingTail
        return button
    }

    func secondaryButton(title: String, action: Selector) -> NSButton {
        let button = NSButton(title: title, target: self, action: action)
        button.isBordered = false
        button.wantsLayer = true
        button.layer?.cornerRadius = 16
        button.layer?.backgroundColor = NSColor(calibratedWhite: 1, alpha: 0.13).cgColor
        button.layer?.borderColor = NSColor(calibratedWhite: 1, alpha: 0.08).cgColor
        button.layer?.borderWidth = 0.8
        button.font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        button.contentTintColor = NSColor(calibratedWhite: 0.92, alpha: 1)
        return button
    }

    func primaryButton(title: String, action: Selector) -> NSButton {
        let button = secondaryButton(title: title, action: action)
        button.contentTintColor = NSColor(calibratedWhite: 0.04, alpha: 1)
        button.layer?.backgroundColor = NSColor(calibratedWhite: 0.92, alpha: 1).cgColor
        return button
    }

    func riskColor() -> NSColor {
        switch request.risk {
        case "high":
            return NSColor(calibratedRed: 0.95, green: 0.45, blue: 0.45, alpha: 1)
        case "low":
            return NSColor(calibratedRed: 0.40, green: 0.84, blue: 0.60, alpha: 1)
        default:
            return NSColor(calibratedRed: 0.94, green: 0.70, blue: 0.35, alpha: 1)
        }
    }

    func displayMetrics(screen: NSScreen? = NSScreen.main) -> (hasNotch: Bool, notchWidth: CGFloat, capDepth: CGFloat) {
        guard let screen else { return (false, 190, 42) }
        if #available(macOS 12.0, *) {
            let topInset = screen.safeAreaInsets.top
            var width: CGFloat = 190
            if let left = screen.auxiliaryTopLeftArea,
               let right = screen.auxiliaryTopRightArea,
               !left.isEmpty,
               !right.isEmpty,
               right.minX > left.maxX {
                width = right.minX - left.maxX
            }
            let hasNotch = topInset > 0 && width > 80
            return (hasNotch, width, hasNotch ? min(max(topInset, 34), 64) : 34)
        }
        return (false, 190, 34)
    }

    func notchCenterX(screen: NSScreen) -> CGFloat {
        if #available(macOS 12.0, *) {
            if let left = screen.auxiliaryTopLeftArea,
               let right = screen.auxiliaryTopRightArea,
               !left.isEmpty,
               !right.isEmpty,
               right.minX > left.maxX {
                return (left.maxX + right.minX) / 2
            }
        }
        return screen.frame.midX
    }

    func notchSafeInset() -> CGFloat {
        let metrics = displayMetrics()
        return metrics.hasNotch ? metrics.capDepth + 34 : 42
    }
    func sideInset() -> CGFloat { 28 }
    func rowHeight() -> CGFloat { 38 }
    func rowGap() -> CGFloat { 8 }

    @objc func choiceAction(_ sender: NSButton) {
        let choices = request.choices ?? []
        let value = sender.tag >= 0 && sender.tag < choices.count ? choices[sender.tag] : sender.title
        finish(action: request.mode == "approval" ? "choose" : "answer", value: value, index: sender.tag)
    }

    @objc func submitTextAction() {
        finish(action: "answer", value: textField?.stringValue ?? "", index: nil)
    }

    @objc func passAction() {
        finish(action: "pass")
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
`;
}
