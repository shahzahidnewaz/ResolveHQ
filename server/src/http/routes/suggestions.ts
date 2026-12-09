import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { fromPrisma } from 'pg-boss/dist/adapters/index.js';
import { prisma } from '../../db/prisma.ts';
import { requireAuth } from '../../auth/middleware.ts';
import { AppError } from '../errors.ts';
import { SuggestionStatus } from '../../generated/prisma/enums.ts';
import { suggestReply } from '../../ai/suggest-reply.ts';
import { resolveSuggestionRunner } from '../../ai/suggest-reply-runner.ts';
import { getBoss, hasBoss } from '../../jobs/boss.ts';
import { queueSendEmail } from '../../jobs/send-email.ts';
import { logger } from '../../config/logger.ts';
import { env } from '../../config/env.ts';
import { createRateLimiter } from '../middleware/rate-limit.ts';

export const suggestionsRouter: Router = Router();
export const ticketSuggestionsRouter: Router = Router();

suggestionsRouter.use(requireAuth);
ticketSuggestionsRouter.use(requireAuth);

function accountKey(req: Parameters<RequestHandler>[0]): string {
  return req.user?.id ?? req.ip ?? 'unknown';
}

const suggestionLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_SUGGESTION,
  keyGenerator: accountKey,
  message: 'Too many reply suggestions requested, try again shortly',
});

const sendLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_REPLY,
  keyGenerator: accountKey,
  message: 'Too many replies sent, try again shortly',
});

const ticketIdSchema = z.object({ ticketId: z.string().trim().min(1) });
const suggestionIdSchema = z.object({ suggestionId: z.string().trim().min(1) });

const editBodySchema = z.object({
  body: z.string().trim().min(1).max(20_000),
});

const sendBodySchema = z.object({
  body: z.string().trim().min(1).max(20_000),
});

type SuggestionResponse = {
  id: string;
  ticketId: string;
  body: string;
  status: string;
  answerable: boolean;
  citedArticleIds: string[];
  createdAt: string;
  updatedAt: string;
};

function toSuggestion(suggestion: {
  id: string;
  ticketId: string;
  body: string;
  status: SuggestionStatus;
  answerable: boolean;
  citedArticleIds: string[];
  createdAt: Date;
  updatedAt: Date;
}): SuggestionResponse {
  return {
    id: suggestion.id,
    ticketId: suggestion.ticketId,
    body: suggestion.body,
    status: suggestion.status,
    answerable: suggestion.answerable,
    citedArticleIds: suggestion.citedArticleIds,
    createdAt: suggestion.createdAt.toISOString(),
    updatedAt: suggestion.updatedAt.toISOString(),
  };
}

async function findSuggestion(suggestionId: string) {
  const suggestion = await prisma.replySuggestion.findUnique({
    where: { id: suggestionId },
    include: { ticket: { select: { id: true, subject: true, studentEmail: true } } },
  });

  if (!suggestion) {
    throw AppError.notFound(`Suggestion ${suggestionId} does not exist`);
  }

  return suggestion;
}

ticketSuggestionsRouter.post(
  '/:ticketId/suggestions',
  suggestionLimiter,
  async (req, res, next) => {
    try {
      const { ticketId } = ticketIdSchema.parse(req.params);

      const existing = await prisma.ticket.findUnique({ where: { id: ticketId } });
      if (!existing) {
        throw AppError.notFound(`Ticket ${ticketId} does not exist`);
      }

      const outcome = await suggestReply(ticketId, resolveSuggestionRunner());

      if (!outcome.ok) {
        if (outcome.retryable) {
          throw AppError.serviceUnavailable('The suggestion service is busy, try again shortly');
        }

        throw AppError.badRequest(outcome.message);
      }

      const created = await prisma.replySuggestion.create({
        data: {
          ticketId,
          body: outcome.body,
          status: SuggestionStatus.pending,
          answerable: outcome.answerable,
          citedArticleIds: outcome.citedArticleIds,
        },
      });

      await prisma.ticketEvent.create({
        data: {
          ticketId,
          actorId: req.user?.id ?? null,
          type: 'suggestion.created',
          metadata: {
            suggestionId: created.id,
            answerable: outcome.answerable,
            citedArticleCount: outcome.citedArticleIds.length,
            model: outcome.model,
            inputTokens: outcome.usage.inputTokens,
            outputTokens: outcome.usage.outputTokens,
            cacheReadTokens: outcome.usage.cacheReadTokens,
            cacheCreationTokens: outcome.usage.cacheCreationTokens,
          },
        },
      });

      res.status(201).json({ suggestion: toSuggestion(created) });
    } catch (error) {
      next(error);
    }
  },
);

