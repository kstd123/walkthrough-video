import XCTest

// The UI test host passes a per-run plan without packaging it in the installed runner.
private struct Plan: Decodable {
    let app: String
    let steps: [Step]
    let denied: String
}

private struct Step: Decodable {
    let action: String
    let target: String
    let expect: String
    let text: String?
    let direction: String?
}

private struct Box: Encodable {
    let x, y, w, h: CGFloat
    init(_ rect: CGRect) {
        (x, y, w, h) = (rect.minX, rect.minY, rect.width, rect.height)
    }
}

private struct Receipt: Encodable {
    let start, action, until, end: TimeInterval
    let target, result: Box
}

private struct Trace: Encodable {
    let width, height: CGFloat
    let startedAt, duration: TimeInterval
    let receipts: [Receipt]
}

private struct RecordingError: Error, CustomStringConvertible {
    let description: String
    init(_ reason: String) { description = "WV: " + reason }
}

final class Walkthrough: XCTestCase {
    @MainActor
    func testCapture() throws {
        continueAfterFailure = false
        let encoded = ProcessInfo.processInfo.environment["WV_UI_PLAN"]
        guard let encoded, let payload = Data(base64Encoded: encoded) else {
            throw RecordingError("Missing iOS recording plan.")
        }
        let plan = try JSONDecoder().decode(Plan.self, from: payload)
        let denied = try NSRegularExpression(pattern: plan.denied, options: [.caseInsensitive])
        let interrupt = addUIInterruptionMonitor(withDescription: "Stop on interruptions") { _ in
            XCTFail("WV: Unexpected system interruption.")
            return true
        }
        defer { removeUIInterruptionMonitor(interrupt) }
        let app = XCUIApplication(bundleIdentifier: plan.app)
        app.activate()
        guard app.wait(for: .runningForeground, timeout: 8) else {
            throw RecordingError("Target app is unavailable.")
        }
        let viewport = app.frame
        guard viewport.origin == .zero, viewport.width > 0, viewport.height > 0 else {
            throw RecordingError("Use a full screen app.")
        }
        let orientation = XCUIDevice.shared.orientation
        let startedAt = Date().timeIntervalSince1970
        let beginning = ProcessInfo.processInfo.systemUptime
        func now() -> TimeInterval { ProcessInfo.processInfo.systemUptime - beginning }
        func guardApp() throws {
            guard app.state == .runningForeground, XCUIDevice.shared.orientation == orientation,
                  app.frame == viewport, !app.alerts.firstMatch.exists, !app.secureTextFields.firstMatch.exists
            else { throw RecordingError("App changed or sensitive content is visible.") }
        }
        func match(_ key: String, timeout: TimeInterval = 0) throws -> XCUIElement? {
            let parts = key.split(separator: ":", maxSplits: 1)
            guard parts.count == 2, parts[0] == "id" || parts[0] == "text"
                else { throw RecordingError("Invalid selector.") }
            let predicate = NSPredicate(format: parts[0] == "id" ? "identifier == %@" : "label == %@", String(parts[1]))
            let query = app.descendants(matching: .any).matching(predicate)
            if timeout > 0 && !query.firstMatch.exists && !query.firstMatch.waitForExistence(timeout: timeout) { return nil }
            let count = query.count
            guard count <= 1 else { throw RecordingError("Ambiguous selector.") }
            guard count == 1 else { return nil }
            let element = query.element
            guard element.isHittable, !element.frame.isEmpty, viewport.contains(element.frame)
                else { throw RecordingError("Offscreen or obscured element.") }
            return element
        }
        func guardAction(_ element: XCUIElement) throws {
            let description = [element.label, element.identifier, element.title]
                .joined(separator: " ").precomposedStringWithCompatibilityMapping
                .replacingOccurrences(of: #"[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: #"([a-z])([A-Z])"#, with: "$1 $2", options: .regularExpression)
                .replacingOccurrences(of: #"[-_]"#, with: " ", options: .regularExpression)
            guard element.isEnabled, element.elementType != .secureTextField,
                  denied.firstMatch(in: description, range: NSRange(description.startIndex..., in: description)) == nil
                else { throw RecordingError("Unsafe or disabled iOS control.") }
        }

        try guardApp()
        let anchor = XCTAttachment(data: app.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        anchor.name = "wv-anchor.png"
        anchor.lifetime = .keepAlways
        add(anchor)
        var receipts = [Receipt]()
        Thread.sleep(forTimeInterval: 0.65)
        for step in plan.steps {
            let start = now()
            try guardApp()
            guard let element = try match(step.target, timeout: 4) else { throw RecordingError("Target missing.") }
            guard try match(step.expect) == nil else { throw RecordingError("Expected result already visible.") }
            try guardAction(element)
            let target = Box(element.frame)
            try guardApp()
            let action = now()
            switch step.action {
            case "tap":
                element.tap()
            case "swipe":
                let offset: CGVector
                switch step.direction {
                case "up": offset = CGVector(dx: 0, dy: -0.3)
                case "down": offset = CGVector(dx: 0, dy: 0.3)
                case "left": offset = CGVector(dx: -0.3, dy: 0)
                case "right": offset = CGVector(dx: 0.3, dy: 0)
                default: throw RecordingError("Unsupported swipe.")
                }
                let a = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5-offset.dx, dy: 0.5-offset.dy))
                let b = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5+offset.dx, dy: 0.5+offset.dy))
                a.press(forDuration: 0.08, thenDragTo: b)
            case "type":
                guard let text = step.text, [.textField, .textView, .searchField].contains(element.elementType)
                    else { throw RecordingError("Expected editable field.") }
                element.tap()
                try guardApp()
                try guardAction(element)
                element.typeText(text)
            default:
                throw RecordingError("Unsupported mobile action.")
            }
            let until = now()
            try guardApp()
            guard let result = try match(step.expect, timeout: 6) else {
                throw RecordingError("Missing iOS result. No action was replayed.")
            }
            receipts.append(Receipt(start: start, action: action, until: until, end: now(),
                                    target: target, result: Box(result.frame)))
        }
        Thread.sleep(forTimeInterval: 1.2)
        try guardApp()
        let trace = Trace(width: viewport.width, height: viewport.height, startedAt: startedAt,
                          duration: now(), receipts: receipts)
        let attachment = XCTAttachment(data: try JSONEncoder().encode(trace), uniformTypeIdentifier: "public.json")
        attachment.name = "wv-trace.json"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
