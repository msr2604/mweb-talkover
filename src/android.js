// TalkBack on the Android emulator.
// Gestures: emulator console "event mouse" (virtual touchscreen). `adb shell input` is ignored while TalkBack is on.
// Speech: TalkBack verbose log (Developer settings > Log output level = VERBOSE), lines "Actors: act() ... action=SPEAK text=...".
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ATDriverError } from './server.js';

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TALKBACK = 'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService';

export function adbPath() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library/Android/sdk');
  return path.join(sdk, 'platform-tools', 'adb');
}

// Parse one logcat line into spoken parts. Exported for tests.
export function parseSpeech(line) {
  if (!line.includes('Actors: act()') || !line.includes('action=SPEAK')) return [];
  const out = [];
  const text = line.match(/ text="([^"]*)"/);
  if (text && text[1].trim()) out.push({ data: text[1] });
  const hint = line.match(/ hint= (.*?)  hint/);
  if (hint && hint[1].trim() && hint[1] !== 'null') out.push({ data: hint[1], 'talkover:hint': true });
  return out;
}

class Console {
  constructor(port) { this.port = port; this.queue = Promise.resolve(); }
  async connect() {
    this.sock = net.connect(this.port, '127.0.0.1');
    this.buf = '';
    this.sock.on('data', (d) => { this.buf += d.toString(); this.wake?.(); });
    await new Promise((res, rej) => { this.sock.once('connect', res); this.sock.once('error', rej); });
    await this.readReply();
    const token = fs.readFileSync(path.join(os.homedir(), '.emulator_console_auth_token'), 'utf8').trim();
    await this.cmd(`auth ${token}`);
  }
  async readReply() {
    while (!/(^|\n)(OK|KO[^\n]*)\r?\n$/.test(this.buf)) await new Promise((r) => { this.wake = r; });
    const reply = this.buf; this.buf = '';
    if (reply.trim().split('\n').pop().startsWith('KO')) throw new Error(`emulator console: ${reply.trim()}`);
    return reply;
  }
  cmd(line) {
    const p = this.queue.then(async () => { this.sock.write(line + '\n'); return this.readReply(); });
    this.queue = p.catch(() => {});
    return p;
  }
  touch(x, y, down) { return this.cmd(`event mouse ${Math.round(x)} ${Math.round(y)} 0 ${down ? 1 : 0}`); }
  close() { this.sock?.end(); }
}

export class AndroidBackend {
  constructor({ serial = 'emulator-5554', log = () => {} } = {}) {
    this.serial = serial; this.log = log; this.adb = adbPath();
    this.consolePort = Number(serial.split('-')[1] || 5554);
    this.onOutput = () => {};
  }
  sh(...args) { return run(this.adb, ['-s', this.serial, ...args], { maxBuffer: 1 << 24 }).then((r) => r.stdout.trim()); }

  async capabilities() {
    const version = await this.sh('shell', 'dumpsys', 'package', 'com.google.android.marvin.talkback').catch(() => '');
    const atVersion = (version.match(/versionName=(\S+)/) || [])[1];
    if (!atVersion) throw new ATDriverError('session not created', `TalkBack not found on ${this.serial}`);
    const chrome = (await this.sh('shell', 'dumpsys', 'package', 'com.android.chrome')).match(/versionName=(\S+)/)?.[1];
    const release = await this.sh('shell', 'getprop', 'ro.build.version.release');
    const size = (await this.sh('shell', 'wm', 'size')).match(/(\d+)x(\d+)/);
    this.width = Number(size[1]); this.height = Number(size[2]);
    return {
      atName: 'TalkBack', atVersion, platformName: 'android',
      'talkover:platformVersion': release, 'talkover:browser': `Chrome ${chrome}`, 'talkover:device': this.serial,
    };
  }

  async start() {
    this.console = new Console(this.consolePort);
    await this.console.connect();
    await this.sh('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', TALKBACK);
    await this.sh('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1');
    const since = await this.sh('shell', 'date', '+%s.000');
    // Unfiltered on purpose: logcat tag (-s / talkback:V) and regex (-e) filters drop TalkBack 17's lines
    // on the emulator, even though an unfiltered stream has them. parseSpeech does the filtering.
    this.logcat = spawn(this.adb, ['-s', this.serial, 'logcat', '-T', since]);
    let rest = '';
    this.hints = [];
    this.logcat.stdout.on('data', (chunk) => {
      const lines = (rest + chunk.toString()).split('\n'); rest = lines.pop();
      for (const line of lines) {
        for (const o of parseSpeech(line)) {
          // TalkBack logs the usage hint just before the item text; speak order is text, then hint.
          if (o['talkover:hint']) this.hints.push(o.data);
          else { this.onOutput(o.data); this.#flushHints(); }
        }
      }
    });
    await sleep(4000); // TalkBack startup speech ("TalkBack on", window title)
  }

  #flushHints() { for (const h of this.hints.splice(0)) this.onOutput(h, { 'talkover:hint': true }); }

  async stop() {
    this.logcat?.kill(); this.console?.close();
    await this.sh('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', '""').catch(() => {});
    await this.sh('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '0').catch(() => {});
  }

  async navigate(url) {
    await this.sh('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome');
    await sleep(3000);
  }

  // Touch helpers in screen pixels. Timing: 8 steps x 40 ms swipes; faster swipes are dropped.
  async swipe(x0, y0, x1, y1) {
    const steps = 8;
    for (let i = 0; i <= steps; i++) { await this.console.touch(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, true); await sleep(40); }
    await this.console.touch(x1, y1, false);
  }
  async tap(x, y) { await this.console.touch(x, y, true); await sleep(30); await this.console.touch(x, y, false); }

  async intent(name, params) {
    const w = this.width, h = this.height, cx = w / 2, cy = h / 2, d = w * 0.23;
    const gestures = {
      swipeRight: () => this.swipe(cx - d, cy, cx + d, cy),
      swipeLeft: () => this.swipe(cx + d, cy, cx - d, cy),
      swipeDown: () => this.swipe(cx, cy - d, cx, cy + d),
      swipeUp: () => this.swipe(cx, cy + d, cx, cy - d),
      tap: () => this.tap(params.x ?? cx, params.y ?? cy),
      doubleTap: async () => { await this.tap(params.x ?? cx, params.y ?? cy); await sleep(80); await this.tap(params.x ?? cx, params.y ?? cy); },
    };
    const g = { 'talkover:next': 'swipeRight', 'talkover:previous': 'swipeLeft', 'talkover:activate': 'doubleTap' }[name] ?? params.gesture;
    if (!gestures[g]) throw new ATDriverError('invalid argument', `unknown gesture ${g}`);
    await gestures[g]();
    await sleep(Number(params.settleMs ?? 1200)); // let TalkBack speak before the result returns
    this.#flushHints();
  }
}
