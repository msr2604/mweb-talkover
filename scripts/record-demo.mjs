// Walk a page and save a screenshot + what was said at every step (used to make the GIFs in docs/).
// usage: node scripts/record-demo.mjs android <url> <steps> <outDir>
//        node scripts/record-demo.mjs ios <url> <steps> <outDir> <simulator-udid>
// then:  swift scripts/make-gif.swift <outDir> <out.gif>
import fs from 'node:fs/promises';
import path from 'node:path';
import { ATDriverClient } from '../src/client.js';
import { adbPath } from '../src/android/backend.js';
import { run } from '../src/util.js';

const [platform, url, steps, outDir, udid] = process.argv.slice(2);
if (!['android', 'ios'].includes(platform) || !url || !outDir) {
  console.error('usage: node scripts/record-demo.mjs android|ios <url> <steps> <outDir> [udid]');
  process.exit(2);
}
await fs.mkdir(outDir, { recursive: true });

async function screenshot(file) {
  if (platform === 'android') {
    const png = await run(adbPath(), ['exec-out', 'screencap', '-p'], { encoding: 'buffer' }).catch(() => null);
    if (png) await fs.writeFile(file, png);
  } else {
    await run('xcrun', ['simctl', 'io', udid, 'screenshot', file]);
  }
}

const at = await ATDriverClient.connect();
let heard = [];
let hints = [];
at.on('output', ({ data, hint }) => (hint ? hints : heard).push(data));
const frames = [];
const capture = async (label) => {
  const file = `${String(frames.length).padStart(2, '0')}.png`;
  await screenshot(path.join(outDir, file));
  // `said` is the GIF caption; TalkBack's usage hints are kept next to it in frames.json.
  frames.push({ file, label, said: heard.join(' · ') || '(silence)', ...(hints.length && { hint: hints.join(' · ') }) });
  heard = [];
  hints = [];
  const { said, hint } = frames.at(-1);
  console.log(`${label}: ${said}${hint ? ` | (hint) ${hint}` : ''}`);
};

try {
  const caps = await at.newSession();
  await at.navigate(url);
  await capture('open page');
  for (let i = 1; i <= Number(steps); i++) {
    await at.next();
    await capture(`swipe right ${i}`);
  }
  const title = `${caps.atName} · ${caps['talkover:browser']}`;
  await fs.writeFile(path.join(outDir, 'frames.json'), JSON.stringify({ title, frames }, null, 2));
} finally {
  at.close();
}
