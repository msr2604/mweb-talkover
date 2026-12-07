// VoiceOver in Safari on the iOS Simulator.
// A long-running XCUITest (ios/TalkoverUITests, testBridge) polls this server over HTTP for commands and
// runs them with XCUIDevice.shared.voiceOverService (Xcode 27+ / iOS 27+). Each move returns VoiceOver's speech.
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ATDriverError } from './server.js';

const run = promisify(execFile);
const IOS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ios');

export class IOSBackend {
  constructor({ udid, port, derivedData = path.join(IOS_DIR, 'dd'), log = () => {} }) {
    if (!udid) throw new Error('--udid is required for ios');
    Object.assign(this, { udid, port, derivedData, log });
    this.pending = [];   // commands waiting for the runner
    this.waiter = null;  // runner's open GET /bridge/command
    this.replies = new Map();
    this.nextId = 1;
    this.onOutput = () => {};
  }

  // HTTP bridge used by the XCUITest runner. Returns true when it handled the request.
  handleHttp(req, res) {
    if (req.url === '/bridge/command' && req.method === 'GET') {
      if (this.pending.length) return this.#deliver(res, this.pending.shift()), true;
      this.waiter = res; return true;
    }
    if (req.url === '/bridge/result' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const r = JSON.parse(body);
        this.replies.get(r.id)?.(r); this.replies.delete(r.id);
        res.writeHead(200).end('{}');
      });
      return true;
    }
    return false;
  }
  #deliver(res, cmd) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(cmd)); }

  send(op, extra = {}, timeoutMs = 120000) {
    const cmd = { id: this.nextId++, op, ...extra };
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.replies.delete(cmd.id); reject(new ATDriverError('unknown error', `runner timed out on ${op}`)); }, timeoutMs);
      this.replies.set(cmd.id, (r) => { clearTimeout(t); r.error ? reject(new ATDriverError('unknown error', r.error)) : resolve(r); });
      if (this.waiter) { const w = this.waiter; this.waiter = null; this.#deliver(w, cmd); } else this.pending.push(cmd);
    });
  }

  async capabilities() {
    const list = JSON.parse((await run('xcrun', ['simctl', 'list', 'devices', '-j'])).stdout);
    for (const [runtime, devices] of Object.entries(list.devices)) {
      const d = devices.find((x) => x.udid === this.udid);
      if (d) {
        const version = runtime.match(/iOS-(\d+)-(\d+)/);
        return {
          atName: 'VoiceOver', atVersion: version ? `iOS ${version[1]}.${version[2]}` : runtime, platformName: 'ios',
          'talkover:browser': 'Safari', 'talkover:device': d.name,
        };
      }
    }
    throw new ATDriverError('session not created', `simulator ${this.udid} not found`);
  }

  async start() {
    await run('xcrun', ['simctl', 'boot', this.udid]).catch(() => {}); // already booted is fine
    this.runner = spawn('xcodebuild', [
      'test-without-building', '-project', path.join(IOS_DIR, 'Talkover.xcodeproj'), '-scheme', 'Talkover',
      '-destination', `id=${this.udid}`, '-derivedDataPath', this.derivedData,
      '-only-testing:TalkoverUITests/TalkoverTests/testBridge',
    ], { env: { ...process.env, TEST_RUNNER_TALKOVER_BRIDGE: `http://127.0.0.1:${this.port}/bridge` } });
    this.runner.stdout.on('data', (d) => this.log(`[xcodebuild] ${d.toString().trim().split('\n').pop()}`));
    this.runner.on('exit', (code) => this.log(`[xcodebuild] exited ${code}`));
    await this.send('hello', {}, 300000); // runner is up (first launch can take minutes)
    // VoiceOver is turned on by the first navigate (see TalkoverTests.swift "open").
  }

  async stop() {
    await this.send('stop', {}, 30000).catch(() => {});
    this.runner?.kill();
  }

  async navigate(url) { await this.send('open', { url }); }

  async intent(name, params) {
    const op = { 'talkover:next': 'next', 'talkover:previous': 'previous', 'talkover:activate': 'activate' }[name]
      ?? { swipeRight: 'next', swipeLeft: 'previous', doubleTap: 'activate' }[params.gesture];
    if (!op) throw new ATDriverError('invalid argument', `gesture ${params.gesture} is not supported on iOS yet`);
    const r = await this.send(op);
    if (r.speech) this.onOutput(r.speech);
  }
}
