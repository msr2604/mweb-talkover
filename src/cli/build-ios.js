import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onlyBootedSimulator } from '../ios/simulator.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/build-ios.sh', import.meta.url));

export const usage = `talkover build-ios [--udid <udid>]

Build the helper test app that drives VoiceOver (about 1 minute). Needed once, and again after updating Xcode
or reinstalling mweb-talkover. Without --udid, uses the one booted simulator.`;

export const options = {
  udid: { type: 'string' },
};

export async function run({ values }) {
  const udid = values.udid ?? await onlyBootedSimulator();
  const { status } = spawnSync('sh', [SCRIPT, udid], { stdio: 'inherit' });
  if (status !== 0) throw new Error(`the build failed (exit ${status})`);
}
