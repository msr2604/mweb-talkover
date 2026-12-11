// Walk a list of pages several times and save every walk as JSON, so runs can be compared later (report.js).
import fs from 'node:fs/promises';
import path from 'node:path';
import { ATDriverClient } from '../client.js';
import { walkPage } from './walk.js';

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
  const done = [];
  let at = null;
  let caps = null;
  for (let run = 1; run <= repeats; run++) {
    for (const url of urls) {
      const name = pageName(url);
      const file = path.join(outDir, `${name.replaceAll('/', '__')}.run${run}.json`);
      const started = new Date().toISOString();
      try {
        if (!at) {
          at = await connect();
          caps = await at.newSession();
          if (warmup) await at.navigate(warmup);
        }
        const result = await walkPage(at, url, walk);
        await write(file, { page: name, run, started, caps, ...result });
        log(`${name} run ${run}: ${result.steps.length - 1} steps, ${result.ended}`);
        done.push({ file, ended: result.ended });
      } catch (err) {
        log(`${name} run ${run}: ERROR ${err.message}`);
        await write(file, { page: name, run, url, started, caps, error: err.message });
        done.push({ file, error: err.message });
        await at?.close().catch(() => {});
        at = null; // a fresh session for the next page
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

const write = (file, obj) => fs.writeFile(file, JSON.stringify(obj, null, 2));
