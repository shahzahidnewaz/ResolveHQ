import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { getBoss, JOB_QUEUES, startBoss, stopBoss } from '../../../server/src/jobs/boss.ts';
import {
  AiStatus,
  TicketCategory,
  TicketStatus,
} from '../../../server/src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `reclassify-admin-${run}@example.com`;

let adminCookie: string[] = [];
const ticketIds: string[] = [];

type ClassifyJob = {
  ticketId: string;
};

const sentJobs: ClassifyJob[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function createTicket(overrides: Record<string, unknown> = {}) {
  const created = await prisma.ticket.create({
    data: {
      subject: `Reclassify ${run}`,
      studentEmail: `reclassify-student-${run}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: null,
      assignedToId: null,
      ...overrides,
    },
  });
  ticketIds.push(created.id);
  return created;
}

const reclassify = (ticketId: string, cookie: string[] = adminCookie) =>
  request(app).post(`/api/tickets/${ticketId}/reclassify`).set('Cookie', cookie).send({});

beforeAll(async () => {
  await startBoss({ workers: false });

  const boss = getBoss();
  const originalSend = boss.send.bind(boss);
  boss.send = (async (name: string, data: unknown, options?: unknown) => {
    if (name === JOB_QUEUES.classifyTicket) {
      sentJobs.push(data as ClassifyJob);
    }
    return originalSend(name as never, data as never, options as never);
  }) as typeof boss.send;

  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Reclassify Admin', role: 'admin' },
  });

  adminCookie = await signIn(adminEmail);
});

afterAll(async () => {
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await stopBoss();
  await prisma.$disconnect();
});

describe('reclassify API', () => {
  it('queues a classification job and returns an accepted status', async () => {
    const ticket = await createTicket();

    const response = await reclassify(ticket.id);

    expect(response.status).toBe(202);
    expect(response.body.status).toBe('queued');
    expect(response.body.ticketId).toBe(ticket.id);
  });

  it('queues a job for the ticket that was asked for', async () => {
    const ticket = await createTicket();

    const response = await reclassify(ticket.id);
    expect(response.status).toBe(202);

    const job = sentJobs.find((entry) => entry.ticketId === ticket.id);
    expect(job).toBeDefined();
  });

  it('resets a failed classification back to pending', async () => {
    const ticket = await createTicket({
      categoryStatus: AiStatus.failed,
      summaryStatus: AiStatus.failed,
    });

    const response = await reclassify(ticket.id);
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.categoryStatus).toBe(AiStatus.pending);
    expect(stored.summaryStatus).toBe(AiStatus.pending);
  });

  it('leaves the agent chosen category alone', async () => {
    const ticket = await createTicket({
      assignedCategory: TicketCategory.RefundRequest,
      aiCategory: TicketCategory.TechnicalQuestion,
      categoryStatus: AiStatus.complete,
    });

    const response = await reclassify(ticket.id);
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.assignedCategory).toBe(TicketCategory.RefundRequest);
  });

  it('records a classification request event on the ticket', async () => {
    const ticket = await createTicket();

    await reclassify(ticket.id);

    const detail = await request(app).get(`/api/tickets/${ticket.id}`).set('Cookie', adminCookie);

    expect(detail.status).toBe(200);

    const events = detail.body.ticket.events as Array<{ type: string }>;
    expect(events.some((event) => event.type === 'classification.requested')).toBe(true);
  });

  it('reports the reset state through the ticket detail API', async () => {
    const ticket = await createTicket({
      categoryStatus: AiStatus.failed,
      summaryStatus: AiStatus.failed,
    });

    await reclassify(ticket.id);

    const detail = await request(app).get(`/api/tickets/${ticket.id}`).set('Cookie', adminCookie);

    expect(detail.status).toBe(200);
    expect(detail.body.ticket.categoryStatus).toBe('pending');
    expect(detail.body.ticket.summaryStatus).toBe('pending');
  });

  it('returns not found when reclassifying a missing ticket', async () => {
    const response = await reclassify('does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('requires a session', async () => {
    const ticket = await createTicket();

    const response = await request(app).post(`/api/tickets/${ticket.id}/reclassify`).send({});

    expect(response.status).toBe(401);
  });
});

describe('reclassify API without a running queue', () => {
  it('returns service unavailable when the classification queue is down', async () => {
    const ticket = await createTicket();

    await stopBoss();

    try {
      const response = await reclassify(ticket.id);

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('service_unavailable');
    } finally {
      await startBoss();
    }
  });
});
