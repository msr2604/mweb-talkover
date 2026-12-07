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
import { run } from '../util.js';
import { Bridge } from './bridge.js';

const IOS_DIR = fileURLToPath(new URL('../../ios', import.meta.url));
const RUNNER_START_TIMEOUT_MS = 300_000; // first launch of the test runner can take minutes

// Gesture -> runner op. Apple's VoiceOver automation API (Xcode 27) can only move and read.
// It has no activate (double-tap), rotor or touch-to-explore. A double-tap sent by XCUITest
// goes around VoiceOver (tested: the checkbox does not toggle), so we don't fake it.
const GESTURE_TO_OP = {
  [Gesture.swipeRight]: 'next',
  [Gesture.swipeLeft]: 'previous',
};

export class IOSBackend extends Backend {
  supportedGestures = new Set(Object.keys(GESTURE_TO_OP));

  constructor({ udid, port, derivedData = path.join(IOS_DIR, 'dd'), log = () => {} }) {
    super();
    if (!udid) throw new Error('--udid is required for ios (see: xcrun simctl list devices)');
    Object.assign(this, { udid, port, derivedData, log });
    this.bridge = new Bridge();
  }

  handleHttp(req, res) { return this.bridge.handleHttp(req, res); }

  async capabilities() {
    const { devices } = JSON.parse(await run('xcrun', ['simctl', 'list', 'devices', '-j']));
    for (const [runtime, list] of Object.entries(devices)) {
      const device = list.find((d) => d.udid === this.udid);
      if (!device) continue;
      const [, major, minor] = runtime.match(/iOS-(\d+)-(\d+)/) ?? [];
      const version = major ? `${major}.${minor}` : runtime;
      return {
        atName: 'VoiceOver', atVersion: version, platformName: 'ios',
        'talkover:platformVersion': version, 'talkover:browser': 'Safari', 'talkover:device': device.name,
      };
    }
    throw new ATDriverError(ErrorCode.sessionNotCreated, `simulator ${this.udid} not found (see: xcrun simctl list devices)`);
  }

  async start() {
    if (!fs.existsSync(path.join(this.derivedData, 'Build', 'Products'))) {
      throw new ATDriverError(ErrorCode.sessionNotCreated, `iOS runner is not built yet; run: npm run build:ios -- ${this.udid}`);
    }
    await run('xcrun', ['simctl', 'boot', this.udid]).catch(() => {}); // already booted is fine

    this.runner = spawn('xcodebuild', [
      'test-without-building', '-project', path.join(IOS_DIR, 'Talkover.xcodeproj'), '-scheme', 'Talkover',
      '-destination', `id=${this.udid}`, '-derivedDataPath', this.derivedData,
      '-only-testing:TalkoverUITests/TalkoverTests/testBridge',
    ], { env: { ...process.env, TEST_RUNNER_TALKOVER_BRIDGE: `http://127.0.0.1:${this.port}/bridge` } });
    this.runner.stdout.on('data', (d) => this.log(`[xcodebuild] ${d.toString().trim().split('\n').pop()}`));
    this.runner.on('exit', (code) => {
      this.runner = null;
      this.bridge.failAll(`the iOS runner stopped (xcodebuild exit ${code})`);
    });

    await this.bridge.send('hello', {}, RUNNER_START_TIMEOUT_MS);
  }

  async stop() {
    if (!this.runner) return;
    await this.bridge.send('stop', {}, 30_000).catch(() => {});
    this.runner?.kill();
  }

  // VoiceOver is turned on here, after the page loads, so its focus starts in the page (see TalkoverTests.swift).
  async navigate(url) {
    const { speech } = await this.bridge.send('open', { url });
    this.speak(speech);
  }

  async gesture(gesture) {
    const op = GESTURE_TO_OP[gesture];
    if (!op) throw new ATDriverError(ErrorCode.invalidArgument, `gesture ${gesture} is not supported on iOS yet`);
    const { speech } = await this.bridge.send(op);
    this.speak(speech);
  }
}
