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

A walk stops by itself. The last line says why. Only the first two mean the whole page was read:

| Ended | Meaning |
|---|---|
| `end-marker` | The screen reader said your `--end` text |
| `end-of-page` | The screen reader said there is nothing after this item |
| `stuck` | The same thing was said 8 times in a row, so focus probably can't move on. ⚠️ |
| `max-steps` | The limit was reached (`--max-steps`, default 60). ⚠️ |

On **iOS** there is no signal for the end of a page: VoiceOver walks on into Safari's toolbar. So put a last line on your page and use `--end`.

If something goes wrong on the way (the page didn't open, a swipe got lost, speech can't be read), the walk **fails** with a message. It never gives you a transcript with holes.

Add `--json walk.json` to save the walk with timings.

> 💡 A line that ends in `…` was cut short. Apple's VoiceOver API returns at most 64 characters per phrase.

## 🔁 `talkover repeat`

Screen readers are sometimes flaky. So walk every page a few times:

```bash
npx talkover repeat checkbox.html radios.html buttons.html \
  --serve fixtures --platform android --end "Demo end" --out runs/talkback
```

This saves one JSON file per walk in `runs/talkback/`. If a walk breaks on the way, it is started once more from the top of the page, and the saved file and the report say so. If it breaks again, the error is saved and the next page still runs.

Run it again for the other phone with `--platform ios --out runs/voiceover`.

## 📊 `talkover report`

```bash
npx talkover report runs --out report.md
```

The report has one section per screen reader (one per subfolder), with:

- a table that shows how many runs of each page said exactly the same thing, with a ⚠️ for runs that failed or stopped early
- the transcript of each page
- for runs that differ, the steps where they differ

```
| Page     | Runs that agree | Steps | How the walk ended |
| checkbox | 3/3             | 9     | end-marker         |
```

A page that was read to its end, with all runs the same, is a result you can quote for this phone and these versions. Any other page needs a closer look first.

For CI, add `--strict`: the command then fails unless every page passes that test.

## 🍎 `talkover build-ios`

```bash
npx talkover build-ios --udid <simulator-udid>
```

Builds the small helper app that drives VoiceOver. Run it once, and again after updating Xcode or reinstalling mweb-talkover. See [setup](setup.md#-ios).
