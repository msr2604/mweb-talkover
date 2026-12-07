// A minimal AT Driver client (uses the WebSocket built into Node 22+).
//
//   const at = await ATDriverClient.connect('ws://127.0.0.1:4382/session');
//   at.on('output', ({ data }) => console.log(data));
//   await at.newSession();
//   await at.navigate('https://example.com/');
//   await at.next();
import { EventEmitter } from 'node:events';

export class ATDriverClient extends EventEmitter {
  static async connect(url = 'ws://127.0.0.1:4382/session') {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error(`cannot connect to ${url} (is "talkover serve" running?)`));
    });
    return new ATDriverClient(ws);
  }

  constructor(ws) {
    super();
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.onmessage = (event) => this.#onMessage(JSON.parse(event.data));
    ws.onclose = () => {
      for (const { reject } of this.pending.values()) reject(new Error('connection closed'));
      this.pending.clear();
    };
  }

  /** Send any AT Driver command; resolves with `result`, rejects with `error: message`. */
  call(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async newSession(alwaysMatch = {}) {
    const { sessionId, capabilities } = await this.call('session.new', { capabilities: { alwaysMatch } });
    this.sessionId = sessionId;
    return capabilities;
  }

  navigate(url) { return this.call('talkover:browser.navigate', { url }); }
  next(options) { return this.intent('talkover:next', options); }
  previous(options) { return this.intent('talkover:previous', options); }
  activate(options) { return this.intent('talkover:activate', options); }
  gesture(gesture, options) { return this.intent('talkover:gesture', { gesture, ...options }); }
  intent(name, options = {}) { return this.call('interaction.userIntent', { name, ...options }); }

  close() { this.ws.close(); }

  #onMessage(msg) {
    if (msg.method === 'interaction.capturedOutput') {
      this.emit('output', { data: msg.params.data, hint: Boolean(msg.params['talkover:hint']) });
      return;
    }
    const waiting = this.pending.get(msg.id);
    if (!waiting) return;
    this.pending.delete(msg.id);
    if (msg.error) waiting.reject(Object.assign(new Error(`${msg.error}: ${msg.message}`), { code: msg.error }));
    else waiting.resolve(msg.result);
  }
}
