# 📱🔊 mweb-talkover

**Ever wondered what a blind user actually *hears* on your website?** 🤔

`talkover` drives the real **TalkBack** 🤖 and **VoiceOver** 🍎 through your web page and writes down every word they say. No phone needed: it uses the Android emulator and the iOS Simulator, and speaks the standard [W3C AT Driver](https://w3c.github.io/at-driver/) protocol.

| 🤖 TalkBack · Chrome | 🍎 VoiceOver · Safari |
|:---:|:---:|
| ![TalkBack demo](docs/images/talkback-demo.gif) | ![VoiceOver demo](docs/images/voiceover-demo.gif) |

*Same page, two screen readers, two different stories.* 👀

## 🚀 Quick start

You'll need Node 22+, plus the Android emulator or Xcode 27+. First do the [one-time setup](docs/setup.md) 🛠️.

```bash
npm install
node src/cli.js serve --platform android        # 🍎 or: --platform ios --udid <simulator-udid>
node examples/walk.mjs https://example.com/ 10  # 👉 swipe right 10 times
```

And out comes the transcript 🎧:

```
next  3 Apple. Check box | (hint) Double-tap to toggle
next  4 Apple
```

## 📚 Docs

- 🛠️ [Setup](docs/setup.md): get the emulator and simulator ready, and fix common problems
- 🔌 [Protocol](docs/protocol.md): commands, events and a client example
- 🧩 [How it works](docs/how-it-works.md): fake fingers, speech logs, and how to add a screen reader
- 📊 [Results](results/): what we found on real pages

## 📄 License

MIT. Go make the web talk nicer. 💬
