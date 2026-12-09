import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';

const app = createApp();

describe('GET /api/health', () => {
  it('reports the service status and database connectivity', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      database: 'up',
    });
    expect(response.body.durationMs).toBeTypeOf('number');
    expect(response.body.uptimeSeconds).toBeTypeOf('number');
  });
});

describe('unknown routes', () => {
  it('returns a structured 404 rather than Express HTML', async () => {
    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});
