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
- Each page opens in a new Chrome tab. After it opens, talkover closes the other tabs through Chrome's DevTools socket, so tabs don't pile up over many walks.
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
- A test runner started right after the simulator boots dies. So `start()` boots the simulator if needed and waits 30 s.
- Now and then VoiceOver refuses the first move on a new page. The server tries once more.
- Each phrase comes back cut to 64 characters. Cut phrases are flagged (`talkover:truncated`).

## 🚧 Limits

- **iOS can only move and listen.** Apple's VoiceOver automation has no "activate" (double-tap), rotor or typing.
- **Android works in the emulator only**, not on real phones yet.
- Settings such as speech rate aren't exposed yet.
- It has been tested with TalkBack 17 on an Android 17 emulator, and VoiceOver on iOS 27.2.

➡️ Next: the [code map](code-map.md) shows what lives where.
