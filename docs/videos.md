# 🎬 Videos and GIFs

`talkover record` films the phone screen while the screen reader walks a page. Under the video it shows what was said at each step.

```bash
npx talkover record checkbox.html --serve fixtures --platform android \
  --end "Demo end" --out demo/talkback-checkbox --title "TalkBack · plain checkboxes"
```

You get three files:

| File | What it is |
|---|---|
| `talkback-checkbox.mp4` | The video with captions under it |
| `talkback-checkbox.gif` | A small GIF, one frame per step (good for READMEs and bug reports) |
| `talkback-checkbox.captions.json` | What was said, with timings |

The emulator and simulator recordings have no sound, so the captions *are* the screen reader's output.

```mermaid
sequenceDiagram
    participant T as talkover record
    participant P as 📱 Phone
    T->>P: open the page
    T->>P: start screen recording
    loop every step
        T->>P: 👉 next
        P-->>T: 🔊 what was said
        Note over T: note the time, hold ~1.6 s so it can be read
    end
    T->>P: stop recording
    T->>T: burn captions into the video, make the GIF
```

## Good to know

- **macOS only** for the caption step. It uses AVFoundation through a small Swift script (`macos/caption-video.swift`).
- **Captions line up by themselves.** Recording starts a moment after the caption clock, so the tool measures when the screen changes after each move and shifts the captions to match.
- **Check for private things before sharing.** A recording shows the whole screen, including the browser's toolbar.
- `--keep-raw` keeps the recording without captions. `talkover caption` can then redo the captions, for example after you fix a typo in the captions file:

```bash
npx talkover caption demo/x.raw.mp4 demo/x.captions.json demo/x.mp4 --gif demo/x.gif
```
