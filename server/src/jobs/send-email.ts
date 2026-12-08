import type { Db as IDatabase, PgBoss } from 'pg-boss';
import { prisma } from '../db/prisma.ts';
import { logger } from '../config/logger.ts';
import { JOB_QUEUES } from './boss.ts';
import { sendViaPostmark } from '../email/send.ts';

export type SendEmailJob = {
  ticketId: string;
  messageId: string;
  to: string;
  subject: string;
  body: string;
};

export type SendEmailSender = (email: {
  to: string;
  subject: string;
  textBody: string;
}) => Promise<{ ok: boolean; messageId?: string; error?: string }>;

export async function queueSendEmail(
  boss: PgBoss,
  job: SendEmailJob,
  db?: IDatabase,
): Promise<string | null> {
  return boss.send(JOB_QUEUES.sendEmail, job, {
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
    ...(db ? { db } : {}),
  });
}

export function registerSendEmailWorker(
  boss: PgBoss,
  send: SendEmailSender = sendViaPostmark,
  queue: string = JOB_QUEUES.sendEmail,
): void {
  void boss.work<SendEmailJob>(
    queue,
    { batchSize: 10, perJobResults: true },
    async (jobs) => {
      const results = [];

      for (const job of jobs) {
        const { ticketId, messageId, to, subject, body } = job.data;

        const result = await send({ to, subject, textBody: body });

        if (!result.ok) {
          logger.error('sending the reply failed', {
            ticketId,
            messageId,
            error: result.error,
          });
          results.push({ id: job.id, status: 'failed' as const, output: result.error });
          continue;
        }

        await prisma.ticket.update({
          where: { id: ticketId },
          data: {
            messages: {
              updateMany: {
                where: { id: messageId },
                data: { postmarkMessageId: result.messageId ?? null },
              },
            },
            events: {
              create: {
                type: 'reply.sent',
                metadata: { messageId, postmarkMessageId: result.messageId ?? null },
              },
            },
          },
        });

        logger.info('reply sent', { ticketId, messageId });
        results.push({ id: job.id, status: 'completed' as const });
      }

      return results;
    },
  );
}
