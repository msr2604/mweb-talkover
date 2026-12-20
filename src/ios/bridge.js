// A tiny command queue between this server and the XCUITest runner inside the simulator.
//
// The runner can't host a server, so it polls us. <token> is a secret only the runner knows:
//   GET  /bridge/<token>/command  -> waits (long poll) until there is a command, returns { id, op, ... }
//   POST /bridge/<token>/result   <- { id, error? , speech? }
//   POST /bridge/<token>/speech   <- { speech }   something VoiceOver said on its own, between commands
// Without the token, the page under test could answer in the runner's place and write its own transcript.
import { randomBytes } from 'node:crypto';
import { ATDriverError, ErrorCode } from '../errors.js';

const MAX_BODY = 1 << 20;

export class Bridge {
  /** @param {(speech: string) => void} [onSpeech]  called for speech that no command asked for */
  constructor(onSpeech = () => {}) {
    this.path = `/bridge/${randomBytes(16).toString('hex')}`;
    this.onSpeech = onSpeech;
    this.queue = [];          // commands the runner has not picked up
    this.poll = null;         // the runner's open GET, if it is waiting
    this.replies = new Map(); // id -> { resolve, reject, timer }
    this.nextId = 1;
    this.closed = null;       // why no more commands can be sent
  }

  /** Handle /bridge/<token>/* requests. Returns true if the request was ours. */
  handleHttp(req, res) {
    const route = `${req.method} ${req.url}`;
    if (route === `GET ${this.path}/command`) {
      const cmd = this.queue.shift();
      if (cmd) reply(res, 200, cmd);
      else { this.poll?.end(); this.poll = res; res.on('close', () => { if (this.poll === res) this.poll = null; }); }
      return true;
    }
    if (route === `POST ${this.path}/result`) {
      readJson(req, res, (result) => this.#settle(result.id, result));
      return true;
    }
    if (route === `POST ${this.path}/speech`) {
      readJson(req, res, ({ speech }) => { if (typeof speech === 'string') this.onSpeech(speech); });
      return true;
    }
    return false;
  }

  /** Send a command to the runner and wait for its result. */
  send(op, extra = {}, timeoutMs = 120_000) {
    if (this.closed) return Promise.reject(new ATDriverError(ErrorCode.unknownError, this.closed));
    const cmd = { id: this.nextId++, op, ...extra };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#settle(cmd.id, { error: `the iOS runner did not answer "${op}" in ${timeoutMs / 1000}s` }), timeoutMs);
      this.replies.set(cmd.id, { resolve, reject, timer });
      if (this.poll) { const res = this.poll; this.poll = null; reply(res, 200, cmd); }
      else this.queue.push(cmd);
    });
  }

  /** Fail everything that is waiting (e.g. the client left). Later commands still work. */
  failAll(message) {
    for (const id of [...this.replies.keys()]) this.#settle(id, { error: message });
  }

  /** The runner is gone: fail what is waiting, and every later command too. */
  close(message) {
    this.closed ??= message;
    this.failAll(message);
  }

  #settle(id, result) {
    const waiting = this.replies.get(id);
    if (!waiting) return;
    this.replies.delete(id);
    this.queue = this.queue.filter((cmd) => cmd.id !== id); // a command nobody waits for must not run later
    clearTimeout(waiting.timer);
    if (result.error) waiting.reject(new ATDriverError(ErrorCode.unknownError, result.error));
    else waiting.resolve(result);
  }
}

function readJson(req, res, use) {
  const chunks = [];
  let size = 0;
  req.on('error', () => {});
  req.on('data', (c) => { chunks.push(c); size += c.length; if (size > MAX_BODY) req.destroy(); });
  req.on('end', () => {
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* handled below */ }
    if (typeof body !== 'object' || body === null) return reply(res, 400, { error: 'bad json' });
    use(body);
    reply(res, 200, {});
  });
}

function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}
