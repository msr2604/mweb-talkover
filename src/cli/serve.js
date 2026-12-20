import { startServer, DEFAULT_PORT } from '../start.js';
import { STOP_SIGNALS } from './session.js';

export const usage = `talkover serve --platform android|ios [--serial emulator-5554] [--udid <udid>] [--port ${DEFAULT_PORT}] [--verbose]

Start an AT Driver server and keep it running, for your own AT Driver client.`;

export const options = {
  platform: { type: 'string' },
  serial: { type: 'string' },
  udid: { type: 'string' },
  port: { type: 'string', default: String(DEFAULT_PORT) },
  verbose: { type: 'boolean', short: 'v', default: false },
};

export async function run({ values }) {
  const log = (msg) => console.error(`[talkover] ${msg}`);
  const server = await startServer({
    platform: values.platform, serial: values.serial, udid: values.udid, port: Number(values.port),
    log, traffic: values.verbose ? log : undefined,
  });
  log(`AT Driver server for ${values.platform} on ${server.endpoint}`);
  // Ctrl-C or kill: turn the screen reader off before exiting.
  await new Promise((resolve) => { for (const signal of STOP_SIGNALS) process.once(signal, resolve); });
  log('stopping');
  await server.stop();
}
