import { PgBoss } from 'pg-boss';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import { registerSendEmailWorker } from './send-email.ts';
import { registerClassifyWorker } from './classify-ticket.ts';

export const JOB_QUEUES = {
  classifyTicket: 'classify-ticket',
  sendEmail: 'send-email',
} as const;

export const PGBOSS_SCHEMA = 'pgboss';

export interface BossOptions {
  migrate?: boolean;

  createSchema?: boolean;
}

export function createBoss(options: BossOptions = {}): PgBoss {
  const migrate = options.migrate ?? env.NODE_ENV !== 'production';

  return new PgBoss({
    connectionString: env.DATABASE_URL,
    schema: PGBOSS_SCHEMA,
    migrate,
    createSchema: options.createSchema ?? migrate,
  });
}

let boss: PgBoss | null = null;

export async function ensureQueues(instance: PgBoss): Promise<void> {
  await Promise.all(Object.values(JOB_QUEUES).map((queue) => instance.createQueue(queue)));
}

export async function startBoss(options: { workers?: boolean } = {}): Promise<PgBoss> {
  if (boss) return boss;

  const withWorkers = options.workers ?? true;

  boss = createBoss();

  boss.on('error', (error: unknown) => {
    logger.error('pg-boss error', {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  await boss.start();

  await ensureQueues(boss);

  if (withWorkers) {
    registerSendEmailWorker(boss);
    registerClassifyWorker(boss);
  }

  logger.info('pg-boss started', { schema: PGBOSS_SCHEMA, workers: withWorkers });
  return boss;
}

export async function stopBoss(): Promise<void> {
  if (!boss) return;
  await boss.stop({ graceful: true, timeout: 30_000 });
  boss = null;
}

export function getBoss(): PgBoss {
  if (!boss) throw new Error('pg-boss has not been started');
  return boss;
}

export function hasBoss(): boolean {
  return boss !== null;
}
