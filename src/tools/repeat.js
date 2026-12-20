// Walk a list of pages several times and save every walk as JSON, so runs can be compared later (report.js).
import fs from 'node:fs/promises';
import path from 'node:path';
import { ATDriverClient } from '../client.js';
import { walkPage } from './walk.js';

const TRIES = 2;

/**
 * @param {object} o
 * @param {string[]} o.urls        pages to walk
 * @param {string} o.outDir        gets one <name>.run<n>.json per walk
 * @param {number} [o.repeats=3]
 * @param {string} [o.warmup]      a page to open first: the first open after boot also reads out leftover notifications
 * @param {object} [o.walk]        options for walkPage (end, maxSteps, ...)
 * @param {() => Promise<ATDriverClient>} [o.connect]
 * @param {(line: string) => void} [o.log]
 * @returns {Promise<{ file: string, ended?: string, error?: string }[]>}
 */
export async function repeatWalks({ urls, outDir, repeats = 3, warmup, walk = {}, connect = () => ATDriverClient.connect(), log = console.log }) {
  await fs.mkdir(outDir, { recursive: true });
  const names = pageNames(urls);
  const done = [];
  let at = null;
  let caps = null;
  const open = async () => {
    at = await connect();
    caps = await at.newSession();
    if (warmup) await at.navigate(warmup).catch((err) => log(`warm-up page did not open: ${err.message}`));
  };
  for (let run = 1; run <= repeats; run++) {
    for (const [i, url] of urls.entries()) {
      const name = names[i];
      const file = path.join(outDir, `${name.replaceAll('/', '__')}.run${run}.json`);
      // A walk that breaks (say, a lost swipe) is started again from the top of the page, in a fresh session.
      // Only an error does this, never what was said, and the saved walk tells that it happened.
      let firstError;
      for (let attempt = 1; attempt <= TRIES; attempt++) {
        const started = new Date().toISOString();
        const again = firstError && { firstError };
        try {
          if (!at) await open();
          const result = await walkPage(at, url, walk);
          await write(file, { page: name, run, started, caps, ...again, ...result });
          log(`${name} run ${run}: ${result.steps.length - 1} steps, ${result.ended}`);
          done.push({ file, ended: result.ended });
          break;
        } catch (err) {
          await at?.close().catch(() => {});
          at = null;
          if (attempt < TRIES) {
            firstError = err.message;
            log(`${name} run ${run}: trying once more after: ${err.message}`);
            continue;
          }
          log(`${name} run ${run}: ERROR ${err.message}`);
          await write(file, { page: name, run, url, started, caps, ...again, error: err.message });
          done.push({ file, error: err.message });
        }
      }
    }
  }
  await at?.close();
  return done;
}

/** "http://host/fixed/file-input.html?x=1" -> "fixed/file-input" */
export function pageName(url) {
  const { pathname } = new URL(url);
  return pathname.replace(/^\/+/, '').replace(/\.html?$/, '').replace(/\/$/, '/index') || 'index';
}

/**
 * One name per page, all different: pages that differ only by query or host would overwrite each other's results.
 * @param {string[]} urls
 * @returns {string[]}
 */
export function pageNames(urls) {
  const safe = (text) => text.replace(/[^\w.=-]+/g, '-').replace(/^-+|-+$/g, '');
  const longer = [
    pageName,
    (url) => [pageName(url), safe(new URL(url).search)].filter(Boolean).join('--'),
    (url) => [safe(new URL(url).host), pageName(url), safe(new URL(url).search)].filter(Boolean).join('--'),
  ];
  return urls.map((url) => {
    const name = longer.find((nameOf) => urls.filter((other) => nameOf(other) === nameOf(url)).length === 1);
    if (!name) throw new Error(`${url} is in the list twice, or too similar to another page to tell their results apart`);
    return name(url);
  });
}

const write = (file, obj) => fs.writeFile(file, JSON.stringify(obj, null, 2));
