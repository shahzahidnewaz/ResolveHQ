import { Router } from 'express';
import { prisma } from '../../db/prisma.ts';
import { logger } from '../../config/logger.ts';
import { describeError } from '../../config/describe-error.ts';

export const healthRouter: Router = Router();

healthRouter.get('/', async (_req, res) => {
  const startedAt = performance.now();

  let database: 'up' | 'down' = 'up';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    database = 'down';
    logger.error('the health check could not reach the database', describeError(error));
  }

  const durationMs = Math.round(performance.now() - startedAt);

  res.status(database === 'up' ? 200 : 503).json({
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    durationMs,
    uptimeSeconds: Math.round(process.uptime()),
  });
});
