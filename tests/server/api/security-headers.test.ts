import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';

const app = createApp();

describe('the security headers', () => {
  it('sets the headers that stop content sniffing and framing', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
  });

  it('does not leak the server technology', async () => {
    const response = await request(app).get('/api/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('keeps the cross-origin resource policy open for the browser client', async () => {
    const response = await request(app).get('/api/health');

    expect(response.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('does not send a strict transport header outside production', async () => {
    const response = await request(app).get('/api/health');

    expect(response.headers['strict-transport-security']).toBeUndefined();
  });
});
