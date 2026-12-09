import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { getBoss, JOB_QUEUES, startBoss, stopBoss } from '../../../server/src/jobs/boss.ts';
import { TicketCategory, TicketStatus } from '../../../server/src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `reply-admin-${run}@example.com`;
const studentEmail = `reply-student-${run}@example.com`;

let adminCookie: string[] = [];
const ticketIds: string[] = [];

type SentJob = {
  ticketId: string;
  messageId: string;
  to: string;
  subject: string;
  body: string;
};

const sentJobs: SentJob[] = [];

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
  return sentJobs.find((job) => job.messageId === messageId);
}

beforeAll(async () => {
  await startBoss();

  const boss = getBoss();
  const originalSend = boss.send.bind(boss);
  boss.send = (async (name: string, data: unknown, options?: unknown) => {
    if (name === JOB_QUEUES.sendEmail) {
      sentJobs.push(data as SentJob);
    }
    return originalSend(name as never, data as never, options as never);
  }) as typeof boss.send;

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

    const response = await replyTo(ticket.id, {
      body: 'Your refund is on the way.',
    });
    expect(response.status).toBe(202);

    const detail = await request(app).get(`/api/tickets/${ticket.id}`).set('Cookie', adminCookie);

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

    const detail = await request(app).get(`/api/tickets/${ticket.id}`).set('Cookie', adminCookie);

    const events = detail.body.ticket.events as Array<{ type: string }>;
    expect(events.some((event) => event.type === 'reply.queued')).toBe(true);
  });

  it('queues a job addressed to the student with a Re subject', async () => {
    const ticket = await createTicket(`Reply queued job ${run}`);

    const response = await replyTo(ticket.id, { body: 'Job payload check.' });
    expect(response.status).toBe(202);

    const job = await findQueuedJob(response.body.messageId);

    expect(job).toBeDefined();
    expect(job!.to).toBe(studentEmail);
    expect(job!.subject).toBe(`Re: Reply queued job ${run}`);
    expect(job!.body).toBe('Job payload check.');
    expect(job!.ticketId).toBe(ticket.id);
  });

  it('does not double the Re prefix on an already prefixed subject', async () => {
    const ticket = await createTicket(`Re: Already prefixed ${run}`);

    const response = await replyTo(ticket.id, { body: 'Second message.' });
    expect(response.status).toBe(202);

    const job = await findQueuedJob(response.body.messageId);

    expect(job).toBeDefined();
    expect(job!.subject).toBe(`Re: Already prefixed ${run}`);
  });

  it('changes the ticket status when a status is supplied', async () => {
    const ticket = await createTicket(`Reply status ${run}`, TicketStatus.Open);

    const response = await replyTo(ticket.id, {
      body: 'Resolved here.',
      status: 'Resolved',
    });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.status).toBe('Resolved');
  });

  it('leaves the ticket status alone when no status is supplied', async () => {
    const ticket = await createTicket(`Reply keeps status ${run}`, TicketStatus.Resolved);

    const response = await replyTo(ticket.id, { body: 'One more thing.' });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.status).toBe('Resolved');
  });

  it('reopens a resolved ticket when the reply asks for it', async () => {
    const ticket = await createTicket(`Reply reopens ${run}`, TicketStatus.Resolved);

    const response = await replyTo(ticket.id, {
      body: 'It is not fixed.',
      status: 'Open',
    });
    expect(response.status).toBe(202);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.status).toBe('Open');
  });

  it('returns not found when replying to a missing ticket', async () => {
    const response = await replyTo('does-not-exist', { body: 'Hello?' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('leaves no message behind when the queue insert fails', async () => {
    const ticket = await createTicket(`Reply queue failure ${run}`);

    const boss = getBoss();
    const originalSend = boss.send.bind(boss);
    boss.send = (async () => {
      throw new Error('the queue is unavailable');
    }) as typeof boss.send;

    try {
      const response = await replyTo(ticket.id, {
        body: 'This never gets queued.',
      });

      expect(response.status).toBe(500);
    } finally {
      boss.send = originalSend;
    }

    const messages = await prisma.message.findMany({
      where: { ticketId: ticket.id },
    });
    expect(messages).toEqual([]);

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: ticket.id },
    });
    expect(events).toEqual([]);
  });

  it('leaves the ticket status unchanged when the queue insert fails', async () => {
    const ticket = await createTicket(`Reply queue failure status ${run}`, TicketStatus.Resolved);

    const boss = getBoss();
    const originalSend = boss.send.bind(boss);
    boss.send = (async () => {
      throw new Error('the queue is unavailable');
    }) as typeof boss.send;

    try {
      const response = await replyTo(ticket.id, {
        body: 'Never queued.',
        status: 'Open',
      });

      expect(response.status).toBe(500);
    } finally {
      boss.send = originalSend;
    }

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.status).toBe('Resolved');
  });

  it('rolls back the queued job when the reply cannot be recorded', async () => {
    const ticket = await createTicket(`Reply event failure ${run}`);

    const boss = getBoss();
    const originalSend = boss.send.bind(boss);
    let jobId: string | null = null;

    boss.send = (async (name: string, data: unknown, options?: unknown) => {
      const result = await originalSend(name as never, data as never, options as never);
      jobId = result as string;
      return result;
    }) as typeof boss.send;

    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_fail_reply_event() RETURNS trigger AS $$
      BEGIN
        IF NEW."ticketId" = '${ticket.id}' THEN
          RAISE EXCEPTION 'the event store is unavailable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await prisma.$executeRawUnsafe(
      'DROP TRIGGER IF EXISTS test_fail_reply_event_trigger ON ticket_events',
    );

    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER test_fail_reply_event_trigger
      BEFORE INSERT ON ticket_events
      FOR EACH ROW EXECUTE FUNCTION test_fail_reply_event();
    `);

    try {
      const response = await replyTo(ticket.id, {
        body: 'Recorded.',
        status: 'Open',
      });

      expect(response.status).toBe(500);
    } finally {
      boss.send = originalSend;
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS test_fail_reply_event_trigger ON ticket_events',
      );
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_fail_reply_event()');
    }

    expect(jobId).toBeTruthy();

    const messages = await prisma.message.findMany({
      where: { ticketId: ticket.id },
    });
    expect(messages).toEqual([]);

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: ticket.id },
    });
    expect(events).toEqual([]);

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(stored.status).toBe('Open');

    const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      'SELECT id FROM pgboss.job WHERE id = $1',
      jobId,
    );
    expect(rows).toEqual([]);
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

    const response = await replyTo(ticket.id, {
      body: 'Hello',
      status: 'Nonsense',
    });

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
