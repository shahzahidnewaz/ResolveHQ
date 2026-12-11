import type { JobWithMetadata, PgBoss } from 'pg-boss';
import { prisma } from '../db/prisma.ts';
import { logger } from '../config/logger.ts';
import { AiStatus } from '../generated/prisma/enums.ts';
import { JOB_QUEUES } from './boss.ts';
import { redactPii } from '../ai/redact.ts';
import {
  buildClassificationPrompt,
  CLASSIFICATION_SYSTEM_PROMPT,
  ClassificationSchema,
} from '../ai/classify-prompt.ts';
import { completeWithClaude, type ClassificationRunner } from '../ai/claude.ts';
import { describeError } from '../config/describe-error.ts';

type ClassifyTicketJob = {
  ticketId: string;
};

export async function queueClassifyTicket(
  boss: PgBoss,
  ticketId: string,
  queue: string = JOB_QUEUES.classifyTicket,
): Promise<string | null> {
  return boss.send(queue, { ticketId } satisfies ClassifyTicketJob, {
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
  });
}

const MAX_BODY_LENGTH = 8_000;

export async function classifyTicket(
  ticketId: string,
  runner: ClassificationRunner = defaultRunner,
): Promise<void> {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: {
      messages: {
        where: { direction: 'inbound' },
        orderBy: { createdAt: 'asc' },
        select: { body: true },
      },
    },
  });

  if (!ticket) {
    logger.warn('the ticket to classify no longer exists', { ticketId });
    return;
  }

  const subject = redactPii(ticket.subject, {
    studentName: ticket.studentName,
    studentEmail: ticket.studentEmail,
  });

  const body = redactPii(
    ticket.messages
      .map((message) => message.body)
      .join('\n\n')
      .slice(0, MAX_BODY_LENGTH),
    {
      studentName: ticket.studentName,
      studentEmail: ticket.studentEmail,
    },
  );

  const prompt = buildClassificationPrompt({ subject, body });

  const result = await runner(prompt);

  if (!result.ok) {
    if (result.retryable) {
      logger.warn('the classification will be retried', {
        ticketId,
        kind: result.kind,
      });

      throw new Error(result.message);
    }

    await markClassificationFailed(ticketId, {
      kind: result.kind,
      message: result.message,
      model: result.model ?? null,
    });

    logger.error('the ticket could not be classified', {
      ticketId,
      kind: result.kind,
    });

    return;
  }

  const classification = result.data as {
    category: string;
    confidence: number;
    summary: string;
  };

  const summary = redactPii(classification.summary, {
    studentName: ticket.studentName,
    studentEmail: ticket.studentEmail,
  });

  await prisma.ticket.update({
    where: { id: ticketId },
    data: {
      aiCategory: classification.category as never,
      aiSummary: summary,
      categoryStatus: AiStatus.complete,
      summaryStatus: AiStatus.complete,
    },
  });

  await prisma.ticketEvent.create({
    data: {
      ticketId,
      type: 'classification.completed',
      metadata: {
        category: classification.category,
        confidence: classification.confidence,
        model: result.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        cacheReadTokens: result.usage.cacheReadTokens,
        cacheCreationTokens: result.usage.cacheCreationTokens,
      },
    },
  });

  logger.info('the ticket was classified', {
    ticketId,
    category: classification.category,
    model: result.model,
  });
}

async function markClassificationFailed(
  ticketId: string,
  metadata: { kind: string; message: string; model: string | null },
): Promise<void> {
  // updateMany does not throw when the ticket has been deleted in the meantime.
  const { count } = await prisma.ticket.updateMany({
    where: { id: ticketId },
    data: { categoryStatus: AiStatus.failed, summaryStatus: AiStatus.failed },
  });

  if (count === 0) return;

  await prisma.ticketEvent.create({
    data: { ticketId, type: 'classification.failed', metadata },
  });
}

const defaultRunner: ClassificationRunner = async (prompt) =>
  completeWithClaude({
    system: CLASSIFICATION_SYSTEM_PROMPT,
    prompt,
    schema: ClassificationSchema,
  });

export function registerClassifyWorker(
  boss: PgBoss,
  runner: ClassificationRunner = defaultRunner,
  queue: string = JOB_QUEUES.classifyTicket,
): void {
  void boss.work(
    queue,
    { batchSize: 5, perJobResults: true, includeMetadata: true },
    async (jobs: JobWithMetadata<ClassifyTicketJob>[]) => {
      return Promise.all(
        jobs.map(async (job) => {
          const { ticketId } = job.data;

          try {
            await classifyTicket(ticketId, runner);
            return { id: job.id, status: 'completed' as const };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);

            logger.error('the classification job failed', { ticketId, ...describeError(error) });

            // No retry is left, so the ticket would otherwise show "pending" for ever.
            if (job.retryCount >= job.retryLimit) {
              await markClassificationFailed(ticketId, {
                kind: 'retries_exhausted',
                message: 'The classification failed on every attempt',
                model: null,
              }).catch((markError: unknown) => {
                logger.error('the ticket could not be marked as failed', {
                  ticketId,
                  ...describeError(markError),
                });
              });
            }

            return { id: job.id, status: 'failed' as const, output: message };
          }
        }),
      );
    },
  );
}
