// Small helpers around `xcrun simctl`.
import { run, sleep } from '../util.js';

const BOOT_TIMEOUT_MS = 180_000;
// Right after boot the simulator's services are not ready yet; a test runner started too early dies (Mach error -308).
const BOOT_SETTLE_MS = 30_000;

/** @returns {Promise<{ udid: string, name: string, state: string, runtime: string }[]>} */
export async function listSimulators() {
  const { devices } = JSON.parse(await run('xcrun', ['simctl', 'list', 'devices', '-j']));
  return Object.entries(devices).flatMap(([runtime, list]) => list.map((d) => ({ udid: d.udid, name: d.name, state: d.state, runtime })));
}

/** The one booted simulator, for when no --udid is given. Throws if there are none or several. */
export async function onlyBootedSimulator() {
  const booted = (await listSimulators()).filter((d) => d.state === 'Booted');
  if (booted.length === 1) return booted[0].udid;
  const list = booted.map((d) => `  ${d.udid}  ${d.name}`).join('\n');
  throw new Error(booted.length
    ? `several simulators are booted; pick one with --udid:\n${list}`
    : 'no simulator is booted; pass --udid <simulator-udid> (see: xcrun simctl list devices)');
}

/**
 * Boot the simulator if it is off and wait until it is ready for a test runner.
 * `simctl bootstatus` can hang forever on a confused simulator, so this polls with a timeout instead.
 */
export async function ensureBooted(udid, { log = () => {}, settleMs = BOOT_SETTLE_MS } = {}) {
  const state = async () => (await listSimulators()).find((d) => d.udid === udid)?.state;
  if ((await state()) === 'Booted') return;
  log('booting the simulator');
  await run('xcrun', ['simctl', 'boot', udid]).catch(() => {}); // "already booting" is fine
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while ((await state()) !== 'Booted') {
    if (Date.now() > deadline) throw new Error(`simulator ${udid} did not boot in ${BOOT_TIMEOUT_MS / 1000}s`);
    await sleep(2000);
  }
  log(`booted; waiting ${settleMs / 1000}s for its services to start`);
  await sleep(settleMs);
}