ticketSuggestionsRouter.get('/:ticketId/suggestions', async (req, res, next) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);

    const suggestions = await prisma.replySuggestion.findMany({
      where: { ticketId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ suggestions: suggestions.map(toSuggestion) });
  } catch (error) {
    next(error);
  }
});

suggestionsRouter.patch('/:suggestionId', async (req, res, next) => {
  try {
    const { suggestionId } = suggestionIdSchema.parse(req.params);
    const body = editBodySchema.parse(req.body);

    const existing = await findSuggestion(suggestionId);

    if (existing.status === SuggestionStatus.sent) {
      throw AppError.badRequest('This suggestion has already been sent');
    }

    if (existing.status === SuggestionStatus.discarded) {
      throw AppError.badRequest('This suggestion has been discarded');
    }

    const updated = await prisma.replySuggestion.update({
      where: { id: suggestionId },
      data: {
        body: body.body,
        status: SuggestionStatus.edited,
      },
    });

    await prisma.ticketEvent.create({
      data: {
        ticketId: existing.ticketId,
        actorId: req.user?.id ?? null,
        type: 'suggestion.edited',
        metadata: { suggestionId },
      },
    });

    res.json({ suggestion: toSuggestion(updated) });
  } catch (error) {
    next(error);
  }
});

suggestionsRouter.post('/:suggestionId/send', sendLimiter, async (req, res, next) => {
  try {
    const { suggestionId } = suggestionIdSchema.parse(req.params);
    const body = sendBodySchema.parse(req.body);

    const existing = await findSuggestion(suggestionId);

    if (existing.status === SuggestionStatus.discarded) {
      throw AppError.badRequest('This suggestion has been discarded');
    }

    if (!hasBoss()) {
      throw AppError.serviceUnavailable('The mail queue is not available, try again shortly');
    }

    const boss = getBoss();
    const sentUnchanged = body.body === existing.body;

    const messageId = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          ticketId: existing.ticketId,
          direction: 'outbound',
          body: body.body,
          author: req.user?.email ?? null,
        },
        select: { id: true },
      });

      await queueSendEmail(
        boss,
        {
          ticketId: existing.ticketId,
          messageId: message.id,
          to: existing.ticket.studentEmail,
          subject: existing.ticket.subject.startsWith('Re:')
            ? existing.ticket.subject
            : `Re: ${existing.ticket.subject}`,
          body: body.body,
        },
        fromPrisma(tx as never),
      );

      return message.id;
    });

    const updated = await prisma.replySuggestion.update({
      where: { id: suggestionId },
      data: {
        body: body.body,
        status: SuggestionStatus.sent,
      },
    });

    await prisma.ticketEvent.create({
      data: {
        ticketId: existing.ticketId,
        actorId: req.user?.id ?? null,
        type: 'suggestion.sent',
        metadata: {
          suggestionId,
          messageId,
          sentUnchanged,
        },
      },
    });

    logger.info('a suggestion was sent', {
      suggestionId,
      ticketId: existing.ticketId,
      sentUnchanged,
    });

    res.status(202).json({ suggestion: toSuggestion(updated), messageId, status: 'queued' });
  } catch (error) {
    next(error);
  }
});

suggestionsRouter.post('/:suggestionId/discard', async (req, res, next) => {
  try {
    const { suggestionId } = suggestionIdSchema.parse(req.params);

    const existing = await findSuggestion(suggestionId);

    if (existing.status === SuggestionStatus.sent) {
      throw AppError.badRequest('This suggestion has already been sent');
    }

    const updated = await prisma.replySuggestion.update({
      where: { id: suggestionId },
      data: { status: SuggestionStatus.discarded },
    });

    await prisma.ticketEvent.create({
      data: {
        ticketId: existing.ticketId,
        actorId: req.user?.id ?? null,
        type: 'suggestion.discarded',
        metadata: { suggestionId },
      },
    });

    res.json({ suggestion: toSuggestion(updated) });
  } catch (error) {
    next(error);
  }
});
