import helmet from 'helmet';
import type { RequestHandler } from 'express';
import { env } from './env.ts';

export function securityHeaders(): RequestHandler {
  const isProduction = env.NODE_ENV === 'production';

  return helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    frameguard: { action: 'deny' },
    noSniff: true,
    hsts: isProduction ? { maxAge: 31_536_000, includeSubDomains: true, preload: false } : false,
  });
}
