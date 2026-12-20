// A pretend Android emulator, good enough to run the real AndroidBackend against: a fake `adb`, the emulator
// console, Chrome's DevTools, and a TalkBack that logs in the format of the real TalkBack 17.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { AndroidBackend } from '../src/android/backend.js';

const TALKBACK = 'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService';
const FAST = { settle: 60, quiet: 30, maxSettle: 1000, notice: 400, answer: 300, focusOnly: 100, announce: 500, pageSettle: 60, startup: 60, startupMax: 400, restart: 10 };

const ADB = `#!/bin/sh
S="$FAKE_PHONE"; shift 2
echo "$*" >> "$S/calls"
case "$*" in
  get-state) echo device;;
  logcat*) : > "$S/logcat"; exec tail -n +1 -f "$S/logcat";;
  "shell dumpsys"*) echo "  versionName=17.0";;
  "shell getprop"*) echo 17;;
  "shell wm size") echo "Physical size: 1000x2000";;
  "shell date"*) echo 1.000;;
  "shell settings get secure enabled"*) cat "$S/services";;
  "shell settings get secure accessibility_enabled") cat "$S/enabled";;
  "shell settings put secure enabled"*) echo "$6" > "$S/services"; case "$6" in *talkback*) cat "$S/greeting" >> "$S/logcat";; esac;;
  "shell settings delete"*) echo null > "$S/services";;
  "shell settings put secure accessibility_enabled"*) echo "$6" > "$S/enabled";;
  "shell am start"*) cat "$S/opened" >> "$S/logcat";;
  "forward tcp:0"*) cat "$S/devtools";;
esac
exit 0
`;

const line = (message) => `12-15 15:22:52.144  2211  2211 D talkback: ${message}\n`;
const focusLine = (className, description, web) => line(`Mappers:  mapToFeedback() eventId=type:EVENT_TYPE_ACCESSIBILITY subtype:TYPE_VIEW_ACCESSIBILITY_FOCUSED displayId:0 time:1 event=EventType: X [ ClassName: ${className}; Text: []; ContentDescription: ${description}; ItemCount: -1;`)
  + line(`TreeNodesDescription:       treeNodesDescription:   (1), nodeRoleDescriptionText=x, isWebNode=${web}, roleDescription=null`);

/** Log lines, as TalkBack 17 writes them. */
export const log = {
  speak: (text, event = 'type:EVENT_TYPE_ACCESSIBILITY subtype:TYPE_VIEW_ACCESSIBILITY_FOCUSED displayId:0 time:1 ') => text.split('\n')
    .map((part, i, all) => line(`${i ? 'Actors: ' : `Actors: act() eventId=${event}part=Part= speech= action=SPEAK  text="`}${part}${i === all.length - 1 ? '"  options= queueMode=QUEUE    hint= null  hintSpeakOptions= null    ' : ''}`)).join(''),
  hint: (text) => line(`Actors: act() eventId=null part=Part= speech= action=SPEAK  hint= ${text}  hintSpeakOptions= queueMode=QUEUE  flags=FLAG_NO_HISTORY`),
  swipe: () => line('TouchInteractionMonitor: TalkBack gesture id:GESTURE_SWIPE_RIGHT detected'),
  explore: () => line('TouchInteractionMonitor: STATE_TOUCH_INTERACTING -> STATE_TOUCH_EXPLORING'),
  noNext: () => log.speak('Kein weiteres Element', 'type:EVENT_TYPE_GESTURE subtype:GESTURE_SWIPE_RIGHT displayId:0 time:1 '),
  focusPage: () => focusLine('android.webkit.WebView', 'null', false),
  focusItem: () => focusLine('android.widget.Button', 'null', true),
  focusToolbar: () => focusLine('android.widget.ImageButton', 'Open the home page', false),
};

/**
 * @param {import('node:test').TestContext} t
 * @param {object} [o]
 * @param {string} [o.opened]    what TalkBack logs when a page opens
 * @param {string} [o.services]  accessibility services that are on before we start
 * @param {(swipe: { forward: boolean, count: number }) => string} [o.onSwipe]  what TalkBack logs after a swipe
 */
export async function fakePhone(t, { opened = log.focusPage() + log.speak('Chrome: Page'), services = 'null', greeting = log.speak('TalkBack on'), onSwipe = () => '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talkover-phone-'));
  const file = (name) => path.join(dir, name);
  fs.mkdirSync(file('platform-tools'));
  fs.writeFileSync(file('platform-tools/adb'), ADB, { mode: 0o755 });
  fs.writeFileSync(file('token'), 'secret');
  for (const [name, text] of Object.entries({ calls: '', logcat: '', opened, services: `${services}\n`, greeting, enabled: services === 'null' ? '0\n' : '1\n' })) fs.writeFileSync(file(name), text);

  const phone = {
    touches: [], swipes: 0, page: { href: 'http://host/', state: 'complete', status: 200 }, closedTabs: [],
    tabs: [{ id: '7', type: 'page', url: 'http://host/' }, { id: '3', type: 'page', url: 'http://old/' }],
    say: (text) => fs.appendFileSync(file('logcat'), text),
    read: (name) => fs.readFileSync(file(name), 'utf8').trim(),
    TALKBACK, logs: [],
  };

  // The emulator console: notes every touch, and lets TalkBack answer when the finger goes up.
  let from = null;
  const console = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.write('Android Console\r\nOK\r\n');
    socket.on('data', (data) => {
      for (const command of data.toString().split('\n').filter(Boolean)) {
        const [event, , x, , , down] = command.split(' ');
        if (event === 'event') {
          phone.touches.push({ x: Number(x), down: down === '1' });
          if (down === '1') from ??= Number(x);
          else { phone.say(onSwipe({ forward: Number(x) > from, count: ++phone.swipes })); from = null; }
        }
        socket.write('OK\r\n');
      }
    });
  });
  const devtools = http.createServer((req, res) => {
    if (req.url === '/json/list') return res.end(JSON.stringify(phone.tabs));
    phone.closedTabs.push(req.url.split('/').pop());
    res.end('ok');
  });
  const sockets = new WebSocketServer({ server: devtools });
  sockets.on('connection', (ws) => ws.on('message', (m) => ws.send(JSON.stringify({ id: JSON.parse(m).id, result: { result: { value: JSON.stringify(phone.page) } } }))));
  for (const server of [console, devtools]) await new Promise((r) => server.listen(0, '127.0.0.1', r));
  fs.writeFileSync(file('devtools'), String(devtools.address().port));

  const env = { FAKE_PHONE: dir, ANDROID_HOME: dir };
  const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  phone.backend = new AndroidBackend({ serial: `emulator-${console.address().port}`, timing: FAST, tokenFile: file('token'), log: (m) => phone.logs.push(m) });
  phone.heard = [];
  phone.backend.on('output', ({ data }) => phone.heard.push(data));
  t.after(async () => {
    await phone.backend.stop();
    for (const ws of sockets.clients) ws.terminate();
    console.close(); devtools.closeAllConnections(); devtools.close();
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return phone;
}
