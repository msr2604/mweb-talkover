import fs from 'node:fs/promises';
import { walkPage, stepText } from '../tools/walk.js';
import { sessionOptions, SESSION_USAGE, prepare, endMarker, describe } from './session.js';

export const usage = `talkover walk <url-or-page> --platform android|ios [options]

Open a page, move "next" until the end, and print what the screen reader said at each step.

  --end <text>             stop when the screen reader says this (e.g. "Demo end")
  --max-steps <n>          stop after this many moves (default 60)
  --json <file>            also save the walk as JSON
${SESSION_USAGE}`;

export const options = {
  ...sessionOptions,
  end: { type: 'string' },
  'max-steps': { type: 'string', default: '60' },
  json: { type: 'string' },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 1) throw new Error('give one page to walk');
  const session = await prepare(values);
  try {
    const at = await session.connect();
    const caps = await at.newSession();
    console.log(`# ${describe(caps)}`);
    const result = await walkPage(at, session.pageUrl(positionals[0]), {
      end: endMarker(values.end),
      maxSteps: Number(values['max-steps']),
      onStep: (step, i) => console.log(`${step.action === 'open' ? 'open   ' : `next ${String(i).padStart(2)}`} ${stepText(step)}`),
    });
    console.log(`# ended: ${result.ended}`);
    if (values.json) await fs.writeFile(values.json, JSON.stringify({ caps, ...result }, null, 2));
    await at.close();
  } finally {
    await session.close();
  }
}
