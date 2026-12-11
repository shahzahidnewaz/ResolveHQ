import { describe, expect, it } from 'vitest';
import {
  ApiError,
  isRetryable,
  NETWORK_MESSAGE,
  toResponseError,
  toTransportError,
  userMessage,
} from '../../client/src/lib/errors.ts';
import { createQueryClient, shouldRetryQuery } from '../../client/src/lib/query-client.ts';

describe('toTransportError', () => {
  it('turns "Failed to fetch" into a message a person can act on', () => {
    const error = toTransportError(new TypeError('Failed to fetch'));

    expect(error.status).toBe(0);
    expect(error.message).toBe(NETWORK_MESSAGE);
  });

  it('tells a timeout apart from a dropped connection', () => {
    const timeout = new DOMException('timed out', 'TimeoutError');

    expect(toTransportError(timeout).code).toBe('timeout');
  });
});

describe('toResponseError', () => {
  it('uses the code and message the API sent', () => {
    const error = toResponseError(409, { error: { code: 'conflict', message: 'Already exists' } });

    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Already exists');
  });

  it('explains a gateway error that has no JSON body', () => {
    expect(toResponseError(502, null).message).toContain('temporarily unavailable');
  });
});

describe('userMessage', () => {
  it('does not show the text of an unexpected error', () => {
    expect(userMessage(new Error('x is not a function'), 'Could not save.')).toBe('Could not save.');
  });

  it('includes which field failed validation', () => {
    const error = new ApiError(400, 'validation_error', 'Request validation failed', {
      slug: ['Invalid slug'],
    });

    expect(userMessage(error, '')).toBe('Request validation failed (slug: Invalid slug)');
  });

  it('adds the reference to a server error', () => {
    const error = new ApiError(500, 'internal_error', 'Boom', undefined, 'abc-123');

    expect(userMessage(error, '')).toBe('Boom (reference: abc-123)');
  });
});

describe('retry policy', () => {
  it.each([0, 500, 502, 503])('retries status %i', (status) => {
    expect(isRetryable(new ApiError(status, 'x', 'x'))).toBe(true);
  });

  it.each([400, 401, 403, 404, 429])('does not retry status %i', (status) => {
    expect(shouldRetryQuery(0, new ApiError(status, 'x', 'x'))).toBe(false);
  });

  it('gives up after two retries', () => {
    expect(shouldRetryQuery(2, new ApiError(0, 'x', 'x'))).toBe(false);
  });
});

async function run(status: number): Promise<number> {
  let expired = 0;
  const client = createQueryClient(() => {
    expired += 1;
  });

  await client
    .fetchQuery({
      queryKey: ['x'],
      queryFn: () => Promise.reject(new ApiError(status, 'x', 'x')),
      retry: false,
    })
    .catch(() => undefined);

  return expired;
}

describe('an expired session', () => {
  it('is reported when a request answers 401', async () => {
    expect(await run(401)).toBe(1);
  });

  it('is not assumed for a 403', async () => {
    expect(await run(403)).toBe(0);
  });
});
