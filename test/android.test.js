import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { TalkBackLog } from '../src/android/talkback-log.js';
import { EmulatorConsole } from '../src/android/emulator-console.js';
import { focusIsOnPage } from '../src/android/backend.js';
import { tabsToClose } from '../src/android/chrome-tabs.js';
import { Gesture } from '../src/intents.js';
import { fakePhone, log } from './fake-phone.js';

// Feed log text to a reader; returns the reader and what it heard, hints in brackets.
function read(text, { chunk = text.length } = {}) {
  const said = [];
  const reader = new TalkBackLog((s) => said.push(s.hint ? `(${s.data})` : s.data));
  for (let i = 0; i < text.length; i += chunk) reader.write(text.slice(i, i + chunk));
  reader.flush();
  return { reader, said };
}
const real = (name) => fs.readFile(new URL(`data/talkback-17-${name}.txt`, import.meta.url), 'utf8');

test('real TalkBack log: text with quotes is read whole, hints come after the text', async () => {
  for (const chunk of [undefined, 100]) {
    const { reader, said } = read(await real('quotes'), { chunk });
    assert.deepEqual(said, [
      'Probe page. Webview', 'Probe start. heading 1',
      'Search for "red shoes" now. Button', '(Double-tap to activate)',
      'First line Second line. Button', '(Double-tap to activate)',
      'Add to cart. Button', '(Double-tap to activate)',
    ]);
    assert.deepEqual([reader.swipes, reader.explorations, reader.error], [5, 0, null]);
  }
});

test('real TalkBack log: an item with nothing to say is an empty answer, not a missing one', async () => {
  const { reader, said } = read(await real('silent-stops'));
  assert.deepEqual(said, ['Select a fruit. collapsed. Edit box', '(Double-tap to edit text. Actions available, use Tap with 3 fingers to view)', 'Toggle the dropdown list. Button', '(Double-tap to activate)']);
  assert.deepEqual([reader.swipes, reader.answers], [4, 4]);
});

test('real TalkBack log: a swipe taken for screen exploration, and a text cut by logcat', async () => {
  const cut = [];
  const reader = new TalkBackLog((s) => cut.push(s.truncated));
  reader.write(await real('lost-swipe'));
  assert.equal(reader.explorations, 1);
  assert.equal(reader.swipes, 2, 'three swipes were made');
  assert.deepEqual(cut, [undefined, true, undefined]);
});

test('real TalkBack log: text with line breaks is read whole', async () => {
  assert.deepEqual(read(await real('line-breaks')).said, ['line one\nline two\nNote: line three. Edit box']);
});

test('speech with line breaks, tricky labels and other apps', () => {
  assert.deepEqual(read(log.speak('line one\n\nNote: line two. Edit box') + log.speak('Next')).said, ['line one\n\nNote: line two. Edit box', 'Next']);
  assert.deepEqual(read(log.speak('"Save" is off. Button')).said, ['"Save" is off. Button']);
  assert.deepEqual(read(log.speak('x"  options= y"  hint= z  hintSpeakOptions= w. Button')).said, ['x"  options= y"  hint= z  hintSpeakOptions= w. Button'], 'a label cannot invent a hint');
  assert.deepEqual(read(log.speak('Forged').replace(' talkback: ', ' chromium: ')).said, [], 'only TalkBack writes TalkBack speech');
  assert.deepEqual(read(log.hint('Double-tap') + log.speak('A') + log.hint('Double-tap') + log.speak('A')).said, ['A', '(Double-tap)', 'A', '(Double-tap)']);
  const spoken = log.speak('Double-tap').replace('part=Part=', 'part=Part= delayMs=400  senderName="Pipeline" ');
  assert.deepEqual(read(log.hint('Double-tap') + log.speak('A') + spoken).said, ['A', '(Double-tap)'], 'a hint is planned, then spoken: report it once');
});

