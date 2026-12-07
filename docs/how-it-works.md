# 🧩 How it works

## Why this exists

- Automated checkers (axe, Lighthouse) read the code. They can't tell you what a screen reader actually **says**.
- Desktop screen readers can already be automated. Phone screen readers on the **mobile web** could not.
- Design-system teams want proof from real assistive tech before they change a component.

## Overview

```mermaid
flowchart LR
    you["🧑‍💻 Your script<br/>(any AT Driver client)"]
    server["🖥️ talkover server"]
    tb["🤖 TalkBack<br/>Android emulator"]
    vo["🍎 VoiceOver<br/>iOS Simulator"]
    you -- "next, previous..." --> server
    server -- "what was said" --> you
    server -- "swipes" --> tb
    server -- "move commands" --> vo
    tb -- "speech log" --> server
    vo -- "speech" --> server
```

## The code

The server doesn't know anything about phones. It speaks AT Driver and hands the real work to a **backend**: one for Android, one for iOS.

```mermaid
flowchart TB
    cli["cli.js<br/>reads flags, picks a backend"]
    server["server.js<br/>WebSocket + one session"]
    commands["commands.js<br/>what each command does"]
    intents["intents.js<br/>next → swipe right ..."]
    backend["backend.js<br/>the contract every backend follows"]

    subgraph android ["🤖 src/android"]
      ab["backend.js"]
      con["emulator-console.js<br/>fake finger touches"]
      log["talkback-log.js<br/>reads speech from logcat"]
    end

    subgraph ios ["🍎 src/ios"]
      ib["backend.js"]
      bridge["bridge.js<br/>command queue over HTTP"]
      swift["ios/TalkoverUITests<br/>runs inside the simulator"]
    end

    cli --> server --> commands --> intents
    commands --> backend
    ab -. implements .-> backend
    ib -. implements .-> backend
    ab --> con & log
    ib --> bridge <--> swift
```

| File | Job |
|---|---|
| `src/server.js` | Accepts connections, checks messages, runs one session at a time, and forwards speech as events |
| `src/commands.js` | Settings, intents and navigate, checked and handed to the backend |
| `src/intents.js` | Turns intents into gestures (`talkover:next` → `swipeRight`) |
| `src/backend.js` | The base class: `capabilities`, `start`, `stop`, `navigate`, `gesture`, and the `output` event |
| `src/client.js` | A small AT Driver client for scripts and tests |
| `src/errors.js` | AT Driver error codes |

## 🤖 Android: fake fingers, real TalkBack

Two tricks make this work:

1. **Touches.** While TalkBack is on, it ignores `adb shell input`. But the emulator's own console can drive its virtual touchscreen (`event mouse x y`), and TalkBack treats that like a real finger.
2. **Speech.** With TalkBack's log level set to Verbose, every phrase it speaks shows up in `logcat`. We read the log and pull out the text.

```mermaid
sequenceDiagram
    participant S as 🖥️ server
    participant E as emulator console
    participant T as 🤖 TalkBack
    participant L as logcat
    S->>E: event mouse … (8 small moves, 40 ms apart)
    E->>T: 👉 swipe right
    T->>T: move focus, speak
    T->>L: Actors: act() … action=SPEAK text="Apple. Check box"
    L->>S: log line
    S->>S: parse → "Apple. Check box"
    Note over S: wait ~1.2 s for speech, then reply
```

Things we learned the hard way 🧠

- Swipes faster than about 300 ms are dropped. We use 8 steps × 40 ms.
- Logcat's own filters (`talkback:V *:S`, `-e`) drop TalkBack 17's lines. We read the full stream and filter it ourselves.
- TalkBack writes the hint ("Double-tap to toggle") **before** the item text, but speaks it **after**. We put it back in spoken order.
- `navigate` waits until TalkBack announces "Chrome: …", which means the page is ready.
- If Chrome is already running, TalkBack's focus can start on the toolbar instead of the page. So `navigate` restarts Chrome first, checks that focus landed on the page ("<title>. Webview"), and tries once more if it didn't.
- `stop` removes only TalkBack from the enabled services and leaves any others alone.

## 🍎 iOS: a test that never ends

Xcode 27 added `XCUIDevice.shared.voiceOverService`. It can turn VoiceOver on, move its focus, and return what it said. But it only runs **inside a UI test**. So `start()` launches a long-running test that keeps asking the server "what next?":

```mermaid
sequenceDiagram
    participant C as 🧑‍💻 client
    participant S as 🖥️ server (bridge.js)
    participant R as 🍎 test runner (Swift)
    participant V as VoiceOver
    S->>R: xcodebuild test-without-building
    R->>S: GET /bridge/command (waits)
    C->>S: talkover:next
    S-->>R: { op: "next" }
    R->>V: moveForward()
    V-->>R: "Apple Checkbox unchecked…"
    R->>S: POST /bridge/result
    S-->>C: 🔊 capturedOutput + result
    R->>S: GET /bridge/command (waits again)
```

Things we learned 🧠

- If VoiceOver is on while Safari opens a page, focus gets stuck on the address bar. So `open` loads the page first and turns VoiceOver on afterwards.
- The API can only **move and read**. A double-tap sent by the test goes around VoiceOver (the checkbox doesn't toggle), so `activate` isn't offered on iOS.
- If the runner dies, every waiting command fails right away instead of hanging.

## 🚧 Limits

- **iOS can only move and listen.** Apple's VoiceOver automation has no "activate" (double-tap), rotor or typing.
- **Android works in the emulator only**, not on real phones yet.
- Settings such as speech rate aren't exposed yet.
- It has been tested with TalkBack 17 on an Android 17 emulator, and VoiceOver on iOS 27.2.

## ➕ Adding another screen reader

Write a class that extends `Backend` (`src/backend.js`):

```js
import { Backend } from '../backend.js';
import { Gesture } from '../intents.js';

export class MyBackend extends Backend {
  supportedGestures = new Set([Gesture.swipeRight, Gesture.swipeLeft]);
  async capabilities() { return { atName: 'MyReader', atVersion: '1.0', platformName: 'android' }; }
  async start() { /* turn it on, start listening */ }
  async stop() { /* turn it off, clean up */ }
  async navigate(url) { /* open the page, wait until ready */ }
  async gesture(name, { x, y, settleMs }) { /* do it, then this.speak('what it said') */ }
}
```

Then add it to `src/cli.js`. The server, protocol and client stay the same.

## 🧪 Tests

```bash
npm test
```

| Test | What it checks |
|---|---|
| `test/server.test.js` | Protocol rules and errors, one session at a time, and cleanup when a start fails or a client disconnects |
| `test/android.test.js` | Log parsing, hint order, and the emulator console (against a fake console) |
| `test/ios-bridge.test.js` | The command queue, results, errors and timeouts (against a fake runner) |

The tests need no phone. To try the real thing, see the [quick start](../README.md#quick-start). To make the demo GIFs:

```bash
node scripts/record-demo.mjs android http://10.0.2.2:8771/checkbox.html 8 /tmp/demo
swift scripts/make-gif.swift /tmp/demo docs/images/talkback-demo.gif 220 0 0.03
node scripts/record-demo.mjs ios http://127.0.0.1:8771/checkbox.html 7 /tmp/demo-ios <simulator-udid>
swift scripts/make-gif.swift /tmp/demo-ios docs/images/voiceover-demo.gif 220 0 0.03
```
