import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgBoss } from 'pg-boss';
import { prisma } from '../../../server/src/db/prisma.ts';
import { createBoss } from '../../../server/src/jobs/boss.ts';
import {
  registerSendEmailWorker,
  type SendEmailSender,
} from '../../../server/src/jobs/send-email.ts';

const run = Date.now();
const ticketIds: string[] = [];
const queueNames: string[] = [];

let boss: PgBoss;
let queueCounter = 0;

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('timed out waiting for the expected state');
}

async function createOutboundMessage(body: string) {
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

async function makeQueue(): Promise<string> {
  const name = `send-email-test-${run}-${queueCounter++}`;
  await boss.createQueue(name);
  queueNames.push(name);
  return name;
}

beforeAll(async () => {
  boss = createBoss();
  await boss.start();
});

afterAll(async () => {
  for (const name of queueNames) {
    await boss.deleteQueue(name).catch(() => undefined);
  }
  await boss.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined);
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.$disconnect();
});

describe('send email worker', () => {
  it('sends the email and records the provider message id', async () => {
    const calls: Array<{ to: string; subject: string; textBody: string }> = [];
    const send: SendEmailSender = async (email) => {
      calls.push(email);
      return { ok: true, messageId: 'postmark-message-123' };
    };

    const queue = await makeQueue();
    registerSendEmailWorker(boss, send, queue);

    const message = await createOutboundMessage('Hello from the worker.');

    await boss.send(queue, {
      ticketId: message.ticketId,
      messageId: message.id,
      to: 'student@example.com',
      subject: 'Re: Worker ticket',
      body: 'Hello from the worker.',
    });

    await waitFor(async () => {
      const stored = await prisma.message.findUniqueOrThrow({
        where: { id: message.id },
      });
      return stored.postmarkMessageId === 'postmark-message-123';
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.to).toBe('student@example.com');
    expect(calls[0]!.subject).toBe('Re: Worker ticket');
    expect(calls[0]!.textBody).toBe('Hello from the worker.');

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: message.ticketId },
      include: { events: true },
    });

    expect(ticket.events.some((event) => event.type === 'reply.sent')).toBe(true);
  });

  it('leaves the message without a provider id when the send fails', async () => {
    const calls: Array<{ to: string; subject: string; textBody: string }> = [];
    const send: SendEmailSender = async (email) => {
      calls.push(email);
      return { ok: false, error: 'the provider rejected the message' };
    };

    const queue = await makeQueue();
    registerSendEmailWorker(boss, send, queue);

    const message = await createOutboundMessage('This one fails.');

    await boss.send(
      queue,
      {
        ticketId: message.ticketId,
        messageId: message.id,
        to: 'student@example.com',
        subject: 'Re: Worker ticket',
        body: 'This one fails.',
      },
      { retryLimit: 0 },
    );

    await waitFor(async () => calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 500));

    const stored = await prisma.message.findUniqueOrThrow({
      where: { id: message.id },
    });
    expect(stored.postmarkMessageId).toBeNull();

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: message.ticketId },
      include: { events: true },
    });

    expect(ticket.events.some((event) => event.type === 'reply.sent')).toBe(false);
  });

  it('does not resend the rest of a batch when one send throws', async () => {
    const sent: string[] = [];
    const send: SendEmailSender = async (email) => {
      if (email.textBody === 'This one throws.') throw new Error('unexpected');
      sent.push(email.textBody);
      return { ok: true, messageId: 'postmark-beside-a-throw' };
    };

    const queue = await makeQueue();
    const throwing = await createOutboundMessage('This one throws.');
    const healthy = await createOutboundMessage('This one is fine.');

    for (const [message, body] of [
      [throwing, 'This one throws.'],
      [healthy, 'This one is fine.'],
    ] as const) {
      await boss.send(
        queue,
        {
          ticketId: message.ticketId,
          messageId: message.id,
          to: 'student@example.com',
          subject: 'Re: Worker ticket',
          body,
        },
        { retryLimit: 2, retryDelay: 1, retryBackoff: false },
      );
    }

    registerSendEmailWorker(boss, send, queue);

    await waitFor(async () => {
      const stored = await prisma.message.findUniqueOrThrow({ where: { id: healthy.id } });
      return stored.postmarkMessageId === 'postmark-beside-a-throw';
    });
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    expect(sent).toEqual(['This one is fine.']);
  });

  it('retries a failed send instead of dropping it', async () => {
    let attempts = 0;
    const send: SendEmailSender = async () => {
      attempts += 1;
      if (attempts < 3) return { ok: false, error: 'temporary provider outage' };
      return { ok: true, messageId: 'postmark-after-retry' };
    };

    const queue = await makeQueue();
    registerSendEmailWorker(boss, send, queue);

    const message = await createOutboundMessage('Retried message.');

    await boss.send(
      queue,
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
      const stored = await prisma.message.findUniqueOrThrow({
        where: { id: message.id },
      });
      return stored.postmarkMessageId === 'postmark-after-retry';
    });

    expect(attempts).toBeGreaterThanOrEqual(3);
  });
});
