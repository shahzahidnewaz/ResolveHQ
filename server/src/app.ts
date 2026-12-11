import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './auth/auth.ts';
import { healthRouter } from './http/routes/health.ts';
import { adminUsersRouter } from './http/routes/admin/users.ts';
import { adminKnowledgeRouter } from './http/routes/admin/knowledge.ts';
import { dashboardRouter } from './http/routes/dashboard.ts';
import { suggestionsRouter, ticketSuggestionsRouter } from './http/routes/suggestions.ts';
import { ticketsRouter } from './http/routes/tickets.ts';
import { inboundWebhookRouter } from './http/routes/webhooks/inbound.ts';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.ts';
import { serveClient } from './http/middleware/serve-client.ts';
import { requestId } from './http/middleware/request-id.ts';
import { logger } from './config/logger.ts';
import { allowedOrigins } from './config/origins.ts';
import { env } from './config/env.ts';
import { securityHeaders } from './config/security-headers.ts';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  if (env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.use(requestId);
  app.use(securityHeaders());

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
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/admin', adminUsersRouter);
  app.use('/api/admin', adminKnowledgeRouter);
  app.use('/api/tickets', ticketsRouter);
  app.use('/api/tickets', ticketSuggestionsRouter);
  app.use('/api/suggestions', suggestionsRouter);
  app.use('/api', inboundWebhookRouter);

  if (env.CLIENT_DIST_PATH) {
    app.use(serveClient(env.CLIENT_DIST_PATH));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
