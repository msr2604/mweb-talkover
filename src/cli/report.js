import fs from 'node:fs/promises';
import { readRuns, buildReport } from '../tools/report.js';

export const usage = `talkover report <folder> [--out report.md] [--title "..."]

Turn the walks saved by "talkover repeat" into a Markdown report: what was said on each page,
and whether the repeated walks agree. A folder with one subfolder per screen reader gives one section each.`;

export const options = {
  out: { type: 'string' },
  title: { type: 'string' },
};

export async function run({ values, positionals }) {
  if (positionals.length !== 1) throw new Error('give the folder with the saved walks');
  const { markdown, repeatable } = buildReport(await readRuns(positionals[0]), { title: values.title });
  if (values.out) await fs.writeFile(values.out, `${markdown}\n`);
  else console.log(markdown);
  console.error(`pages where all runs agree: ${Object.entries(repeatable).map(([name, n]) => `${name} ${n}`).join(', ')}`);
}
