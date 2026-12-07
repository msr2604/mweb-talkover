import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';
import { parseSpeech } from '../src/android.js';

class FakeBackend {
  onOutput = () => {};
  async capabilities() { return { atName: 'TalkBack', atVersion: '17', platformName: 'android' }; }
  async start() {} async stop() {} async navigate() { this.onOutput('Page loaded'); }
  async intent(name) { this.onOutput(`did ${name}`); }
}

async function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
  await new Promise((r) => (ws.onopen = r));
  const msgs = []; let id = 1; const waits = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method) msgs.push(m); else waits.get(m.id)?.(m); };
  const call = (method, params) => new Promise((r) => { const i = id++; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  return { ws, msgs, call };
}

test('AT Driver session, intents, events, errors', async () => {
  const srv = await createServer({ backend: new FakeBackend(), port: 0 });
  const { port } = srv.address();
  const c = await client(port);
  assert.equal((await c.call('interaction.userIntent', { name: 'talkover:next' })).error, 'invalid session id');
  const s = await c.call('session.new', { capabilities: { alwaysMatch: { atName: 'TalkBack' } } });
  assert.match(s.result.sessionId, /^[0-9a-f-]{36}$/);
  assert.equal(s.result.capabilities.platformName, 'android');
  assert.equal((await c.call('session.new', { capabilities: {} })).error, 'session not created');
  assert.deepEqual((await c.call('interaction.userIntent', { name: 'talkover:next' })).result, {});
  assert.equal(c.msgs.at(-1).method, 'interaction.capturedOutput');
  assert.equal(c.msgs.at(-1).params.data, 'did talkover:next');
  assert.equal((await c.call('interaction.userIntent', { name: 'pressKeys', keys: ['a'] })).error, 'cannot simulate keyboard interaction');
  assert.equal((await c.call('interaction.userIntent', { name: 'fly' })).error, 'unknown user intent');
  assert.equal((await c.call('nope.cmd', {})).error, 'unknown command');
  const c2 = await client(port);
  assert.equal((await c2.call('session.new', { capabilities: { alwaysMatch: { atName: 'NVDA' } } })).error, 'session not created');
  c.ws.close(); c2.ws.close(); srv.close();
});

test('parse TalkBack verbose speech lines', () => {
  const line = '12-06 18:11:10.730  4364  4364 D talkback: Actors: act() eventId=x part=Part= speech= action=SPEAK  text="Plum. Check box"  options= earcons=[1]';
  assert.deepEqual(parseSpeech(line), [{ data: 'Plum. Check box' }]);
  const hint = '12-06 D talkback: Actors: act() eventId=x part=Part= interruptLevel=2  speech= action=SPEAK  hint= Double-tap to toggle  hintSpeakOptions= queueMode=QUEUE';
  assert.deepEqual(parseSpeech(hint), [{ data: 'Double-tap to toggle', 'talkover:hint': true }]);
  assert.deepEqual(parseSpeech('random line'), []);
});
