# 📝 Changelog

## Unreleased

- Docs: the two clips in the README have the spoken words in their alt text

## 0.3.1 (2026-12-28)

- An unknown command without an `id` now gets `unknown command`, as the AT Driver spec says. Before, it got `invalid argument`
- Docs: install from npm (`npm install mweb-talkover`)
- Android: test on another Chromium-based browser with `TALKOVER_BROWSER_PACKAGE` (for example a Chromium build). Reports name the browser.

## 0.3.0 (2026-12-19)

**A broken run no longer looks like a good one.**

- Android: every swipe is checked. If TalkBack missed it, or took it for a finger exploring the screen, the step fails instead of skipping items
- Android: text with quotes or line breaks is recorded whole. Before, `Search for "red shoes"` became `Search for`
- Android: if TalkBack's log is off, stops, or can't be read, you get an error. Before, every step said `(nothing)`
- Android: speech that comes late stays with the swipe that caused it
- Both: a page that doesn't open, or that the screen reader doesn't get to, is an error
- Walks go on past items with the same name; before, three in a row ended the walk
- Reports warn about runs that failed, stopped early or come from different versions, and don't count them as agreeing
- Reports include VoiceOver's first item
- Pages that differ only by `?query` or host are saved to separate files

**iOS.**

- Announcements (live regions) are captured
- Pages left open in other Safari tabs no longer talk into the next page
- A new session waits until the last test runner is really gone

**Safer.**

- Web pages can't connect to the server unless you allow them
- The page under test can't write its own transcript
- Odd requests and oversized messages no longer crash the server
- Commands run one at a time. When a client leaves, its running command ends before the next session starts
- `stop` puts TalkBack back as it was, and leaves it alone if the session never started

**New.**

- `talkover report --strict` for CI
- `talkover repeat` tries a broken walk once more, and says so in the report
- `talkover:edge` marks the end of the page in any language
- `atVersion` accepts ranges like `>=17`

**Changed.**

- `activate` on iOS is now `unknown user intent` (was `invalid argument`)
- `END_OF_PAGE` is gone from `mweb-talkover/tools`; use `COMPLETE`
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
