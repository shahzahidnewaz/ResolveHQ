import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createBasicAuthGuard } from '../../../server/src/email/basic-auth.ts';

function appWithGuard(username: string, password: string) {
  const app = express();
  app.use(express.json());
  app.post('/webhook', createBasicAuthGuard(username, password), (req, res) => {
    res.status(200).json({ ok: true });
  });
  return app;
}

const emptyCredentialsHeader = `Basic ${Buffer.from(':').toString('base64')}`;

describe('createBasicAuthGuard', () => {
  it('accepts the configured credentials', async () => {
    const app = appWithGuard('user', 'password');

    const response = await request(app)
      .post('/webhook')
      .set('Authorization', `Basic ${Buffer.from('user:password').toString('base64')}`);

    expect(response.status).toBe(200);
  });

  it('rejects a wrong password', async () => {
    const app = appWithGuard('user', 'password');

    const response = await request(app)
      .post('/webhook')
      .set('Authorization', `Basic ${Buffer.from('user:wrong').toString('base64')}`);

    expect(response.status).toBe(401);
  });

  it('rejects a request with no credentials', async () => {
    const app = appWithGuard('user', 'password');

    const response = await request(app).post('/webhook');

    expect(response.status).toBe(401);
  });

  it('refuses to authenticate when the username is not configured', async () => {
    const app = appWithGuard('', 'password');

    const response = await request(app)
      .post('/webhook')
      .set('Authorization', `Basic ${Buffer.from('user:password').toString('base64')}`);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('webhook_not_configured');
  });

  it('refuses to authenticate when the password is not configured', async () => {
    const app = appWithGuard('user', '');

    const response = await request(app)
      .post('/webhook')
      .set('Authorization', `Basic ${Buffer.from('user:password').toString('base64')}`);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('webhook_not_configured');
  });

  it('rejects empty credentials when neither is configured', async () => {
    const app = appWithGuard('', '');

    const response = await request(app).post('/webhook').set('Authorization', emptyCredentialsHeader);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('webhook_not_configured');
  });

  it('does not leak a WWW-Authenticate challenge when it is not configured', async () => {
    const app = appWithGuard('', '');

    const response = await request(app).post('/webhook').set('Authorization', emptyCredentialsHeader);

    expect(response.headers['www-authenticate']).toBeUndefined();
  });
});
