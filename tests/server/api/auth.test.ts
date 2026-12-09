import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { requireAuth } from '../../../server/src/auth/middleware.ts';
import { errorHandler } from '../../../server/src/http/middleware/error-handler.ts';
import { env } from '../../../server/src/config/env.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const emails = {
  agent: `auth-agent-${run}@example.com`,
  signup: `auth-signup-${run}@example.com`,
};
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { email: { in: Object.values(emails) } },
  });
  await prisma.$disconnect();
});

const signIn = (email: string, pw = password) =>
  request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', env.BETTER_AUTH_URL)
    .send({ email, password: pw });

const getSession = (cookie: string[]) =>
  request(app).get('/api/auth/get-session').set('Cookie', cookie);

function protectedApp() {
  const testApp = express();
  testApp.get('/protected', requireAuth, (req, res) => {
    res.json({ userId: req.user?.id });
  });
  testApp.use(errorHandler);
  return testApp;
}

describe('email/password auth with database sessions', () => {
  it('rejects public sign-up', async () => {
    const response = await request(app)
      .post('/api/auth/sign-up/email')
      .set('Origin', env.BETTER_AUTH_URL)
      .send({ email: emails.signup, password, name: 'Walk-in' });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.findUnique({ where: { email: emails.signup } })).toBeNull();
  });

  it('rejects a wrong password without creating a session', async () => {
    const { user } = await auth.api.createUser({
      body: { email: emails.agent, password, name: 'Agent', role: 'agent' },
    });

    const response = await signIn(emails.agent, 'wrong-password-456');

    expect(response.status).toBe(401);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it('stores the session in the database, then deletes it on sign-out', async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: emails.agent },
    });

    const login = await signIn(emails.agent);
    expect(login.status).toBe(200);
    const cookie = login.get('Set-Cookie') ?? [];
    expect(cookie.join(';')).toMatch(/session_token=/);

    const sessions = await prisma.session.findMany({
      where: { userId: user.id },
    });
    expect(sessions).toHaveLength(1);
    const ttl = sessions[0]!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(SEVEN_DAYS_MS - 60_000);
    expect(ttl).toBeLessThanOrEqual(SEVEN_DAYS_MS + 60_000);

    const current = await getSession(cookie);
    expect(current.status).toBe(200);
    expect(current.body?.user?.email).toBe(emails.agent);

    const signOut = await request(app)
      .post('/api/auth/sign-out')
      .set('Origin', env.BETTER_AUTH_URL)
      .set('Cookie', cookie);
    expect(signOut.status).toBe(200);

    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect((await getSession(cookie)).body).toBeNull();
  });

  it('refuses a session once its database row is revoked', async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: emails.agent },
    });
    const login = await signIn(emails.agent);
    const cookie = login.get('Set-Cookie') ?? [];

    const before = await request(protectedApp()).get('/protected').set('Cookie', cookie);
    expect(before.status).toBe(200);
    expect(before.body.userId).toBe(user.id);

    await prisma.session.deleteMany({ where: { userId: user.id } });

    const after = await request(protectedApp()).get('/protected').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });
});
