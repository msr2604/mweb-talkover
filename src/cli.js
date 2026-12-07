#!/usr/bin/env node
// talkover serve --platform android|ios [--port 4382] [--serial emulator-5554] [--udid <sim>] [--verbose]
import { parseArgs } from 'node:util';
import { createServer } from './server.js';
import { AndroidBackend } from './android.js';
import { IOSBackend } from './ios.js';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    platform: { type: 'string' }, port: { type: 'string', default: '4382' },
    serial: { type: 'string', default: 'emulator-5554' }, udid: { type: 'string' }, verbose: { type: 'boolean', default: false },
  },
});

if (positionals[0] !== 'serve' || !['android', 'ios'].includes(values.platform)) {
  console.error('usage: talkover serve --platform android|ios [--port 4382] [--serial emulator-5554] [--udid <simulator-udid>] [--verbose]');
  process.exit(2);
}

const log = (m) => console.error(`[talkover] ${m}`);
const port = Number(values.port);
const backend = values.platform === 'android'
  ? new AndroidBackend({ serial: values.serial, log })
  : new IOSBackend({ udid: values.udid, port, log });
await createServer({ backend, port, log: values.verbose ? log : () => {} });
log(`AT Driver server for ${values.platform} on ws://127.0.0.1:${port}/session`);
