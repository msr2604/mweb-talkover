// TalkBack in Chrome on the Android emulator.
//
//   gestures -> emulator console touchscreen (emulator-console.js)
//   speech   <- TalkBack verbose log in logcat (talkback-log.js)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Backend } from '../backend.js';
import { ATDriverError, ErrorCode } from '../errors.js';
import { Gesture } from '../intents.js';
import { run, sleep } from '../util.js';
import { settlePage } from './chrome-tabs.js';
import { EmulatorConsole } from './emulator-console.js';
import { TalkBackLog, followLogcat } from './talkback-log.js';

const TALKBACK_PACKAGE = 'com.google.android.marvin.talkback';
const TALKBACK_SERVICE = `${TALKBACK_PACKAGE}/${TALKBACK_PACKAGE}.TalkBackService`;
const CHROME_PACKAGE = 'com.android.chrome';
// Another Chromium-based browser can be used instead, e.g. a Chromium build: TALKOVER_BROWSER_PACKAGE=org.chromium.chrome
const browserName = (pkg) => (pkg === CHROME_PACKAGE ? 'Chrome' : pkg.startsWith('org.chromium.') ? 'Chromium' : pkg);

// Gesture shape. Swipes faster than ~300 ms are dropped, so: 8 steps x 40 ms.
const SWIPE_STEPS = 8;
const STEP_MS = 40;
const SWIPE_LENGTH = 0.23;    // half-length of a swipe, as a share of screen width
const DOUBLE_TAP_GAP_MS = 80;

// How long to wait for things, in milliseconds. Tests pass shorter ones.
const TIMING = {
  settle: 1200,        // wait at least this long for speech after a gesture
  quiet: 300,          // and until TalkBack has asked for nothing new for this long
  maxSettle: 10_000,   // a page that never stops talking doesn't hold us up forever
  notice: 5000,        // TalkBack notices a swipe within this time, or something is wrong
  answer: 5000,        // and answers it (with an empty text if the item has nothing to say)
  focusOnly: 2000,     // focus moved but no text came: call it silence after this long
  announce: 20_000,    // TalkBack announces the Chrome window
  pageSettle: 1500,    // after the page has loaded
  startup: 4000,       // TalkBack's startup speech ("TalkBack on")
  startupMax: 20_000,
  restart: 1000,       // between TalkBack off and on
};
const OPEN_TRIES = 2;
const MAX_TOOLBAR_SWIPES = 12;   // Chrome's toolbar has about 6 items
const ADB_TIMEOUT_MS = 60_000;

export function adbPath() {
  const home = os.homedir();
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || {
    darwin: path.join(home, 'Library/Android/sdk'),
    win32: path.join(process.env.LOCALAPPDATA ?? home, 'Android/Sdk'),
  }[process.platform] || path.join(home, 'Android/Sdk');
  return path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
}

/**
 * Is TalkBack's focus on the web page, so that the next swipe reads its first item?
 * Yes on the web view itself, on the frame around it, or on an item inside the page (autofocus). No on Chrome's toolbar.
 * @param {TalkBackLog['focus']} focus
 */
export function focusIsOnPage(focus) {
  if (!focus) return false;
  return focus.className === 'android.webkit.WebView' || focus.web === true
    || (focus.className === 'android.widget.FrameLayout' && /^Web ?View$/i.test(focus.description));
}

export class AndroidBackend extends Backend {
  supportedGestures = new Set(Object.values(Gesture));
  #before = null;   // the accessibility settings start() found, to put back
  #cancelled = false;
  #broken = null;   // why speech can no longer be trusted

  constructor({ serial = 'emulator-5554', log = () => {}, timing = {}, tokenFile, browserPackage = process.env.TALKOVER_BROWSER_PACKAGE || CHROME_PACKAGE } = {}) {
    super();
    this.browserPackage = browserPackage;
    this.time = { ...TIMING, ...timing };
    if (!/^emulator-\d+$/.test(serial)) throw new Error(`--serial must be an emulator like emulator-5554 (got ${serial}); real phones are not supported yet`);
    this.serial = serial;
    this.log = log;
    this.adb = adbPath();
    this.tokenFile = tokenFile; // default: the emulator's own
  }

  adbShell(...args) { return run(this.adb, ['-s', this.serial, 'shell', ...args], { timeout: ADB_TIMEOUT_MS }); }

