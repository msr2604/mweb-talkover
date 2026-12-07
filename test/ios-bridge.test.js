import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Bridge } from '../src/ios/bridge.js';

// Plays the part of the XCUITest runner: poll for a command, answer it.
async function runnerStep(base, answer) {
  const cmd = await (await fetch(`${base}/bridge/command`)).json();
  await fetch(`${base}/bridge/result`, { method: 'POST', body: JSON.stringify({ id: cmd.id, ...answer(cmd) }) });
  return cmd;
}

test('bridge passes commands to the runner and results back', async (t) => {
  const bridge = new Bridge();
  const server = http.createServer((req, res) => bridge.handleHttp(req, res) || res.writeHead(404).end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  // Command queued before the runner polls.
  const first = bridge.send('next');
  const cmd = await runnerStep(base, () => ({ speech: 'Apple Checkbox' }));
  assert.equal(cmd.op, 'next');
  assert.deepEqual(await first, { id: cmd.id, speech: 'Apple Checkbox' });

  // Runner polls first, then a command arrives.
  const step = runnerStep(base, (c) => ({ speech: c.url }));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await bridge.send('open', { url: 'http://x/' })).speech, 'http://x/');
  await step;

  // Runner reports an error.
  const failing = assert.rejects(bridge.send('next'), /VoiceOver is off/);
  await runnerStep(base, () => ({ error: 'VoiceOver is off' }));
  await failing;
});

test('bridge times out and fails waiting commands', async () => {
  const bridge = new Bridge();
  await assert.rejects(bridge.send('next', {}, 20), /did not answer "next"/);
  const waiting = bridge.send('next');
  bridge.failAll('runner stopped');
  await assert.rejects(waiting, /runner stopped/);
});
