import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import { Backend } from '../src/backend.js';
import { Gesture } from '../src/intents.js';
import { ATDriverClient } from '../src/client.js';
import { walkPage, stepText, repeatWalks, pageName, readRuns, buildReport, servePages } from '../src/tools/index.js';
import { endMarker } from '../src/cli/session.js';

// A screen reader that reads a fixed list of lines, one per "next", then repeats the last one.
class ScriptedBackend extends Backend {
  supportedGestures = new Set([Gesture.swipeRight]);
  constructor(pages) { super(); this.pages = pages; this.opened = []; }
  async capabilities() { return { atName: 'FakeReader', atVersion: '1', platformName: 'android', 'talkover:browser': 'Browser 1', 'talkover:platformVersion': '1' }; }
  async start() {}
  async navigate(url) {
    this.opened.push(url);
    const { pathname } = new URL(url);
    if (!this.pages[pathname]) throw new Error(`no page ${pathname}`);
    this.lines = [...this.pages[pathname]];
    this.speak('Browser: page');
  }
  async gesture() {
    const line = this.lines.length > 1 ? this.lines.shift() : this.lines[0];
    for (const part of [].concat(line)) this.speak(part.text ?? part, part);
  }
}

async function setup(t, pages) {
  const backend = new ScriptedBackend(pages);
  const server = await createServer({ backend, port: 0 });
  const url = `ws://127.0.0.1:${server.address().port}/session`;
  const clients = [];
  const connect = async () => { const c = await ATDriverClient.connect(url); clients.push(c); return c; };
  t.after(() => { clients.forEach((c) => c.close()); server.close(); });
  return { backend, connect };
}

test('walkPage stops at the end marker and keeps what was said', async (t) => {
  const { backend, connect } = await setup(t, { '/a.html': ['Title', ['Apple. Check box', { text: 'Double-tap to toggle', hint: true }], 'Demo end', 'After'] });
  const at = await connect();
  await at.newSession();
  const seen = [];
  const { steps, ended, url } = await walkPage(at, 'http://host/a.html', { end: /Demo end/, onStep: (s, i) => seen.push(i) });

  assert.equal(ended, 'end-marker');
  assert.deepEqual(steps.map((s) => s.action), ['open', 'next', 'next', 'next']);
  assert.deepEqual(steps[2].said, [{ data: 'Apple. Check box' }, { data: 'Double-tap to toggle', hint: true }]);
  assert.equal(stepText(steps[2]), 'Apple. Check box | (hint) Double-tap to toggle');
  assert.ok(steps.every((s, i) => i === 0 || s.ms >= steps[i - 1].ms));
  assert.deepEqual(seen, [0, 1, 2, 3]);
  assert.match(url, /^http:\/\/host\/a\.html\?talkover=\d+$/); // a fresh copy, not a cached one
  assert.equal(backend.opened[0], url);
});

test('walkPage notices the end of the page, a stuck focus and the step limit', async (t) => {
  const { connect } = await setup(t, {
    '/end.html': ['One', 'No next focusable item'],
    '/stuck.html': ['One', 'Two'],
    '/long.html': ['1', '2', '3', '4', '5', '6'],
  });
  const at = await connect();
  await at.newSession();
  assert.equal((await walkPage(at, 'http://host/end.html')).ended, 'end-of-page');

  const stuck = await walkPage(at, 'http://host/stuck.html', { stuckAfter: 3 });
  assert.equal(stuck.ended, 'stuck');
  assert.deepEqual(stuck.steps.slice(1).map((s) => stepText(s)), ['One', 'Two', 'Two', 'Two']);

  const long = await walkPage(at, 'http://host/long.html', { maxSteps: 2, fresh: false });
  assert.equal(long.ended, 'max-steps');
  assert.equal(long.url, 'http://host/long.html');
});

test('cut-off speech is marked', () => {
  assert.equal(stepText({ said: [{ data: 'A long line', truncated: true }] }), 'A long line…');
  assert.equal(stepText({ said: [] }), '(nothing)');
});

