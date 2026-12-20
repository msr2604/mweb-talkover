// User intents -> touch gestures.
//
// Phones have no keyboard, so instead of AT Driver's `pressKeys` we offer extension intents
// (names carry the "talkover:" prefix, as the spec requires for extensions).
// The AT Driver group is still deciding on its own intents (w3c/at-driver#103); ours keep the prefix until then.
// Every intent becomes one gesture; each backend decides how to perform a gesture.

export const Gesture = Object.freeze({
  swipeRight: 'swipeRight', // move to next item
  swipeLeft: 'swipeLeft',   // move to previous item
  swipeUp: 'swipeUp',
  swipeDown: 'swipeDown',
  tap: 'tap',               // touch to explore at (x, y)
  doubleTap: 'doubleTap',   // activate the focused item
});

const INTENT_TO_GESTURE = {
  'talkover:next': Gesture.swipeRight,
  'talkover:previous': Gesture.swipeLeft,
  'talkover:activate': Gesture.doubleTap,
};

export const EXTENSION_INTENTS = [...Object.keys(INTENT_TO_GESTURE), 'talkover:gesture'];

/**
 * Map an intent to a gesture name, or null if the intent is unknown.
 * `talkover:gesture` takes the gesture from params.gesture (validated by the caller).
 */
export function gestureFor(name, params = {}) {
  if (name === 'talkover:gesture') return params.gesture ?? null;
  return INTENT_TO_GESTURE[name] ?? null;
}
