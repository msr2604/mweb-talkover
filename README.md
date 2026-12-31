# 📱🔊 mweb-talkover

[![CI](https://github.com/msr2604/mweb-talkover/actions/workflows/ci.yml/badge.svg)](https://github.com/msr2604/mweb-talkover/actions/workflows/ci.yml) [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25097864.svg)](https://doi.org/10.5281/zenodo.25097864)

**Ever wondered what your website actually *sounds like* with a screen reader?** 🤔

`talkover` drives the real **TalkBack** and **VoiceOver** through your web page and writes down what they say, item by item. No phone needed: it uses the Android emulator and the iOS Simulator, and speaks the standard [W3C AT Driver](https://w3c.github.io/at-driver/) protocol.

| <img src="https://cdn.simpleicons.org/android/3DDC84" alt="" height="32"><br>TalkBack · Chrome | <img src="https://cdn.simpleicons.org/apple/000000/ffffff" alt="" height="32"><br>VoiceOver · Safari |
|:---:|:---:|
| <img src="docs/images/talkback-demo.gif" alt="TalkBack walks the checkbox demo page. It says: Demo start, heading 1. Native fruit. Apple, Check box. checked, Pear, Check box. Custom fruit. Plum, Check box. checked, Fig, Check box. Demo end. After each checkbox comes the hint: Double-tap to toggle." width="220"> | <img src="docs/images/voiceover-demo.gif" alt="VoiceOver walks the same page. It says: Native fruit, Form start. Apple, Checkbox, unchecked. Pear, Checkbox, checked. Custom fruit. Plum, Checkbox, unchecked. Fig, Checkbox, checked. Demo end, end, main. After each checkbox comes: Double tap to toggle setting." width="220"> |

*Same page, two screen readers, two different stories.* 👀 For the empty Apple box, VoiceOver says "unchecked". TalkBack 17.0 doesn't mention it.

## 🚀 Quick start

You'll need Node 22+, plus the Android emulator or Xcode 27+. First do the [one-time setup](docs/setup.md) 🛠️.

```bash
npm install mweb-talkover
npx talkover walk checkbox.html --serve node_modules/mweb-talkover/fixtures --platform android   # or: --platform ios
```

That one command starts the screen reader, opens the page, swipes through it and prints the transcript 🎧:

```
next  3 Apple. Check box | (hint) Double-tap to toggle
next  4 checked. Pear. Check box | (hint) Double-tap to toggle
```

> ⚠️ Install `mweb-talkover` first. The npm package named just `talkover` is a different tool by another developer, and `npx talkover` fetches that one if ours is not installed in the folder.

Any URL works too: `npx talkover walk https://example.com/ --platform ios`.

## 🧰 What it can do

| Command | What you get |
|---|---|
| `talkover walk` | The transcript of one page, top to bottom |
| `talkover repeat` + `talkover report` | Many pages walked several times, and a report that shows if the runs agree. `--strict` makes it a CI check |
| `talkover record` | A captioned video and GIF of the walk, like the ones above |
| `talkover serve` | The plain AT Driver server, for your own client |

## 📚 Docs

- 🛠️ [Setup](docs/setup.md): get the emulator and simulator ready, and fix common problems
- 🚶 [Walk, repeat, report](docs/commands.md): transcripts and repeat checks
- 🎬 [Videos and GIFs](docs/videos.md): record a walk with captions
- 🧑‍💻 [Use it from a script](docs/scripting.md): the same tools as JavaScript functions
- 🔌 [Protocol](docs/protocol.md): AT Driver commands and events
- 🧩 [How it works](docs/how-it-works.md): fake fingers and speech logs
- 🗺️ [Code map](docs/code-map.md): what lives where, tests, adding a screen reader
- 🧪 [Demo pages](fixtures/): small pages to try it on
- 📝 [Changelog](CHANGELOG.md)

## 📄 License

MIT. Go make the web talk nicer. 💬

<sub>TalkBack, Android and Chrome are trademarks of Google LLC. VoiceOver, iOS and Safari are trademarks of Apple Inc. The Android robot is reproduced from work created and shared by Google and used according to the terms of the Creative Commons 3.0 Attribution License. Logos via Simple Icons. This project is not affiliated with or endorsed by Google or Apple.</sub>
