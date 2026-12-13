// TalkBack in Chrome on the Android emulator.
//
//   gestures -> emulator console touchscreen (emulator-console.js)
//   speech   <- TalkBack verbose log in logcat (talkback-log.js)
import os from 'node:os';
import path from 'node:path';
import { Backend } from '../backend.js';
import { ATDriverError, ErrorCode } from '../errors.js';
import { Gesture } from '../intents.js';
import { run, sleep } from '../util.js';
import { closeOtherTabs } from './chrome-tabs.js';
import { EmulatorConsole } from './emulator-console.js';
import { SpeechParser, followLogcat } from './talkback-log.js';

const TALKBACK_PACKAGE = 'com.google.android.marvin.talkback';
const TALKBACK_SERVICE = `${TALKBACK_PACKAGE}/${TALKBACK_PACKAGE}.TalkBackService`;
const CHROME_PACKAGE = 'com.android.chrome';

// Gesture shape. Swipes faster than ~300 ms are dropped, so: 8 steps x 40 ms.
const SWIPE_STEPS = 8;
const STEP_MS = 40;
const SWIPE_LENGTH = 0.23;    // half-length of a swipe, as a share of screen width
const DOUBLE_TAP_GAP_MS = 80;
const DEFAULT_SETTLE_MS = 1200; // wait for TalkBack to speak after a gesture
const PAGE_LOAD_TIMEOUT_MS = 20000; // wait this long for TalkBack to announce the Chrome window
const PAGE_SETTLE_MS = 1500;
const STARTUP_MS = 4000;

export function adbPath() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library/Android/sdk');
  return path.join(sdk, 'platform-tools', 'adb');
}

// After opening a page, TalkBack reads what it focused, then the window title ("Chrome: ...").
// Focus is on the page when the last thing it focused is the web view ("<title>. Webview").
export function focusIsOnPage(said) {
  const focused = said.filter((data) => !data.startsWith('Chrome')).at(-1) ?? '';
  return /\bWebview$/i.test(focused);
}

export class AndroidBackend extends Backend {
  supportedGestures = new Set(Object.values(Gesture));

  constructor({ serial = 'emulator-5554', log = () => {} } = {}) {
    super();
    if (!/^emulator-\d+$/.test(serial)) throw new Error(`--serial must be an emulator like emulator-5554 (got ${serial}); real phones are not supported yet`);
    this.serial = serial;
    this.log = log;
    this.adb = adbPath();
  }

  adbShell(...args) { return run(this.adb, ['-s', this.serial, 'shell', ...args]); }

  async capabilities() {
    const talkback = await this.adbShell('dumpsys', 'package', TALKBACK_PACKAGE).catch(() => '');
    const atVersion = talkback.match(/versionName=(\S+)/)?.[1];
    if (!atVersion) throw new ATDriverError(ErrorCode.sessionNotCreated, `TalkBack not found on ${this.serial} (is the emulator running a Google Play image?)`);
    const chrome = (await this.adbShell('dumpsys', 'package', CHROME_PACKAGE)).match(/versionName=(\S+)/)?.[1] ?? 'unknown';
    return {
      atName: 'TalkBack',
      atVersion,
      platformName: 'android',
      'talkover:platformVersion': await this.adbShell('getprop', 'ro.build.version.release'),
      'talkover:browser': `Chrome ${chrome}`,
      'talkover:device': this.serial,
      'talkover:deviceId': this.serial,
    };
  }

  async start() {
    const [width, height] = (await this.adbShell('wm', 'size')).match(/(\d+)x(\d+)/).slice(1).map(Number);
    this.screen = { width, height };

    this.console = new EmulatorConsole({ port: Number(this.serial.split('-')[1]) });
    await this.console.connect();

    this.parser = new SpeechParser(({ data, hint }) => this.speak(data, { hint }));
    const since = await this.adbShell('date', '+%s.000');
    this.logcat = followLogcat({
      adb: this.adb, serial: this.serial, since, parser: this.parser,
      onExit: (code) => { if (this.logcat) this.log(`logcat stopped (code ${code}); speech will not be captured`); },
    });

    await this.#setTalkBack(true);
    await sleep(STARTUP_MS); // TalkBack's startup speech ("TalkBack on")
  }

  async stop() {
    const logcat = this.logcat;
    this.logcat = null;
    logcat?.kill();
    this.console?.close();
    this.console = null;
    await this.#setTalkBack(false).catch((e) => this.log(`could not turn TalkBack off: ${e.message}`));
  }

