import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgBoss } from 'pg-boss';
import { prisma } from '../../src/db/prisma.ts';
import { createBoss, PGBOSS_SCHEMA } from '../../src/jobs/boss.ts';
import { registerSendEmailWorker, type SendEmailSender } from '../../src/jobs/send-email.ts';
import { JOB_QUEUES } from '../../src/jobs/boss.ts';

const run = Date.now();
const queueName = `send-email-test-${run}`;
const ticketIds: string[] = [];

let boss: PgBoss;
let senderCalls: Array<{ to: string; subject: string; textBody: string }> = [];

async function waitFor(
  predicate: () => Promise<boolean>,
  timeoutMs = 15_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('timed out waiting for the expected state');
}

async function createOutboundMessage(ticketId: string, body: string) {
  const ticket = await prisma.ticket.create({
    data: {
      subject: `Worker ticket ${run} ${Math.random().toString(36).slice(2)}`,
      studentEmail: `worker-${run}-${Math.random().toString(36).slice(2)}@example.com`,
      status: 'Open',
      assignedToId: null,
      messages: {
        create: { direction: 'outbound', body, author: 'worker@example.com' },
      },
    },
    include: { messages: true },
  });

  ticketIds.push(ticket.id);
  return ticket.messages[0]!;
}

beforeAll(async () => {
  boss = createBoss();
  await boss.start();
  await boss.createQueue(queueName);
});

afterAll(async () => {
  await boss.deleteQueue(queueName).catch(() => undefined);
  await boss.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined);
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.$disconnect();
});

describe('send email worker', () => {
  it('sends the email and records the provider message id', async () => {
    senderCalls = [];
    const send: SendEmailSender = async (email) => {
      senderCalls.push(email);
      return { ok: true, messageId: 'postmark-message-123' };
    };

    registerSendEmailWorker(boss, send, queueName);

    const message = await createOutboundMessage('worker', 'Hello from the worker.');

    await boss.send(queueName, {
      ticketId: message.ticketId,
      messageId: message.id,
      to: 'student@example.com',
      subject: 'Re: Worker ticket',
      body: 'Hello from the worker.',
    });

    await waitFor(async () => {
      const stored = await prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      return stored.postmarkMessageId === 'postmark-message-123';
    });

    expect(senderCalls).toHaveLength(1);
    expect(senderCalls[0]!.to).toBe('student@example.com');
    expect(senderCalls[0]!.subject).toBe('Re: Worker ticket');
    expect(senderCalls[0]!.textBody).toBe('Hello from the worker.');

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: message.ticketId },
      include: { events: true },
    });

    const sent = ticket.events.find((event) => event.type === 'reply.sent');
    expect(sent).toBeDefined();
  });

  it('leaves the message without a provider id when the send fails', async () => {
    senderCalls = [];
    const send: SendEmailSender = async () => {
      senderCalls.push({ to: 'x', subject: 'x', textBody: 'x' });
      return { ok: false, error: 'the provider rejected the message' };
    };

    registerSendEmailWorker(boss, send, queueName);

    const message = await createOutboundMessage('worker', 'This one fails.');

    await boss.send(queueName, {
      ticketId: message.ticketId,
      messageId: message.id,
      to: 'student@example.com',
      subject: 'Re: Worker ticket',
      body: 'This one fails.',
    });

    await waitFor(async () => senderCalls.length > 0);

    await new Promise((resolve) => setTimeout(resolve, 500));

    const stored = await prisma.message.findUniqueOrThrow({ where: { id: message.id } });
    expect(stored.postmarkMessageId).toBeNull();

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: message.ticketId },
      include: { events: true },
    });

    expect(ticket.events.some((event) => event.type === 'reply.sent')).toBe(false);
  });

  it('retries a failed send instead of dropping it', async () => {
    let attempts = 0;
    const send: SendEmailSender = async () => {
      attempts += 1;
      if (attempts < 3) return { ok: false, error: 'temporary provider outage' };
      return { ok: true, messageId: 'postmark-after-retry' };
    };

    registerSendEmailWorker(boss, send, queueName);

    const message = await createOutboundMessage('worker', 'Retried message.');

    await boss.send(
      queueName,
      {
        ticketId: message.ticketId,
        messageId: message.id,
        to: 'student@example.com',
        subject: 'Re: Worker ticket',
        body: 'Retried message.',
      },
      { retryLimit: 5, retryDelay: 1, retryBackoff: false },
    );

    await waitFor(async () => {
      const stored = await prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      return stored.postmarkMessageId === 'postmark-after-retry';
    });

    expect(attempts).toBeGreaterThanOrEqual(3);
  });
});
