// VoiceOver in Safari on the iOS Simulator.
//
// Xcode 27 added XCUIDevice.shared.voiceOverService: it turns VoiceOver on, moves its cursor,
// and returns what VoiceOver said. It only works inside a UI test, so `start()` launches a
// long-running test (ios/TalkoverUITests, testBridge) that takes commands from bridge.js.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Backend } from '../backend.js';
import { ATDriverError, ErrorCode } from '../errors.js';
import { Gesture } from '../intents.js';
import { run, sleep } from '../util.js';
import { Bridge } from './bridge.js';
import { ensureBooted } from './simulator.js';

const IOS_DIR = fileURLToPath(new URL('../../ios', import.meta.url));
const RUNNER_START_TIMEOUT_MS = 300_000; // first launch of the test runner can take minutes
// Apple's VoiceOver automation API returns at most this many characters per utterance.
export const UTTERANCE_LIMIT = 64;
const MOVE_RETRY_MS = 1500;
const RUNNER_STOP_TIMEOUT_MS = 20_000;
const MAX_SETTLE_MS = 60_000;
const SAFARI = 'com.apple.mobilesafari';

// Gesture -> runner op. Apple's VoiceOver automation API (Xcode 27) can only move and read.
// It has no activate (double-tap), rotor or touch-to-explore. A double-tap sent by XCUITest
// goes around VoiceOver (tested: the checkbox does not toggle), so we don't fake it.
const GESTURE_TO_OP = {
  [Gesture.swipeRight]: 'next',
  [Gesture.swipeLeft]: 'previous',
};

export class IOSBackend extends Backend {
  supportedGestures = new Set(Object.keys(GESTURE_TO_OP));

  constructor({ udid, port, derivedData = path.join(IOS_DIR, 'dd'), log = () => {}, debug = log }) {
    super();
    if (!udid) throw new Error('--udid is required for ios (see: xcrun simctl list devices)');
    Object.assign(this, { udid, port, derivedData, log, debug }); // debug: xcodebuild's chatter
    this.bridge = null; // one per runner, so an old runner can't disturb a new one
  }

  handleHttp(req, res) { return this.bridge?.handleHttp(req, res) ?? false; }

  async capabilities() {
    const { devices } = JSON.parse(await run('xcrun', ['simctl', 'list', 'devices', '-j']));
    for (const [runtime, list] of Object.entries(devices)) {
      const device = list.find((d) => d.udid === this.udid);
      if (!device) continue;
      const [, major, minor] = runtime.match(/iOS-(\d+)-(\d+)/) ?? [];
      const version = major ? `${major}.${minor}` : runtime;
      return {
        atName: 'VoiceOver', atVersion: version, platformName: 'ios',
        'talkover:platformVersion': version, 'talkover:browser': 'Safari', 'talkover:device': device.name, 'talkover:deviceId': this.udid,
      };
    }
    throw new ATDriverError(ErrorCode.sessionNotCreated, `simulator ${this.udid} not found (see: xcrun simctl list devices)`);
  }

  async start() {
    if (!fs.existsSync(path.join(this.derivedData, 'Build', 'Products'))) {
      throw new ATDriverError(ErrorCode.sessionNotCreated, `iOS runner is not built yet; run: npx talkover build-ios --udid ${this.udid}`);
    }
    await ensureBooted(this.udid, { log: this.log });
    // A Safari left over from an earlier session never loads accessibility for a new test runner
    // ("has not loaded accessibility", xcodebuild exit 65). Start from a closed Safari instead.
    await run('xcrun', ['simctl', 'terminate', this.udid, SAFARI]).catch(() => {}); // not running is fine

    const bridge = this.bridge = new Bridge((speech) => this.say(speech));
    const runner = this.runner = spawn('xcodebuild', [
      'test-without-building', '-project', path.join(IOS_DIR, 'Talkover.xcodeproj'), '-scheme', 'Talkover',
      '-destination', `id=${this.udid}`, '-derivedDataPath', this.derivedData,
      '-only-testing:TalkoverUITests/TalkoverTests/testBridge',
    ], { env: { ...process.env, TEST_RUNNER_TALKOVER_BRIDGE: `http://127.0.0.1:${this.port}${bridge.path}` }, stdio: ['ignore', 'pipe', 'ignore'] });
    runner.stdout.on('data', (d) => this.debug(`[xcodebuild] ${d.toString().trim().split('\n').pop()}`));
    this.runnerGone = new Promise((resolve) => {
      runner.on('error', (err) => { bridge.close(`the iOS runner did not start: ${err.message}`); resolve(); });
      runner.on('exit', (code) => { bridge.close(`the iOS runner stopped (xcodebuild exit ${code})`); resolve(); });
    });

    await bridge.send('hello', {}, RUNNER_START_TIMEOUT_MS);
  }

  cancel() { this.bridge?.failAll('the session ended'); }

  // Wait until the runner is really gone. Two runners on one simulator break each other.
  async stop() {
    const { runner } = this;
    if (!runner) return;
    this.runner = null;
    await this.bridge.send('stop', {}, 30_000).catch(() => {});
    for (const signal of [null, 'SIGTERM', 'SIGKILL']) {
      if (signal) runner.kill(signal);
      if (await Promise.race([this.runnerGone.then(() => true), sleep(RUNNER_STOP_TIMEOUT_MS)])) return;
    }
  }

  // VoiceOver is turned on here, after the page loads, so its focus starts in the page (see TalkoverTests.swift).
  async navigate(url) {
    const { speech } = await this.bridge.send('open', { url });
    this.say(speech);
  }

  async gesture(gesture, { settleMs = 0 } = {}) {
    const op = GESTURE_TO_OP[gesture];
    if (!op) throw new ATDriverError(ErrorCode.invalidArgument, `gesture ${gesture} is not supported on iOS yet`);
    const { speech } = await this.#move(op);
    this.say(speech);
    // The runner reports what VoiceOver says on its own (live regions) while it waits for the next command.
    if (settleMs) await sleep(Math.min(settleMs, MAX_SETTLE_MS));
  }

  // Now and then VoiceOver refuses the first move after a page opens ("Failed to send moveForward command").
  // It is not ready yet; one more try a moment later works.
  async #move(op) {
    try {
      return await this.bridge.send(op);
    } catch (err) {
      if (!/Failed to send move/.test(err.message)) throw err;
      this.log(`VoiceOver refused "${op}"; trying once more`);
      await sleep(MOVE_RETRY_MS);
      return this.bridge.send(op);
    }
  }

  say(speech) {
    this.speak(speech, { truncated: speech?.length >= UTTERANCE_LIMIT });
  }
}
