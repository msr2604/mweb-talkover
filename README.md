# 📱🔊 mweb-talkover

**Hear what phone screen readers say on your web page.**

`talkover` drives the real **TalkBack** (Android) and the real **VoiceOver** (iOS) on a web page, and gives you back the exact words they speak. No phone needed: it uses the Android emulator and the iOS Simulator.

| TalkBack · Chrome · Android | VoiceOver · Safari · iOS |
|:---:|:---:|
| ![TalkBack walking a checkbox page](docs/images/talkback-demo.gif) | ![VoiceOver walking the same page](docs/images/voiceover-demo.gif) |

*Same page, same script. Notice that TalkBack stops **twice** on each design-system checkbox ("Apple. Check box", then "Apple"), but VoiceOver stops once.*

## 🤔 Why

- Automated checkers (axe, Lighthouse) read the code. They can't tell you what a blind user actually **hears**.
- Desktop screen readers can already be automated. Phone screen readers on the **mobile web** could not, until now.
- Design-system teams want proof from real assistive tech before they change a component.

## ⚙️ How it works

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

`talkover` speaks [W3C AT Driver](https://w3c.github.io/at-driver/), the standard protocol for driving screen readers. Your script sends "move to next item" and gets back what was said. The same script works on both phones.

## 🚀 Quick start

You need Node 22+, plus the Android emulator or Xcode 27+. Do the [one-time setup](docs/setup.md) first.

```bash
npm install
python3 -m http.server 8771 --directory fixtures   # serve a test page
```

**Android** 🤖

```bash
node src/cli.js serve --platform android
node examples/walk.mjs http://10.0.2.2:8771/checkbox.html 8
```

**iOS** 🍎

```bash
npm run build:ios -- <simulator-udid>   # once
node src/cli.js serve --platform ios --udid <simulator-udid>
node examples/walk.mjs http://localhost:8771/checkbox.html 8
```

You'll see something like this:

```
# TalkBack 17.0, Chrome 145, android 17
open    Chrome: USWDS checkbox pilot
next  1 Pilot start. heading 1
next  2 USWDS fruit
next  3 Apple. Check box | (hint) Double-tap to toggle
next  4 Apple
```

Want to write your own script? Use the tiny client:

```js
import { ATDriverClient } from 'mweb-talkover/client';

const at = await ATDriverClient.connect();
at.on('output', ({ data }) => console.log('🔊', data));
await at.newSession();
await at.navigate('https://designsystem.digital.gov/components/checkbox/');
await at.next();
```

## 📚 Docs

| | |
|---|---|
| 🛠️ [Setup](docs/setup.md) | One-time setup for the emulator and simulator, plus fixes for common problems |
| 🔌 [Protocol](docs/protocol.md) | Every message you can send, with examples |
| 🧩 [How it works](docs/how-it-works.md) | The code, the pieces, and how to add another screen reader |
| 📊 [Results](results/) | Findings from real runs |

## 🚧 What it can't do yet

- **iOS can only move and listen.** Apple's VoiceOver automation has no "activate" (double-tap), rotor or typing.
- **Android works in the emulator only**, not on real phones yet.
- Settings such as speech rate aren't exposed yet.
- It has been tested with TalkBack 17 on an Android 17 emulator, and VoiceOver on iOS 27.2.

## 📄 License

MIT
