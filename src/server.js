// AT Driver remote end (https://w3c.github.io/at-driver/) for phone screen readers.
//
// One WebSocket endpoint (/session) and one session at a time: a phone has one screen reader.
// This file owns the connection and session lifecycle; commands.js does the work of each command.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { ATDriverError, ErrorCode } from './errors.js';
import { sessionCommands } from './commands.js';

const MAX_MESSAGE = 1 << 20; // bytes; real messages are far smaller
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Start the server.
 * @param {object} o
 * @param {import('./backend.js').Backend} o.backend
 * @param {number} [o.port=4382]   0 picks a free port
 * @param {string} [o.host='127.0.0.1']
 * @param {string[]} [o.allowedOrigins]  web pages that may connect, e.g. "http://localhost:3000". Default: none
 * @param {(msg: string) => void} [o.log]
 * @returns {Promise<http.Server & { shutdown: () => Promise<void> }>}
 */
export function createServer({ backend, port = 4382, host = '127.0.0.1', allowedOrigins = [], log = () => {} }) {
  const commands = sessionCommands(backend);
  const knownMethods = new Set(['session.new', ...Object.keys(commands)]);

  // The one session: { id, ws, ready, closed, queue }. `ready` becomes true once the screen reader is on.
  // `queue` is the last command's promise: commands run one at a time, in the order they came.
  let session = null;
  // The last backend.stop(): a new session waits for it, so the screen reader is never started while it stops.
  let stopping = Promise.resolve();

  // Browsers send an Origin header, other programs don't. Without this check, any website open on this computer
  // could drive the phone and read what it says. The Host check stops a website that points its own name at 127.0.0.1.
  function refusal(req) {
    const { origin, host: asked = '' } = req.headers;
    if (origin !== undefined && !allowedOrigins.includes(origin)) return `origin ${origin} is not allowed`;
    const name = asked.replace(/:\d+$/, '');
    if (!LOCAL_HOSTS.has(name) && name !== host) return `host ${asked} is not allowed`;
    return null;
  }

  const httpServer = http.createServer((req, res) => {
    if (refusal(req)) return res.writeHead(403).end();
    // Backends may serve their own HTTP routes (the iOS runner talks to /bridge/*).
    if (backend.handleHttp?.(req, res)) return;
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  httpServer.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {}); // a client that vanishes is not our problem
    const why = refusal(req);
    if (why) log(`refused a connection: ${why}`);
    if (why || req.url.split('?')[0] !== '/session') return socket.end(`HTTP/1.1 ${why ? '403 Forbidden' : '404 Not Found'}\r\nConnection: close\r\n\r\n`);
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  // Screen reader speech -> interaction.capturedOutput event.
  backend.on('output', ({ data, hint, truncated, edge }) => {
    if (!session?.ready) return;
    const params = {
      data, ...(hint && { 'talkover:hint': true }), ...(truncated && { 'talkover:truncated': true }), ...(edge && { 'talkover:edge': true }),
    };
    send(session.ws, { method: 'interaction.capturedOutput', params });
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw, isBinary) => onMessage(ws, raw, isBinary));
    ws.on('error', (err) => log(`connection error: ${err.message}`)); // e.g. a message that is too big; 'close' follows
    ws.on('close', () => {
      if (session?.ws !== ws) return;
      session.closed = true;
      backend.cancel();
      // A session still starting is stopped by startSession when start() returns.
      if (session.ready) endSession();
    });
  });

  async function onMessage(ws, raw, isBinary) {
    let msg;
    try { msg = isBinary ? undefined : JSON.parse(raw.toString()); } catch { /* handled below */ }
    const { id, method, params } = msg ?? {};
    const validId = Number.isInteger(id) && id >= 0;
    if (typeof method === 'string' && !knownMethods.has(method)) {
      return sendError(ws, validId ? id : null, ErrorCode.unknownCommand, `unknown command ${method}`);
    }
    if (!validId || typeof method !== 'string' || typeof params !== 'object' || params === null || Array.isArray(params)) {
      return sendError(ws, validId ? id : null, ErrorCode.invalidArgument, 'expected a JSON object {id, method, params}');
    }

    const ownSession = session?.ready && session.ws === ws;
    if (method !== 'session.new' && !ownSession) {
      return sendError(ws, id, ErrorCode.invalidSessionId, 'no active session on this connection; send session.new first');
    }

    log(`<- ${method} ${JSON.stringify(params)}`);
    try {
      const result = method === 'session.new' ? await startSession(ws, params) : await inTurn(session, () => commands[method](params));
      send(ws, { id, result });
    } catch (err) {
      const code = err instanceof ATDriverError ? err.code : ErrorCode.unknownError;
      sendError(ws, id, code, err.message);
    }
  }

  // A phone has one finger: wait for the command before this one. After a disconnect, the rest is dropped.
  function inTurn(current, work) {
    const result = current.queue.then(() => {
      if (current.closed) throw new Error('the session ended');
      return work();
    });
    current.queue = result.catch(() => {});
    return result;
  }

  async function startSession(ws, params) {
    const wanted = requestedCapabilities(params);
    // The previous client may have closed its socket a moment ago; its 'close' event can still be on its way.
    if (session?.ready && session.ws.readyState !== session.ws.OPEN) endSession();
    if (session) throw new ATDriverError(ErrorCode.sessionNotCreated, 'a session is already active (one screen reader per device)');
    const current = (session = { id: randomUUID(), ws, ready: false, closed: false, queue: Promise.resolve() });
    let started = false;
    try {
      const caps = await backend.capabilities();
      checkCapabilities(wanted, caps);
      await stopping;
      started = true;
      await backend.start();
      if (current.closed) throw new ATDriverError(ErrorCode.sessionNotCreated, 'client disconnected while starting');
      current.ready = true;
      return { sessionId: current.id, capabilities: caps };
    } catch (err) {
      if (started) await endSession(); // a refused session has not touched the screen reader
      else session = null;
      throw err instanceof ATDriverError ? err : new ATDriverError(ErrorCode.sessionNotCreated, err.message);
    }
  }

  function endSession() {
    const { queue } = session;
    session.closed = true;
    session = null;
    backend.cancel();
    // Let the running command end first, so it can't touch the phone of the next session.
    stopping = stopping.then(() => queue).then(() => backend.stop()).catch((e) => log(`stop failed: ${e.message}`));
    return stopping;
  }

  function send(ws, obj) {
    if (ws.readyState !== ws.OPEN) return;
    ws.send(JSON.stringify(obj));
    log(`-> ${JSON.stringify(obj)}`);
  }
  function sendError(ws, id, error, message) { send(ws, { id, error, message }); }

  /**
   * Stop for good: turn the screen reader off, drop every client (WebSocket and HTTP) and stop listening.
   * `close()` alone would wait for the clients. The screen reader goes off first: on iOS that travels through this server.
   */
  httpServer.shutdown = async () => {
    if (session?.ready) endSession();
    else if (session) { session.closed = true; backend.cancel(); await untilFree(); } // still starting: startSession stops it
    await stopping;
    for (const ws of wss.clients) ws.terminate();
    httpServer.closeAllConnections();
    httpServer.close();
  };

  async function untilFree() {
    while (session) await new Promise((resolve) => setTimeout(resolve, 20));
  }

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => resolve(httpServer));
  });
}

