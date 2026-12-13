# 📝 Changelog

## Unreleased

- Android: after a page opens, the other Chrome tabs are closed, so tabs no longer pile up over many walks

## 0.2.2

- `talkover build-ios` builds the VoiceOver helper app from any project (`npx talkover build-ios --udid <udid>`). Before, the build command only worked inside this repo.
- Setup guide: how to create the emulator, and Chrome's current welcome screens

## 0.2.1

- A new session right after another one could be refused, or start while the screen reader was still turning off. Sessions now wait for the last one to stop.
- `client.close()` resolves once the connection is closed, so `await at.close()` is safe before connecting again

## 0.2.0

**New commands.** One command now does the whole job; no second terminal needed.

- `talkover walk`: walk a page to its end and print the transcript
- `talkover repeat` and `talkover report`: walk pages several times and check that the runs agree
- `talkover record`: a captioned video and GIF of a walk
- `--serve <folder>` serves local pages to the phone, with no caching
- All of it is also available as functions: `import { walkPage } from 'mweb-talkover/tools'`

**Sturdier.**

- iOS: boots the simulator if it is off and waits until it is ready
- iOS: uses the one booted simulator when `--udid` is left out
- iOS: tries once more when VoiceOver refuses the first move on a page
- iOS: closes Safari when a session starts, so a second session works without a reboot
- The server lets go of open connections when it stops, so scripts exit cleanly
- Speech cut short by Apple's 64-character limit is flagged (`talkover:truncated`)
- Output events carry the time they arrived; capabilities carry `talkover:deviceId`

**Changed.**

- `scripts/record-demo.mjs` and `scripts/make-gif.swift` are gone; use `talkover record`

## 0.1.0

First release: a W3C AT Driver server for TalkBack (Android emulator, Chrome) and VoiceOver (iOS Simulator, Safari).
