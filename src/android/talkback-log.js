// Read what TalkBack says from logcat.
//
// With TalkBack's "Log output level" set to VERBOSE, every spoken phrase is logged as
//   D talkback: Actors: act() ... action=SPEAK  text="Apple. Check box"  ...
// and the usage hint ("Double-tap to toggle") as a separate line with ` hint= ... hintSpeakOptions`.
import { spawn } from 'node:child_process';

/** Parse one logcat line into spoken parts: [{ data, hint }]. */
export function parseSpeech(line) {
  if (!line.includes('Actors: act()') || !line.includes('action=SPEAK')) return [];
  const parts = [];
  const text = line.match(/ text="([^"]*)"/)?.[1];
  if (text?.trim()) parts.push({ data: text, hint: false });
  const hint = line.match(/ hint= (.*?)  hint/)?.[1];
  if (hint?.trim() && hint !== 'null') parts.push({ data: hint, hint: true });
  return parts;
}

/**
 * Turns a stream of logcat text into speech, in the order TalkBack says it.
 * TalkBack logs the hint just before the item text, but speaks it after, so hints wait for the next text.
 */
export class SpeechParser {
  constructor(onSpeech) {
    this.onSpeech = onSpeech;
    this.rest = '';
    this.hints = [];
    this.heard = 0; // how many phrases we have seen (0 means the verbose log is probably off)
  }

  write(chunk) {
    const lines = (this.rest + chunk).split('\n');
    this.rest = lines.pop();
    for (const line of lines) {
      for (const part of parseSpeech(line)) {
        this.heard++;
        if (part.hint) this.hints.push(part);
        else { this.onSpeech(part); this.flush(); }
      }
    }
  }

  /** Emit hints that are still waiting (call after a gesture settles). */
  flush() {
    for (const hint of this.hints.splice(0)) this.onSpeech(hint);
  }
}

/**
 * Follow logcat from `since` (device epoch seconds) and feed it to a SpeechParser.
 * The stream is unfiltered on purpose: logcat tag (talkback:V) and regex (-e) filters drop
 * TalkBack 17's lines on the emulator, even though the plain stream has them.
 */
export function followLogcat({ adb, serial, since, parser, onExit }) {
  const child = spawn(adb, ['-s', serial, 'logcat', '-T', since]);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => parser.write(chunk));
  child.on('exit', (code, signal) => onExit?.(code, signal));
  return child;
}
