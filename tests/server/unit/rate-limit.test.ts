import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createRateLimiter } from '../../../server/src/http/middleware/rate-limit.ts';

function appWith(limit: number, windowMs: number, trustProxy = false) {
  const app = express();
  if (trustProxy) {
    app.set('trust proxy', 1);
  }
  app.use(express.json());
  app.get('/limited', createRateLimiter({ windowMs, limit }), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('the rate limiter', () => {
  it('allows requests under the limit', async () => {
    const app = appWith(3, 60_000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await request(app).get('/limited');
      expect(response.status).toBe(200);
    }
  });

  it('rejects the request that passes the limit', async () => {
    const app = appWith(2, 60_000);

    await request(app).get('/limited');
    await request(app).get('/limited');

    const response = await request(app).get('/limited');

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('rate_limited');
  });

  it('reports the limit and the remaining allowance', async () => {
    const app = appWith(2, 60_000);

    const first = await request(app).get('/limited');
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');

    const second = await request(app).get('/limited');
    expect(second.headers['ratelimit-remaining']).toBe('0');

    const third = await request(app).get('/limited');
    expect(third.headers['ratelimit-remaining']).toBe('0');
  });

  it('sets a retry header when it rejects a request', async () => {
    const app = appWith(1, 60_000);

    await request(app).get('/limited');
    const response = await request(app).get('/limited');

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBeDefined();
  });

  it('counts each client separately behind a trusted proxy', async () => {
    const app = appWith(1, 60_000, true);

    const first = await request(app).get('/limited').set('X-Forwarded-For', '1.1.1.1');
    expect(first.status).toBe(200);

    const second = await request(app).get('/limited').set('X-Forwarded-For', '2.2.2.2');
    expect(second.status).toBe(200);
  });

  it('counts every client as one when the proxy is not trusted', async () => {
    const app = appWith(1, 60_000);

    const first = await request(app).get('/limited').set('X-Forwarded-For', '1.1.1.1');
    expect(first.status).toBe(200);

    const second = await request(app).get('/limited').set('X-Forwarded-For', '2.2.2.2');
    expect(second.status).toBe(429);
  });

  it('starts again once the window passes', async () => {
    const app = appWith(1, 1);

    await request(app).get('/limited');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const response = await request(app).get('/limited');

    expect(response.status).toBe(200);
  });
});
