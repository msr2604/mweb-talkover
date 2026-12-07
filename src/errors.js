// AT Driver error codes (https://w3c.github.io/at-driver/#errors).
export const ErrorCode = Object.freeze({
  invalidArgument: 'invalid argument',
  invalidSessionId: 'invalid session id',
  unknownCommand: 'unknown command',
  unknownError: 'unknown error',
  sessionNotCreated: 'session not created',
  unknownUserIntent: 'unknown user intent',
  cannotSimulateKeyboard: 'cannot simulate keyboard interaction',
});

/** An error that is sent back to the client as `{ id, error: code, message }`. */
export class ATDriverError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
