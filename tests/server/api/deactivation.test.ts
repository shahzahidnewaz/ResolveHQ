import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { env } from '../../../server/src/config/env.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const emails = {
  admin: `admin-${run}@example.com`,
  agent: `agent-${run}@example.com`,
};

const signIn = (email: string) =>
  request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', env.BETTER_AUTH_URL)
    .send({ email, password });

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { email: { in: Object.values(emails) } },
  });
  await prisma.$disconnect();
});

describe('deactivating an agent', () => {
  it('ends existing sessions and blocks new sign-ins', async () => {
    await auth.api.createUser({
      body: { email: emails.admin, password, name: 'Admin', role: 'admin' },
    });
    const { user: agent } = await auth.api.createUser({
      body: { email: emails.agent, password, name: 'Agent' },
    });

    const adminLogin = await signIn(emails.admin);
    expect((await signIn(emails.agent)).status).toBe(200);
    expect(await prisma.session.count({ where: { userId: agent.id } })).toBe(1);

    const ban = await request(app)
      .post('/api/auth/admin/ban-user')
      .set('Origin', env.BETTER_AUTH_URL)
      .set('Cookie', adminLogin.get('Set-Cookie') ?? [])
      .send({ userId: agent.id });

    expect(ban.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: agent.id } })).toBe(0);
    expect((await signIn(emails.agent)).status).toBe(403);
  });
});
