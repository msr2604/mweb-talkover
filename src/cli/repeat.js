import { repeatWalks } from '../tools/repeat.js';
import { sessionOptions, SESSION_USAGE, prepare, endMarker, count } from './session.js';

export const usage = `talkover repeat <url-or-page>... --out <folder> --platform android|ios [options]

Walk each page several times and save every walk as JSON. Then run "talkover report <folder>".

  --out <folder>           where the JSON files go (one per walk)
  --repeats <n>            how many times to walk each page (default 3)
  --end <text>             stop a walk when the screen reader says this
  --max-steps <n>          stop a walk after this many moves (default 60)
${SESSION_USAGE}`;

export const options = {
  ...sessionOptions,
  out: { type: 'string' },
  repeats: { type: 'string', default: '3' },
  end: { type: 'string' },
  'max-steps': { type: 'string', default: '60' },
};

export async function run({ values, positionals }) {
  if (!positionals.length || !values.out) throw new Error('give at least one page, and --out <folder>');
  const repeats = count(values, 'repeats');
  const maxSteps = count(values, 'max-steps');
  const session = await prepare(values);
  try {
    const urls = positionals.map(session.pageUrl);
    const done = await repeatWalks({
      urls, outDir: values.out, repeats, connect: session.connect,
      warmup: new URL('/', urls[0]).toString(),
      walk: { end: endMarker(values.end), maxSteps },
    });
    const failed = done.filter((d) => d.error).length;
    console.log(`${done.length - failed} walks saved to ${values.out}${failed ? `, ${failed} failed` : ''}`);
    if (failed) process.exitCode = 1;
  } finally {
    await session.close();
  }
}