  async navigate(url) {
    // Right after TalkBack starts, focus can still land on Chrome's toolbar, so try once more.
    for (let attempt = 1; attempt <= 2; attempt++) {
      const said = await this.#openInFreshChrome(url);
      if (focusIsOnPage(said)) return;
      this.log(`TalkBack focus may not be on the page (try ${attempt}); it said: ${JSON.stringify(said.join(' · '))}`);
    }
  }

  // Opens `url` in a freshly started Chrome and returns what TalkBack said meanwhile.
  async #openInFreshChrome(url) {
    // A fresh Chrome puts TalkBack's focus on the page; a running one may leave it on the toolbar.
    await this.adbShell('am', 'force-stop', CHROME_PACKAGE);
    const said = [];
    const record = ({ data }) => said.push(data);
    this.on('output', record);
    // TalkBack announces the new window as "Chrome: <page title>"; that is our "page is ready" signal.
    const ready = this.#waitForSpeech((data) => data.startsWith('Chrome'), PAGE_LOAD_TIMEOUT_MS);
    await this.adbShell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url.replaceAll("'", '%27')}'`, CHROME_PACKAGE);
    if (!(await ready)) this.log('TalkBack did not announce the Chrome window; continuing anyway');
    // Each page opens in a new tab; close the others so tabs don't pile up walk after walk.
    await closeOtherTabs({ adb: this.adb, serial: this.serial, keepUrl: url })
      .catch((e) => this.log(`could not close old Chrome tabs: ${e.message}`));
    await sleep(PAGE_SETTLE_MS);
    this.parser.flush();
    this.off('output', record);
    return said;
  }

  // Resolves true when TalkBack says something matching `test`, or false after `timeoutMs`.
  #waitForSpeech(test, timeoutMs) {
    return new Promise((resolve) => {
      const finish = (matched) => { clearTimeout(timer); this.off('output', listener); resolve(matched); };
      const listener = ({ data }) => { if (test(data)) finish(true); };
      const timer = setTimeout(() => finish(false), timeoutMs);
      this.on('output', listener);
    });
  }

  async gesture(gesture, { x, y, settleMs = DEFAULT_SETTLE_MS } = {}) {
    const { width, height } = this.screen;
    const cx = width / 2, cy = height / 2, d = width * SWIPE_LENGTH;
    const at = { x: x ?? cx, y: y ?? cy };
    switch (gesture) {
      case Gesture.swipeRight: await this.#swipe(cx - d, cy, cx + d, cy); break;
      case Gesture.swipeLeft: await this.#swipe(cx + d, cy, cx - d, cy); break;
      case Gesture.swipeDown: await this.#swipe(cx, cy - d, cx, cy + d); break;
      case Gesture.swipeUp: await this.#swipe(cx, cy + d, cx, cy - d); break;
      case Gesture.tap: await this.#tap(at.x, at.y); break;
      case Gesture.doubleTap: await this.#tap(at.x, at.y); await sleep(DOUBLE_TAP_GAP_MS); await this.#tap(at.x, at.y); break;
      default: throw new ATDriverError(ErrorCode.invalidArgument, `unknown gesture ${gesture}`);
    }
    await sleep(settleMs);
    this.parser.flush();
    if (this.parser.heard === 0) {
      this.log('no TalkBack speech seen yet: is TalkBack > Developer settings > Log output level set to VERBOSE?');
    }
  }

  async #swipe(x0, y0, x1, y1) {
    for (let i = 0; i <= SWIPE_STEPS; i++) {
      await this.console.touch(x0 + ((x1 - x0) * i) / SWIPE_STEPS, y0 + ((y1 - y0) * i) / SWIPE_STEPS, true);
      await sleep(STEP_MS);
    }
    await this.console.touch(x1, y1, false);
  }

  async #tap(x, y) {
    await this.console.touch(x, y, true);
    await sleep(30);
    await this.console.touch(x, y, false);
  }

  // Add TalkBack to (or remove it from) the enabled services, keeping any other services as they were.
  async #setTalkBack(on) {
    const current = await this.adbShell('settings', 'get', 'secure', 'enabled_accessibility_services');
    const others = current === 'null' ? [] : current.split(':').filter((s) => s && s !== TALKBACK_SERVICE);
    const services = on ? [...others, TALKBACK_SERVICE] : others;
    if (services.length) await this.adbShell('settings', 'put', 'secure', 'enabled_accessibility_services', services.join(':'));
    else await this.adbShell('settings', 'delete', 'secure', 'enabled_accessibility_services');
    await this.adbShell('settings', 'put', 'secure', 'accessibility_enabled', services.length ? '1' : '0');
  }
}