  async capabilities() {
    if (!fs.existsSync(this.adb)) throw new ATDriverError(ErrorCode.sessionNotCreated, `adb not found at ${this.adb}; set ANDROID_HOME to your Android SDK`);
    const device = await run(this.adb, ['-s', this.serial, 'get-state'], { timeout: ADB_TIMEOUT_MS }).catch(() => '');
    if (device !== 'device') throw new ATDriverError(ErrorCode.sessionNotCreated, `${this.serial} is not running (see: adb devices)`);
    const talkback = await this.adbShell('dumpsys', 'package', TALKBACK_PACKAGE).catch(() => '');
    const atVersion = talkback.match(/versionName=(\S+)/)?.[1];
    if (!atVersion) throw new ATDriverError(ErrorCode.sessionNotCreated, `TalkBack not found on ${this.serial} (is the emulator running a Google Play image?)`);
    const chrome = (await this.adbShell('dumpsys', 'package', this.browserPackage)).match(/versionName=(\S+)/)?.[1] ?? 'unknown';
    return {
      atName: 'TalkBack',
      atVersion,
      platformName: 'android',
      'talkover:platformVersion': await this.adbShell('getprop', 'ro.build.version.release'),
      'talkover:browser': `${browserName(this.browserPackage)} ${chrome}`,
      'talkover:device': this.serial,
      'talkover:deviceId': this.serial,
    };
  }

