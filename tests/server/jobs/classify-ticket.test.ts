import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgBoss } from 'pg-boss';
import { prisma } from '../../../server/src/db/prisma.ts';
import { createBoss } from '../../../server/src/jobs/boss.ts';
import {
  classifyTicket,
  queueClassifyTicket,
  registerClassifyWorker,
} from '../../../server/src/jobs/classify-ticket.ts';
import type {
  ClaudeFailureKind,
  ClaudeResult,
  ClassificationRunner,
} from '../../../server/src/ai/claude.ts';

const run = Date.now();
const ticketIds: string[] = [];
const queueNames: string[] = [];

let boss: PgBoss;
let queueCounter = 0;

type Classification = {
  category: string;
  confidence: number;
  summary: string;
};

function success(data: Partial<Classification> = {}): ClaudeResult<unknown> {
  return {
    ok: true,
    data: {
      category: 'TechnicalQuestion',
      confidence: 0.9,
      summary: 'The student cannot download the week three lecture slides.',
      ...data,
    },
    usage: {
      inputTokens: 100,
      outputTokens: 30,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    },
    model: 'claude-opus-5-5',
    stopReason: 'end_turn',
  };
}

function failure(kind: ClaudeFailureKind, retryable = false): ClaudeResult<unknown> {
  return {
    ok: false,
    kind,
    message: `the ${kind} failure`,
    retryable,
  };
}

const runner: ClassificationRunner = async () => success();

async function createTicket(
  options: {
    subject?: string;
    body?: string;
    studentName?: string | null;
    studentEmail?: string;
    assignedCategory?: 'GeneralQuestion' | 'TechnicalQuestion' | 'RefundRequest' | null;
  } = {},
) {
  const subject = options.subject ?? `Classify me ${run}`;

  const ticket = await prisma.ticket.create({
    data: {
      subject,
      studentEmail:
        options.studentEmail ??
        `classify-${run}-${Math.random().toString(36).slice(2)}@example.com`,
      studentName: options.studentName ?? null,
      status: 'Open',
      assignedCategory: options.assignedCategory ?? null,
      assignedToId: null,
      messages: {
        create: {
          direction: 'inbound',
          body: options.body ?? 'The week three lecture slides will not download.',
          author: options.studentEmail ?? 'student@example.com',
        },
      },
    },
  });

  ticketIds.push(ticket.id);
  return ticket;
}

