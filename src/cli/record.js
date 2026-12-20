import fs from 'node:fs/promises';
import { recordWalk } from '../tools/record.js';
import { captionVideo } from '../tools/caption.js';
import { sessionOptions, SESSION_USAGE, prepare, endMarker, count } from './session.js';

export const usage = `talkover record <url-or-page> --out <name> --platform android|ios [options]

Record the phone screen while the screen reader walks a page. Writes <name>.mp4 with what was said
shown under the video, <name>.gif (one frame per step) and <name>.captions.json (the timings).

  --out <name>             output name, without extension
  --title <text>           shown above the captions (default: the screen reader's name)
  --end <text>             stop when the screen reader says this
  --max-steps <n>          stop after this many moves (default 25)
  --keep-raw               keep <name>.raw.mp4 (the recording before captions)
  --no-gif                 skip the GIF
${SESSION_USAGE}`;

export const options = {
  ...sessionOptions,
  out: { type: 'string' },
  title: { type: 'string' },
  end: { type: 'string' },
  'max-steps': { type: 'string', default: '25' },
  'keep-raw': { type: 'boolean', default: false },
  'no-gif': { type: 'boolean', default: false },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 1 || !values.out) throw new Error('give one page, and --out <name>');
  const maxSteps = count(values, 'max-steps');
  const session = await prepare(values);
  try {
    const { video, captions } = await recordWalk({
      platform: session.platform, serial: values.serial, udid: values.udid, connect: session.connect,
      url: session.pageUrl(positionals[0]), out: values.out, title: values.title,
      walk: { end: endMarker(values.end), maxSteps },
    });
    await session.close(); // the phone is free again while the video is made
    console.log(await captionVideo({
      video, captions, out: `${values.out}.mp4`, gif: values['no-gif'] ? undefined : `${values.out}.gif`,
    }));
    if (!values['keep-raw']) await fs.rm(video);
  } finally {
    await session.close();
  }
}
