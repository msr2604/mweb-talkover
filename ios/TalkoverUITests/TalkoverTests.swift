import XCTest

final class TalkoverTests: XCTestCase {
    @MainActor
    func testCheckboxPage() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        // Page under test: set TEST_RUNNER_TALKOVER_URL when running xcodebuild.
        let target = ProcessInfo.processInfo.environment["TALKOVER_URL"] ?? "http://localhost:8770/checkbox.html"
        safari.open(URL(string: target)!)
        let loaded = safari.staticTexts["Pilot start"].waitForExistence(timeout: 30)
        print("PAGE_LOADED: \(loaded)")
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.lifetime = .keepAlways; add(shot)

        let vo = XCUIDevice.shared.voiceOverService
        try vo.enable()
        defer { try? vo.disable() }
        print("VO_ENABLED: \(vo.isEnabled)")
        sleep(3)
        do { print("VO_CURRENT: \(try vo.currentSpeech().utterance)") } catch { print("VO_CURRENT_ERR: \(error)") }
        for i in 0..<30 {
            do { print("VO_\(i): \(try vo.moveForward().utterance)") }
            catch { print("VO_\(i)_ERR: \(error)") }
        }
        let shot2 = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot2.lifetime = .keepAlways; add(shot2)
    }
}
