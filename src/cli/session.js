// Shared by the commands that drive a phone: start (or find) a server, serve local pages, clean up on exit.
import { ATDriverClient } from '../client.js';
import { startServer, hostFor, PLATFORMS, DEFAULT_PORT } from '../start.js';
import { servePages } from '../tools/static.js';

export const sessionOptions = {
  platform: { type: 'string' },
  serial: { type: 'string' },
  udid: { type: 'string' },
  port: { type: 'string', default: String(DEFAULT_PORT) },
  endpoint: { type: 'string' },
  serve: { type: 'string' },
  verbose: { type: 'boolean', short: 'v', default: false },
};

export const SESSION_USAGE = `  --platform android|ios   which phone (starts its server for you)
  --serial emulator-5554   Android emulator, if not the default
  --udid <udid>            iOS Simulator, if more than one is booted
  --endpoint <ws-url>      use a server that is already running (talkover serve) instead of starting one
  --serve <folder>         serve this folder to the phone; then give pages as paths, e.g. checkbox.html
  --verbose                show every protocol message`;

/**
 * @returns {Promise<{ platform?: string, connect: () => Promise<ATDriverClient>, pageUrl: (page: string) => string, close: () => Promise<void> }>}
 */
export async function prepare(values) {
  const { platform, endpoint } = values;
  if (platform && !PLATFORMS.includes(platform)) throw new Error(`--platform must be android or ios (got ${platform})`);
  if (!platform && !endpoint) throw new Error('say which phone with --platform android|ios (or use a running server with --endpoint)');
  if (values.serve && !platform) throw new Error('--serve needs --platform, to know how the phone reaches this computer');

  const log = (msg) => console.error(`[talkover] ${msg}`);
  const cleanup = [];
  const close = async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); };
  // Ctrl-C or kill: turn the screen reader off before exiting.
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await close(); process.exit(130); });

  try {
    let url = endpoint;
    if (!url) {
      const own = await startServer({ platform, serial: values.serial, udid: values.udid, port: Number(values.port), log, traffic: values.verbose ? log : undefined });
      cleanup.push(own.stop);
      url = own.endpoint;
    }
    let pageUrl = (page) => {
      if (!/^https?:\/\//.test(page)) throw new Error(`"${page}" is not a URL; to open local files, add --serve <folder>`);
      return page;
    };
    if (values.serve) {
      const pages = await servePages(values.serve);
      cleanup.push(pages.close);
      const base = `http://${hostFor(platform)}:${pages.port}/`;
      pageUrl = (page) => (/^https?:\/\//.test(page) ? page : new URL(page.replace(/^\/+/, ''), base).toString());
    }
    return { platform, connect: () => ATDriverClient.connect(url), pageUrl, close };
  } catch (err) {
    await close();
    throw err;
  }
}

/** --end "Fixture end" -> a RegExp that matches that text. */
export function endMarker(text) {
  return text ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : undefined;
}

export function describe(caps) {
  return `${caps.atName} ${caps.atVersion}, ${caps['talkover:browser']}, ${caps.platformName} ${caps['talkover:platformVersion']}`;
}
