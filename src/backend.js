// The contract every platform backend follows. The server only talks to this interface.
import { EventEmitter } from 'node:events';

/**
 * @typedef {object} Capabilities
 * @property {string} atName        e.g. "TalkBack", "VoiceOver"
 * @property {string} atVersion
 * @property {string} platformName  "android" | "ios"
 *
 * @typedef {object} GestureOptions
 * @property {number} [x]         screen point for tap / doubleTap (default: screen center)
 * @property {number} [y]
 * @property {number} [settleMs]  how long to wait for speech after the gesture
 */

/**
 * Base class for backends. Subclasses override the methods below and call `this.speak()`
 * whenever the screen reader says something.
 *
 * Events: 'output' ({ data: string, hint?: boolean, truncated?: boolean })
 */
export class Backend extends EventEmitter {
  /** Gestures this backend can perform (a Set of Gesture names). */
  supportedGestures = new Set();

  /** Describe the screen reader and device. Must not change device state. @returns {Promise<Capabilities>} */
  async capabilities() { throw new Error('not implemented'); }

  /** Turn the screen reader on and start capturing speech. */
  async start() { throw new Error('not implemented'); }

  /** Turn the screen reader off and release everything start() created. Safe to call twice. */
  async stop() {}

  /** Open a URL in the phone's browser. */
  async navigate(_url) { throw new Error('not implemented'); }

  /** Perform one gesture and wait for the speech it causes. @param {string} _gesture @param {GestureOptions} _options */
  async gesture(_gesture, _options) { throw new Error('not implemented'); }

  /** Report speech to the server. */
  speak(data, { hint = false, truncated = false } = {}) {
    if (data) this.emit('output', { data, hint, truncated });
  }
}
