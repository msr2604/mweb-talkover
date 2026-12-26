import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import WebSocketClient from 'ws';
import { createServer, versionMatches } from '../src/server.js';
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
  cancel() { this.cancelled = true; }
  gestureDelay = 0;
  async gesture(g, o) { this.calls.push(`${g} ${JSON.stringify(o)}`); await sleep(this.gestureDelay); if (this.gestureDelay) this.calls.push('done'); this.speak(`did ${g}`); this.speak('a hint', { hint: true }); this.speak('cut', { truncated: true }); }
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
  at.on('output', ({ at: time, edge, ...o }) => { assert.ok(time > 0 && edge === false); heard.push(o); });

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

// Connect like a web page would: with an Origin header.
const connectAs = (url, headers) => new Promise((resolve) => {
  const ws = new WebSocketClient(url, { headers });
  ws.on('open', () => { ws.close(); resolve('open'); });
  ws.on('unexpected-response', (req, res) => { req.destroy(); resolve(res.statusCode); });
  ws.on('error', () => {});
});

test('websites cannot connect, unless they are allowed', async (t) => {
  const { url } = await setup(t);
  assert.equal(await connectAs(url, {}), 'open');
  assert.equal(await connectAs(url, { Origin: 'https://evil.example' }), 403);
  assert.equal(await connectAs(url, { Origin: 'null' }), 403);
  assert.equal(await connectAs(url, { Host: 'evil.example:4382' }), 403);
  assert.equal(await connectAs(url.replace('/session', '/other'), {}), 404);
  assert.equal((await fetch(url.replace('ws:', 'http:'), { headers: { Origin: 'https://evil.example' } })).status, 403);

  const open = await createServer({ backend: new FakeBackend(), port: 0, allowedOrigins: ['http://localhost:3000'] });
  t.after(() => open.close());
  assert.equal(await connectAs(`ws://127.0.0.1:${open.address().port}/session`, { Origin: 'http://localhost:3000' }), 'open');
});

test('bad input does not crash the server', async (t) => {
  const { url, connect } = await setup(t);
  const { port } = new URL(url);
  for (const path of ['//', '/%', 'http://[']) {
    for (const upgrade of ['', 'Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n']) {
      const socket = net.connect(Number(port), '127.0.0.1');
      socket.on('error', () => {});
      socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\n${upgrade}\r\n`);
      await sleep(20);
      socket.destroy();
    }
  }
  const ws = new WebSocketClient(url);
  await new Promise((r) => ws.on('open', r));
  ws.on('error', () => {});
  const closed = new Promise((r) => ws.on('close', r));
  ws.send('x'.repeat(2 << 20));
  assert.equal(await closed, 1009, 'a message that is too big ends only that connection');
  assert.equal(await code((await connect()).newSession()), 'ok');
});

test('commands run one at a time, and the rest is dropped when the client leaves', async (t) => {
  const { backend, connect } = await setup(t);
  backend.gestureDelay = 30;
  const at = await connect();
  await at.newSession();
  await Promise.all([at.next(), at.next()]);
  const each = [`${Gesture.swipeRight} {}`, 'done'];
  assert.deepEqual(backend.calls, ['start', ...each, ...each]);

  backend.calls = [];
  at.next().catch(() => {});
  at.next().catch(() => {});
  await sleep(10);
  await at.close();
  const next = await connect();
  await next.newSession();
  assert.deepEqual(backend.calls, [...each, 'stop', 'start'], 'the running command ends before the next session starts');
  assert.ok(backend.cancelled);
  await at.next().then(() => assert.fail(), (err) => assert.match(err.message, /connection closed/));
});

test('a refused session does not touch the screen reader', async (t) => {
  const { backend, connect } = await setup(t);
  assert.equal(await code((await connect()).newSession({ atName: 'NVDA' })), 'session not created');
  assert.deepEqual(backend.calls, []);
  const unused = new FakeBackend();
  await (await createServer({ backend: unused, port: 0 })).shutdown();
  assert.deepEqual(unused.calls, []);
});

test('capabilities: version ranges, extension capabilities and wrong types', async (t) => {
  const { connect } = await setup(t);
  const attempt = async (want) => { const at = await connect(); const result = await code(at.newSession(want)); await at.close(); await sleep(20); return result; };
  assert.equal(await attempt({ atVersion: '>=17' }), 'ok');
  assert.equal(await attempt({ atVersion: '>17' }), 'session not created');
  assert.equal(await attempt({ 'talkover:device': 'other' }), 'session not created');
  assert.equal(await attempt({ atName: 5 }), 'invalid argument');
  assert.equal(await attempt([]), 'invalid argument');
  assert.ok(versionMatches('<18', '17.0.0.889') && versionMatches('>=17.0', '17') && !versionMatches('<17', '17.0.0.889'));
});

test('an unknown method says so, even without params or id', async (t) => {
  const { url } = await setup(t);
  const ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  const replies = [];
  ws.onmessage = (e) => replies.push(JSON.parse(e.data));
  ws.send(JSON.stringify({ id: 1, method: 'nope' }));
  ws.send(JSON.stringify({ method: 'nope', params: {} }));
  await sleep(50);
  assert.deepEqual(replies.map((r) => [r.id, r.error]), [[1, 'unknown command'], [null, 'unknown command']]);
  ws.close();
});
