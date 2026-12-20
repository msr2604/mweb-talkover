// Turn saved walks (repeat.js) into a Markdown report: the transcript of each page, and whether repeated runs agree.
import fs from 'node:fs/promises';
import path from 'node:path';
import { COMPLETE, stepText } from './walk.js';

/** Read every <page>.run<n>.json under dir. A dir with subfolders (one per screen reader) gives one group each. */
export async function readRuns(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const subdirs = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const load = async (d) => {
    const files = (await fs.readdir(d)).filter((f) => /\.run\d+\.json$/.test(f)).sort();
    return Promise.all(files.map(async (f) => JSON.parse(await fs.readFile(path.join(d, f), 'utf8'))));
  };
  if (subdirs.length) return Promise.all(subdirs.map(async (name) => ({ name, runs: await load(path.join(dir, name)) })));
  return [{ name: path.basename(dir), runs: await load(dir) }];
}

/**
 * What was said on the page, one line for each item. On Android the "open" step is left out: it holds window titles
 * and other noise, and the first swipe reads the first item. VoiceOver already reads the first item when the page opens.
 */
export const transcript = (run) => (run.steps ?? [])
  .filter((s) => s.action === 'next' || (run.caps?.platformName === 'ios' && s.said.length))
  .map((s) => stepText(s));

// Can this walk be quoted? Why not, in a few words, or null if it can.
function problem(run) {
  if (run.error) return run.error;
  if (!(run.steps ?? []).some((s) => s.said.length)) return 'nothing was heard';
  if (!COMPLETE.has(run.ended)) return `stopped early (${run.ended})`;
  return null;
}

/**
 * @param {{ name: string, runs: object[] }[]} groups
 * @param {{ title?: string, intro?: string }} [o]
 * @returns {{ markdown: string, repeatable: Record<string, string>, ok: boolean }}
 *   repeatable: "same pages / all pages" per group. ok: every page was read to its end and all its runs agree
 */
export function buildReport(groups, { title = 'What the screen readers said', intro = '' } = {}) {
  const out = [`# ${title}`, ''];
  if (intro) out.push(intro, '');
  out.push('Each page was opened and walked with "next" (swipe right) from the top. A line ending in "…" was cut short by the screen reader\'s automation API.', '');
  const repeatable = {};
  let ok = true;

  for (const { name, runs } of groups) {
    const caps = runs.find((r) => r.caps)?.caps ?? {};
    const heading = [caps.atName ?? name, caps.atVersion, caps['talkover:browser'] && `· ${caps['talkover:browser']}`,
      caps.platformName && `· ${caps.platformName} ${caps['talkover:platformVersion'] ?? ''}`].filter(Boolean).join(' ').trim();
    out.push(`## ${heading}`, '');
    const versions = new Set(runs.filter((r) => r.caps).map((r) => [r.caps.atName, r.caps.atVersion, r.caps['talkover:browser'], r.caps['talkover:platformVersion']].join(' · ')));
    if (versions.size > 1) {
      out.push(`⚠️ These runs come from different versions: ${[...versions].join('; ')}. Differences between runs may come from that.`, '');
      ok = false;
    }

    const byPage = Map.groupBy(runs, (r) => r.page);
    const rows = [];
    const details = [];
    let same = 0;
    for (const [page, pageRuns] of [...byPage].sort(([a], [b]) => a.localeCompare(b))) {
      pageRuns.sort((a, b) => a.run - b.run);
      const walked = pageRuns.filter((r) => !r.error);
      const counts = Map.groupBy(walked.map((r) => transcript(r).join('\n')), (t) => t);
      const [majority, agreeing] = [...counts].sort((a, b) => b[1].length - a[1].length)[0] ?? ['', []];
      const problems = pageRuns.flatMap((r) => (problem(r) ? [`run ${r.run}: ${problem(r)}`] : []));
      if (agreeing.length === pageRuns.length && pageRuns.length > 1 && !problems.length) same++;
      const ended = [...new Set(walked.map((r) => r.ended))].join(', ') || '-';
      const steps = walked[0] ? transcript(walked[0]).length : '-';
      const again = walked.filter((r) => r.firstError).length;
      const cell = (text) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
      rows.push(`| ${cell(page)} | ${agreeing.length}/${pageRuns.length} | ${steps} | ${ended}${problems.length ? ` ⚠️ ${cell(problems.join('; '))}` : ''}${again ? ` (${again} needed a second try)` : ''} |`);

      details.push(`### ${page}`, '', '```', ...majority.split('\n'), '```', '');
      for (const [text, group] of counts) {
        if (text === majority) continue;
        details.push(`Differs in ${group.length} run(s): ${diff(majority, text)}`, '');
      }
    }
    repeatable[name] = `${same}/${byPage.size}`;
    if (same < byPage.size) ok = false;
    out.push(`Read to the end, with all runs identical, on **${same} of ${byPage.size}** pages.`, '',
      '| Page | Runs that agree | Steps | How the walk ended |', '|---|---|---|---|', ...rows, '', ...details);
  }
  return { markdown: out.join('\n'), repeatable, ok: ok && groups.some((g) => g.runs.length) };
}

function diff(expected, actual) {
  const a = expected.split('\n');
  const b = actual.split('\n');
  const lines = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) lines.push(`step ${i + 1}: "${b[i] ?? '(none)'}" instead of "${a[i] ?? '(none)'}"`);
  }
  return `${lines.slice(0, 3).join('; ')}${lines.length > 3 ? ` (+${lines.length - 3} more)` : ''}`;
}
