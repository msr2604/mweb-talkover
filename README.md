# mweb-talkover

Run real phone screen readers on a web page and record exactly what they say.

- **Android:** TalkBack in Chrome on the Android emulator.
- **iOS:** VoiceOver in Safari on the iOS Simulator.

No physical phone needed. The output is a text transcript of each swipe and what the screen reader spoke, so you can compare a component against plain HTML and spot problems.

Status: early prototype (pilot run 2026-12-06).

## How it works

| | Android | iOS |
|---|---|---|
| Screen reader | TalkBack (Play Store emulator image) | VoiceOver (iOS 27+ Simulator) |
| Gestures | Touch events sent through the emulator console's virtual touchscreen. `adb shell input` is ignored while TalkBack is on. | `XCUIDevice.shared.voiceOverService` (`moveForward()`, `moveBackward()`, ...), new in Xcode 27 |
| Speech | TalkBack verbose log in logcat (`Actors: act() ... action=SPEAK text="..."`) | `Output.utterance` returned by each move |

## Android

One-time setup per emulator (do this with TalkBack **off**, when plain adb taps still work):
1. Chrome: finish the first-run screens.
2. TalkBack settings → Advanced settings → Developer settings → Log output level → **VERBOSE**.
3. `adb shell pm grant com.google.android.marvin.talkback android.permission.POST_NOTIFICATIONS` (stops a permission popup that blocks the screen).

Run:
```bash
emulator -avd <avd> -no-window -no-audio &
adb shell am start -a android.intent.action.VIEW -d http://10.0.2.2:8770/checkbox.html com.android.chrome
adb shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService
adb shell settings put secure accessibility_enabled 1
python3 android/talkback.py next 10   # swipe right 10 times, print what TalkBack said
python3 android/talkback.py dtap      # double-tap the focused item
```
`android/ui_dump.sh` prints on-screen text (useful only with TalkBack off).

## iOS

Needs Xcode 27+ and an iOS 27+ simulator.
```bash
cd ios
xcodebuild build-for-testing -project Talkover.xcodeproj -scheme Talkover -destination "id=<sim-udid>" -derivedDataPath dd
TEST_RUNNER_TALKOVER_URL=http://localhost:8770/checkbox.html \
  xcodebuild test-without-building -project Talkover.xcodeproj -scheme Talkover -destination "id=<sim-udid>" -derivedDataPath dd
```
Transcript lines are printed as `VO_<n>: ...`.

## Test pages

`fixtures/` holds small pages that put a design-system component next to the plain HTML version. Serve them with any static server, for example `python3 -m http.server 8770 --directory fixtures`. The emulator reaches the Mac at `10.0.2.2`; the simulator uses `localhost`.

## Results

See `results/`.

## Limits

- VoiceOver service has no double-tap or rotor yet; act with normal XCUITest taps, then read again.
- Swipes faster than ~300 ms are dropped by the emulator path.
- Tested with TalkBack 17.0, Chrome 145, Android 17 emulator; VoiceOver on iOS 27.2 Simulator, Safari.
