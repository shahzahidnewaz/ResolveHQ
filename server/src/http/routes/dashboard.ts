import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.ts';
import { requireAuth } from '../../auth/middleware.ts';
import { TicketCategory, TicketStatus } from '../../generated/prisma/enums.ts';
import { displayCategory } from './category-rule.ts';

export const dashboardRouter: Router = Router();

dashboardRouter.use(requireAuth);

const rangeQuerySchema = z.object({
  days: z.coerce.number().int().positive().max(365).default(30),
  since: z.coerce.date().optional(),
  until: z.coerce.date().optional(),
});

export type StatusCount = {
  status: TicketStatus;
  count: number;
};

export type CategoryCount = {
  category: TicketCategory;
  count: number;
  unclassified: number;
};

export type SuggestionUsage = {
  total: number;
  sent: number;
  discarded: number;
  edited: number;
  pending: number;
  sentUnchanged: number;
  sentEdited: number;
  answerable: number;
  unanswered: number;
};

export type ResponseTime = {
  averageHours: number | null;
  medianHours: number | null;
  resolvedCount: number;
};

const HOUR_MS = 60 * 60 * 1000;

function median(values: number[]): number | null {
  if (values.length === 0) return null;

  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) return sorted[middle]!;

  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

dashboardRouter.get('/stats', async (req, res, next) => {
  try {
    const { days, since: sinceOverride, until } = rangeQuerySchema.parse(req.query);
    const since = sinceOverride ?? new Date(Date.now() - days * 24 * HOUR_MS);

    const createdWithin = {
      gte: since,
      ...(until ? { lt: until } : {}),
    };

    const [tickets, suggestions] = await Promise.all([
      prisma.ticket.findMany({
        where: { createdAt: createdWithin },
        select: {
          status: true,
          assignedCategory: true,
          aiCategory: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.replySuggestion.findMany({
        where: { createdAt: createdWithin },
        select: {
          status: true,
          answerable: true,
          body: true,
          updatedAt: true,
        },
      }),
    ]);

    const statusCounts = new Map<string, number>();
    for (const status of Object.values(TicketStatus)) {
      statusCounts.set(status, 0);
    }

    const categoryCounts = new Map<string, number>();
    for (const category of Object.values(TicketCategory)) {
      categoryCounts.set(category, 0);
    }

    let unclassified = 0;

    for (const ticket of tickets) {
      statusCounts.set(ticket.status, (statusCounts.get(ticket.status) ?? 0) + 1);

      const category = displayCategory(ticket);

      if (category === null) {
        unclassified += 1;
      } else {
        categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
      }
    }

    const statuses: StatusCount[] = Object.values(TicketStatus).map((status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    }));

    const categories: CategoryCount[] = Object.values(TicketCategory).map((category) => ({
      category,
      count: categoryCounts.get(category) ?? 0,
      unclassified,
    }));

    const total = tickets.length;

    const responseTimes = tickets.filter((ticket) => ticket.status !== TicketStatus.Open);

    const sentUnchangedEvents = await prisma.ticketEvent.findMany({
      where: { type: 'suggestion.sent', createdAt: { gte: since } },
      select: { metadata: true },
    });

    const sentUnchanged = sentUnchangedEvents.filter(
      (event) => (event.metadata as { sentUnchanged?: boolean } | null)?.sentUnchanged === true,
    ).length;

    const usage: SuggestionUsage = {
      total: suggestions.length,
      sent: suggestions.filter((entry) => entry.status === 'sent').length,
      discarded: suggestions.filter((entry) => entry.status === 'discarded').length,
      edited: suggestions.filter((entry) => entry.status === 'edited').length,
      pending: suggestions.filter((entry) => entry.status === 'pending').length,
      sentUnchanged,
      sentEdited: sentUnchangedEvents.length - sentUnchanged,
      answerable: suggestions.filter((entry) => entry.answerable).length,
      unanswered: suggestions.filter((entry) => !entry.answerable).length,
    };

    const durations = responseTimes.map(
      (ticket) => (ticket.updatedAt.getTime() - ticket.createdAt.getTime()) / HOUR_MS,
    );

    const middle = median(durations);

    const responseTime: ResponseTime = {
      averageHours:
        durations.length === 0
          ? null
          : Number(
              (durations.reduce((sum, value) => sum + value, 0) / durations.length).toFixed(1),
            ),
      medianHours: middle === null ? null : Number(middle.toFixed(1)),
      resolvedCount: responseTimes.length,
    };

    res.json({
      range: { days, since: since.toISOString(), until: until?.toISOString() ?? null },
      total,
      statuses,
      categories,
      responseTime,
      suggestions: usage,
    });
  } catch (error) {
    next(error);
  }
});
