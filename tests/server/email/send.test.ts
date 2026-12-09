import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../../server/src/config/env.ts';
import { sendViaPostmark } from '../../../server/src/email/send.ts';

const originalFetch = globalThis.fetch;

function restoreEnv() {
  env.POSTMARK_SERVER_TOKEN = 'test-token';
  env.POSTMARK_TIMEOUT_MS = 10_000;
}

beforeEach(() => {
  restoreEnv();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  restoreEnv();
});

describe('sendViaPostmark', () => {
  it('sends the message and returns the provider message id', async () => {
    const bodies: string[] = [];

    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ MessageID: 'postmark-abc' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof globalThis.fetch;

    const result = await sendViaPostmark({
      to: 'student@example.com',
      subject: 'Re: A ticket',
      textBody: 'The answer.',
    });

    expect(result).toEqual({ ok: true, messageId: 'postmark-abc' });
    expect(bodies).toHaveLength(1);
    expect(JSON.parse(bodies[0]!)).toMatchObject({
      To: 'student@example.com',
      Subject: 'Re: A ticket',
      TextBody: 'The answer.',
    });
  });

  it('reports the provider error message when the request is rejected', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ Message: 'The sender signature is invalid' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof globalThis.fetch;

    const result = await sendViaPostmark({
      to: 'student@example.com',
      subject: 'Re: A ticket',
      textBody: 'The answer.',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('The sender signature is invalid');
  });

  it('fails instead of hanging when the provider does not respond in time', async () => {
    env.POSTMARK_TIMEOUT_MS = 200;

    globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return;

        const abort = () => {
          const error = new Error('The operation timed out.');
          error.name = 'TimeoutError';
          reject(error);
        };

        if (signal.aborted) {
          abort();
          return;
        }

        signal.addEventListener('abort', abort, { once: true });
      })) as typeof globalThis.fetch;

    const started = Date.now();
    const result = await sendViaPostmark({
      to: 'student@example.com',
      subject: 'Re: A ticket',
      textBody: 'The answer.',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('did not respond within');
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('fails cleanly when the provider cannot be reached', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof globalThis.fetch;

    const result = await sendViaPostmark({
      to: 'student@example.com',
      subject: 'Re: A ticket',
      textBody: 'The answer.',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Postmark could not be reached');
  });

  it('does not call the provider when the token is missing', async () => {
    env.POSTMARK_SERVER_TOKEN = '';

    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response('{}', { status: 200 });
    }) as typeof globalThis.fetch;

    const result = await sendViaPostmark({
      to: 'student@example.com',
      subject: 'Re: A ticket',
      textBody: 'The answer.',
    });

    expect(result).toEqual({
      ok: false,
      error: 'POSTMARK_SERVER_TOKEN is not configured',
    });
    expect(called).toBe(false);
  });
});
