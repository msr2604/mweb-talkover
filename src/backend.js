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
 * Events: 'output' ({ data: string, hint?: boolean, truncated?: boolean, edge?: boolean })
 */
export class Backend extends EventEmitter {
  /** Gestures this backend can perform (a Set of Gesture names). */
  supportedGestures = new Set();

  /** Describe the screen reader and device. Must not change device state. @returns {Promise<Capabilities>} */
  async capabilities() { throw new Error('not implemented'); }

  /** Turn the screen reader on and start capturing speech. */
  async start() { throw new Error('not implemented'); }

  /** The client left: make a running navigate() or gesture() end early, by throwing. stop() follows once it has. */
  cancel() {}

  /** Turn the screen reader off and release everything start() created. Safe to call twice, or after a failed start(). */
  async stop() {}

  /** Open a URL in the phone's browser. Throw if the page did not open, or the screen reader is not on it. */
  async navigate(_url) { throw new Error('not implemented'); }

  /**
   * Perform one gesture and wait for the speech it causes. Throw if it is not certain that the gesture worked:
   * a broken run must never look like a quiet page.
   * @param {string} _gesture @param {GestureOptions} _options
   */
  async gesture(_gesture, _options) { throw new Error('not implemented'); }

  /** Report speech to the server. `edge`: the screen reader says there is nothing further to move to. */
  speak(data, { hint = false, truncated = false, edge = false } = {}) {
    if (data) this.emit('output', { data, hint, truncated, edge });
  }
}
