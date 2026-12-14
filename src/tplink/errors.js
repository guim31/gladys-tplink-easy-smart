// -----------------------------------------------------------------------------
// The errors of the switch client, sorted into a few kinds the rest of the
// code (and the user) can act on. A message never carries the password, its
// hash or a session token.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // The switch refused the password.
  AUTH: 'auth',
  // The switch refuses a new session: too many users logged in.
  SESSIONS: 'sessions',
  // After a reset, the switch asks for a new password in its web interface.
  PASSWORD_CHANGE: 'password_change',
  // A web server answers, but not the interface of an Easy Smart switch.
  UNSUPPORTED: 'unsupported',
  // A setting a command must send back was not found on the page: not sent.
  SETTING_UNREAD: 'setting_unread',
  // A command was sent, but the switch read again does not show it applied.
  NOT_APPLIED: 'not_applied',
  // A restart turned the PoE of a port off and could not turn it on again.
  POE_LEFT_OFF: 'poe_left_off',
  // The switch answered something unexpected.
  PROTOCOL: 'protocol',
});

export class TplinkError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log: never a password or a token
   * @param {object} [details] { status }
   */
  constructor(kind, message, { status = null, code = null } = {}) {
    super(message);
    this.name = 'TplinkError';
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
  'HPE_INVALID_CONSTANT',
]);

/** A network error of node:http, as a TplinkError. */
export function fromNetworkError(err) {
  if (err instanceof TplinkError) {
    return err;
  }
  const code = err?.code ?? '';
  if (UNREACHABLE_CODES.has(code) || err?.name === 'TimeoutError') {
    return new TplinkError(ERROR_KINDS.UNREACHABLE, code || 'timeout', { code: code || null });
  }
  return new TplinkError(ERROR_KINDS.UNREACHABLE, code || err?.message || 'network error', {
    code: code || null,
  });
}