/** The capabilities a client insists on: `params.capabilities.alwaysMatch`. */
function requestedCapabilities({ capabilities = {} }) {
  const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const wanted = isMap(capabilities) ? capabilities.alwaysMatch ?? {} : null;
  if (!isMap(wanted)) throw new ATDriverError(ErrorCode.invalidArgument, 'capabilities and alwaysMatch must be objects');
  for (const key of ['atName', 'atVersion', 'platformName']) {
    if (wanted[key] !== undefined && typeof wanted[key] !== 'string') throw new ATDriverError(ErrorCode.invalidArgument, `${key} must be a string`);
  }
  return wanted;
}

// Every capability the client asks for must match: names ignore case, atVersion may be a range like ">=17".
function checkCapabilities(wanted, caps) {
  for (const [key, value] of Object.entries(wanted)) {
    if (!['atName', 'atVersion', 'platformName'].includes(key) && !key.includes(':')) continue;
    const have = caps[key];
    const ok = key === 'atVersion' ? versionMatches(value, have) : String(value).toLowerCase() === String(have).toLowerCase();
    if (!ok) throw new ATDriverError(ErrorCode.sessionNotCreated, `${key} "${value}" is not available (this server has "${have}")`);
  }
}

/** "17.0.0" matches exactly that; ">=17", ">16", "<=18" and "<18" compare number by number. */
export function versionMatches(wanted, have) {
  const [, op, version] = wanted.match(/^\s*([<>]=?)\s*(\d+(?:\.\d+)*)\s*$/) ?? [];
  if (!op) return wanted.toLowerCase() === String(have).toLowerCase();
  const a = String(have).split('.').map(Number);
  const b = version.split('.').map(Number);
  let order = 0;
  for (let i = 0; i < Math.max(a.length, b.length) && !order; i++) order = Math.sign((a[i] || 0) - (b[i] || 0));
  return order === 0 ? op.endsWith('=') : (order > 0) === (op[0] === '>');
}
