// Start a talkover server for one platform. Used by the CLI and by scripts that want everything in one process.
import { createServer } from './server.js';
import { AndroidBackend } from './android/backend.js';
import { IOSBackend } from './ios/backend.js';
import { onlyBootedSimulator } from './ios/simulator.js';

export const PLATFORMS = ['android', 'ios'];
export const DEFAULT_PORT = 4382;

/**
 * @param {object} o
 * @param {'android' | 'ios'} o.platform
 * @param {string} [o.serial]  Android emulator (default emulator-5554)
 * @param {string} [o.udid]    iOS Simulator (default: the one booted simulator)
 * @param {number} [o.port=4382]
 * @param {string[]} [o.allowedOrigins]  web pages that may connect (default: none)
 * @param {(msg: string) => void} [o.log]       backend messages
 * @param {(msg: string) => void} [o.traffic]   every protocol message (verbose)
 * @returns {Promise<{ endpoint: string, stop: () => Promise<void> }>}
 */
export async function startServer({ platform, serial, udid, port = DEFAULT_PORT, allowedOrigins, log = () => {}, traffic = () => {} }) {
  if (!PLATFORMS.includes(platform)) throw new Error(`platform must be one of ${PLATFORMS.join(', ')} (got ${platform})`);
  const backend = platform === 'android'
    ? new AndroidBackend({ serial, log })
    : new IOSBackend({ udid: udid ?? await onlyBootedSimulator(), port, log, debug: traffic });
  const server = await createServer({ backend, port, allowedOrigins, log: traffic }).catch((err) => {
    throw new Error(err.code === 'EADDRINUSE'
      ? `port ${port} is in use: another talkover server is running. Stop it, or leave out --platform to use it.`
      : `cannot listen on port ${port}: ${err.message}`);
  });
  backend.port = server.address().port; // the iOS runner calls back on it; differs from `port` when that is 0
  return {
    endpoint: `ws://127.0.0.1:${server.address().port}/session`,
    stop: () => server.shutdown(),
  };
}

/** The address a phone uses to reach a server on this computer. */
export function hostFor(platform) {
  return platform === 'android' ? '10.0.2.2' : '127.0.0.1';
}
