// Walk a page: open it, then move "next" until the end of the page, and keep what was said at each step.
// Tools only use the AT Driver client, never the server or a backend directly.

/** Phrases screen readers say when there is nothing after the current item. */
export const END_OF_PAGE = /^No next focusable item$/m;

/**
 * @typedef {{ data: string, hint?: true, truncated?: true }} Utterance
 * @typedef {{ action: 'open' | 'next', ms: number, said: Utterance[] }} Step   ms: time since the walk started
 * @typedef {'end-marker' | 'end-of-page' | 'stuck' | 'max-steps'} Ended
 */

/**
 * @param {import('../client.js').ATDriverClient} at  a client with an active session
 * @param {string} url
 * @param {object} [o]
 * @param {RegExp} [o.end]          speech that marks the end of the page (e.g. /Fixture end/)
 * @param {number} [o.maxSteps=60]
 * @param {number} [o.stuckAfter=3] the same speech this many times in a row means focus can't move on
 * @param {boolean} [o.fresh=true]  add a query string so the browser can't show a cached copy
 * @param {(step: Step, index: number, walk: { startedAt: number }) => void | Promise<void>} [o.onStep]  called after each step
 * @returns {Promise<{ url: string, steps: Step[], ended: Ended }>}
 */
export async function walkPage(at, url, { end, maxSteps = 60, stuckAfter = 3, fresh = true, onStep } = {}) {
  const t0 = Date.now();
  let heard = [];
  const listener = ({ data, hint, truncated }) => heard.push({ data, ...(hint && { hint: true }), ...(truncated && { truncated: true }) });
  const take = () => { const said = heard; heard = []; return said; };
  const text = (said) => said.filter((s) => !s.hint).map((s) => s.data).join('\n');

  const target = fresh ? withQuery(url, 'talkover', String(t0)) : url;
  at.on('output', listener);
  try {
    const steps = [];
    const record = async (action, ms) => {
      steps.push({ action, ms, said: take() });
      await onStep?.(steps.at(-1), steps.length - 1, { startedAt: t0 });
    };
    let ms = 0;
    await at.navigate(target);
    await record('open', ms);

    let same = 0;
    for (let i = 1; i <= maxSteps; i++) {
      ms = Date.now() - t0;
      await at.next();
      await record('next', ms);
      const said = text(steps.at(-1).said);
      if (end?.test(said)) return { url: target, steps, ended: 'end-marker' };
      if (END_OF_PAGE.test(said)) return { url: target, steps, ended: 'end-of-page' };
      same = said === text(steps.at(-2).said) ? same + 1 : 0;
      if (same >= stuckAfter - 1) return { url: target, steps, ended: 'stuck' };
    }
    return { url: target, steps, ended: 'max-steps' };
  } finally {
    at.off('output', listener);
  }
}

/** One line of text for a step, the way people read transcripts: hints marked, cut text ends in "…". */
export function stepText(step, separator = ' | ') {
  return step.said.map((s) => `${s.hint ? '(hint) ' : ''}${s.data}${s.truncated ? '…' : ''}`).join(separator) || '(nothing)';
}

export function withQuery(url, key, value) {
  const u = new URL(url);
  u.searchParams.set(key, value);
  return u.toString();
}
