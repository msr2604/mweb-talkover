// Read what TalkBack does from logcat.
//
// With TalkBack's "Log output level" set to VERBOSE, every phrase it asks the speech engine to say is logged as
//   D talkback: Actors: act() ... action=SPEAK  text="Apple. Check box"  options= ...
// and the usage hint ("Double-tap to toggle") as a separate line with `action=SPEAK  hint= ...  hintSpeakOptions=`.
// Other lines say whether TalkBack noticed a swipe and where its focus is. Those work in every language.
import { spawn } from 'node:child_process';

// "12-15 15:22:52.144  2211  2211 D talkback: <message>". Only TalkBack's own lines count, not those of other apps.
const LINE = /^(\d\d-\d\d \S+\s+\d+\s+\d+ [VDIWE] talkback\s*: )(.*)$/;
const SPEAK = /^Actors: act\(\) eventId=(.*?)part=.*?action=SPEAK\s+/;
// When the spoken text has line breaks, every line after the first starts with this. A new message has "act()" there.
const NEXT_LINE = /^Actors: (?!act\(\))/;

const FOCUS_EVENT = /subtype:TYPE_VIEW_ACCESSIBILITY_FOCUSED .*?ClassName: ([^;]*);.*?ContentDescription: ([^;]*);/;
const FOCUS_NODE = /^TreeNodesDescription:\s+treeNodesDescription:.*isWebNode=(true|false)/;

/**
 * @typedef {object} Speech
 * @property {string} data          what is said; empty when TalkBack deliberately says nothing
 * @property {boolean} hint         a usage hint
 * @property {boolean} [again]      a planned hint that is now being spoken
 * @property {boolean} [edge]       TalkBack's answer to a swipe that found nothing to move to
 * @property {boolean} [truncated]  logcat cut the text (about 4,000 characters)
 */

/**
 * Parse one SPEAK message into what is said.
 * @returns {Speech[] | null | 'incomplete'}  null: not a SPEAK message. 'incomplete': the text goes on, on the next line
 */
export function parseSpeak(message) {
  const start = message.match(SPEAK);
  if (!start) return null;
  const rest = message.slice(start[0].length);

  if (rest.startsWith('hint= ')) {
    const end = rest.lastIndexOf('  hintSpeakOptions=');
    return end < 0 ? 'incomplete' : speech(rest.slice(6, end), true);
  }
  if (!rest.startsWith('text="')) throw new Error(`cannot read TalkBack's log: ${message.slice(0, 300)}`);

  // The text is not escaped, so it may hold quotes itself. It ends at the last quote that is followed by the next field.
  let end = rest.lastIndexOf('"  options= ');
  if (end < 0) end = rest.search(/"\s{2,}hint= (?!.*"\s{2,}hint= )/s);
  if (end < 0) return 'incomplete';
  const data = rest.slice(6, end);
  const ownHint = rest.slice(end).match(/ hint= (.*)  hintSpeakOptions=/s)?.[1];
  return [
    // A hint is logged when it is planned, and once more by the "Pipeline" when it is really spoken.
    start[0].includes('senderName="Pipeline"') ? { data, hint: true, again: true }
      : { data, hint: false, ...(start[1].includes('EVENT_TYPE_GESTURE') && { edge: true }) },
    ...speech(ownHint ?? '', true),
  ];
}

const speech = (data, hint) => (data.trim() && data !== 'null' ? [{ data, hint }] : []);

/**
 * Turns a stream of logcat text into speech, in the order TalkBack says it, and keeps track of swipes and focus.
 * TalkBack logs the hint just before the item text, but speaks it after, so hints wait for the next text.
 */
export class TalkBackLog {
  heard = 0;       // phrases seen, hints included. 0 means the verbose log is off.
  answers = 0;     // times TalkBack answered with a text, even an empty one
  swipes = 0;      // swipes TalkBack noticed
  explorations = 0; // touches it took for a finger exploring the screen
  focusMoves = 0;
  focus = null;    // { className, description, web }: web is true for an item inside a web page, null if not known
  lastSpeechAt = 0;
  error = null;    // set when a line can't be read: from then on, nothing that follows can be trusted

  #onSpeech; #rest = ''; #hints = []; #lastHint = null; #open = null;

  /** @param {(s: Speech) => void} onSpeech */
  constructor(onSpeech) { this.#onSpeech = onSpeech; }

  write(chunk) {
    const lines = (this.#rest + chunk).split('\n');
    this.#rest = lines.pop();
    for (const line of lines) this.#line(line.replace(/\r$/, ''));
  }

  /** Emit what is still waiting (call after a gesture settles). */
  flush() {
    this.#endOpen();
    for (const hint of this.#hints.splice(0)) this.#say(hint);
  }

  #line(line) {
    const [, prefix, message] = line.match(LINE) ?? [];
    if (this.#open) {
      if (prefix === this.#open.prefix && NEXT_LINE.test(message)) {
        this.#open.message += `\n${message.replace(NEXT_LINE, '')}`;
        if (this.#speak(this.#open.message)) this.#open = null;
        return;
      }
      this.#endOpen();
    }
    if (prefix === undefined) return;

    if (message.includes('action=SPEAK')) {
      if (!this.#speak(message)) this.#open = { prefix, message };
    } else if (/gesture id:GESTURE_SWIPE\w+ detected/.test(message)) this.swipes++;
    else if (message.includes('-> STATE_TOUCH_EXPLORING')) this.explorations++;
    else {
      const event = message.match(FOCUS_EVENT);
      if (event) { this.focusMoves++; this.focus = { className: event[1], description: event[2], web: null }; return; }
      const node = message.match(FOCUS_NODE);
      if (node && this.focus) this.focus.web = node[1] === 'true';
    }
  }

  // Returns false if the message is not complete yet.
  #speak(message) {
    let parts;
    try { parts = parseSpeak(message); } catch (err) { this.error ??= err; return true; }
    if (parts === 'incomplete') return false;
    for (const part of parts ?? []) this.#take(part);
    return true;
  }

  // The text never got its end: logcat cut it. Keep what there is, and say so.
  #endOpen() {
    if (!this.#open) return;
    const message = this.#open.message;
    this.#open = null;
    const text = message.slice(message.indexOf('action=SPEAK')).match(/(text="|hint= )(.*)$/s);
    if (text) this.#take({ data: text[2], hint: text[1] !== 'text="', truncated: true });
  }

  #take(part) {
    this.lastSpeechAt = Date.now();
    if (!part.hint) this.answers++;
    if (!part.data.trim()) return; // deliberate silence
    this.heard++;
    if (part.hint) {
      if (part.again && part.data === this.#lastHint) return; // already reported when it was planned
      this.#lastHint = part.data;
      this.#hints.push(part);
      return;
    }
    this.#say(part);
    for (const hint of this.#hints.splice(0)) this.#say(hint);
  }

  #say(part) { this.#onSpeech(part); }
}

/**
 * Follow logcat from `since` (device epoch seconds) and feed it to a TalkBackLog.
 * The stream is unfiltered on purpose: logcat tag (talkback:V) and regex (-e) filters drop
 * TalkBack 17's lines on the emulator, even though the plain stream has them.
 */
export function followLogcat({ adb, serial, since, reader, onExit }) {
  const child = spawn(adb, ['-s', serial, 'logcat', '-v', 'threadtime', '-T', since], { stdio: ['ignore', 'pipe', 'ignore'] });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => reader.write(chunk));
  child.on('error', (err) => onExit?.(err.message));
  child.on('exit', (code, signal) => onExit?.(code ?? signal));
  return child;
}
