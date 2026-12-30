// Refusals of the dev runtime: the server's code, status and text behind the page SDK's code.
import { STATE_TEXTS, fill } from "./texts.js";

/** Errors as the page SDK reports them (`code`), with the wire answer behind them (`status`, `serverCode`). */
export class DevError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    readonly serverCode: string | null = null,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "DevError";
  }
}

// state.js CODES (page SDK) plus the Brew Lambda codes of 02-api.
const SDK_CODES: Record<string, string> = {
  STATE_UNAVAILABLE: "unavailable",
  STATE_COOKIE_REQUIRED: "unavailable",
  STATE_CROSS_ORIGIN: "unavailable",
  STATE_MODE_FORBIDDEN: "mode_forbidden",
  STATE_RATE_LIMITED: "rate_limited",
  STATE_QUOTA: "quota",
  STATE_TOO_LARGE: "too_large",
  STATE_VALUE_REFUSED: "value_refused",
  STATE_INVALID: "invalid_argument",
  STATE_NOT_FOUND: "not_found",
  STATE_OWNER_REQUIRED: "not_owner",
  STATE_ACCOUNT_REQUIRED: "account_required",
  STATE_ROLE_REQUIRED: "role_required",
  STATE_SIGN_IN_REFUSED: "sign_in_refused",
  STATE_CONFLICT: "conflict",
  STATE_FILES_OFF: "files_off",
  STATE_REFUSED: "refused",
  LAMBDA_FAILED: "lambda_failed",
  LAMBDA_TIMEOUT: "timeout",
};

const STATUS: Record<string, number> = {
  STATE_UNAVAILABLE: 404, STATE_CROSS_ORIGIN: 403, STATE_INVALID: 400, STATE_NOT_FOUND: 404, STATE_MODE_FORBIDDEN: 403, STATE_CONFLICT: 409,
  STATE_RATE_LIMITED: 429, STATE_QUOTA: 413, STATE_TOO_LARGE: 413, STATE_VALUE_REFUSED: 422, STATE_COOKIE_REQUIRED: 403, STATE_OWNER_REQUIRED: 403,
  STATE_ACCOUNT_REQUIRED: 403, STATE_ROLE_REQUIRED: 403, STATE_SIGN_IN_REFUSED: 403, STATE_CONSENT_REQUIRED: 403, STATE_USERS_FULL: 409, STATE_FILES_OFF: 403, STATE_REFUSED: 422, LAMBDA_FAILED: 502, LAMBDA_TIMEOUT: 504,
};

/** A refusal with the server's code, status and text. */
export const refusal = (serverCode: string, message: string, retryAfter: number | null = null, status = STATUS[serverCode]): DevError =>
  new DevError(SDK_CODES[serverCode] ?? "error", message, status, serverCode, retryAfter);
export const stateInvalid = (part: string, what: string): DevError => refusal("STATE_INVALID", fill(STATE_TEXTS.invalid, { part, what }));
