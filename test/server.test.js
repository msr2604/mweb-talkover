import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';
import { Backend } from '../src/backend.js';
import { Gesture } from '../src/intents.js';
import { ATDriverClient } from '../src/client.js';
import { sleep } from '../src/util.js';

class FakeBackend extends Backend {
  supportedGestures = new Set([Gesture.swipeRight, Gesture.doubleTap]);
  calls = [];
  startDelay = 0;
  failStart = false;
  async capabilities() { return { atName: 'TalkBack', atVersion: '17', platformName: 'android' }; }
  async start() { this.calls.push('start'); await sleep(this.startDelay); if (this.failStart) throw new Error('boom'); }
  async stop() { this.calls.push('stop'); }
  async navigate(url) { this.calls.push(`navigate ${url}`); this.speak('Page'); }
  async gesture(g, o) { this.calls.push(`${g} ${JSON.stringify(o)}`); this.speak(`did ${g}`); this.speak('a hint', { hint: true }); this.speak('cut', { truncated: true }); }
}

async function setup(t) {
  const backend = new FakeBackend();
  const server = await createServer({ backend, port: 0 });
  const url = `ws://127.0.0.1:${server.address().port}/session`;
  const clients = [];
  const connect = async () => { const c = await ATDriverClient.connect(url); clients.push(c); return c; };
  t.after(() => { clients.forEach((c) => c.close()); server.close(); });
  return { backend, connect, url };
}

const code = (promise) => promise.then(() => 'ok', (e) => e.code);

test('session, intents and captured output', async (t) => {
  const { backend, connect } = await setup(t);
  const at = await connect();
  const heard = [];
  at.on('output', ({ at: time, ...o }) => { assert.ok(time > 0); heard.push(o); });

  const caps = await at.newSession({ atName: 'talkback', platformName: 'Android' });
  assert.equal(caps.atName, 'TalkBack');
  assert.match(at.sessionId, /^[0-9a-f-]{36}$/);

  await at.navigate('http://localhost:8770/');
  await at.next({ settleMs: 5 });
  await at.activate();
  assert.deepEqual(heard, [
    { data: 'Page', hint: false, truncated: false },
    { data: 'did swipeRight', hint: false, truncated: false }, { data: 'a hint', hint: true, truncated: false },
    { data: 'cut', hint: false, truncated: true },
    { data: 'did doubleTap', hint: false, truncated: false }, { data: 'a hint', hint: true, truncated: false },
    { data: 'cut', hint: false, truncated: true },
  ]);
  assert.deepEqual(backend.calls.slice(1), [
    'navigate http://localhost:8770/', 'swipeRight {"settleMs":5}', 'doubleTap {}',
  ]);
});

test('errors follow the spec', async (t) => {
  const { connect } = await setup(t);
  const at = await connect();
  assert.equal(await code(at.call('nope.cmd')), 'unknown command', 'unknown command wins over missing session');
  assert.equal(await code(at.next()), 'invalid session id');
  assert.equal(await code(at.newSession({ atName: 'NVDA' })), 'session not created');
  await at.newSession();
  assert.equal(await code(at.newSession()), 'session not created', 'one session at a time');
  assert.equal(await code(at.intent('pressKeys', { keys: ['a'] })), 'cannot simulate keyboard interaction');
  assert.equal(await code(at.intent('fly')), 'unknown user intent');
  assert.equal(await code(at.gesture('swipeUp')), 'invalid argument', 'gesture the backend cannot do');
  assert.equal(await code(at.next({ settleMs: -1 })), 'invalid argument');
  assert.equal(await code(at.navigate('javascript:alert(1)')), 'invalid argument');
  assert.deepEqual(await at.call('settings.getSupportedSettings'), { settings: [] });
  assert.equal(await code(at.call('settings.setSettings', { settings: [{ name: 'rate', value: 1 }] })), 'invalid argument');
});

test('malformed messages get invalid argument', async (t) => {
  const { url } = await setup(t);
  const ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  const replies = [];
  ws.onmessage = (e) => replies.push(JSON.parse(e.data));
  ws.send('not json');
  ws.send(JSON.stringify({ id: 7, method: 'session.new' })); // no params
  await sleep(50);
  ws.close();
  assert.deepEqual(replies.map((r) => [r.id, r.error]), [[null, 'invalid argument'], [7, 'invalid argument']]);
});

test('only one of two racing session.new calls wins', async (t) => {
  const { backend, connect } = await setup(t);
  backend.startDelay = 50;
  const [a, b] = [await connect(), await connect()];
  const results = await Promise.all([code(a.newSession()), code(b.newSession())]);
  assert.deepEqual(results.sort(), ['ok', 'session not created']);
  assert.deepEqual(backend.calls, ['start']);
});

test('failed start cleans up and allows a new session', async (t) => {
  const { backend, connect } = await setup(t);
  const at = await connect();
  backend.failStart = true;
  assert.equal(await code(at.newSession()), 'session not created');
  assert.deepEqual(backend.calls, ['start', 'stop']);
  backend.failStart = false;
  assert.equal(await code(at.newSession()), 'ok');
});

test('disconnect stops the screen reader, even mid-start', async (t) => {
  const { backend, connect } = await setup(t);
  const at = await connect();
  await at.newSession();
  at.close();
  await sleep(50);
  assert.deepEqual(backend.calls, ['start', 'stop']);

  backend.calls = []; backend.startDelay = 100;
  const at2 = await connect();
  at2.newSession().catch(() => {});
  await sleep(20);
  at2.close();
  await sleep(150);
  assert.deepEqual(backend.calls, ['start', 'stop']);
  assert.equal(await code((await connect()).newSession()), 'ok', 'server is free again');
});
