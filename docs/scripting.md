# 🧑‍💻 Use it from a script

Everything the commands do is also a function. Import from `mweb-talkover/tools`:

```js
import { startServer, hostFor, servePages, walkPage, stepText } from 'mweb-talkover/tools';
import { ATDriverClient } from 'mweb-talkover/client';

const platform = 'android';
const pages = await servePages('fixtures');            // serve a folder to the phone
const server = await startServer({ platform });        // turn on the screen reader's server
const at = await ATDriverClient.connect(server.endpoint);
await at.newSession();

const url = `http://${hostFor(platform)}:${pages.port}/checkbox.html`;
const { steps, ended } = await walkPage(at, url, { end: /Demo end/ });
for (const step of steps) console.log(step.action, stepText(step));

await at.close();
await server.stop();                                   // turns the screen reader off
pages.close();
```

## The functions

| Function | What it does |
|---|---|
| `startServer({ platform, serial?, udid?, port?, allowedOrigins? })` | Starts the AT Driver server. Returns `{ endpoint, stop }`. |
| `hostFor(platform)` | The address the phone uses for your computer (`10.0.2.2` on Android, `127.0.0.1` on iOS). |
| `servePages(folder)` | Serves a folder without caching. Returns `{ port, close }`. |
| `walkPage(at, url, { end, maxSteps, stuckAfter, onStep })` | Walks one page. Returns `{ url, steps, ended }`. The whole page was read only if `COMPLETE.has(ended)`. |
| `stepText(step)` | One step as a line of text. |
| `repeatWalks({ urls, outDir, repeats, walk })` | Walks pages several times and saves each walk as JSON. |
| `readRuns(folder)` + `buildReport(groups, { title })` | Turns saved walks into Markdown. `ok` is true if every page was read to its end with all runs the same. |
| `recordWalk({ url, out, title })` | Records the screen during a walk. |
| `captionVideo({ video, captions, out, gif })` | Burns in the captions and makes the GIF (macOS). |

## What a step looks like

```json
{ "action": "next", "ms": 5210,
  "said": [ { "data": "Apple. Check box" }, { "data": "Double-tap to toggle", "hint": true } ] }
```

- `ms`: time since the walk started
- `hint: true`: a usage hint from TalkBack
- `truncated: true`: the phrase was cut short by the screen reader's API

Want full control instead? [`examples/walk.mjs`](../examples/walk.mjs) uses only the client, step by step. Or talk to the server yourself: see the [protocol](protocol.md).
