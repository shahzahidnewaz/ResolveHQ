import { PgBoss } from 'pg-boss';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';

// Decision recorded during Phase 1: pg-boss owns the `pgboss` schema in both
// dev and production. Prisma never models those tables, so `prisma migrate`
// cannot drop them.
//
// In production the schema is applied as a deploy step (`bun run
// jobs:migrate`) before the app starts, and the app process is created with
// `migrate: false` — otherwise pg-boss throws on startup when it finds pending
// schema migrations and the database user lacks schema-mutation privileges.
export const JOB_QUEUES = {
  classifyTicket: 'classify-ticket',
  sendEmail: 'send-email',
} as const;

export const PGBOSS_SCHEMA = 'pgboss';

export interface BossOptions {
  /** Allow pg-boss to create and migrate its own schema. */
  migrate?: boolean;
  /** Allow pg-boss to create the schema if it does not exist. */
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

export async function startBoss(): Promise<PgBoss> {
  if (boss) return boss;

  boss = createBoss();

  boss.on('error', (error: unknown) => {
    logger.error('pg-boss error', { error: error instanceof Error ? error.message : String(error) });
  });

  await boss.start();

  logger.info('pg-boss started', { schema: PGBOSS_SCHEMA });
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
