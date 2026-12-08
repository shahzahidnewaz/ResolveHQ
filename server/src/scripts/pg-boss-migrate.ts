// Apply the pg-boss schema.
//
// pg-boss manages its own `pgboss` schema and runs its own migrations,
// separate from `prisma migrate`. Running this as an explicit deploy step
// means the application process does not need schema-mutation privileges,
// and pg-boss will not throw on startup when it finds pending migrations.
//
//   bun run src/scripts/pg-boss-migrate.ts
import { logger } from '../config/logger.ts';
import { createBoss, PGBOSS_SCHEMA } from '../jobs/boss.ts';

async function main() {
  logger.info('applying pg-boss schema', { schema: PGBOSS_SCHEMA });

  const boss = createBoss({ migrate: true, createSchema: true });
  await boss.start();
  await boss.stop({ graceful: true, timeout: 30_000 });

  logger.info('pg-boss schema applied', { schema: PGBOSS_SCHEMA });
}

main().catch((error) => {
  logger.error('pg-boss schema migration failed', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
