import { createApp } from './app.ts';
import { env } from './config/env.ts';
import { logger } from './config/logger.ts';
import { prisma } from './db/prisma.ts';
import { startBoss, stopBoss } from './jobs/boss.ts';
import { describeError } from './config/describe-error.ts';

try {
  await startBoss();
} catch (error) {
  logger.error('pg-boss failed to start', describeError(error));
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

let shuttingDown = false;

function shutdown(reason: string, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info('shutting down', { reason });
  server.close(async () => {
    try {
      await stopBoss();
      await prisma.$disconnect();
      process.exit(exitCode);
    } catch (error) {
      logger.error('shutdown did not complete cleanly', describeError(error));
      process.exit(1);
    }
  });

  setTimeout(() => process.exit(1), 40_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// After either of these the process state cannot be trusted, so finish the
// requests in flight and exit for the supervisor to restart it.
process.on('uncaughtException', (error) => {
  logger.error('uncaught exception', describeError(error));
  shutdown('uncaughtException', 1);
});

process.on('unhandledRejection', (reason) => {
  logger.error('unhandled promise rejection', describeError(reason));
  shutdown('unhandledRejection', 1);
});
