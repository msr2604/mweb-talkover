#!/usr/bin/env node
// talkover <command> ...   Each command lives in src/cli/<command>.js.
import { parseArgs } from 'node:util';

const COMMANDS = {
  walk: 'walk a page and print what the screen reader says',
  repeat: 'walk pages several times and save every walk',
  report: 'turn saved walks into a Markdown report',
  record: 'make a captioned video and GIF of a walk',
  caption: 'caption a recording again',
  gif: 'make a GIF from a recorded video',
  serve: 'run the AT Driver server for your own client',
  'build-ios': 'build the VoiceOver helper app (once per Xcode version)',
};
const USAGE = `usage: talkover <command> [options]

${Object.entries(COMMANDS).map(([name, what]) => `  ${name.padEnd(10)} ${what}`).join('\n')}

"talkover <command> --help" shows the options of a command.`;

const [name, ...rest] = process.argv.slice(2);
if (!name || name === '--help' || name === '-h') {
  console.log(USAGE);
  process.exit(name ? 0 : 2);
}
if (!COMMANDS[name]) {
  console.error(`unknown command "${name}"\n\n${USAGE}`);
  process.exit(2);
}

const command = await import(`./cli/${name}.js`);
let args;
try {
  args = parseArgs({ args: rest, allowPositionals: true, options: { ...command.options, help: { type: 'boolean', short: 'h', default: false } } });
} catch (err) {
  console.error(`${err.message}\n\n${command.usage}`);
  process.exit(2);
}
if (args.values.help) {
  console.log(command.usage);
  process.exit(0);
}
try {
  await command.run(args);
} catch (err) {
  console.error(`talkover ${name}: ${err.message}`);
  process.exitCode = 1;
}
// Don't wait for a connection that an error left open, but do wait until a long report has gone through the pipe.
process.stdout.write('', () => process.exit());
