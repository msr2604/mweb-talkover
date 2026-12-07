// The Android emulator's telnet console (port 5554 for emulator-5554).
// We use it for one thing: `event mouse x y 0 down`, which drives the emulator's virtual touchscreen.
// Unlike `adb shell input`, these touches reach TalkBack as real finger gestures.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

const REPLY_END = /(^|\n)(OK|KO[^\n]*)\r?\n$/;

export class EmulatorConsole {
  constructor({ port = 5554, host = '127.0.0.1', tokenFile = path.join(os.homedir(), '.emulator_console_auth_token'), timeoutMs = 5000 } = {}) {
    Object.assign(this, { port, host, tokenFile, timeoutMs });
    this.queue = Promise.resolve();
    this.buffer = '';
    this.waiter = null;
    this.closedError = null;
  }

  async connect() {
    this.socket = net.connect(this.port, this.host);
    this.socket.on('data', (chunk) => { this.buffer += chunk.toString(); this.#check(); });
    this.socket.on('close', () => { this.closedError ??= new Error('emulator console closed (did the emulator stop?)'); this.#check(); });
    this.socket.on('error', (err) => { this.closedError = new Error(`emulator console: ${err.message}`); this.#check(); });
    await this.#reply(); // greeting banner
    const token = (await fs.readFile(this.tokenFile, 'utf8')).trim();
    await this.command(`auth ${token}`);
  }

  /** Send one console command; commands run one at a time. Rejects on "KO". */
  command(line) {
    const result = this.queue.then(() => { this.socket.write(`${line}\n`); return this.#reply(); });
    this.queue = result.catch(() => {});
    return result;
  }

  /** Finger down (or up) at screen pixel (x, y). */
  touch(x, y, down) {
    return this.command(`event mouse ${Math.round(x)} ${Math.round(y)} 0 ${down ? 1 : 0}`);
  }

  close() { this.socket?.end(); }

  // Wait until the buffer holds a full reply (ends with OK or KO), then return it.
  #reply() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiter = null; reject(new Error('emulator console did not reply')); }, this.timeoutMs);
      this.waiter = (err) => {
        clearTimeout(timer); this.waiter = null;
        if (err) return reject(err);
        const reply = this.buffer; this.buffer = '';
        const last = reply.trim().split('\n').pop();
        last.startsWith('KO') ? reject(new Error(`emulator console: ${last}`)) : resolve(reply);
      };
      this.#check();
    });
  }

  #check() {
    if (!this.waiter) return;
    if (REPLY_END.test(this.buffer)) this.waiter();
    else if (this.closedError) this.waiter(this.closedError);
  }
}
