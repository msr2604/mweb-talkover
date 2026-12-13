import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { parseSpeech, SpeechParser } from '../src/android/talkback-log.js';
import { EmulatorConsole } from '../src/android/emulator-console.js';
import { focusIsOnPage } from '../src/android/backend.js';
import { tabsToClose } from '../src/android/chrome-tabs.js';

const TEXT = (t) => `12-06 18:26:37.160  1124  1124 D talkback: Actors: act() eventId=x part=Part= speech= action=SPEAK  text="${t}"  options= queueMode=QUEUE`;
const HINT = (h) => `12-06 18:26:37.160  1124  1124 D talkback: Actors: act() eventId=x part=Part= speech= action=SPEAK  hint= ${h}  hintSpeakOptions= queueMode=QUEUE`;

test('parseSpeech reads text and hints', () => {
  assert.deepEqual(parseSpeech(TEXT('Plum. Check box')), [{ data: 'Plum. Check box', hint: false }]);
  assert.deepEqual(parseSpeech(HINT('Double-tap to toggle')), [{ data: 'Double-tap to toggle', hint: true }]);
  assert.deepEqual(parseSpeech(TEXT('x').replace('Actors: act()', 'Pipeline: execute()')), [], 'pipeline echo lines are ignored');
  assert.deepEqual(parseSpeech('12-06 D talkback: Actors: act() action=SPEAK  text="Hi"  hint= null  hintSpeakOptions='), [{ data: 'Hi', hint: false }]);
  assert.deepEqual(parseSpeech('random'), []);
});

test('SpeechParser puts hints after the text and handles split chunks', () => {
  const out = [];
  const parser = new SpeechParser((p) => out.push(p.hint ? `(${p.data})` : p.data));
  const log = `${HINT('Double-tap to toggle')}\n${TEXT('Apple. Check box')}\n${TEXT('Apple')}\n${HINT('Double-tap to toggle')}\n`;
  parser.write(log.slice(0, 50));
  parser.write(log.slice(50));
  assert.deepEqual(out, ['Apple. Check box', '(Double-tap to toggle)', 'Apple']);
  parser.flush();
  assert.deepEqual(out.at(-1), '(Double-tap to toggle)');
  assert.equal(parser.heard, 4);
});

test('EmulatorConsole authenticates, sends touches, and reports KO and disconnects', async (t) => {
  const tokenFile = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'talkover-')), 'token');
  await fs.writeFile(tokenFile, 'secret\n');
  const received = [];
  const server = net.createServer((sock) => {
    sock.write('Android Console: type help\r\nOK\r\n');
    sock.on('data', (d) => {
      for (const line of d.toString().split('\n').filter(Boolean)) {
        received.push(line);
        if (line === 'bad') sock.write('KO: unknown command\r\n');
        else if (line === 'quit') sock.destroy();
        else sock.write('OK\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());

  const console = new EmulatorConsole({ port: server.address().port, tokenFile, timeoutMs: 500 });
  await console.connect();
  await console.touch(10.4, 20.6, true);
  await assert.rejects(console.command('bad'), /KO: unknown command/);
  await console.touch(10, 20, false); // still usable after a KO
  assert.deepEqual(received, ['auth secret', 'event mouse 10 21 0 1', 'bad', 'event mouse 10 20 0 0']);
  await assert.rejects(console.command('quit'), /closed/);
});

test('focusIsOnPage checks where TalkBack focus landed after opening a page', () => {
  assert.equal(focusIsOnPage(['Browse mode on', '0 percent. Progress bar', 'Checkbox demo. Webview', 'Chrome: Checkbox demo']), true);
  assert.equal(focusIsOnPage(['0 percent. Progress bar', 'Chrome', 'Browse mode on', 'Checkbox demo. Webview', 'Open the home page. Button', 'Chrome: Checkbox demo']), false, 'focus moved on to the toolbar');
  assert.equal(focusIsOnPage([]), false);
});

test('tabsToClose keeps the page just opened and closes the rest', () => {
  const tab = (id, url, type = 'page') => ({ id, url, type });
  const open = [tab('1', 'http://10.0.2.2:5000/a.html?talkover=1'), tab('4', 'https://example.com/'), tab('3', 'http://10.0.2.2:5000/a.html?talkover=2')];
  assert.deepEqual(tabsToClose(open, 'http://10.0.2.2:5000/a.html?talkover=2'), ['1', '4']);
  // no tab shows the url (the page redirected): keep the newest
  assert.deepEqual(tabsToClose(open, 'https://example.com/old'), ['1', '3']);
  // only pages count; ids Chrome didn't number: close nothing rather than guess
  assert.deepEqual(tabsToClose([tab('1', 'https://a.test/'), tab('9', 'x', 'service_worker')], 'https://a.test'), []);
  assert.deepEqual(tabsToClose([tab('A1', 'https://a.test/'), tab('B2', 'https://b.test/')], 'https://c.test/'), []);
  assert.deepEqual(tabsToClose([], 'https://a.test/'), []);
});
