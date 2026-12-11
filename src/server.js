// AT Driver remote end (https://w3c.github.io/at-driver/) for phone screen readers.
//
// One WebSocket endpoint (/session) and one session at a time: a phone has one screen reader.
// This file owns the connection and session lifecycle; commands.js does the work of each command.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { ATDriverError, ErrorCode } from './errors.js';
import { sessionCommands } from './commands.js';

/**
 * Start the server.
 * @param {object} o
 * @param {import('./backend.js').Backend} o.backend
 * @param {number} [o.port=4382]   0 picks a free port
 * @param {string} [o.host='127.0.0.1']
 * @param {(msg: string) => void} [o.log]
 * @returns {Promise<http.Server & { shutdown: () => Promise<void> }>}
 */
export function createServer({ backend, port = 4382, host = '127.0.0.1', log = () => {} }) {
  const commands = sessionCommands(backend);
  const knownMethods = new Set(['session.new', ...Object.keys(commands)]);

  // The one session: { id, ws, ready, closed }. `ready` becomes true once the screen reader is on.
  let session = null;
  // The last backend.stop(): a new session waits for it, so the screen reader is never started while it stops.
  let stopping = Promise.resolve();

  const httpServer = http.createServer((req, res) => {
    // Backends may serve their own HTTP routes (the iOS runner talks to /bridge/*).
    if (backend.handleHttp?.(req, res)) return;
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/session') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  // Screen reader speech -> interaction.capturedOutput event.
  backend.on('output', ({ data, hint, truncated }) => {
    if (!session?.ready) return;
    const params = { data, ...(hint && { 'talkover:hint': true }), ...(truncated && { 'talkover:truncated': true }) };
    send(session.ws, { method: 'interaction.capturedOutput', params });
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw, isBinary) => onMessage(ws, raw, isBinary));
    ws.on('close', () => {
      if (session?.ws !== ws) return;
      session.closed = true;
      // A session still starting is stopped by startSession when start() returns.
      if (session.ready) endSession();
    });
  });

  async function onMessage(ws, raw, isBinary) {
    let msg;
    try { msg = isBinary ? undefined : JSON.parse(raw.toString()); } catch { /* handled below */ }
    const { id, method, params } = msg ?? {};
    const validId = Number.isInteger(id) && id >= 0;
    if (!validId || typeof method !== 'string' || typeof params !== 'object' || params === null || Array.isArray(params)) {
      return sendError(ws, validId ? id : null, ErrorCode.invalidArgument, 'expected a JSON object {id, method, params}');
    }
    if (!knownMethods.has(method)) return sendError(ws, id, ErrorCode.unknownCommand, `unknown command ${method}`);

    const ownSession = session?.ready && session.ws === ws;
    if (method !== 'session.new' && !ownSession) {
      return sendError(ws, id, ErrorCode.invalidSessionId, 'no active session on this connection; send session.new first');
    }

    log(`<- ${method} ${JSON.stringify(params)}`);
    try {
      const result = method === 'session.new' ? await startSession(ws, params) : await commands[method](params);
      send(ws, { id, result });
    } catch (err) {
      const code = err instanceof ATDriverError ? err.code : ErrorCode.unknownError;
      sendError(ws, id, code, err.message);
    }
  }

  async function startSession(ws, params) {
    // The previous client may have closed its socket a moment ago; its 'close' event can still be on its way.
    if (session?.ready && session.ws.readyState !== session.ws.OPEN) endSession();
    if (session) throw new ATDriverError(ErrorCode.sessionNotCreated, 'a session is already active (one screen reader per device)');
    const current = (session = { id: randomUUID(), ws, ready: false, closed: false });
    try {
      const caps = await backend.capabilities();
      checkCapabilities(params.capabilities?.alwaysMatch ?? {}, caps);
      await stopping;
      await backend.start();
      if (current.closed) throw new ATDriverError(ErrorCode.sessionNotCreated, 'client disconnected while starting');
      current.ready = true;
      return { sessionId: current.id, capabilities: caps };
    } catch (err) {
      await endSession();
      throw err instanceof ATDriverError ? err : new ATDriverError(ErrorCode.sessionNotCreated, err.message);
    }
  }

  function endSession() {
    session = null;
    stopping = stopping.then(() => backend.stop()).catch((e) => log(`stop failed: ${e.message}`));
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
    await endSession();
    for (const ws of wss.clients) ws.terminate();
    httpServer.closeAllConnections();
    httpServer.close();
  };

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => resolve(httpServer));
  });
}

// atName / atVersion / platformName must match if the client asks for them (case-insensitive).
function checkCapabilities(requested, caps) {
  for (const key of ['atName', 'atVersion', 'platformName']) {
    if (requested[key] === undefined) continue;
    if (String(requested[key]).toLowerCase() !== String(caps[key]).toLowerCase()) {
      throw new ATDriverError(ErrorCode.sessionNotCreated, `${key} "${requested[key]}" is not available (this server has "${caps[key]}")`);
    }
  }
}
