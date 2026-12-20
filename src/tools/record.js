// Record the phone screen while the screen reader walks a page, and save what it said with timings.
// The result feeds caption.js, which burns the captions into the video.
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { ATDriverClient } from '../client.js';
import { adbPath } from '../android/backend.js';
import { run, sleep } from '../util.js';
import { walkPage, stepText } from './walk.js';

const LEAD_IN_MS = 1200;   // show the page before the first move
const LEAD_OUT_MS = 1500;  // and after the last one
const ANDROID_LIMIT_S = 180; // screenrecord's own maximum
const MIN_STEP_MS = 1600;  // VoiceOver moves in ~0.5 s; hold each step long enough to read

/** Each recorder starts recording and returns a function that stops it and leaves the video at `file`. */
export const recorders = {
  async android(file, { serial = 'emulator-5554' } = {}) {
    const adb = (...args) => run(adbPath(), ['-s', serial, ...args]);
    const onDevice = '/sdcard/talkover-recording.mp4';
    const proc = spawn(adbPath(), ['-s', serial, 'shell', 'screenrecord', '--bit-rate', '2000000', '--size', '720x1600', onDevice], { stdio: 'ignore' });
    await sleep(800); // screenrecord needs a moment before the first frame
    return async () => {
      await adb('shell', 'pkill', '-INT', 'screenrecord');
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
      await sleep(500);
      await adb('pull', onDevice, file);
      await adb('shell', 'rm', onDevice);
    };
  },
  async ios(file, { udid } = {}) {
    if (!udid) throw new Error('udid is required to record the iOS Simulator');
    const proc = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    await new Promise((resolve, reject) => {
      proc.stderr.on('data', (d) => /Recording started/i.test(d) && resolve());
      proc.once('exit', (code) => reject(new Error(`recordVideo exited (${code})`)));
    });
    return async () => {
      proc.kill('SIGINT');
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
    };
  },
};

/**
 * @param {object} o
 * @param {string} o.url
 * @param {string} o.out        writes <out>.raw.mp4 and <out>.captions.json
 * @param {string} [o.title]    shown above the captions (default: the screen reader and browser)
 * @param {'android' | 'ios'} [o.platform]  default: what the server reports
 * @param {string} [o.serial]   Android emulator to record (default: the one the server drives)
 * @param {string} [o.udid]     iOS Simulator to record (default: the one the server drives)
 * @param {object} [o.walk]     options for walkPage (end, maxSteps, ...)
 * @param {(line: string) => void} [o.log]
 */
export async function recordWalk({ platform, url, out, title, serial, udid, walk = {}, log = console.log, connect = () => ATDriverClient.connect() }) {
  const at = await connect();
  let stop = null;
  try {
    const caps = await at.newSession();
    platform ??= caps.platformName;
    if (!recorders[platform]) throw new Error(`cannot record platform ${platform}`);
    const device = caps['talkover:deviceId'];
    if (platform === 'android') serial ??= device;
    else udid ??= device;
    title ??= `${caps.atName} · ${caps['talkover:browser']}`;
    // Absorbs leftover notifications from earlier pages. It doesn't matter if this page doesn't exist.
    await at.navigate(new URL('/', url).toString()).catch(() => {});
    let t0 = 0;
    const captions = [];
    const result = await walkPage(at, url, {
      ...walk,
      onStep: async (step, index, { startedAt }) => {
        if (step.action === 'open') {
          await sleep(1000);
          stop = await recorders[platform](`${out}.raw.mp4`, { serial, udid });
          t0 = Date.now();
          await sleep(LEAD_IN_MS);
          return;
        }
        const begin = startedAt + step.ms;
        captions.push({ start: (begin - t0) / 1000, text: stepText(step, ' · ') });
        log(`next ${String(index).padStart(2)} ${captions.at(-1).text}`);
        const held = Date.now() - begin;
        if (held < MIN_STEP_MS) await sleep(MIN_STEP_MS - held);
      },
    });
    await sleep(LEAD_OUT_MS);
    const end = (Date.now() - t0) / 1000;
    captions.forEach((c, i) => (c.end = captions[i + 1]?.start ?? end));
    if (platform === 'android' && end > ANDROID_LIMIT_S) log(`warning: Android stops recording after ${ANDROID_LIMIT_S / 60} minutes, so the end of this walk is not in the video`);
    const finish = stop;
    stop = null;
    await finish();
    await fs.writeFile(`${out}.captions.json`, JSON.stringify({ title, url: result.url, ended: result.ended, captions }, null, 2));
    return { video: `${out}.raw.mp4`, captions: `${out}.captions.json`, ended: result.ended };
  } finally {
    await stop?.().catch(() => {}); // the walk failed: don't leave the recorder running
    await at.close();
  }
}
