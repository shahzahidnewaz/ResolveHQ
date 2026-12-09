import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { allowedOrigins } from '../../../server/src/config/origins.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const email = `origin-${Date.now()}@example.com`;

const clientOrigin = 'http://localhost:5173';

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
});

describe('cross-origin sign-in', () => {
  it('accepts a sign-in from a configured browser origin', async () => {
    await auth.api.createUser({ body: { email, password, name: 'Agent' } });

    const response = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', clientOrigin)
      .send({ email, password });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(email);
  });

  it('rejects a sign-in from an origin that is not configured', async () => {
    const response = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'https://attacker.example')
      .send({ email, password });

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('INVALID_ORIGIN');
  });

  it('rejects a sign-in from an untrusted origin even when a session cookie is present', async () => {
    const login = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', clientOrigin)
      .send({ email, password });

    const response = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'https://attacker.example')
      .set('Cookie', login.get('Set-Cookie') ?? [])
      .send({ email, password });

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('INVALID_ORIGIN');
  });

  it('lists the configured origins in the trusted list', () => {
    expect(allowedOrigins).toContain(clientOrigin);
  });
});
