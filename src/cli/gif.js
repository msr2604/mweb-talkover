import { makeGif } from '../tools/caption.js';

export const usage = `talkover gif <video.mp4> <captions.json> <out.gif> [--steps 3-6] [--width 270]

Make a GIF from a video that "talkover record" made, one frame per step (macOS only).
With --steps, only that part of the walk: a short GIF of the interesting bit.`;

export const options = {
  steps: { type: 'string' },
  width: { type: 'string', default: '270' },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 3) throw new Error('give the video, its captions file and the output file');
  const [video, captions, out] = positionals;
  const steps = values.steps?.match(/^(\d+)-(\d+)$/)?.slice(1).map(Number);
  if (values.steps && !steps) throw new Error('--steps looks like 3-6');
  console.log(await makeGif({ video, captions, out, width: Number(values.width), steps }));
}
