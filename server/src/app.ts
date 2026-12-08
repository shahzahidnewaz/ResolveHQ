import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { env } from './config/env.ts';
import { auth } from './auth/auth.ts';
import { healthRouter } from './http/routes/health.ts';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.ts';
import { logger } from './config/logger.ts';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const origins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: origins,
      credentials: true,
    }),
  );

  // Better Auth's handler must be registered BEFORE express.json(), otherwise
  // the body parser consumes the request stream and authentication breaks.
  // Express 5 wildcard syntax: `*splat`, not `*`.
  app.all('/api/auth/*splat', toNodeHandler(auth));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use((req, _res, next) => {
    logger.debug('request', { method: req.method, path: req.path });
    next();
  });

  app.use('/api/health', healthRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
