// Session commands: what each AT Driver method does once a session exists.
// session.new is handled by server.js because it owns the session lifecycle.
import { ATDriverError, ErrorCode } from './errors.js';
import { EXTENSION_INTENTS, gestureFor } from './intents.js';

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** @param {import('./backend.js').Backend} backend */
export function sessionCommands(backend) {
  return {
    // No settings are exposed yet. Asking for or changing any named setting is an invalid argument.
    'settings.getSupportedSettings': async () => ({ settings: [] }),
    'settings.getSettings': async (params) => {
      requireList(params.settings, 'settings');
      if (params.settings.length) throw new ATDriverError(ErrorCode.invalidArgument, `unknown setting ${params.settings[0]?.name}`);
      return { settings: [] };
    },
    'settings.setSettings': async (params) => {
      requireList(params.settings, 'settings');
      if (params.settings.length) throw new ATDriverError(ErrorCode.invalidArgument, `unknown setting ${params.settings[0]?.name}`);
      return {};
    },

    'interaction.userIntent': async (params) => {
      const { name } = params;
      if (typeof name !== 'string') throw new ATDriverError(ErrorCode.invalidArgument, 'name must be a string');
      if (name === 'pressKeys') {
        throw new ATDriverError(ErrorCode.cannotSimulateKeyboard, 'phone screen readers are driven by touch; use the talkover:* intents');
      }
      if (!EXTENSION_INTENTS.includes(name)) throw new ATDriverError(ErrorCode.unknownUserIntent, `unknown user intent ${name}`);
      const gesture = gestureFor(name, params);
      if (!backend.supportedGestures.has(gesture)) {
        // An intent this phone can't do is unknown here. A gesture it can't do is a wrong argument of a known intent.
        const code = name === 'talkover:gesture' ? ErrorCode.invalidArgument : ErrorCode.unknownUserIntent;
        throw new ATDriverError(code, `gesture ${gesture} is not supported here (have ${[...backend.supportedGestures].join(', ')})`);
      }
      for (const key of ['x', 'y', 'settleMs']) {
        if (params[key] !== undefined && !(Number.isFinite(params[key]) && params[key] >= 0)) {
          throw new ATDriverError(ErrorCode.invalidArgument, `${key} must be a number >= 0`);
        }
      }
      await backend.gesture(gesture, { x: params.x, y: params.y, settleMs: params.settleMs });
      return {};
    },

    // Extension command: open a page in the phone's browser.
    'talkover:browser.navigate': async (params) => {
      if (typeof params.url !== 'string' || !/^https?:\/\//.test(params.url)) {
        throw new ATDriverError(ErrorCode.invalidArgument, 'url must be an http(s) URL');
      }
      await backend.navigate(params.url);
      return {};
    },
  };
}

function requireList(value, field) {
  if (!Array.isArray(value) || !value.every(isObject)) throw new ATDriverError(ErrorCode.invalidArgument, `${field} must be a list of objects`);
}
