import { captionVideo } from '../tools/caption.js';

export const usage = `talkover caption <raw.mp4> <captions.json> <out.mp4> [--gif out.gif] [--width 540] [--gif-width 270]

Burn the captions from "talkover record --keep-raw" into the video again (macOS only),
for example after fixing a typo in the captions file.`;

export const options = {
  gif: { type: 'string' },
  width: { type: 'string', default: '540' },
  'gif-width': { type: 'string', default: '270' },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 3) throw new Error('give the raw video, the captions file and the output file');
  const [video, captions, out] = positionals;
  console.log(await captionVideo({ video, captions, out, width: Number(values.width), gif: values.gif, gifWidth: Number(values['gif-width']) }));
}
