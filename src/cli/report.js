import fs from 'node:fs/promises';
import { readRuns, buildReport } from '../tools/report.js';

export const usage = `talkover report <folder> [--out report.md] [--title "..."] [--strict]

Turn the walks saved by "talkover repeat" into a Markdown report: what was said on each page,
and whether the repeated walks agree. A folder with one subfolder per screen reader gives one section each.

  --strict   exit with an error unless every page was read to its end and all its runs agree (for CI)`;

export const options = {
  out: { type: 'string' },
  title: { type: 'string' },
  strict: { type: 'boolean', default: false },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 1) throw new Error('give the folder with the saved walks');
  const { markdown, repeatable, ok } = buildReport(await readRuns(positionals[0]), { title: values.title });
  if (values.out) await fs.writeFile(values.out, `${markdown}\n`);
  else console.log(markdown);
  if (values.strict && !ok) process.exitCode = 1;
  console.error(`pages where all runs agree: ${Object.entries(repeatable).map(([name, n]) => `${name} ${n}`).join(', ')}`);
}
