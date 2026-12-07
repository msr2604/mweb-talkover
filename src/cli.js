#!/usr/bin/env node
// talkover serve --platform android|ios ...
import { parseArgs } from 'node:util';
import { createServer } from './server.js';
import { AndroidBackend } from './android/backend.js';
import { IOSBackend } from './ios/backend.js';

const USAGE = `usage:
  talkover serve --platform android [--serial emulator-5554] [--port 4382] [--verbose]
  talkover serve --platform ios --udid <simulator-udid> [--port 4382] [--verbose]`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      platform: { type: 'string' },
      port: { type: 'string', default: '4382' },
      serial: { type: 'string', default: 'emulator-5554' },
      udid: { type: 'string' },
      verbose: { type: 'boolean', short: 'v', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (err) {
  console.error(`${err.message}\n\n${USAGE}`);
  process.exit(2);
}
const { positionals, values } = args;
if (values.help || positionals[0] !== 'serve' || !['android', 'ios'].includes(values.platform)) {
  console.error(USAGE);
  process.exit(values.help ? 0 : 2);
}

const log = (msg) => console.error(`[talkover] ${msg}`);
const port = Number(values.port);

let backend;
try {
  backend = values.platform === 'android'
    ? new AndroidBackend({ serial: values.serial, log })
    : new IOSBackend({ udid: values.udid, port, log });
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

const server = await createServer({ backend, port, log: values.verbose ? log : () => {} }).catch((err) => {
  console.error(`cannot listen on port ${port}: ${err.message}`);
  process.exit(1);
});
log(`AT Driver server for ${values.platform} on ws://127.0.0.1:${port}/session`);

// Ctrl-C or kill: turn the screen reader off before exiting.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    log('stopping');
    server.close();
    await backend.stop().catch(() => {});
    process.exit(0);
  });
}
