# 🗺️ Code map

The code is in layers. Each layer only talks to the one below it.

```mermaid
flowchart TB
    cli["⌨️ src/cli/<br/>one file per command"]
    tools["🧰 src/tools/<br/>walk · repeat · report · record · caption"]
    client["🔌 src/client.js<br/>AT Driver client"]
    server["🖥️ src/server.js + commands.js<br/>AT Driver server"]
    backend["📜 src/backend.js<br/>the contract every backend follows"]
    android["🤖 src/android/"]
    ios["🍎 src/ios/ + ios/"]

    cli --> tools --> client
    client -. WebSocket .-> server --> backend
    android -. implements .-> backend
    ios -. implements .-> backend
```

The rules:

- **Tools only use the client.** They never reach into the server or a backend. (One exception: `record.js` asks the device for a screen recording.)
- **The server knows nothing about phones.** It speaks AT Driver and hands the work to a backend.
- **A backend knows nothing about the protocol.** It does gestures and reports speech.

## What lives where

| File | Job |
|---|---|
| `src/cli.js`, `src/cli/*.js` | Reads flags and calls a tool. `session.js` starts the server and serves local pages. |
| `src/tools/walk.js` | Walk a page until the end marker, the end of the page, or a stuck focus |
| `src/tools/repeat.js` | Walk pages several times, save each walk as JSON |
| `src/tools/report.js` | Compare saved walks, write Markdown |
| `src/tools/record.js`, `caption.js` | Screen recording with timed captions; `macos/caption-video.swift` burns them in |
| `src/tools/static.js` | A tiny no-cache file server for local pages |
| `src/start.js` | Picks the backend for a platform and starts the server |
| `src/client.js` | A small AT Driver client for scripts and tests |
| `src/server.js` | Accepts connections, checks messages, runs one session at a time, forwards speech as events |
| `src/commands.js` | Settings, intents and navigate, checked and handed to the backend |
| `src/intents.js` | Turns intents into gestures (`talkover:next` → `swipeRight`) |
| `src/backend.js` | The base class: `capabilities`, `start`, `stop`, `navigate`, `gesture`, and the `output` event |
| `src/android/` | `backend.js`, `emulator-console.js` (fake finger touches), `talkback-log.js` (speech from logcat), `chrome-tabs.js` (closes old tabs) |
| `src/ios/` | `backend.js`, `bridge.js` (command queue over HTTP), `simulator.js` (boot and find simulators) |
| `ios/TalkoverUITests` | The Swift test that runs inside the simulator and drives VoiceOver |

## ➕ Adding another screen reader

Write a class that extends `Backend` (`src/backend.js`):

```js
import { Backend } from '../backend.js';
import { Gesture } from '../intents.js';

export class MyBackend extends Backend {
  supportedGestures = new Set([Gesture.swipeRight, Gesture.swipeLeft]);
  async capabilities() { return { atName: 'MyReader', atVersion: '1.0', platformName: 'android' }; }
  async start() { /* turn it on, start listening */ }
  async stop() { /* turn it off, clean up */ }
  async navigate(url) { /* open the page, wait until ready */ }
  async gesture(name, { x, y, settleMs }) { /* do it, then this.speak('what it said') */ }
}
```

Then add it to `src/start.js`. The server, protocol, client and tools stay the same.

## 🧪 Tests

```bash
npm test
```

| Test | What it checks |
|---|---|
| `test/server.test.js` | Protocol rules and errors, one session at a time, and cleanup when a start fails or a client disconnects |
| `test/android.test.js` | Log parsing, hint order, and the emulator console (against a fake console) |
| `test/ios-bridge.test.js` | The command queue, results, errors and timeouts (against a fake runner) |
| `test/tools.test.js` | Walks, repeats and reports against a scripted fake screen reader; the page server |

The tests need no phone. To try the real thing, see the [quick start](../README.md#-quick-start).

The demo GIFs in the README are made with `talkover record`:

```bash
npx talkover record checkbox.html --serve fixtures --platform android --end "Demo end" --out docs/images/talkback-demo
npx talkover record checkbox.html --serve fixtures --platform ios --end "Demo end" --out docs/images/voiceover-demo
```
