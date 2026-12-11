# 🔌 Protocol

`talkover` is a [W3C AT Driver](https://w3c.github.io/at-driver/) server. You talk to it over a WebSocket:

```
ws://127.0.0.1:4382/session
```

Every message you send looks like `{ "id": 1, "method": "...", "params": { ... } }`.
You get back `{ "id": 1, "result": { ... } }` or `{ "id": 1, "error": "...", "message": "..." }`.

## 🧑‍💻 The easy way: the built-in client

```js
import { ATDriverClient } from 'mweb-talkover/client';

const at = await ATDriverClient.connect();          // ws://127.0.0.1:4382/session
at.on('output', ({ data }) => console.log('🔊', data));
await at.newSession();
await at.navigate('http://10.0.2.2:8771/checkbox.html');     // Android emulator → your Mac
await at.next();                                     // also: previous(), activate(), gesture('swipeUp')
await at.close();
```

Any AT Driver client works too. The rest of this page shows the raw messages.

> 💡 Just want transcripts? You don't need the protocol at all: see [Walk, repeat, report](commands.md).

## 🗺️ A typical session

```mermaid
sequenceDiagram
    participant C as 🧑‍💻 Your script
    participant S as 🖥️ talkover
    participant P as 📱 Phone
    C->>S: session.new
    S->>P: turn the screen reader on
    S-->>C: sessionId + capabilities
    C->>S: talkover:browser.navigate {url}
    S->>P: open the page
    P-->>S: 🔊 "Chrome: My page"
    S-->>C: interaction.capturedOutput
    S-->>C: result {}
    loop every step
        C->>S: interaction.userIntent {name: "talkover:next"}
        S->>P: 👉 swipe right
        P-->>S: 🔊 "Apple. Check box"
        S-->>C: interaction.capturedOutput {data: "Apple. Check box"}
        S-->>C: result {}
    end
    C->>S: close the socket
    S->>P: turn the screen reader off
```

Speech events arrive **before** the result of the command that caused them, so once the result arrives you have everything that was said.

## 📨 Commands

### `session.new`

Starts the screen reader. Only one session can run at a time.

```json
{ "id": 1, "method": "session.new", "params": { "capabilities": { "alwaysMatch": { "atName": "TalkBack" } } } }
```
```json
{ "id": 1, "result": { "sessionId": "4f97…", "capabilities": {
  "atName": "TalkBack", "atVersion": "17.0.0.889642762", "platformName": "android",
  "talkover:platformVersion": "17", "talkover:browser": "Chrome 145.0.7632.218",
  "talkover:device": "emulator-5554", "talkover:deviceId": "emulator-5554" } } }
```

`atName`, `atVersion` and `platformName` are checked if you send them (case doesn't matter). Closing the WebSocket ends the session and turns the screen reader off.

### `talkover:browser.navigate`

Opens a page in Chrome (Android) or Safari (iOS). It returns once the page is ready.

Browsers like to show a cached copy. If the page changes between runs, add a fresh query string (the walk tools do this for you).

```json
{ "id": 2, "method": "talkover:browser.navigate", "params": { "url": "http://10.0.2.2:8771/checkbox.html" } }
```

### `interaction.userIntent`

Does one thing a screen-reader user would do.

```json
{ "id": 3, "method": "interaction.userIntent", "params": { "name": "talkover:next" } }
```

| Intent | What it means | 🤖 TalkBack | 🍎 VoiceOver |
|---|---|:---:|:---:|
| `talkover:next` | Move to the next item | ✅ swipe right | ✅ |
| `talkover:previous` | Move to the previous item | ✅ swipe left | ✅ |
| `talkover:activate` | Activate the focused item | ✅ double-tap | ❌ not in Apple's API |
| `talkover:gesture` | Any gesture: `{ "gesture": "swipeUp" }` | ✅ `swipeRight` `swipeLeft` `swipeUp` `swipeDown` `tap` `doubleTap` | ✅ `swipeRight` `swipeLeft` |
| `pressKeys` | Standard AT Driver keys | ❌ phones are touch-first | ❌ |

Extra options:

| Option | For | Meaning |
|---|---|---|
| `x`, `y` | `tap`, `doubleTap` | Where to touch, in screen pixels. The default is the center. |
| `settleMs` | Android | How long to wait for speech after the gesture. The default is 1200. |

> 💡 `next`, `previous` and `activate` follow the intents the AT Driver group is drafting ([w3c/at-driver#103](https://github.com/w3c/at-driver/issues/103)). They have the `talkover:` prefix until those are final.

### `settings.*`

`getSupportedSettings`, `getSettings` and `setSettings` work, but no settings are exposed yet, so each returns an empty list.

## 📣 Event: `interaction.capturedOutput`

One event for each phrase the screen reader says:

```json
{ "method": "interaction.capturedOutput", "params": { "data": "Apple. Check box" } }
{ "method": "interaction.capturedOutput", "params": { "data": "Double-tap to toggle", "talkover:hint": true } }
```

`talkover:hint` marks TalkBack's usage hints. VoiceOver puts its hints in the same phrase.

`talkover:truncated` means the phrase was cut short. Apple's VoiceOver API returns at most 64 characters per phrase:

```json
{ "method": "interaction.capturedOutput", "params": { "data": "Text input description You can enter up to 25 characters This is", "talkover:truncated": true } }
```

## ⚠️ Errors

| `error` | When |
|---|---|
| `invalid argument` | A malformed message, a bad parameter, or a gesture this phone can't do |
| `invalid session id` | A command was sent before `session.new` |
| `unknown command` | The method doesn't exist |
| `session not created` | A session is already running, the capabilities don't match, or the device isn't ready |
| `unknown user intent` | The intent name doesn't exist |
| `cannot simulate keyboard interaction` | `pressKeys` was used |
| `unknown error` | Something broke on the device (the message says what) |
