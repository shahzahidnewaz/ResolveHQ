import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './auth/auth.ts';
import { healthRouter } from './http/routes/health.ts';
import { adminUsersRouter } from './http/routes/admin/users.ts';
import { ticketsRouter } from './http/routes/tickets.ts';
import { inboundWebhookRouter } from './http/routes/webhooks/inbound.ts';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.ts';
import { logger } from './config/logger.ts';
import { allowedOrigins } from './config/origins.ts';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );

  app.all('/api/auth/*splat', toNodeHandler(auth));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use((req, _res, next) => {
    logger.debug('request', { method: req.method, path: req.path });
    next();
  });

  app.use('/api/health', healthRouter);
  app.use('/api/admin', adminUsersRouter);
  app.use('/api/tickets', ticketsRouter);
  app.use('/api', inboundWebhookRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
