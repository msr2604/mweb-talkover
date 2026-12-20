// Talk to Chrome through its DevTools socket (open whenever adb works), for the two things TalkBack can't tell us:
// is the page really loaded, and which other tabs are open. Every page talkover opens is a new tab,
// so the others are closed, or they would pile up walk after walk.
import WebSocket from 'ws';
import { ATDriverError, ErrorCode } from '../errors.js';
import { run, sleep } from '../util.js';

const DEVTOOLS_SOCKET = 'localabstract:chrome_devtools_remote';
const TIMEOUT_MS = 3000;
const LOAD_TIMEOUT_MS = 20_000;
const POLL_MS = 300; // Chrome may announce its window before its DevTools socket is up

const PAGE_STATE = `JSON.stringify({ href: location.href, state: document.readyState,
  status: performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0 })`;

/**
 * The tab that shows `url`. If none does (say, the page redirected), the newest tab,
 * or null when it can't tell which tab is the newest.
 * @param {{ id: string, type: string, url: string }[]} targets   from DevTools /json/list
 */
export function currentTab(targets, url) {
  const tabs = targets.filter((t) => t.type === 'page');
  const href = (u) => { try { return new URL(u).href; } catch { return u; } };
  // Chrome numbers its tabs in order, so the highest number is the newest.
  const newest = (list) => (list.length && list.every((t) => /^\d+$/.test(t.id))
    ? list.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)) : null);
  const same = tabs.filter((t) => href(t.url) === href(url));
  return newest(same) ?? same[0] ?? newest(tabs);
}

/** Which tabs to close so that only the one showing `keepUrl` stays. @returns {string[]} ids */
export function tabsToClose(targets, keepUrl) {
  const keep = currentTab(targets, keepUrl);
  return keep ? targets.filter((t) => t.type === 'page' && t !== keep).map((t) => t.id) : [];
}

/**
 * Wait until Chrome has loaded `url`, then close every other tab.
 * Throws an ATDriverError if Chrome shows its own error page instead; any other error means DevTools was not reachable.
 * @returns {Promise<{ status: number, loaded: boolean }>}  status: the HTTP status, 0 if not known
 */
export async function settlePage({ adb, serial, url }) {
  const port = (await run(adb, ['-s', serial, 'forward', 'tcp:0', DEVTOOLS_SOCKET])).trim();
  if (!/^\d+$/.test(port)) throw new Error(`adb forward gave "${port}"`);
  try {
    const get = async (p) => {
      const res = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`DevTools ${p}: HTTP ${res.status}`);
      return res;
    };
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    let targets; let page; let problem;
    do {
      try {
        targets = await (await get('/json/list')).json();
        const tab = currentTab(targets, url);
        page = tab && JSON.parse(await evaluate(`ws://127.0.0.1:${port}/devtools/page/${tab.id}`, PAGE_STATE));
        if (page?.href.startsWith('chrome-error:')) {
          throw new ATDriverError(ErrorCode.unknownError, `Chrome could not open ${url} (it shows its own error page)`);
        }
        if (page?.state === 'complete') break;
      } catch (err) {
        if (err instanceof ATDriverError) throw err;
        problem = err;
      }
      await sleep(POLL_MS);
    } while (Date.now() < deadline);
    if (!targets) throw problem;
    for (const id of tabsToClose(targets, url)) await get(`/json/close/${encodeURIComponent(id)}`);
    return { status: page?.status ?? 0, loaded: page?.state === 'complete' };
  } finally {
    await run(adb, ['-s', serial, 'forward', '--remove', `tcp:${port}`]).catch(() => {});
  }
}

// Run one expression in a tab and return its value.
function evaluate(endpoint, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(endpoint, { handshakeTimeout: TIMEOUT_MS });
    const timer = setTimeout(() => finish(reject, new Error('DevTools did not answer')), TIMEOUT_MS);
    const finish = (settle, value) => { clearTimeout(timer); ws.terminate(); settle(value); };
    ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })));
    ws.on('message', (data) => {
      const reply = JSON.parse(data);
      if (reply.id !== 1) return;
      const value = reply.result?.result?.value;
      if (typeof value === 'string') finish(resolve, value);
      else finish(reject, new Error('DevTools could not read the page'));
    });
    ws.on('error', (err) => finish(reject, err));
  });
}
