import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PgBoss } from 'pg-boss';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { getBoss, JOB_QUEUES, startBoss, stopBoss } from '../../../server/src/jobs/boss.ts';

const app = createApp();

const username = 'inbound-user';
const password = 'inbound-password';
const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

const SAMPLE_DIR = fileURLToPath(new URL('../fixtures/samples/', import.meta.url));

function loadSample(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(`${SAMPLE_DIR}${name}`, 'utf8')) as Record<string, unknown>;
}

const newEmailSample = loadSample('new-email.json');
const replySample = loadSample('reply-with-in-reply-to.json');
const autoReplySample = loadSample('auto-reply.json');

const run = Date.now();
const studentEmail = `priya.raman-${run}@example.edu`;

function withSender(payload: Record<string, unknown>, email: string): Record<string, unknown> {
  const headers = (payload.Headers as Array<{ Name: string; Value: string }>).map((header) => ({
    Name: header.Name,
    Value: header.Name.toLowerCase() === 'from' ? `Priya Raman <${email}>` : header.Value,
  }));

  return {
    ...payload,
    From: `Priya Raman <${email}>`,
    FromFull: { ...(payload.FromFull as object), Email: email },
    Headers: headers,
  };
}

const post = (payload: unknown, headers: Record<string, string> = {}) =>
  request(app)
    .post('/api/webhooks/inbound')
    .set(headers)
    .send(payload as object);

const postAuthenticated = (payload: unknown) => post(payload, { Authorization: authHeader });

const createdTicketIds: string[] = [];

const queuedClassifications: Array<{ ticketId: string }> = [];
let originalSend: PgBoss['send'] | null = null;

beforeEach(async () => {
  await cleanUp();
  createdTicketIds.length = 0;
  queuedClassifications.length = 0;

  await startBoss();

  const boss = getBoss();
  originalSend = boss.send.bind(boss);

  boss.send = (async (name: string, data: unknown, options?: unknown) => {
    if (name === JOB_QUEUES.classifyTicket) {
      queuedClassifications.push(data as { ticketId: string });
    }
    return originalSend!(name as never, data as never, options as never);
  }) as PgBoss['send'];
});

afterEach(async () => {
  if (originalSend) {
    getBoss().send = originalSend;
    originalSend = null;
  }

  await stopBoss();
});

async function cleanUp() {
  await prisma.inboundEmail.deleteMany({
    where: {
      postmarkMessageId: {
        in: [
          String(newEmailSample.MessageID),
          String(replySample.MessageID),
          String(autoReplySample.MessageID),
        ],
      },
    },
  });
  await prisma.ticket.deleteMany({
    where: {
      studentEmail: {
        in: [studentEmail, 'no-reply@support.example.edu'],
      },
    },
  });
}

afterAll(async () => {
  await cleanUp();
  await prisma.$disconnect();
});

describe('saved sample payloads', () => {
  it('turns the saved new email sample into a ticket', async () => {
    const response = await postAuthenticated(withSender(newEmailSample, studentEmail));

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('created');
    expect(typeof response.body.ticketId).toBe('string');

    createdTicketIds.push(response.body.ticketId);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: response.body.ticketId },
      include: { messages: true },
    });

    expect(ticket.subject).toBe('Cannot log in to my course');
    expect(ticket.studentEmail).toBe(studentEmail);
    expect(ticket.studentName).toBe('Priya Raman');
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0]!.direction).toBe('inbound');
    expect(ticket.messages[0]!.body).toContain('reset my password twice');
    expect(ticket.rfcMessageId).toBe('20261208120000.abc123@example.edu');
  });

  it('queues the new ticket for classification', async () => {
    const response = await postAuthenticated(withSender(newEmailSample, studentEmail));

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('created');

    createdTicketIds.push(response.body.ticketId);

    expect(queuedClassifications).toHaveLength(1);
    expect(queuedClassifications[0]!.ticketId).toBe(response.body.ticketId);
  });

  it('threads the saved reply sample into the ticket from the new email sample', async () => {
    const first = await postAuthenticated(withSender(newEmailSample, studentEmail));
    expect(first.status).toBe(200);
    createdTicketIds.push(first.body.ticketId);

    const second = await postAuthenticated(withSender(replySample, studentEmail));

    expect(second.status).toBe(200);
    expect(second.body.status).toBe('threaded');
    expect(second.body.ticketId).toBe(first.body.ticketId);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: first.body.ticketId },
      include: { messages: true },
    });

    expect(ticket.messages).toHaveLength(2);
    expect(ticket.messages[1]!.body).toContain('different browser');

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: ticket.id },
    });
    expect(events.some((event) => event.type === 'ticket.reopened')).toBe(true);
  });

  it('does not create a ticket from the saved auto reply sample', async () => {
    const response = await postAuthenticated(autoReplySample);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('auto_reply');
    expect(response.body.ticketId).toBeNull();

    const tickets = await prisma.ticket.count({
      where: { studentEmail: 'no-reply@support.example.edu' },
    });

    expect(tickets).toBe(0);
  });

  it('treats a replay of the saved new email sample as a duplicate', async () => {
    const first = await postAuthenticated(withSender(newEmailSample, studentEmail));
    expect(first.status).toBe(200);
    createdTicketIds.push(first.body.ticketId);

    const second = await postAuthenticated(withSender(newEmailSample, studentEmail));

    expect(second.status).toBe(200);
    expect(second.body.status).toBe('duplicate');
    expect(second.body.ticketId).toBe(first.body.ticketId);

    const tickets = await prisma.ticket.count({
      where: { studentEmail },
    });

    expect(tickets).toBe(1);
  });

  it('rejects the saved new email sample without credentials', async () => {
    const response = await post(withSender(newEmailSample, studentEmail));

    expect(response.status).toBe(401);

    const tickets = await prisma.ticket.count({
      where: { studentEmail },
    });

    expect(tickets).toBe(0);
  });
});
