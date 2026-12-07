import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Run a program and return its stdout (trimmed if text). */
export async function run(file, args, options = {}) {
  const { stdout } = await promisify(execFile)(file, args, { maxBuffer: 1 << 24, ...options });
  return typeof stdout === 'string' ? stdout.trim() : stdout; // Buffer when encoding is 'buffer'
}
