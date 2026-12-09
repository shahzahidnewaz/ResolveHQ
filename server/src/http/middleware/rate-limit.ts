import type { RequestHandler } from 'express';
import { logger } from '../../config/logger.ts';

export type RateLimitOptions = {
  windowMs: number;
  limit: number;
  keyGenerator?: (req: Parameters<RequestHandler>[0]) => string;
  message?: string;
};

type Bucket = {
  count: number;
  resetAt: number;
};

export function clientKey(req: Parameters<RequestHandler>[0]): string {
  return req.ip ?? 'unknown';
}

export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const keyGenerator = options.keyGenerator ?? clientKey;
  const message = options.message ?? 'Too many requests, try again shortly';

  return (req, res, next) => {
    const now = Date.now();
    const key = keyGenerator(req);

    for (const [existingKey, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(existingKey);
      }
    }

    const bucket = buckets.get(key);

    if (!bucket) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('RateLimit-Limit', String(options.limit));
      res.setHeader('RateLimit-Remaining', String(options.limit - 1));
      next();
      return;
    }

    if (bucket.count >= options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

      logger.warn('rate limit exceeded', { path: req.path, retryAfterSeconds });

      res.setHeader('RateLimit-Limit', String(options.limit));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: { code: 'rate_limited', message },
      });
      return;
    }

    bucket.count += 1;
    res.setHeader('RateLimit-Limit', String(options.limit));
    res.setHeader('RateLimit-Remaining', String(options.limit - bucket.count));
    next();
  };
}
