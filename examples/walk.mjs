// Minimal AT Driver client: open a page, move through it N times, print what the screen reader said.
// usage: node examples/walk.mjs <url> [steps=10] [ws://127.0.0.1:4382/session]
const [url, steps = '10', endpoint = 'ws://127.0.0.1:4382/session'] = process.argv.slice(2);
if (!url) { console.error('usage: node examples/walk.mjs <url> [steps] [endpoint]'); process.exit(2); }

const ws = new WebSocket(endpoint); // Node 22+ global
let nextId = 1;
const pending = new Map();
let spoken = [];

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'interaction.capturedOutput') { spoken.push(msg.params['talkover:hint'] ? `[hint] ${msg.params.data}` : msg.params.data); return; }
  const p = pending.get(msg.id); pending.delete(msg.id);
  msg.error ? p?.reject(new Error(`${msg.error}: ${msg.message}`)) : p?.resolve(msg.result);
};
const call = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const take = () => { const s = spoken; spoken = []; return s.join(' | ') || '(nothing)'; };

await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const { capabilities } = await call('session.new', { capabilities: { alwaysMatch: {} } });
console.log(`# ${capabilities.atName} ${capabilities.atVersion} on ${capabilities.platformName}, ${capabilities['talkover:browser']}`);
take();
await call('talkover:browser.navigate', { url });
console.log(`open: ${take()}`);
for (let i = 0; i < Number(steps); i++) {
  await call('interaction.userIntent', { name: 'talkover:next' });
  console.log(`next ${i}: ${take()}`);
}
ws.close();
