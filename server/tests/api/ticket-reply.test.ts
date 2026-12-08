import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.ts';
import { auth } from '../../src/auth/auth.ts';
import { prisma } from '../../src/db/prisma.ts';
import { getBoss, JOB_QUEUES, startBoss, stopBoss } from '../../src/jobs/boss.ts';
import { TicketCategory, TicketStatus } from '../../src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `reply-admin-${run}@example.com`;
const studentEmail = `reply-student-${run}@example.com`;

let adminCookie: string[] = [];
const ticketIds: string[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function createTicket(subject: string, status: TicketStatus = TicketStatus.Open) {
  const created = await prisma.ticket.create({
    data: {
      subject,
      studentEmail,
      status,
      assignedCategory: TicketCategory.GeneralQuestion,
      assignedToId: null,
    },
  });
  ticketIds.push(created.id);
  return created;
}

const replyTo = (ticketId: string, body: unknown, cookie: string[] = adminCookie) =>
  request(app)
    .post(`/api/tickets/${ticketId}/reply`)
    .set('Cookie', cookie)
    .send(body as object);

async function findQueuedJob(messageId: string) {
  const jobs = await getBoss().findJobs<{
    ticketId: string;
    messageId: string;
    to: string;
    subject: string;
    body: string;
  }>(JOB_QUEUES.sendEmail, { queued: true, limit: 100 });

  return jobs.find((job) => job.data.messageId === messageId);
}

beforeAll(async () => {
  await startBoss();

  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Reply Admin', role: 'admin' },
  });

  adminCookie = await signIn(adminEmail);
});

afterAll(async () => {
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await stopBoss();
  await prisma.$disconnect();
});

describe('ticket reply API', () => {
  it('queues a reply and returns an accepted status', async () => {
    const ticket = await createTicket(`Reply queued ${run}`);

    const response = await replyTo(ticket.id, { body: 'Here is the answer.' });

    expect(response.status).toBe(202);
    expect(response.body.status).toBe('queued');
    expect(typeof response.body.messageId).toBe('string');
  });

  it('stores the reply as an outbound message on the ticket', async () => {
    const ticket = await createTicket(`Reply stored ${run}`);

    const response = await replyTo(ticket.id, { body: 'Your refund is on the way.' });
    expect(response.status).toBe(202);

    const detail = await request(app)
      .get(`/api/tickets/${ticket.id}`)
      .set('Cookie', adminCookie);

    expect(detail.status).toBe(200);

    const messages = detail.body.ticket.messages as Array<{
      id: string;
      direction: string;
      body: string;
      author: string | null;
    }>;

    expect(messages).toHaveLength(1);
    expect(messages[0]!.id).toBe(response.body.messageId);
    expect(messages[0]!.direction).toBe('outbound');
    expect(messages[0]!.body).toBe('Your refund is on the way.');
    expect(messages[0]!.author).toBe(adminEmail);
  });

  it('records a reply event on the ticket', async () => {
    const ticket = await createTicket(`Reply event ${run}`);

    await replyTo(ticket.id, { body: 'Noted.' });

    const detail = await request(app)
      .get(`/api/tickets/${ticket.id}`)
      .set('Cookie', adminCookie);

    const events = detail.body.ticket.events as Array<{ type: string }>;
    expect(events.some((event) => event.type === 'reply.queued')).toBe(true);
  });

  it('queues a job addressed to the student with a Re subject', async () => {
    const ticket = await createTicket(`Reply queued job ${run}`);

    const response = await replyTo(ticket.id, { body: 'Job payload check.' });
    expect(response.status).toBe(202);

    const job = await findQueuedJob(response.body.messageId);

    expect(job).toBeDefined();
    expect(job!.data.to).toBe(studentEmail);
    expect(job!.data.subject).toBe(`Re: Reply queued job ${run}`);
    expect(job!.data.body).toBe('Job payload check.');
    expect(job!.data.ticketId).toBe(ticket.id);
  });

  it('does not double the Re prefix on an already prefixed subject', async () => {
    const ticket = await createTicket(`Re: Already prefixed ${run}`);

    const response = await replyTo(ticket.id, { body: 'Second message.' });
    expect(response.status).toBe(202);

    const job = await findQueuedJob(response.body.messageId);

    expect(job).toBeDefined();
    expect(job!.data.subject).toBe(`Re: Already prefixed ${run}`);
  });

  it('changes the ticket status when a status is supplied', async () => {
    const ticket = await createTicket(`Reply status ${run}`, TicketStatus.Open);

    const response = await replyTo(ticket.id, { body: 'Resolved here.', status: 'Resolved' });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(stored.status).toBe('Resolved');
  });

  it('leaves the ticket status alone when no status is supplied', async () => {
    const ticket = await createTicket(`Reply keeps status ${run}`, TicketStatus.Resolved);

    const response = await replyTo(ticket.id, { body: 'One more thing.' });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(stored.status).toBe('Resolved');
  });

  it('reopens a resolved ticket when the reply asks for it', async () => {
    const ticket = await createTicket(`Reply reopens ${run}`, TicketStatus.Resolved);

    const response = await replyTo(ticket.id, { body: 'It is not fixed.', status: 'Open' });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(stored.status).toBe('Open');
  });

  it('returns not found when replying to a missing ticket', async () => {
    const response = await replyTo('does-not-exist', { body: 'Hello?' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('rejects an empty reply body', async () => {
    const ticket = await createTicket(`Reply empty ${run}`);

    const response = await replyTo(ticket.id, { body: '   ' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects a reply without a body', async () => {
    const ticket = await createTicket(`Reply no body ${run}`);

    const response = await replyTo(ticket.id, {});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects an unknown status', async () => {
    const ticket = await createTicket(`Reply bad status ${run}`);

    const response = await replyTo(ticket.id, { body: 'Hello', status: 'Nonsense' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('requires a session', async () => {
    const ticket = await createTicket(`Reply anonymous ${run}`);

    const response = await request(app)
      .post(`/api/tickets/${ticket.id}/reply`)
      .send({ body: 'Anonymous reply' });

    expect(response.status).toBe(401);
  });
});

describe('ticket reply without a running queue', () => {
  it('returns service unavailable when the mail queue is down', async () => {
    const ticket = await createTicket(`Reply no queue ${run}`);

    await stopBoss();

    try {
      const response = await replyTo(ticket.id, { body: 'Anyone there?' });

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('service_unavailable');
    } finally {
      await startBoss();
    }
  });
});
