// A tiny command queue between this server and the XCUITest runner inside the simulator.
//
// The runner can't host a server, so it polls us:
//   GET  /bridge/command  -> waits (long poll) until there is a command, returns { id, op, ... }
//   POST /bridge/result   <- { id, error? , speech? }
import { ATDriverError, ErrorCode } from '../errors.js';

const MAX_BODY = 1 << 20;

export class Bridge {
  constructor() {
    this.queue = [];          // commands the runner has not picked up
    this.poll = null;         // the runner's open GET, if it is waiting
    this.replies = new Map(); // id -> { resolve, reject, timer }
    this.nextId = 1;
  }

  /** Handle /bridge/* requests. Returns true if the request was ours. */
  handleHttp(req, res) {
    const route = `${req.method} ${new URL(req.url, 'http://localhost').pathname}`;
    if (route === 'GET /bridge/command') {
      const cmd = this.queue.shift();
      if (cmd) reply(res, 200, cmd);
      else { this.poll?.end(); this.poll = res; res.on('close', () => { if (this.poll === res) this.poll = null; }); }
      return true;
    }
    if (route === 'POST /bridge/result') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > MAX_BODY) req.destroy(); });
      req.on('end', () => {
        let result;
        try { result = JSON.parse(body); } catch { return reply(res, 400, { error: 'bad json' }); }
        this.#settle(result.id, result);
        reply(res, 200, {});
      });
      return true;
    }
    return false;
  }

  /** Send a command to the runner and wait for its result. */
  send(op, extra = {}, timeoutMs = 120_000) {
    const cmd = { id: this.nextId++, op, ...extra };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#settle(cmd.id, { error: `the iOS runner did not answer "${op}" in ${timeoutMs / 1000}s` }), timeoutMs);
      this.replies.set(cmd.id, { resolve, reject, timer });
      if (this.poll) { const res = this.poll; this.poll = null; reply(res, 200, cmd); }
      else this.queue.push(cmd);
    });
  }

  /** Fail everything that is waiting (e.g. the runner exited). */
  failAll(message) {
    this.queue = [];
    for (const id of [...this.replies.keys()]) this.#settle(id, { error: message });
  }

  #settle(id, result) {
    const waiting = this.replies.get(id);
    if (!waiting) return;
    this.replies.delete(id);
    clearTimeout(waiting.timer);
    if (result.error) waiting.reject(new ATDriverError(ErrorCode.unknownError, result.error));
    else waiting.resolve(result);
  }
}

function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}
