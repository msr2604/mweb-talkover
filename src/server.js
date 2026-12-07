// AT Driver remote end (https://w3c.github.io/at-driver/) for phone screen readers.
// One WebSocket endpoint at /session, one active session at a time.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

export class ATDriverError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// Extension user intents. Names carry the "talkover:" namespace as the spec requires.
// next / previous / activate mirror intents the ARIA-AT group is drafting (w3c/at-driver#103).
const EXTENSION_INTENTS = new Set([
  'talkover:next',      // TalkBack: swipe right. VoiceOver: moveForward()
  'talkover:previous',  // TalkBack: swipe left.  VoiceOver: moveBackward()
  'talkover:activate',  // TalkBack: double-tap.  VoiceOver: double-tap (experimental)
  'talkover:gesture',   // raw gesture: { gesture: swipeRight|swipeLeft|swipeUp|swipeDown|tap|doubleTap, x?, y? }
]);

export function createServer({ backend, port = 4382, host = '127.0.0.1', log = () => {} }) {
  const httpServer = http.createServer((req, res) => {
    if (backend.handleHttp && backend.handleHttp(req, res)) return;
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true });
  let active = null; // { id, ws }

  httpServer.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://x').pathname !== '/session') { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  backend.onOutput = (data, extra = {}) => {
    if (!active || !data) return;
    send(active.ws, { method: 'interaction.capturedOutput', params: { data, ...extra } });
  };

  wss.on('connection', (ws) => {
    ws.on('message', async (raw, isBinary) => {
      if (isBinary) return sendError(ws, null, 'invalid argument', 'binary messages are not supported');
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return sendError(ws, null, 'invalid argument', 'not JSON'); }
      const { id, method, params } = msg ?? {};
      if (!Number.isInteger(id) || id < 0 || typeof method !== 'string' || typeof params !== 'object' || params === null) {
        return sendError(ws, Number.isInteger(id) ? id : null, 'invalid argument', 'expected {id, method, params}');
      }
      const session = active && active.ws === ws ? active : null;
      if (!session && method !== 'session.new') return sendError(ws, id, 'invalid session id', 'no active session on this connection');
      log(`<- ${method} ${JSON.stringify(params)}`);
      try {
        const result = await dispatch(ws, session, method, params);
        send(ws, { id, result });
      } catch (err) {
        const code = err instanceof ATDriverError ? err.code : 'unknown error';
        sendError(ws, id, code, err.message);
      }
    });
    ws.on('close', async () => {
      if (active && active.ws === ws) {
        active = null;
        try { await backend.stop(); } catch (e) { log(`stop failed: ${e.message}`); }
      }
    });
  });

  async function dispatch(ws, session, method, params) {
    switch (method) {
      case 'session.new': {
        if (active) throw new ATDriverError('session not created', 'a session is already active');
        const requested = params.capabilities?.alwaysMatch ?? {};
        const caps = await backend.capabilities();
        for (const key of ['atName', 'platformName']) {
          if (requested[key] !== undefined && String(requested[key]).toLowerCase() !== String(caps[key]).toLowerCase()) {
            throw new ATDriverError('session not created', `${key} ${requested[key]} not available (have ${caps[key]})`);
          }
        }
        await backend.start();
        active = { id: randomUUID(), ws };
        return { sessionId: active.id, capabilities: caps };
      }
      case 'settings.getSupportedSettings': return { settings: [] };
      case 'settings.getSettings': return { settings: [] };
      case 'settings.setSettings': throw new ATDriverError('invalid argument', 'no settings are supported');
      case 'interaction.userIntent': {
        const { name } = params;
        if (name === 'pressKeys') {
          throw new ATDriverError('cannot simulate keyboard interaction', 'phone screen readers are driven with touch; use talkover:* intents');
        }
        if (!EXTENSION_INTENTS.has(name)) throw new ATDriverError('unknown user intent', `unknown user intent ${name}`);
        await backend.intent(name, params);
        return {};
      }
      case 'talkover:browser.navigate': {
        if (typeof params.url !== 'string') throw new ATDriverError('invalid argument', 'url must be a string');
        await backend.navigate(params.url);
        return {};
      }
      default:
        throw new ATDriverError('unknown command', `unknown command ${method}`);
    }
  }

  function send(ws, obj) {
    if (ws.readyState === ws.OPEN) { ws.send(JSON.stringify(obj)); log(`-> ${JSON.stringify(obj)}`); }
  }
  function sendError(ws, id, error, message) { send(ws, { id, error, message }); }

  return new Promise((resolve) => httpServer.listen(port, host, () => resolve(httpServer)));
}
