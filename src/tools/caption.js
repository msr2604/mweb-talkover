// Burn captions into a recording (record.js) and make small GIFs from it. macOS only: both use AVFoundation via Swift.
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { run } from '../util.js';

const script = (name) => fileURLToPath(new URL(`../../macos/${name}`, import.meta.url));
const swift = (name, args) => {
  if (process.platform !== 'darwin') throw new Error('videos and GIFs need macOS (they use AVFoundation)');
  return run('swift', ['-suppress-warnings', script(name), ...args.map(String)]);
};

/**
 * @param {object} o
 * @param {string} o.video     the raw recording
 * @param {string} o.captions  the captions.json written next to it; gets a "shift" field (see below)
 * @param {string} o.out       the captioned .mp4 to write
 * @param {number} [o.width=540]
 * @param {string} [o.gif]     also write a GIF with one frame per step
 * @param {number} [o.gifWidth=270]
 * @returns {Promise<string>}  what the tools printed
 */
export async function captionVideo({ video, captions, out, width = 540, gif, gifWidth = 270 }) {
  let printed = await swift('caption-video.swift', [video, captions, out, width]);
  // Recording starts a moment after the caption clock; the tool measures the gap. Keep it, so GIFs can be cut later.
  const shift = Number(printed.match(/caption shift (-?[\d.]+) s/)?.[1] ?? 0);
  const spec = JSON.parse(await fs.readFile(captions, 'utf8'));
  await fs.writeFile(captions, JSON.stringify({ ...spec, shift }, null, 2));
  if (gif) printed += `\n${await makeGif({ video: out, captions, out: gif, width: gifWidth })}`;
  return printed;
}

/**
 * @param {object} o
 * @param {string} o.video     a captioned video (from captionVideo)
 * @param {string} o.captions  its captions.json
 * @param {string} o.out       the .gif to write
 * @param {number} [o.width=270]
 * @param {[number, number]} [o.steps]  only these steps, e.g. [3, 6]: a short GIF of the interesting part
 */
export function makeGif({ video, captions, out, width = 270, steps }) {
  return swift('make-gif.swift', [video, captions, out, width, ...(steps ?? [])]);
}
