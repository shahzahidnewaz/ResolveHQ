import { Router } from 'express';
import { prisma } from '../../db/prisma.ts';

export const healthRouter: Router = Router();

// Mounted at `/api/health`, so the route path here is `/`.
//
// Reports database connectivity so the health check fails loudly when
// Postgres is unreachable, rather than serving traffic that cannot complete
// a query.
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
