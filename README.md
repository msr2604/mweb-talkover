# mweb-talkover

Run real phone screen readers on a web page and record exactly what they say.

- **Android:** TalkBack in Chrome on the Android emulator.
- **iOS:** VoiceOver in Safari on the iOS Simulator.

No physical phone needed. `talkover` is a [W3C AT Driver](https://w3c.github.io/at-driver/) server: any AT Driver client sends "move to next item" and gets back the screen reader's speech as `interaction.capturedOutput` events. The same client script works on both platforms.

Status: early prototype.

## Quick start

```bash
npm install
python3 -m http.server 8770 --bind 0.0.0.0 --directory fixtures &   # a test page

# Android (emulator running, one-time setup below done)
node src/cli.js serve --platform android
node examples/walk.mjs http://10.0.2.2:8770/checkbox.html 9

# iOS (one-time build below done)
node src/cli.js serve --platform ios --udid <simulator-udid>
node examples/walk.mjs http://localhost:8770/checkbox.html 9
```

Real output from the checkbox fixture (USWDS checkboxes, then native ones):

```
TalkBack 17.0 / Chrome 145                         VoiceOver / Safari, iOS 27.2
next: Apple. Check box | [hint] Double-tap...      next: Apple Checkbox unchecked Double tap to toggle setting.
next: Apple                                        next: Pear Checkbox checked Double tap to toggle setting.
next: checked. Pear. Check box | [hint] ...        next: Native fruit Form start
next: Pear                                         next: Plum Checkbox unchecked ...
next: Native fruit
next: Plum. Check box | [hint] ...
```

## Protocol

Standard AT Driver over WebSocket at `ws://127.0.0.1:4382/session`.

| Message | Notes |
|---|---|
| `session.new` | One session at a time. `alwaysMatch.atName` / `platformName` are checked if given. Returns `atName`, `atVersion`, `platformName`, plus `talkover:browser`, `talkover:device`. Starts the screen reader. Closing the socket stops it. |
| `settings.*` | No settings are exposed yet (empty lists). |
| `interaction.userIntent` | `pressKeys` returns `cannot simulate keyboard interaction` (phones are touch-first). Extension intents below. |
| `interaction.capturedOutput` (event) | `{ data }` for each spoken string. Android usage hints carry `"talkover:hint": true`. |

Extension intents (`interaction.userIntent { name, ... }`). `next`, `previous` and `activate` match intents the AT Driver group is drafting (w3c/at-driver#103):

| Intent | TalkBack | VoiceOver |
|---|---|---|
| `talkover:next` | swipe right | `moveForward()` |
| `talkover:previous` | swipe left | `moveBackward()` |
| `talkover:activate` | double-tap | double-tap (experimental) |
| `talkover:gesture` `{gesture, x?, y?}` | `swipeRight/Left/Up/Down`, `tap`, `doubleTap` | `swipeRight/Left`, `doubleTap` |

Optional `settleMs` (Android, default 1200) is how long to wait for speech after a gesture.

Extension command: `talkover:browser.navigate { url }` opens the URL in Chrome / Safari.

## How it works

| | Android | iOS |
|---|---|---|
| Gestures | Touch events through the emulator console's virtual touchscreen (`event mouse`). `adb shell input` is ignored while TalkBack is on. Swipes are 8 steps × 40 ms; faster ones are dropped. | `XCUIDevice.shared.voiceOverService` (Xcode 27+), run by a long-lived XCUITest (`ios/TalkoverUITests`) that polls the server over HTTP. |
| Speech | TalkBack verbose log in logcat (`Actors: act() ... action=SPEAK text="..."`). The stream is read unfiltered: logcat tag/regex filters drop TalkBack's lines. | `Output.utterance` returned by each move. |

## One-time setup

**Android** (do this with TalkBack **off**, when plain adb taps still work):
1. Chrome: finish the first-run screens (stay signed out).
2. TalkBack settings → Advanced settings → Developer settings → Log output level → **VERBOSE**.
3. `adb shell pm grant com.google.android.marvin.talkback android.permission.POST_NOTIFICATIONS` (stops a popup that blocks the screen).

Boot the emulator with snapshot saves on, or these settings may be lost.

**iOS** (Xcode 27+, iOS 27+ simulator):
```bash
cd ios
xcodebuild build-for-testing -project Talkover.xcodeproj -scheme Talkover -destination "id=<sim-udid>" -derivedDataPath dd
```
`talkover serve --platform ios` then runs the built test for you. The first session can take a minute to start.

## Test pages

`fixtures/` holds small pages that put a design-system component next to the plain HTML version. The emulator reaches the Mac at `10.0.2.2`; the simulator uses `localhost`.

`android/ui_dump.sh` prints on-screen text (useful only with TalkBack off).

## Results

See `results/`.

## Limits

- iOS: VoiceOver service has no double-tap or rotor; `talkover:activate` uses a synthesized double-tap and is untested. VoiceOver is turned on after each page load so focus starts in the page, not the address bar.
- Android: emulator only (the console touchscreen is emulator-only).
- No settings (speech rate, verbosity) yet.
- Tested with TalkBack 17.0, Chrome 145, Android 17 emulator; VoiceOver on iOS 27.2 Simulator, Safari.

## Development

```bash
node --test test/
```
