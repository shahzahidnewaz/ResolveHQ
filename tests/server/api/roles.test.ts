import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { requireAuth, requireRole } from '../../../server/src/auth/middleware.ts';
import { errorHandler } from '../../../server/src/http/middleware/error-handler.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const emails = {
  agent: `role-agent-${run}@example.com`,
  roleless: `roleless-${run}@example.com`,
  stranger: `stranger-${run}@example.com`,
};

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { email: { in: Object.values(emails) } },
  });
  await prisma.$disconnect();
});

function roleTestApp() {
  const testApp = express();
  testApp.get('/agent-only', requireAuth, requireRole('agent'), (_req, res) => {
    res.json({ ok: true });
  });
  testApp.get('/admin-only', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ ok: true });
  });
  testApp.use(errorHandler);
  return testApp;
}

async function signIn(email: string, origin: string) {
  return request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', origin)
    .send({ email, password });
}

describe('role enforcement', () => {
  it('denies a user with no role, instead of assuming the agent role', async () => {
    await auth.api.createUser({
      body: { email: emails.roleless, password, name: 'No Role' },
    });

    await prisma.user.update({
      where: { email: emails.roleless },
      data: { role: null },
    });

    const stored = await prisma.user.findUnique({
      where: { email: emails.roleless },
    });
    expect(stored?.role ?? null).toBeNull();

    const login = await signIn(emails.roleless, 'http://localhost:5173');
    expect(login.status).toBe(200);

    const response = await request(roleTestApp())
      .get('/agent-only')
      .set('Cookie', login.get('Set-Cookie') ?? []);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
  });

  it('refuses to create a user with a role the app does not recognise', async () => {
    await expect(
      auth.api.createUser({
        body: {
          email: emails.stranger,
          password,
          name: 'Stranger',

          role: 'superuser' as never,
        },
      }),
    ).rejects.toThrow(/non-existent role/);

    const stored = await prisma.user.findUnique({
      where: { email: emails.stranger },
    });
    expect(stored).toBeNull();
  });

  it('denies a user whose stored role is not one the app recognises', async () => {
    await auth.api.createUser({
      body: { email: emails.stranger, password, name: 'Stranger' },
    });

    await prisma.user.update({
      where: { email: emails.stranger },
      data: { role: 'superuser' },
    });

    const login = await signIn(emails.stranger, 'http://localhost:5173');
    expect(login.status).toBe(200);

    const response = await request(roleTestApp())
      .get('/agent-only')
      .set('Cookie', login.get('Set-Cookie') ?? []);

    expect(response.status).toBe(403);
  });

  it('allows a user with the agent role into agent-only routes', async () => {
    await auth.api.createUser({
      body: { email: emails.agent, password, name: 'Agent', role: 'agent' },
    });

    const login = await signIn(emails.agent, 'http://localhost:5173');
    expect(login.status).toBe(200);

    const response = await request(roleTestApp())
      .get('/agent-only')
      .set('Cookie', login.get('Set-Cookie') ?? []);

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
  });

  it('keeps an agent out of admin-only routes', async () => {
    const login = await signIn(emails.agent, 'http://localhost:5173');

    const response = await request(roleTestApp())
      .get('/admin-only')
      .set('Cookie', login.get('Set-Cookie') ?? []);

    expect(response.status).toBe(403);
  });

  it('requires a session before checking the role', async () => {
    const response = await request(roleTestApp()).get('/agent-only');

    expect(response.status).toBe(401);
  });
});
