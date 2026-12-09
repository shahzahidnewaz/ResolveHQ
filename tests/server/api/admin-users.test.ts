import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const emails = {
  admin: `admin-users-admin-${run}@example.com`,
  agent: `admin-users-agent-${run}@example.com`,
  created: `admin-users-created-${run}@example.com`,
};

beforeAll(async () => {
  await auth.api.createUser({
    body: { email: emails.admin, password, name: 'Admin', role: 'admin' },
  });
  await auth.api.createUser({
    body: { email: emails.agent, password, name: 'Agent', role: 'agent' },
  });
});

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { email: { startsWith: `admin-users-` } },
  });
  await prisma.$disconnect();
});

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

const adminCookie = () => signIn(emails.admin);
const agentCookie = () => signIn(emails.agent);

describe('admin user management API', () => {
  it('lists users for an admin', async () => {
    const response = await request(app)
      .get('/api/admin/users')
      .set('Cookie', await adminCookie());

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.users)).toBe(true);
    expect(response.body.users.length).toBeGreaterThan(0);
    expect(response.body.total).toBeGreaterThan(0);
    expect(response.body.limit).toBe(50);
    expect(response.body.offset).toBe(0);

    const listed = response.body.users as Array<{
      email: string;
      role: string | null;
    }>;
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.length).toBeLessThanOrEqual(50);
  });

  it('searches users by email', async () => {
    const response = await request(app)
      .get('/api/admin/users')
      .query({ search: emails.agent })
      .set('Cookie', await adminCookie());

    expect(response.status).toBe(200);
    const users = response.body.users as Array<{
      email: string;
      role: string | null;
    }>;
    expect(users.length).toBeGreaterThan(0);
    expect(users.every((user) => user.email.includes(emails.agent))).toBe(true);
    expect(users.find((user) => user.email === emails.agent)?.role).toBe('agent');
  });

  it('orders the listed users by creation date, newest first', async () => {
    const response = await request(app)
      .get('/api/admin/users')
      .set('Cookie', await adminCookie());

    expect(response.status).toBe(200);

    const users = response.body.users as Array<{
      email: string;
      createdAt: string;
    }>;
    const timestamps = users.map((user) => new Date(user.createdAt).getTime());

    expect(timestamps.length).toBeGreaterThan(1);
    expect(timestamps).toEqual(timestamps.toSorted((left, right) => right - left));
  });

  it('creates a user with the requested role', async () => {
    const response = await request(app)
      .post('/api/admin/users')
      .set('Cookie', await adminCookie())
      .send({
        name: 'Created Agent',
        email: emails.created,
        password,
        role: 'agent',
      });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(emails.created);
    expect(response.body.user.role).toBe('agent');

    const stored = await prisma.user.findUnique({
      where: { email: emails.created },
    });
    expect(stored?.name).toBe('Created Agent');
  });

  it('creates a user with the default role when none is given', async () => {
    const email = `admin-users-default-${run}@example.com`;

    const response = await request(app)
      .post('/api/admin/users')
      .set('Cookie', await adminCookie())
      .send({ name: 'Default Role', email, password });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('agent');
  });

  it('rejects a create request with an invalid payload', async () => {
    const response = await request(app)
      .post('/api/admin/users')
      .set('Cookie', await adminCookie())
      .send({ name: '', email: 'not-an-email', password: 'short' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects a create request for a role the app does not recognise', async () => {
    const response = await request(app)
      .post('/api/admin/users')
      .set('Cookie', await adminCookie())
      .send({
        name: 'Bad Role',
        email: `admin-users-badrole-${run}@example.com`,
        password,
        role: 'superuser',
      });

    expect(response.status).toBe(400);
  });

  it('updates the name of a user', async () => {
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });

    const response = await request(app)
      .patch(`/api/admin/users/${target.id}`)
      .set('Cookie', await adminCookie())
      .send({ name: 'Renamed Agent' });

    expect(response.status).toBe(200);
    expect(response.body.user.name).toBe('Renamed Agent');

    const stored = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });
    expect(stored.name).toBe('Renamed Agent');
  });

  it('keeps the role in the response when only the name changes', async () => {
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });

    const response = await request(app)
      .patch(`/api/admin/users/${target.id}`)
      .set('Cookie', await adminCookie())
      .send({ name: 'Renamed Again' });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('agent');
  });

  it('keeps the role in the response when only the role changes', async () => {
    const email = `admin-users-roleresponse-${run}@example.com`;
    await auth.api.createUser({
      body: { email, password, name: 'Role Response', role: 'agent' },
    });
    const target = await prisma.user.findUniqueOrThrow({ where: { email } });

    const response = await request(app)
      .patch(`/api/admin/users/${target.id}`)
      .set('Cookie', await adminCookie())
      .send({ role: 'admin' });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('admin');
    expect(response.body.user.name).toBe('Role Response');
  });

  it('changes the role of a user', async () => {
    const email = `admin-users-rolechange-${run}@example.com`;
    await auth.api.createUser({
      body: { email, password, name: 'Role Change', role: 'agent' },
    });
    const target = await prisma.user.findUniqueOrThrow({ where: { email } });

    const response = await request(app)
      .patch(`/api/admin/users/${target.id}`)
      .set('Cookie', await adminCookie())
      .send({ role: 'admin' });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('admin');

    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(stored.role).toBe('admin');
  });

  it('deactivates and reactivates a user', async () => {
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });

    const deactivated = await request(app)
      .post(`/api/admin/users/${target.id}/deactivate`)
      .set('Cookie', await adminCookie())
      .send({ banReason: 'Left the team' });

    expect(deactivated.status).toBe(200);
    expect(deactivated.body.deactivated).toBe(true);

    const banned = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });
    expect(banned.banned).toBe(true);
    expect(banned.banReason).toBe('Left the team');

    const reactivated = await request(app)
      .post(`/api/admin/users/${target.id}/reactivate`)
      .set('Cookie', await adminCookie())
      .send();

    expect(reactivated.status).toBe(200);
    expect(reactivated.body.deactivated).toBe(false);

    const restored = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });
    expect(restored.banned).toBe(false);
  });

  it('stops an admin from removing their own admin role', async () => {
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: emails.admin },
    });

    const response = await request(app)
      .patch(`/api/admin/users/${admin.id}`)
      .set('Cookie', await adminCookie())
      .send({ role: 'agent' });

    expect(response.status).toBe(400);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { email: emails.admin },
    });
    expect(stored.role).toBe('admin');
  });

  it('stops an admin from deactivating their own account', async () => {
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: emails.admin },
    });

    const response = await request(app)
      .post(`/api/admin/users/${admin.id}/deactivate`)
      .set('Cookie', await adminCookie())
      .send({});

    expect(response.status).toBe(400);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { email: emails.admin },
    });
    expect(stored.banned).toBe(false);
  });

  it('requires a session', async () => {
    const response = await request(app).get('/api/admin/users');

    expect(response.status).toBe(401);
  });

  it('reports a duplicate email as a client error, not a server error', async () => {
    const response = await request(app)
      .post('/api/admin/users')
      .set('Cookie', await adminCookie())
      .send({ name: 'Duplicate', email: emails.agent, password });

    expect(response.status).toBe(400);
    expect(response.body.error.code).not.toBe('internal_error');
    expect(response.body.error.message).toMatch(/already exists/i);
  });

  it('reports a missing user as not found', async () => {
    const response = await request(app)
      .patch('/api/admin/users/does-not-exist')
      .set('Cookie', await adminCookie())
      .send({ name: 'Ghost' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).not.toBe('internal_error');
  });

  it('reports deactivating a missing user as not found', async () => {
    const response = await request(app)
      .post('/api/admin/users/does-not-exist/deactivate')
      .set('Cookie', await adminCookie())
      .send({});

    expect(response.status).toBe(404);
    expect(response.body.error.code).not.toBe('internal_error');
  });

  it('reports reactivating a missing user as not found', async () => {
    const response = await request(app)
      .post('/api/admin/users/does-not-exist/reactivate')
      .set('Cookie', await adminCookie())
      .send();

    expect(response.status).toBe(404);
    expect(response.body.error.code).not.toBe('internal_error');
  });

  it('refuses every admin route to an agent', async () => {
    const cookie = await agentCookie();
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: emails.created },
    });

    const responses = await Promise.all([
      request(app).get('/api/admin/users').set('Cookie', cookie),
      request(app).post('/api/admin/users').set('Cookie', cookie).send({}),
      request(app)
        .patch(`/api/admin/users/${target.id}`)
        .set('Cookie', cookie)
        .send({ name: 'Nope' }),
      request(app).post(`/api/admin/users/${target.id}/deactivate`).set('Cookie', cookie).send({}),
      request(app).post(`/api/admin/users/${target.id}/reactivate`).set('Cookie', cookie).send(),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    }
  });
});
