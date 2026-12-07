import XCTest

/// The iOS half of `talkover serve --platform ios`.
///
/// Apple's VoiceOver automation (`XCUIDevice.shared.voiceOverService`, Xcode 27+) only runs inside
/// a UI test, so this "test" is a loop: ask the server for a command, run it, send back the result.
/// See src/ios/bridge.js for the other side.
final class TalkoverTests: XCTestCase {
    @MainActor
    func testBridge() throws {
        guard let base = ProcessInfo.processInfo.environment["TALKOVER_BRIDGE"] else {
            throw XCTSkip("Started by `talkover serve --platform ios`, which sets TEST_RUNNER_TALKOVER_BRIDGE.")
        }
        let voiceOver = XCUIDevice.shared.voiceOverService
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        defer { try? voiceOver.disable() }

        while true {
            let command = try Bridge.get("\(base)/command")
            var reply: [String: Any] = ["id": command["id"] as? Int ?? -1]
            let op = command["op"] as? String ?? ""
            do {
                switch op {
                case "hello":
                    break
                case "open":
                    // Load the page with VoiceOver off, then turn it on. That way VoiceOver's first focus
                    // lands in the page. If VoiceOver is on while Safari opens, focus sits on the address bar.
                    if voiceOver.isEnabled { try voiceOver.disable() }
                    guard let url = URL(string: command["url"] as? String ?? "") else { throw BridgeError.badURL }
                    safari.open(url)
                    _ = safari.webViews.firstMatch.waitForExistence(timeout: 30)
                    sleep(2)
                    try voiceOver.enable()
                    sleep(3)
                    reply["speech"] = try? voiceOver.currentSpeech().utterance
                case "next":
                    try requireOn(voiceOver)
                    reply["speech"] = try voiceOver.moveForward().utterance
                case "previous":
                    try requireOn(voiceOver)
                    reply["speech"] = try voiceOver.moveBackward().utterance
                case "stop":
                    try? voiceOver.disable()
                    try Bridge.post("\(base)/result", reply)
                    return
                default:
                    reply["error"] = "unknown op \(op)"
                }
            } catch {
                reply["error"] = "\(error)"
            }
            try Bridge.post("\(base)/result", reply)
        }
    }

    private func requireOn(_ voiceOver: XCUIVoiceOverService) throws {
        if !voiceOver.isEnabled { throw BridgeError.notStarted }
    }
}

enum BridgeError: Error, CustomStringConvertible {
    case badURL, notStarted
    var description: String {
        switch self {
        case .badURL: return "bad url"
        case .notStarted: return "VoiceOver is off: open a page first (talkover:browser.navigate)"
        }
    }
}

/// Blocking HTTP helpers. The test body runs on the main actor; URLSession calls back on its own queue.
enum Bridge {
    static func get(_ url: String) throws -> [String: Any] {
        var request = URLRequest(url: URL(string: url)!)
        request.timeoutInterval = 3600 // long poll: wait for the next command
        return try send(request)
    }

    static func post(_ url: String, _ body: [String: Any]) throws {
        var request = URLRequest(url: URL(string: url)!)
        request.httpMethod = "POST"
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        _ = try send(request)
    }

    private static func send(_ request: URLRequest) throws -> [String: Any] {
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var result: Result<Data, Error> = .failure(URLError(.unknown))
        URLSession.shared.dataTask(with: request) { data, _, error in
            result = error.map { .failure($0) } ?? .success(data ?? Data())
            done.signal()
        }.resume()
        done.wait()
        let data = try result.get()
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }
}