  async start() {
    this.#cancelled = false;
    this.#broken = null;
    // "Physical size: 1080x2400", then "Override size: ..." if one is set. The last one counts.
    const [, width, height] = [...(await this.adbShell('wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1).map(Number);
    this.screen = { width, height };

    this.console = new EmulatorConsole({ port: Number(this.serial.split('-')[1]), tokenFile: this.tokenFile });
    await this.console.connect();

    this.reader = new TalkBackLog(({ data, ...flags }) => this.speak(data, flags));
    const since = await this.adbShell('date', '+%s.000');
    const logcat = this.logcat = followLogcat({
      adb: this.adb, serial: this.serial, since, reader: this.reader,
      onExit: (why) => { if (this.logcat === logcat) this.#broken = `TalkBack's log stopped (${why}), so speech can't be read any more`; },
    });

    // Always start TalkBack fresh: its greeting also proves that we can hear it.
    const before = await this.#readServices();
    this.#before = before;
    if (before.services.includes(TALKBACK_SERVICE)) {
      await this.#writeServices(before.services.filter((s) => s !== TALKBACK_SERVICE));
      await this.#sleep(this.time.restart);
    }
    await this.#writeServices([...before.services.filter((s) => s !== TALKBACK_SERVICE), TALKBACK_SERVICE]);
    await this.#sleep(this.time.startup);
    if (!(await this.#until(() => this.reader.heard > 0, this.time.startupMax))) {
      throw new ATDriverError(ErrorCode.sessionNotCreated, 'TalkBack started, but its speech is not in the log. '
        + 'Set TalkBack > Settings > Advanced settings > Developer settings > Log output level to VERBOSE (see docs/setup.md)');
    }
  }

  cancel() { this.#cancelled = true; }

  async stop() {
    const logcat = this.logcat;
    this.logcat = null;
    logcat?.kill();
    this.console?.close();
    this.console = null;
    const before = this.#before;
    this.#before = null;
    if (before) await this.#writeServices(before.services, before.enabled).catch((e) => this.log(`could not put TalkBack back as it was: ${e.message}`));
  }

  async navigate(url) {
    this.#check();
    // Right after TalkBack starts, focus can still land on Chrome's toolbar, so try once more.
    for (let attempt = 1; attempt <= OPEN_TRIES; attempt++) {
      await this.#openInFreshChrome(url);
      if (focusIsOnPage(this.reader.focus)) return;
      this.log(`TalkBack's focus is not on the page (try ${attempt} of ${OPEN_TRIES})`);
    }
    // Do what a person would do, and swipe to the start of the page: forward from the toolbar,
    // and back if a swipe landed on an item inside the page, or that item would be missed.
    for (let i = 0; i < MAX_TOOLBAR_SWIPES; i++) {
      await this.gesture(this.reader.focus?.web ? Gesture.swipeLeft : Gesture.swipeRight);
      if (focusIsOnPage({ ...this.reader.focus, web: null })) return;
    }
    throw new Error(`TalkBack's focus did not get to the page ${url}. Is something in front of it, like a popup or Chrome's welcome screen?`);
  }

  // Opens `url` in a freshly started Chrome and waits until it is loaded and TalkBack is quiet.
  async #openInFreshChrome(url) {
    // A fresh Chrome puts TalkBack's focus on the page; a running one may leave it on the toolbar.
    await this.adbShell('am', 'force-stop', this.browserPackage);
    this.#check();
    this.reader.focus = null;
    // TalkBack announces the new window as "Chrome: <page title>".
    let announced = false;
    const listener = ({ data }) => { announced ||= /^Chrom(e|ium)\b/.test(data); };
    this.on('output', listener);
    try {
      await this.adbShell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url.replaceAll("'", '%27')}'`, this.browserPackage);
      if (!(await this.#until(() => announced, this.time.announce))) this.log('TalkBack did not announce the Chrome window; continuing anyway');
    } finally {
      this.off('output', listener);
    }
    try {
      const { status, loaded } = await settlePage({ adb: this.adb, serial: this.serial, url });
      if (status >= 400) this.log(`warning: the server answered HTTP ${status} for ${url}`);
      if (!loaded) this.log('the page is still loading; continuing anyway');
    } catch (err) {
      if (err instanceof ATDriverError) throw err;
      this.log(`could not ask Chrome about the page: ${err.message}`);
    }
    this.#check();
    await this.#until(() => this.reader.focus, this.time.focusOnly);
    await this.#settle(this.time.pageSettle);
  }

  async gesture(gesture, { x, y, settleMs = this.time.settle } = {}) {
    this.#check();
    const { width, height } = this.screen;
    const cx = width / 2, cy = height / 2, d = width * SWIPE_LENGTH;
    const at = { x: x ?? cx, y: y ?? cy };
    const { swipes, explorations, answers, focusMoves } = this.reader;
    switch (gesture) {
      case Gesture.swipeRight: await this.#swipe(cx - d, cy, cx + d, cy); break;
      case Gesture.swipeLeft: await this.#swipe(cx + d, cy, cx - d, cy); break;
      case Gesture.swipeDown: await this.#swipe(cx, cy - d, cx, cy + d); break;
      case Gesture.swipeUp: await this.#swipe(cx, cy + d, cx, cy - d); break;
      case Gesture.tap: await this.#tap(at.x, at.y); break;
      case Gesture.doubleTap: await this.#tap(at.x, at.y); await sleep(DOUBLE_TAP_GAP_MS); await this.#tap(at.x, at.y); break;
      default: throw new ATDriverError(ErrorCode.invalidArgument, `unknown gesture ${gesture}`);
    }
    const done = Date.now();
    if (gesture.startsWith('swipe')) {
      // Make sure the swipe did what we think. Otherwise a lost swipe looks like an item with nothing to say.
      await this.#until(() => this.reader.swipes > swipes || this.reader.explorations > explorations, this.time.notice);
      if (this.reader.swipes === swipes) {
        throw new Error(this.reader.explorations > explorations
          ? 'TalkBack took the swipe for a finger exploring the screen, so its focus jumped. This happens when the computer is very busy. Start the page again'
          : `TalkBack did not notice the swipe within ${this.time.notice / 1000} s (is the emulator frozen?)`);
      }
    }
    if (gesture === Gesture.swipeRight || gesture === Gesture.swipeLeft) {
      await this.#until(() => this.reader.answers > answers
        || (this.reader.focusMoves > focusMoves && Date.now() - done > this.time.focusOnly), this.time.answer);
    }
    await this.#settle(settleMs, done);
  }

  // Wait at least `ms` (counted from `since`), and until TalkBack has been quiet for a moment.
  async #settle(ms, since = Date.now()) {
    await this.#until(() => Date.now() - since >= ms && Date.now() - this.reader.lastSpeechAt >= this.time.quiet, Math.max(ms, this.time.maxSettle));
    this.reader.flush();
    this.#check();
  }

  // Resolves true as soon as `test()` holds, or false after `timeoutMs`. Throws if the session is over or speech was lost.
  async #until(test, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (!test()) {
      this.#check();
      if (Date.now() >= deadline) return false;
      await sleep(20);
    }
    return true;
  }

  async #sleep(ms) { await this.#until(() => false, ms); }

  #check() {
    if (this.#cancelled) throw new Error('the session ended');
    if (this.#broken) throw new Error(this.#broken);
    if (this.reader?.error) throw this.reader.error;
  }

  async #swipe(x0, y0, x1, y1) {
    try {
      for (let i = 0; i <= SWIPE_STEPS; i++) {
        await this.console.touch(x0 + ((x1 - x0) * i) / SWIPE_STEPS, y0 + ((y1 - y0) * i) / SWIPE_STEPS, true);
        await sleep(STEP_MS);
      }
    } finally {
      await this.console.touch(x1, y1, false); // never leave the finger on the screen
    }
  }

  async #tap(x, y) {
    await this.console.touch(x, y, true);
    await sleep(30);
    await this.console.touch(x, y, false);
  }

  async #readServices() {
    const services = await this.adbShell('settings', 'get', 'secure', 'enabled_accessibility_services');
    const enabled = await this.adbShell('settings', 'get', 'secure', 'accessibility_enabled');
    return { services: services === 'null' ? [] : services.split(':').filter(Boolean), enabled: enabled === '1' };
  }

  async #writeServices(services, enabled = services.length > 0) {
    if (services.length) await this.adbShell('settings', 'put', 'secure', 'enabled_accessibility_services', services.join(':'));
    else await this.adbShell('settings', 'delete', 'secure', 'enabled_accessibility_services');
    await this.adbShell('settings', 'put', 'secure', 'accessibility_enabled', enabled ? '1' : '0');
  }
}
