// Open a page, move through it, and print what the screen reader said at each step.
// usage: node examples/walk.mjs <url> [steps=10] [ws://127.0.0.1:4382/session]
import { ATDriverClient } from '../src/client.js';

const [url, steps = '10', endpoint] = process.argv.slice(2);
if (!url) {
  console.error('usage: node examples/walk.mjs <url> [steps] [endpoint]');
  process.exit(2);
}

const at = await ATDriverClient.connect(endpoint);
let heard = [];
at.on('output', ({ data, hint }) => heard.push(hint ? `(hint) ${data}` : data));
const said = () => { const text = heard.join(' | ') || '(nothing)'; heard = []; return text; };

try {
  const caps = await at.newSession();
  console.log(`# ${caps.atName} ${caps.atVersion}, ${caps['talkover:browser']}, ${caps.platformName} ${caps['talkover:platformVersion']}`);
  await at.navigate(url);
  console.log(`open    ${said()}`);
  for (let i = 1; i <= Number(steps); i++) {
    await at.next();
    console.log(`next ${String(i).padStart(2)} ${said()}`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await at.close();
}