test('repeatWalks saves every walk and carries on after an error; the report compares the runs', async (t) => {
  const { backend, connect } = await setup(t, { '/': ['Home'], '/a.html': ['Apple', 'Demo end'], '/sub/b.html': ['Pear', 'Demo end'] });
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'talkover-'));
  t.after(() => fs.rm(outDir, { recursive: true }));

  const lines = [];
  const done = await repeatWalks({
    urls: ['http://host/a.html', 'http://host/missing.html', 'http://host/sub/b.html'],
    outDir, repeats: 2, connect, warmup: 'http://host/', walk: { end: /Demo end/ }, log: (l) => lines.push(l),
  });
  assert.equal(done.length, 6);
  assert.equal(done.filter((d) => d.error).length, 2);
  assert.match(lines[1], /^missing run 1: ERROR /);
  assert.deepEqual((await fs.readdir(outDir)).sort(), [
    'a.run1.json', 'a.run2.json', 'missing.run1.json', 'missing.run2.json', 'sub__b.run1.json', 'sub__b.run2.json',
  ]);
  assert.ok(backend.opened.includes('http://host/'));

  // Make run 2 of "a" differ, as a flaky screen reader would.
  const file = path.join(outDir, 'a.run2.json');
  const run2 = JSON.parse(await fs.readFile(file, 'utf8'));
  run2.steps[1].said[0].data = 'Toolbar';
  await fs.writeFile(file, JSON.stringify(run2));

  const groups = await readRuns(outDir);
  assert.equal(groups.length, 1);
  const { markdown, repeatable } = buildReport(groups, { title: 'Demo' });
  assert.deepEqual(Object.values(repeatable), ['1/3']);
  assert.match(markdown, /^# Demo/);
  assert.match(markdown, /## FakeReader 1 · Browser 1 · android 1/);
  assert.match(markdown, /\| a \| 1\/2 \| 2 \| end-marker \|/);
  assert.match(markdown, /\| sub\/b \| 2\/2 \| 2 \| end-marker \|/);
  assert.match(markdown, /\| missing \| 0\/2 \| - \| - ⚠️ run 1: .*no page/);
  assert.match(markdown, /Differs in 1 run\(s\): step 1: "Toolbar" instead of "Apple"/);
});

test('readRuns makes one group per subfolder', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'talkover-'));
  t.after(() => fs.rm(dir, { recursive: true }));
  for (const reader of ['talkback', 'voiceover']) {
    await fs.mkdir(path.join(dir, reader));
    await fs.writeFile(path.join(dir, reader, 'a.run1.json'), JSON.stringify({ page: 'a', run: 1, ended: 'end-marker', steps: [] }));
  }
  assert.deepEqual((await readRuns(dir)).map((g) => [g.name, g.runs.length]), [['talkback', 1], ['voiceover', 1]]);
});

test('pageName and endMarker', () => {
  assert.equal(pageName('http://10.0.2.2:8771/fixed/file-input.html?x=1'), 'fixed/file-input');
  assert.equal(pageName('http://host/'), 'index');
  assert.equal(pageName('http://host/docs/'), 'docs/index');
  assert.ok(endMarker('Demo end (1)').test('x Demo end (1)'));
  assert.equal(endMarker(undefined), undefined);
});

test('servePages serves files from a folder only', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'talkover-'));
  await fs.writeFile(path.join(dir, 'index.html'), '<h1>Hi</h1>');
  const pages = await servePages(dir);
  t.after(() => { pages.close(); return fs.rm(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${pages.port}`;

  const home = await fetch(`${base}/`);
  assert.equal(await home.text(), '<h1>Hi</h1>');
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.equal(home.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${base}/nope.html`)).status, 404);
  assert.notEqual((await fetch(`${base}/..%2f..%2fetc/passwd`)).status, 200);
});

test('server.shutdown() drops connected clients so the process can exit', async () => {
  const server = await createServer({ backend: new ScriptedBackend({}), port: 0 });
  const url = `ws://127.0.0.1:${server.address().port}/session`;
  const at = await ATDriverClient.connect(url);
  await at.newSession();
  const closed = new Promise((resolve) => { at.ws.addEventListener('close', resolve); });
  await server.shutdown();
  await closed;
  await assert.rejects(ATDriverClient.connect(url));
});

test('a new session right after the last one closes waits for the screen reader to stop', async (t) => {
  const events = [];
  const backend = new ScriptedBackend({});
  backend.start = async () => { events.push('start'); };
  backend.stop = async () => { events.push('stop…'); await new Promise((r) => setTimeout(r, 100)); events.push('stopped'); };
  const server = await createServer({ backend, port: 0 });
  t.after(() => server.shutdown());
  const url = `ws://127.0.0.1:${server.address().port}/session`;

  const first = await ATDriverClient.connect(url);
  await first.newSession();
  await first.close();
  const second = await ATDriverClient.connect(url);
  await second.newSession();
  await second.close();
  assert.deepEqual(events.slice(0, 4), ['start', 'stop…', 'stopped', 'start']);
});
