import XCTest

/// Runner for `talkover serve --platform ios`.
/// Polls the server for commands and runs them with VoiceOver (XCUIVoiceOverService, iOS 27+).
final class TalkoverTests: XCTestCase {
    @MainActor
    func testBridge() throws {
        guard let base = ProcessInfo.processInfo.environment["TALKOVER_BRIDGE"] else {
            throw XCTSkip("Set TEST_RUNNER_TALKOVER_BRIDGE (talkover serve does this).")
        }
        let vo = XCUIDevice.shared.voiceOverService
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        defer { try? vo.disable() }

        while true {
            let cmd = try Bridge.get("\(base)/command")
            let id = cmd["id"] as? Int ?? -1
            let op = cmd["op"] as? String ?? ""
            var reply: [String: Any] = ["id": id]
            do {
                switch op {
                case "hello": break
                case "enable": if !vo.isEnabled { try vo.enable() }
                case "open":
                    // Load the page with VoiceOver off, then turn it on: VoiceOver's first focus then lands in
                    // the web content. Opening with VoiceOver on leaves focus on Safari's address bar.
                    if vo.isEnabled { try vo.disable() }
                    safari.open(URL(string: cmd["url"] as? String ?? "about:blank")!)
                    _ = safari.webViews.firstMatch.waitForExistence(timeout: 30)
                    sleep(2)
                    try vo.enable()
                    sleep(3)
                    reply["speech"] = try? vo.currentSpeech().utterance
                case "next": reply["speech"] = try vo.moveForward().utterance
                case "previous": reply["speech"] = try vo.moveBackward().utterance
                case "in": reply["speech"] = try vo.moveIn().utterance
                case "out": reply["speech"] = try vo.moveOut().utterance
                case "current": reply["speech"] = try vo.currentSpeech().utterance
                case "activate":
                    // Experimental: a synthesized double-tap while VoiceOver is on.
                    safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).doubleTap()
                    sleep(1)
                    reply["speech"] = try? vo.currentSpeech().utterance
                case "stop":
                    try? vo.disable()
                    try Bridge.post("\(base)/result", reply)
                    return
                default: reply["error"] = "unknown op \(op)"
                }
            } catch {
                reply["error"] = "\(error)"
            }
            try Bridge.post("\(base)/result", reply)
        }
    }
}

/// Minimal blocking HTTP helpers (the test body runs on the main actor; URLSession calls back on its own queue).
enum Bridge {
    static func get(_ url: String) throws -> [String: Any] {
        var req = URLRequest(url: URL(string: url)!)
        req.timeoutInterval = 3600
        return try send(req)
    }
    static func post(_ url: String, _ body: [String: Any]) throws {
        var req = URLRequest(url: URL(string: url)!)
        req.httpMethod = "POST"
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        _ = try send(req)
    }
    private static func send(_ req: URLRequest) throws -> [String: Any] {
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var result: Result<Data, Error> = .failure(URLError(.unknown))
        URLSession.shared.dataTask(with: req) { data, _, error in
            result = error.map { .failure($0) } ?? .success(data ?? Data())
            done.signal()
        }.resume()
        done.wait()
        let data = try result.get()
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }
}
