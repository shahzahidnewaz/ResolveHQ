import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../../config/env.ts';
import { logger } from '../../../config/logger.ts';
import { createBasicAuthGuard } from '../../../email/basic-auth.ts';
import { ingestInboundEmail } from '../../../email/intake.ts';
import { inboundPayloadSchema } from '../../../email/postmark.ts';
import { createRateLimiter } from '../../middleware/rate-limit.ts';

export const inboundWebhookRouter: Router = Router();

const guard = createBasicAuthGuard(
  env.POSTMARK_INBOUND_USERNAME ?? '',
  env.POSTMARK_INBOUND_PASSWORD ?? '',
);

const webhookLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_WEBHOOK,
  message: 'Too many webhook requests, try again shortly',
});

inboundWebhookRouter.post('/webhooks/inbound', guard, webhookLimiter, async (req, res, next) => {
  try {
    const payload = inboundPayloadSchema.parse(req.body);

    const outcome = await ingestInboundEmail(payload);

    res.status(200).json({ status: outcome.status, ticketId: outcome.ticketId ?? null });
  } catch (error) {
    if (error instanceof z.ZodError) {
      logger.warn('inbound webhook payload failed validation', {
        issues: error.issues.map((issue) => issue.path.join('.') || '(root)'),
      });
      res.status(400).json({
        error: { code: 'validation_error', message: 'The inbound payload is not valid' },
      });
      return;
    }

    next(error);
  }
});
