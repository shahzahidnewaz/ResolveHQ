import { Router } from 'express';
import { prisma } from '../../db/prisma.ts';

export const healthRouter: Router = Router();

healthRouter.get('/', async (_req, res) => {
  const startedAt = performance.now();

  let database: 'up' | 'down' = 'up';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }

  const durationMs = Math.round(performance.now() - startedAt);

  res.status(database === 'up' ? 200 : 503).json({
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    durationMs,
    uptimeSeconds: Math.round(process.uptime()),
  });
});
