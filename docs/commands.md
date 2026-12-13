# 🚶 Walk, repeat, report

Three commands turn a page into a transcript you can trust.

```mermaid
flowchart LR
    walk["🚶 walk<br/>one page, once"] --> repeat["🔁 repeat<br/>many pages, many times"] --> report["📊 report<br/>do the runs agree?"]
```

Every command that drives a phone takes the same basics:

| Option | Meaning |
|---|---|
| `--platform android` or `ios` | Which phone. The server is started for you and stopped at the end. |
| `--serve <folder>` | Serve a folder of pages to the phone. Then name pages by path: `checkbox.html`. |
| `--end <text>` | Stop when the screen reader says this text. |
| `--endpoint <ws-url>` | Use a server you started yourself with `talkover serve`. |

On iOS the one booted simulator is used. If several are booted, add `--udid`.

## 🚶 `talkover walk`

```bash
npx talkover walk checkbox.html --serve fixtures --platform android --end "Demo end"
```

```
# TalkBack 17.0, Chrome 145, android 17
open    Chrome: Checkbox demo
next  1 Checkbox demo. heading 1
next  2 Native checkboxes
next  3 Apple. Check box | (hint) Double-tap to toggle
…
# ended: end-marker
```

A walk stops by itself. The last line says why:

| Ended | Meaning |
|---|---|
| `end-marker` | The screen reader said your `--end` text |
| `end-of-page` | The screen reader said there is nothing after this item |
| `stuck` | The same thing was said 3 times in a row: focus can't move on |
| `max-steps` | The limit was reached (`--max-steps`, default 60) |

Add `--json walk.json` to save the walk with timings.

> 💡 A line that ends in `…` was cut short. Apple's VoiceOver API returns at most 64 characters per phrase.

## 🔁 `talkover repeat`

Screen readers are sometimes flaky. So walk every page a few times:

```bash
npx talkover repeat checkbox.html radios.html buttons.html \
  --serve fixtures --platform android --end "Demo end" --out runs/talkback
```

This saves one JSON file per walk in `runs/talkback/`. If a walk fails, the error is saved and the next page still runs.

Run it again for the other phone with `--platform ios --out runs/voiceover`.

## 📊 `talkover report`

```bash
npx talkover report runs --out report.md
```

The report has one section per screen reader (one per subfolder), with:

- a table that shows how many runs of each page said exactly the same thing
- the transcript of each page
- for runs that differ, the steps where they differ

```
| Page     | Runs that agree | Steps | How the walk ended |
| checkbox | 3/3             | 9     | end-marker         |
```

A page where all runs agree is a result you can quote. A page where they don't needs a closer look first.

## 🍎 `talkover build-ios`

```bash
npx talkover build-ios --udid <simulator-udid>
```

Builds the small helper app that drives VoiceOver. Run it once, and again after updating Xcode or reinstalling mweb-talkover. See [setup](setup.md#-ios).
