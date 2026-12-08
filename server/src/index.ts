import { createApp } from './app.ts';
import { env } from './config/env.ts';
import { logger } from './config/logger.ts';
import { prisma } from './db/prisma.ts';
import { startBoss, stopBoss } from './jobs/boss.ts';

// Start the queue before accepting traffic, so a request can always enqueue.
try {
  await startBoss();
} catch (error) {
  logger.error('pg-boss failed to start', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
}
const app = createApp();

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info('server listening', {
    port: env.PORT,
    host: env.HOST,
    env: env.NODE_ENV,
  });
});

server.on('error', (err) => {
  logger.error('server failed to start', { error: err.message });
  process.exit(1);
});

async function shutdown(signal: string) {
  logger.info('shutting down', { signal });
  server.close(async () => {
    await stopBoss();
    await prisma.$disconnect();
    process.exit(0);
  });
  // Do not hang forever if a connection refuses to close.
  setTimeout(() => process.exit(1), 40_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
