import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bridge } from '../src/ios/bridge.js';
import { IOSBackend } from '../src/ios/backend.js';
import { startServer } from '../src/start.js';
import { createServer } from '../src/server.js';
import { Gesture } from '../src/intents.js';

// Plays the part of the XCUITest runner: poll for a command, answer it.
async function runnerStep(base, answer) {
  const cmd = await (await fetch(`${base}/command`)).json();
  await fetch(`${base}/result`, { method: 'POST', body: JSON.stringify({ id: cmd.id, ...answer(cmd) }) });
  return cmd;
}

async function serveBridge(t, bridge) {
  const server = http.createServer((req, res) => bridge.handleHttp(req, res) || res.writeHead(404).end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('bridge passes commands to the runner and results back', async (t) => {
  const bridge = new Bridge();
  const base = (await serveBridge(t, bridge)) + bridge.path;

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

test('only the runner can answer: the page under test does not know the secret path', async (t) => {
  const bridge = new Bridge();
  const base = await serveBridge(t, bridge);
  const waiting = bridge.send('next');
  for (const guess of ['/bridge/result', '/bridge/x/result', `/bridge/${'0'.repeat(32)}/result`]) {
    assert.equal((await fetch(base + guess, { method: 'POST', body: JSON.stringify({ id: 1, speech: 'forged' }) })).status, 404);
  }
  await runnerStep(base + bridge.path, () => ({ speech: 'real' }));
  assert.equal((await waiting).speech, 'real');
  assert.notEqual(new Bridge().path, bridge.path);
});

test('bridge survives bad bodies, keeps split characters whole, and passes on unasked speech', async (t) => {
  const heard = [];
  const bridge = new Bridge((speech) => heard.push(speech));
  const base = (await serveBridge(t, bridge)) + bridge.path;
  for (const body of ['null', '3', 'x', '']) assert.equal((await fetch(`${base}/result`, { method: 'POST', body })).status, 400);
  const bytes = Buffer.from(JSON.stringify({ speech: 'Café saved' }));
  const at = bytes.indexOf(0xc3) + 1; // in the middle of the é
  await new Promise((resolve, reject) => {
    const req = http.request(`${base}/speech`, { method: 'POST' }, (res) => res.resume().on('end', resolve)).on('error', reject);
    req.write(bytes.subarray(0, at));
    setTimeout(() => req.end(bytes.subarray(at)), 30);
  });
  assert.deepEqual(heard, ['Café saved']);
});

test('a command that timed out is never run later, and a closed bridge fails at once', async (t) => {
  const bridge = new Bridge();
  const base = (await serveBridge(t, bridge)) + bridge.path;
  await assert.rejects(bridge.send('next', {}, 20), /did not answer/);
  const next = bridge.send('previous');
  assert.equal((await runnerStep(base, () => ({}))).op, 'previous');
  await next;
  bridge.close('the runner stopped');
  await assert.rejects(bridge.send('next'), /the runner stopped/);
});

// --- The real iOS backend against a pretend Xcode ---

// Reads commands like the Swift runner does. Exits 300 ms after "stop", as the real one takes its time too.
const XCODEBUILD = `#!/usr/bin/env node
const fs = require('node:fs');
const base = process.env.TEST_RUNNER_TALKOVER_BRIDGE;
const note = (text) => fs.appendFileSync(process.env.FAKE_XCODE + '/calls', text + '\\n');
const items = ['One', 'x'.repeat(64), 'Three'];
let at = 0;
(async () => {
  note('run');
  for (;;) {
    const res = await fetch(base + '/command');
    if (res.status !== 200) process.exit(65);
    const cmd = await res.json();
    note(cmd.op);
    const post = (route, body) => fetch(base + route, { method: 'POST', body: JSON.stringify(body) });
    const reply = { id: cmd.id };
    if (cmd.op === 'open') { if (cmd.url.includes('bad')) reply.error = 'Safari could not open it'; else reply.speech = 'Title'; }
    if (cmd.op === 'next') { await post('/speech', { speech: 'Saved' }); reply.speech = items[at++]; }
    if (cmd.op === 'previous') reply.speech = 'back';
    await post('/result', reply);
    if (cmd.op === 'stop') { await new Promise((r) => setTimeout(r, 300)); note('exit'); process.exit(0); }
  }
})();
`;

async function fakeXcode(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talkover-xcode-'));
  fs.mkdirSync(path.join(dir, 'Build/Products'), { recursive: true });
  const devices = { devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [{ udid: 'U1', name: 'Phone', state: 'Booted' }] } };
  fs.writeFileSync(path.join(dir, 'xcrun'), `#!/bin/sh\n[ "$2" = list ] && echo '${JSON.stringify(devices)}'\nexit 0\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'xcodebuild'), XCODEBUILD, { mode: 0o755 });
  const { PATH } = process.env;
  Object.assign(process.env, { PATH: `${dir}:${PATH}`, FAKE_XCODE: dir });
  t.after(() => { process.env.PATH = PATH; fs.rmSync(dir, { recursive: true, force: true }); });
  const backend = new IOSBackend({ udid: 'U1', derivedData: dir });
  const server = await createServer({ backend, port: 0 });
  backend.port = server.address().port;
  t.after(() => server.shutdown());
  const heard = [];
  backend.on('output', ({ data, truncated }) => heard.push(truncated ? `${data.length} cut` : data));
  return { backend, heard, calls: () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n') };
}

test('iOS backend: next, previous, announcements and cut phrases', async (t) => {
  const { backend, heard } = await fakeXcode(t);
  await backend.start();
  await backend.navigate('http://host/');
  await backend.gesture(Gesture.swipeRight);
  await backend.gesture(Gesture.swipeRight);
  await backend.gesture(Gesture.swipeLeft);
  assert.deepEqual(heard, ['Title', 'Saved', 'One', 'Saved', '64 cut', 'back']);
  await assert.rejects(backend.navigate('http://bad/'), /could not open/);
  await backend.stop();
  await assert.rejects(backend.gesture(Gesture.swipeRight), /runner stopped/);
});

test('iOS backend: a new runner starts only after the old one is gone', async (t) => {
  const { backend, calls } = await fakeXcode(t);
  for (let i = 0; i < 2; i++) {
    await backend.start();
    await backend.navigate('http://host/');
    await backend.stop();
  }
  assert.deepEqual(calls(), ['run', 'hello', 'open', 'stop', 'exit', 'run', 'hello', 'open', 'stop', 'exit']);
});

test('iOS runner gets the real port when the server picks a free one', async (t) => {
  await fakeXcode(t);
  const server = await startServer({ platform: 'ios', udid: 'U1', port: 0 });
  t.after(() => server.stop());
  assert.doesNotMatch(server.endpoint, /:0\//);
});
