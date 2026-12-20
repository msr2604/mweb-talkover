import XCTest

/// The iOS half of `talkover serve --platform ios`.
///
/// Apple's VoiceOver automation (`XCUIDevice.shared.voiceOverService`, Xcode 27+) only runs inside
/// a UI test, so this "test" is a loop: ask the server for a command, run it, send back the result.
/// See src/ios/bridge.js for the other side.
final class TalkoverTests: XCTestCase {
    /// The last speech the server knows about.
    @MainActor private var lastSpeech: String?

    @MainActor
    func testBridge() throws {
        guard let base = ProcessInfo.processInfo.environment["TALKOVER_BRIDGE"] else {
            throw XCTSkip("Started by `talkover serve --platform ios`, which sets TEST_RUNNER_TALKOVER_BRIDGE.")
        }
        let voiceOver = XCUIDevice.shared.voiceOverService
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        defer { try? voiceOver.disable() }

        while true {
            // While waiting, listen: VoiceOver also speaks on its own, for example when a live region changes.
            let waiting = Bridge.start(Bridge.request("\(base)/command"))
            while !waiting.isDone(within: 0.2) { try reportNews(voiceOver, base) }
            let command = try waiting.json()
            try reportNews(voiceOver, base) // said just before this command, so it must not be lost or mixed up with it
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
                    // Close Safari first. It opens each page in a new tab, and VoiceOver would go on
                    // reading announcements from the pages in the old ones.
                    safari.terminate()
                    safari.open(url)
                    let page = safari.webViews.firstMatch
                    guard page.waitForExistence(timeout: 30) else { throw BridgeError.noPage(url) }
                    sleep(2)
                    try voiceOver.enable()
                    sleep(3)
                    // Don't look at the page's elements before this point: if XCUITest reads the page before VoiceOver does,
                    // VoiceOver says it differently (heading levels are missing, texts are doubled).
                    let speech = try voiceOver.currentSpeech().utterance
                    if speech.contains("Safari can’t open the page") { throw BridgeError.noPage(url) }
                    reply["speech"] = speech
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
            if let speech = reply["speech"] as? String { lastSpeech = speech }
            try Bridge.post("\(base)/result", reply)
        }
    }

    /// `currentSpeech()` returns the last thing VoiceOver said, announcements included. If it changed, tell the server.
    @MainActor
    private func reportNews(_ voiceOver: XCUIVoiceOverService, _ base: String) throws {
        guard voiceOver.isEnabled, let speech = try? voiceOver.currentSpeech().utterance, speech != lastSpeech else { return }
        lastSpeech = speech
        try Bridge.post("\(base)/speech", ["speech": speech])
    }

    private func requireOn(_ voiceOver: XCUIVoiceOverService) throws {
        if !voiceOver.isEnabled { throw BridgeError.notStarted }
    }
}

enum BridgeError: Error, CustomStringConvertible {
    case badURL, notStarted, noPage(URL), refused(Int)
    var description: String {
        switch self {
        case .badURL: return "bad url"
        case .noPage(let url): return "Safari could not open \(url)"
        case .refused(let status): return "the server answered HTTP \(status)"
        case .notStarted: return "VoiceOver is off: open a page first (talkover:browser.navigate)"
        }
    }
}

/// Small HTTP helpers. The test body runs on the main actor; URLSession calls back on its own queue.
enum Bridge {
    static func request(_ url: String) -> URLRequest {
        var request = URLRequest(url: URL(string: url)!)
        request.timeoutInterval = 3600 // long poll: wait for the next command
        return request
    }

    static func post(_ url: String, _ body: [String: Any]) throws {
        var request = request(url)
        request.httpMethod = "POST"
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        _ = try start(request).json()
    }

    static func start(_ request: URLRequest) -> Call {
        let call = Call()
        URLSession.shared.dataTask(with: request) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if let error { call.finish(.failure(error)) }
            else if status != 200 { call.finish(.failure(BridgeError.refused(status))) } // a newer session took over
            else { call.finish(.success(data ?? Data())) }
        }.resume()
        return call
    }

    /// A request on its way. `finish` is called once, before anyone can read `result`.
    final class Call: @unchecked Sendable {
        private let done = DispatchSemaphore(value: 0)
        private var finished = false // only touched by the waiting side
        private var result: Result<Data, Error> = .failure(URLError(.unknown))

        func finish(_ result: Result<Data, Error>) { self.result = result; done.signal() }

        func isDone(within seconds: Double) -> Bool {
            if !finished { finished = done.wait(timeout: .now() + seconds) == .success }
            return finished
        }

        func json() throws -> [String: Any] {
            while !isDone(within: 60) {}
            let data = try result.get()
            return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        }
    }
}