async function makeQueue(): Promise<string> {
  const name = `classify-test-${run}-${queueCounter++}`;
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

describe('classifyTicket', () => {
  it('stores the suggested category and the summary', async () => {
    const ticket = await createTicket();

    await classifyTicket(ticket.id, async () =>
      success({
        category: 'RefundRequest',
        summary: 'The student wants a refund.',
      }),
    );

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.aiCategory).toBe('RefundRequest');
    expect(stored.aiSummary).toBe('The student wants a refund.');
    expect(stored.categoryStatus).toBe('complete');
    expect(stored.summaryStatus).toBe('complete');
  });

  it('records a classification event with the model and token counts', async () => {
    const ticket = await createTicket();

    await classifyTicket(ticket.id, async () => success());

    const ticketWithEvents = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { events: true },
    });

    const event = ticketWithEvents.events.find(
      (candidate) => candidate.type === 'classification.completed',
    );

    expect(event).toBeDefined();
    expect(event!.metadata).toMatchObject({
      category: 'TechnicalQuestion',
      confidence: 0.9,
      model: 'claude-opus-5-5',
      inputTokens: 100,
      outputTokens: 30,
    });
  });

  it('never overwrites the category the agent chose', async () => {
    const ticket = await createTicket({ assignedCategory: 'GeneralQuestion' });

    await classifyTicket(ticket.id, async () => success({ category: 'TechnicalQuestion' }));

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.assignedCategory).toBe('GeneralQuestion');
    expect(stored.aiCategory).toBe('TechnicalQuestion');
  });

  it('redacts the identifiers the model put in the summary', async () => {
    const ticket = await createTicket({
      studentName: 'Sarah Whitfield',
      studentEmail: 'sarah@example.com',
    });

    await classifyTicket(ticket.id, async () =>
      success({
        summary: 'Sarah Whitfield wants a refund for order ORD-993817.',
      }),
    );

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.aiSummary).not.toContain('Sarah Whitfield');
    expect(stored.aiSummary).not.toContain('ORD-993817');
    expect(stored.aiSummary).toContain('[redacted]');
  });

  it('redacts the student details before they reach the prompt', async () => {
    const ticket = await createTicket({
      subject: 'Refund for order ORD-993817',
      body: 'My name is Sarah Whitfield and my email is sarah@example.com. Please refund order ORD-993817.',
      studentName: 'Sarah Whitfield',
      studentEmail: 'sarah@example.com',
    });

    let prompt = '';

    await classifyTicket(ticket.id, async (received) => {
      prompt = received;
      return success();
    });

    expect(prompt).not.toContain('sarah@example.com');
    expect(prompt).not.toContain('Sarah Whitfield');
    expect(prompt).not.toContain('ORD-993817');
    expect(prompt).toContain('ORD-993817'.replace('ORD-993817', '[redacted]'));
  });

  it('marks the ticket failed when the model refuses', async () => {
    const ticket = await createTicket();

    await classifyTicket(ticket.id, async () => failure('refusal'));

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.categoryStatus).toBe('failed');
    expect(stored.aiCategory).toBeNull();
    expect(stored.aiSummary).toBeNull();
  });

  it('records a failure event when the model refuses', async () => {
    const ticket = await createTicket();

    await classifyTicket(ticket.id, async () => failure('refusal'));

    const ticketWithEvents = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { events: true },
    });

    const event = ticketWithEvents.events.find(
      (candidate) => candidate.type === 'classification.failed',
    );

    expect(event).toBeDefined();
    expect(event!.metadata).toMatchObject({ kind: 'refusal' });
  });

  it('does not retry a refusal', async () => {
    const ticket = await createTicket();

    await expect(
      classifyTicket(ticket.id, async () => failure('refusal')),
    ).resolves.toBeUndefined();
  });

  it('throws so the queue retries a rate limit', async () => {
    const ticket = await createTicket();

    await expect(
      classifyTicket(ticket.id, async () => failure('rate_limited', true)),
    ).rejects.toThrow('the rate_limited failure');
  });

  it('leaves the ticket pending while a retryable failure is pending a retry', async () => {
    const ticket = await createTicket();

    await expect(
      classifyTicket(ticket.id, async () => failure('rate_limited', true)),
    ).rejects.toThrow('the rate_limited failure');

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.categoryStatus).toBe('pending');
    expect(stored.summaryStatus).toBe('pending');
  });

  it('records no failure event for a failure that will be retried', async () => {
    const ticket = await createTicket();

    await expect(
      classifyTicket(ticket.id, async () => failure('rate_limited', true)),
    ).rejects.toThrow('the rate_limited failure');

    const ticketWithEvents = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { events: true },
    });

    expect(ticketWithEvents.events.some((event) => event.type === 'classification.failed')).toBe(
      false,
    );
  });

  it('leaves no failure event behind when a retry succeeds', async () => {
    const ticket = await createTicket();

    await expect(
      classifyTicket(ticket.id, async () => failure('rate_limited', true)),
    ).rejects.toThrow('the rate_limited failure');

    await classifyTicket(ticket.id, async () => success());

    const ticketWithEvents = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { events: true },
    });

    const eventTypes = ticketWithEvents.events.map((event) => event.type);

    expect(ticketWithEvents.categoryStatus).toBe('complete');
    expect(eventTypes).toContain('classification.completed');
    expect(eventTypes.filter((type) => type === 'classification.failed')).toHaveLength(0);
  });

  it('does nothing when the ticket no longer exists', async () => {
    let called = false;

    await classifyTicket('does-not-exist', async () => {
      called = true;
      return success();
    });

    expect(called).toBe(false);
  });

  it('classifies a ticket with no inbound messages', async () => {
    const ticket = await prisma.ticket.create({
      data: {
        subject: `No messages ${run}`,
        studentEmail: `nomessages-${run}@example.com`,
        status: 'Open',
        assignedToId: null,
      },
    });

    ticketIds.push(ticket.id);

    await classifyTicket(ticket.id, async () => success());

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
    });

    expect(stored.aiCategory).toBe('TechnicalQuestion');
  });
});

describe('the classify worker', () => {
  it('marks the ticket failed once no retry is left', async () => {
    const queue = await makeQueue();

    registerClassifyWorker(boss, async () => failure('rate_limited', true), queue);

    const ticket = await createTicket();

    await boss.send(queue, { ticketId: ticket.id }, { retryLimit: 1, retryDelay: 1 });

    const deadline = Date.now() + 15_000;

    while (Date.now() < deadline) {
      const stored = await prisma.ticket.findUniqueOrThrow({
        where: { id: ticket.id },
        include: { events: true },
      });

      if (stored.categoryStatus === 'failed') {
        expect(stored.summaryStatus).toBe('failed');
        expect(stored.events.map((event) => event.type)).toContain('classification.failed');
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    throw new Error('timed out waiting for the ticket to be marked failed');
  });

  it('classifies a queued ticket', async () => {
    const queue = await makeQueue();

    registerClassifyWorker(boss, runner, queue);

    const ticket = await createTicket();

    await queueClassifyTicket(boss, ticket.id, queue);

    const deadline = Date.now() + 15_000;

    while (Date.now() < deadline) {
      const stored = await prisma.ticket.findUniqueOrThrow({
        where: { id: ticket.id },
      });

      if (stored.categoryStatus === 'complete') {
        expect(stored.aiCategory).toBe('TechnicalQuestion');
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    throw new Error('timed out waiting for the ticket to be classified');
  });
});
