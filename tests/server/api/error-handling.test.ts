import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { errorHandler } from '../../../server/src/http/middleware/error-handler.ts';
import { requestId } from '../../../server/src/http/middleware/request-id.ts';

function appThatThrows(error: unknown) {
  const app = express();
  app.use(requestId);
  app.get('/boom', () => {
    throw error;
  });
  app.use(errorHandler);
  return app;
}

async function silently<T>(run: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const lines: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((line: string) => {
    lines.push(line);
  });

  try {
    return { result: await run(), logged: lines.join('\n') };
  } finally {
    spy.mockRestore();
  }
}

function withCode(code: string, message = 'failed'): Error {
  return Object.assign(new Error(message), { code });
}

describe('the error handler', () => {
  it('hides the details of an unexpected error and gives a reference that is in the log', async () => {
    const { result, logged } = await silently(async () =>
      request(appThatThrows(new Error('the secret internals'))).get('/boom'),
    );

    expect(result.status).toBe(500);
    expect(result.body.error.code).toBe('internal_error');
    expect(JSON.stringify(result.body)).not.toContain('the secret internals');
    expect(result.body.error.requestId).toBe(result.headers['x-request-id']);
    expect(logged).toContain(result.body.error.requestId);
  });

  it.each([
    ['ECONNREFUSED', 503, 'service_unavailable'],
    ['P1001', 503, 'service_unavailable'],
    ['P2025', 404, 'not_found'],
    ['P2002', 409, 'conflict'],
  ])('maps the database error %s to %i', async (code, status, errorCode) => {
    const { result } = await silently(async () =>
      request(appThatThrows(withCode(code))).get('/boom'),
    );

    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe(errorCode);
  });

  it('does not log the message of a Prisma error, which quotes the query data', async () => {
    const error = withCode('P2000', 'Invalid value: "Dear support, my password is hunter2"');
    error.name = 'PrismaClientKnownRequestError';

    const { logged } = await silently(async () => request(appThatThrows(error)).get('/boom'));

    expect(logged).toContain('P2000');
    expect(logged).not.toContain('hunter2');
  });

  it('answers 413 for a body over the size limit', async () => {
    const response = await request(createApp())
      .post('/api/tickets')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ body: 'x'.repeat(1_100_000) }));

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('payload_too_large');
  });
});

describe('the request id', () => {
  it('keeps a well-formed id from the proxy', async () => {
    const response = await request(createApp())
      .get('/api/does-not-exist')
      .set('X-Request-Id', 'proxy-id-12345');

    expect(response.headers['x-request-id']).toBe('proxy-id-12345');
    expect(response.body.error.requestId).toBe('proxy-id-12345');
  });

  it('replaces an id that is not safe to log', async () => {
    const response = await request(createApp())
      .get('/api/does-not-exist')
      .set('X-Request-Id', 'someone@example.com');

    expect(response.headers['x-request-id']).not.toContain('@');
  });
});
