// Every page talkover opens is a new Chrome tab, so tabs pile up over many walks.
// After a page opens, close every other tab through Chrome's DevTools socket (open whenever adb works).
import { run, sleep } from '../util.js';

const DEVTOOLS_SOCKET = 'localabstract:chrome_devtools_remote';
const TIMEOUT_MS = 3000;
const TRIES = 10; // Chrome may announce its window before its DevTools socket is up
const RETRY_MS = 500;

/**
 * Which tabs to close so that only the page at `keepUrl` stays open.
 * Keeps the tab showing `keepUrl`; if none does (say, the page redirected), keeps the newest tab.
 * Closes nothing when it can't tell which tab is the newest.
 * @param {{ id: string, type: string, url: string }[]} targets   from DevTools /json/list
 * @returns {string[]} ids to close
 */
export function tabsToClose(targets, keepUrl) {
  const tabs = targets.filter((t) => t.type === 'page');
  const href = (url) => { try { return new URL(url).href; } catch { return url; } };
  let keep = tabs.find((t) => href(t.url) === href(keepUrl));
  if (!keep) {
    if (!tabs.length || !tabs.every((t) => /^\d+$/.test(t.id))) return [];
    keep = tabs.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)); // Chrome numbers its tabs in order
  }
  return tabs.filter((t) => t !== keep).map((t) => t.id);
}

/** Close every Chrome tab except the one showing `keepUrl`. Returns how many were closed. */
export async function closeOtherTabs({ adb, serial, keepUrl }) {
  const port = (await run(adb, ['-s', serial, 'forward', 'tcp:0', DEVTOOLS_SOCKET])).trim();
  if (!/^\d+$/.test(port)) throw new Error(`adb forward gave "${port}"`);
  try {
    const get = async (p) => {
      const res = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`DevTools ${p}: HTTP ${res.status}`);
      return res;
    };
    let targets;
    for (let attempt = 1; !targets; attempt++) {
      try { targets = await (await get('/json/list')).json(); } catch (err) {
        if (attempt === TRIES) throw err;
        await sleep(RETRY_MS);
      }
    }
    const ids = tabsToClose(targets, keepUrl);
    for (const id of ids) await get(`/json/close/${encodeURIComponent(id)}`);
    return ids.length;
  } finally {
    await run(adb, ['-s', serial, 'forward', '--remove', `tcp:${port}`]).catch(() => {});
  }
}
