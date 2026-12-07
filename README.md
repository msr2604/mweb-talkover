# 📱🔊 mweb-talkover

[![CI](https://github.com/msr2604/mweb-talkover/actions/workflows/ci.yml/badge.svg)](https://github.com/msr2604/mweb-talkover/actions/workflows/ci.yml) [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24913695.svg)](https://doi.org/10.5281/zenodo.24913695)

**Ever wondered what your website actually *sounds like* with a screen reader?** 🤔

`talkover` drives the real **TalkBack** <img src="https://cdn.simpleicons.org/android/3DDC84" alt="Android" height="16" align="center"> and **VoiceOver** <img src="https://cdn.simpleicons.org/apple/000000/ffffff" alt="Apple" height="16" align="center"> through your web page and writes down every word they say. No phone needed: it uses the Android emulator and the iOS Simulator, and speaks the standard [W3C AT Driver](https://w3c.github.io/at-driver/) protocol.

| <img src="https://cdn.simpleicons.org/android/3DDC84" alt="Android" height="20" align="center"> TalkBack · Chrome | <img src="https://cdn.simpleicons.org/apple/000000/ffffff" alt="Apple" height="20" align="center"> VoiceOver · Safari |
|:---:|:---:|
| <img src="docs/images/talkback-demo.gif" alt="TalkBack demo" width="220"> | <img src="docs/images/voiceover-demo.gif" alt="VoiceOver demo" width="220"> |

*Same page, two screen readers, two different stories.* 👀

## 🚀 Quick start

You'll need Node 22+, plus the Android emulator or Xcode 27+. First do the [one-time setup](docs/setup.md) 🛠️.

```bash
npm install
node src/cli.js serve --platform android        # or: --platform ios --udid <simulator-udid>
node examples/walk.mjs https://example.com/ 10  # 👉 swipe right 10 times
```

And out comes the transcript 🎧:

```
next  3 Apple. Check box | (hint) Double-tap to toggle
next  4 checked. Pear. Check box | (hint) Double-tap to toggle
```

## 📚 Docs

- 🛠️ [Setup](docs/setup.md): get the emulator and simulator ready, and fix common problems
- 🔌 [Protocol](docs/protocol.md): commands, events and a client example
- 🧩 [How it works](docs/how-it-works.md): fake fingers, speech logs, and how to add a screen reader
- 🧪 [Demo pages](fixtures/): small pages to try it on

## 📄 License

MIT. Go make the web talk nicer. 💬

<sub>TalkBack, Android and Chrome are trademarks of Google LLC. VoiceOver, iOS and Safari are trademarks of Apple Inc. The Android robot is reproduced from work created and shared by Google and used according to the terms of the Creative Commons 3.0 Attribution License. Logos via Simple Icons. This project is not affiliated with or endorsed by Google or Apple.</sub>