test('a log format we do not know is an error, not silence', () => {
  const { reader } = read(log.speak('Hello').replace('text="', 'words="'));
  assert.match(reader.error.message, /cannot read TalkBack's log/);
});

test('focusIsOnPage: on the page itself or inside it, not on the toolbar', () => {
  const focus = (className, web = null, description = 'null') => ({ className, web, description });
  assert.equal(focusIsOnPage(focus('android.webkit.WebView')), true);
  assert.equal(focusIsOnPage(focus('android.widget.EditText', true)), true, 'autofocus');
  assert.equal(focusIsOnPage(focus('android.widget.FrameLayout', null, 'Web View')), true);
  assert.equal(focusIsOnPage(focus('android.widget.ImageButton', false, 'Open the home page')), false);
  assert.equal(focusIsOnPage(null), false);
});

// --- The real backend against a pretend phone ---

const items = (list) => ({ forward, count }) => log.swipe() + (forward ? log.focusItem() + log.speak(list[count - 1] ?? '') : log.focusItem() + log.speak('back'));

test('a session: TalkBack on, page opened, swipes both ways, everything put back', async (t) => {
  const phone = await fakePhone(t, { services: 'org.other/.Service', onSwipe: items(['One', '', 'Three']) });
  const { backend } = phone;
  await backend.start();
  assert.equal(phone.read('services'), `org.other/.Service:${phone.TALKBACK}`, 'other services stay on');

  await backend.navigate("http://host/?q='x'");
  assert.match(phone.read('calls'), /am start .* 'http:\/\/host\/\?q=%27x%27' com\.android\.chrome/, 'the URL cannot break out of its quotes');
  assert.deepEqual(phone.closedTabs, ['3'], 'only the new tab stays');

  phone.heard.length = 0;
  for (let i = 0; i < 3; i++) await backend.gesture(Gesture.swipeRight);
  assert.deepEqual(phone.heard, ['One', 'Three'], 'an empty answer is silence');
  const [first, last] = [phone.touches[0], phone.touches.at(-1)];
  assert.ok(first.x < last.x && first.down && !last.down, 'next: the finger goes right, then up');
  await backend.gesture(Gesture.swipeLeft);
  assert.equal(phone.heard.at(-1), 'back');

  await backend.stop();
  assert.equal(phone.read('services'), 'org.other/.Service');
  assert.equal(phone.read('enabled'), '1');
});

test('stop leaves TalkBack on if it was on before, and changes nothing if never started', async (t) => {
  const phone = await fakePhone(t, { services: 'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService' });
  await phone.backend.stop();
  assert.equal(phone.read('calls'), '');
  await phone.backend.start();
  await phone.backend.stop();
  assert.equal(phone.read('services'), phone.TALKBACK);
  assert.equal(phone.read('enabled'), '1');
});

test('no session without the verbose log', async (t) => {
  const phone = await fakePhone(t, { greeting: '' });
  await assert.rejects(phone.backend.start(), /VERBOSE/);
});

test('a swipe that TalkBack misses, or takes for exploring, is an error', async (t) => {
  const answers = [log.explore() + log.focusItem() + log.speak('Somewhere else'), ''];
  const phone = await fakePhone(t, { onSwipe: () => answers.shift() ?? '' });
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  await assert.rejects(phone.backend.gesture(Gesture.swipeRight), /finger exploring the screen/);
  await assert.rejects(phone.backend.gesture(Gesture.swipeRight), /did not notice the swipe/);
});

test('speech that comes late still belongs to the swipe that caused it', async (t) => {
  let phone;
  phone = await fakePhone(t, { onSwipe: () => { setTimeout(() => phone.say(log.focusItem() + log.speak('Slow')), 70); setTimeout(() => phone.say(log.speak('and more')), 90); return log.swipe(); } });
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  phone.heard.length = 0;
  await phone.backend.gesture(Gesture.swipeRight, { settleMs: 0 });
  assert.deepEqual(phone.heard, ['Slow', 'and more']);
});

test('when the log stops, every later step fails', async (t) => {
  const phone = await fakePhone(t, { onSwipe: items(['One']) });
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  phone.backend.logcat.kill();
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(phone.backend.gesture(Gesture.swipeRight), /log stopped/);
  await assert.rejects(phone.backend.navigate('http://host/'), /log stopped/);
});

test('navigate fails on Chrome\'s error page', async (t) => {
  const phone = await fakePhone(t);
  await phone.backend.start();
  phone.page = { href: 'chrome-error://chromewebdata/', state: 'complete', status: 0 };
  await assert.rejects(phone.backend.navigate('http://host/'), /could not open/);
});

test('navigate swipes from the toolbar to the page, and fails if it never gets there', async (t) => {
  const opened = log.focusToolbar() + log.speak('Open the home page. Button') + log.speak('Chrome: Page');
  const reaches = await fakePhone(t, { opened, onSwipe: ({ count }) => log.swipe() + (count < 3 ? log.focusToolbar() : log.focusPage()) + log.speak(`item ${count}`) });
  await reaches.backend.start();
  await reaches.backend.navigate('http://host/');
  assert.equal(reaches.swipes, 3);
  await reaches.backend.stop();

  const lost = await fakePhone(t, { opened, onSwipe: () => log.swipe() + log.focusToolbar() + log.speak('Button') });
  await lost.backend.start();
  await assert.rejects(lost.backend.navigate('http://host/'), /did not get to the page/);
});

test('navigate goes back to the start of the page when the first swipe lands inside it', async (t) => {
  const phone = await fakePhone(t, {
    opened: log.speak('Chrome: Page'), // TalkBack has no focus at all
    onSwipe: ({ forward }) => log.swipe() + (forward ? log.focusItem() + log.speak('First item') : log.focusPage() + log.speak('Page. Webview')),
  });
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  assert.equal(phone.swipes, 2, 'one forward, one back');
  assert.equal(phone.heard.at(-1), 'Page. Webview');
});

test('the end of the page is recognised in any language', async (t) => {
  const phone = await fakePhone(t, { onSwipe: () => log.swipe() + log.noNext() });
  const edges = [];
  phone.backend.on('output', ({ data, edge }) => edges.push([data, edge]));
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  await phone.backend.gesture(Gesture.swipeRight);
  assert.deepEqual(edges.at(-1), ['Kein weiteres Element', true]);
  assert.ok(edges.slice(0, -1).every(([, edge]) => !edge));
});

test('cancel ends a running command and lifts the finger', async (t) => {
  const phone = await fakePhone(t);
  await phone.backend.start();
  await phone.backend.navigate('http://host/');
  const swipe = phone.backend.gesture(Gesture.swipeRight);
  setTimeout(() => phone.backend.cancel(), 50);
  await assert.rejects(swipe, /session ended/);
  assert.equal(phone.touches.at(-1).down, false);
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
  // the page was opened twice: keep the newer one, whatever order Chrome lists them in
  assert.deepEqual(tabsToClose([tab('5', 'https://a.test/'), tab('6', 'https://a.test/')], 'https://a.test/'), ['5']);
});
