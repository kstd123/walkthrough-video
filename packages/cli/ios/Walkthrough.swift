import XCTest
import Darwin

// The UI test host passes a per-run plan without packaging it in the installed runner.
private struct Plan: Decodable {
    let app: String
    let steps: [Step]
    let denied: String
    let observe: Observation?
}

private struct Observation: Decodable {
    let text: String
    let detail: String?
    let marker: String
    let channel: DetailChannel?
}

private struct DetailChannel: Decodable {
    let port: UInt16
    let request: String
    let grant: String

    #if targetEnvironment(simulator)
    // Only talk to the companion process on the host loopback interface.
    // A stale response, timeout, short read or cancellation denies the tap.
    func confirm(observedAt: TimeInterval) throws {
        let denied = RecordingError("Sender did not confirm the detail action.")
        guard port >= 1024, UUID(uuidString: request) != nil,
              UUID(uuidString: grant) != nil, request != grant else { throw denied }
        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { throw denied }
        defer { Darwin.close(fd) }
        var timeout = timeval(tv_sec: 12, tv_usec: 0)
        var on: Int32 = 1
        guard setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size)) == 0,
              setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size)) == 0
            else { throw denied }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = port.bigEndian
        address.sin_addr.s_addr = UInt32(INADDR_LOOPBACK).bigEndian
        let connected = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard connected == 0 else { throw denied }
        let message = Data("\(request) \(Int64((observedAt * 1000).rounded()))\n".utf8)
        let written = message.withUnsafeBytes { Darwin.send(fd, $0.baseAddress, $0.count, 0) }
        guard written == message.count else { throw denied }
        var reply = Data(count: grant.utf8.count)
        let received = reply.withUnsafeMutableBytes { Darwin.recv(fd, $0.baseAddress, $0.count, MSG_WAITALL) }
        guard received == reply.count, reply == Data(grant.utf8) else { throw denied }
    }
    #endif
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
        if plan.observe == nil { app.activate() }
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
        if let observer = plan.observe {
            #if targetEnvironment(simulator)
            guard plan.steps.isEmpty else { throw RecordingError("Unexpected active steps.") }
            // A row may repeat its child's label. In a single ancestor chain,
            // the matching descendants are exactly 0, 1, ... from leaf to
            // root. Two sibling matches both have zero, even if they overlap.
            func findLabel(_ text: String, tapping: Bool = false) throws -> XCUIElement? {
                let excluded: [XCUIElement.ElementType] = [.textField, .secureTextField, .textView, .searchField]
                let predicate = NSPredicate(format: "label CONTAINS[c] %@ AND NOT (elementType IN %@)",
                                            text, excluded.map { NSNumber(value: $0.rawValue) })
                let matches = app.descendants(matching: .any).matching(predicate)
                let candidates = matches.allElementsBoundByIndex
                guard !candidates.isEmpty else { return nil }
                guard candidates.count <= 16 else { throw RecordingError("Ambiguous observation.") }
                let element: XCUIElement
                if candidates.count == 1 {
                    element = matches.element
                } else {
                    let chain = candidates.map { candidate in
                        (element: candidate, frame: candidate.frame,
                         nested: candidate.descendants(matching: .any).matching(predicate).count)
                    }.sorted { $0.nested < $1.nested }
                    var controls = 0
                    for (index, item) in chain.enumerated() {
                        let label = item.element.label
                        guard item.nested == index, !item.frame.isEmpty,
                              index == 0 || item.frame.insetBy(dx: -1, dy: -1).contains(chain[index - 1].frame),
                              let hit = label.range(of: text, options: .caseInsensitive),
                              label.range(of: text, options: .caseInsensitive, range: hit.upperBound..<label.endIndex) == nil
                            else { throw RecordingError("Ambiguous observation.") }
                        if tapping {
                            try guardAction(item.element)
                            if [.button, .link, .cell].contains(item.element.elementType) { controls += 1 }
                        }
                    }
                    guard !tapping || controls == 1 else { throw RecordingError("Ambiguous detail control.") }
                    element = chain[0].element
                }
                guard element.isHittable, !element.frame.isEmpty, viewport.contains(element.frame)
                    else { throw RecordingError("Obscured observation.") }
                return element
            }
            func awaitLabel(_ text: String, timeout: TimeInterval) throws -> XCUIElement {
                let deadline = now() + timeout
                while now() < deadline {
                    try guardApp()
                    if let element = try findLabel(text) { return element }
                    Thread.sleep(forTimeInterval: 0.24)
                }
                throw RecordingError("Observation timed out.")
            }
            try guardApp()
            guard try findLabel(observer.text) == nil else { throw RecordingError("Stale observation.") }
            let armed = now()
            XCTContext.runActivity(named: observer.marker) { _ in
                NSLog("%@", observer.marker)
            }
            let found = try awaitLabel(observer.text, timeout: 35)
            let observed = Box(found.frame)
            receipts.append(Receipt(start: 0, action: armed, until: armed, end: now(),
                                    target: observed, result: observed))
            if let detail = observer.detail {
                let start = now()
                guard let channel = observer.channel else { throw RecordingError("Missing sender confirmation.") }
                Thread.sleep(forTimeInterval: 1.1)
                try channel.confirm(observedAt: startedAt + start)
                try guardApp()
                guard try findLabel(detail) == nil, let button = try findLabel(observer.text, tapping: true)
                    else { throw RecordingError("Missing action or stale detail.") }
                try guardAction(button)
                let target = Box(button.frame)
                let action = now()
                button.tap()
                let until = now()
                let result = try awaitLabel(detail, timeout: 7)
                receipts.append(Receipt(start: start, action: action, until: until, end: now(),
                                        target: target, result: Box(result.frame)))
            }
            #else
            throw RecordingError("Observation requires a simulator.")
            #endif
        }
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
