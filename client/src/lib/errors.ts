export class ApiError extends Error {
  /** HTTP status, or 0 when no response arrived at all. */
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string[]>;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string[]>,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.requestId = requestId;
  }
}

export const NETWORK_MESSAGE = 'Cannot reach the server. Check your connection and try again.';
const TIMEOUT_MESSAGE = 'The server took too long to respond. Please try again.';
const UNAVAILABLE_MESSAGE = 'The server is temporarily unavailable. Please try again shortly.';
const SERVER_MESSAGE = 'Something went wrong on our side. Please try again.';

/** Turns whatever `fetch` threw into an ApiError. */
export function toTransportError(cause: unknown): ApiError {
  const name = (cause as { name?: unknown } | null)?.name;

  if (name === 'TimeoutError') return new ApiError(0, 'timeout', TIMEOUT_MESSAGE);
  return new ApiError(0, 'network_error', NETWORK_MESSAGE);
}

type ErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string[]>;
    requestId?: string;
  };
};

/** Builds an ApiError from a failed response, whether or not the body is our JSON shape. */
export function toResponseError(status: number, payload: unknown): ApiError {
  const error = (payload as ErrorPayload | null)?.error;

  // A proxy in front of a stopped API answers with an empty or HTML body.
  const fallback =
    status === 502 || status === 503 || status === 504
      ? UNAVAILABLE_MESSAGE
      : status >= 500
        ? SERVER_MESSAGE
        : `Request failed with status ${status}`;

  return new ApiError(
    status,
    error?.code ?? 'unknown_error',
    error?.message ?? fallback,
    error?.fieldErrors,
    error?.requestId,
  );
}

/** True when trying the same request again could reasonably succeed. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 0 || error.status === 408 || error.status >= 500;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/**
 * The message to show a person. Only ApiError messages are written for people;
 * anything else is a bug whose message means nothing to them.
 */
export function userMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;

  const fields = Object.entries(error.fieldErrors ?? {})
    .filter(([, messages]) => messages.length > 0)
    .map(([field, messages]) => `${field}: ${messages.join(', ')}`);

  const message = fields.length > 0 ? `${error.message} (${fields.join('; ')})` : error.message;

  // The reference lets a bug report be matched to a server log line.
  return error.status >= 500 && error.requestId
    ? `${message} (reference: ${error.requestId})`
    : message;
}
