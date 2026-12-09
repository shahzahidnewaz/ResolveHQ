import { Router } from 'express';
import { z } from 'zod';
import { fromPrisma } from 'pg-boss/dist/adapters/index.js';
import { prisma } from '../../db/prisma.ts';
import { requireAuth } from '../../auth/middleware.ts';
import { AppError } from '../errors.ts';
import { AiStatus, TicketCategory, TicketStatus } from '../../generated/prisma/enums.ts';
import { getBoss, hasBoss } from '../../jobs/boss.ts';
import { queueSendEmail } from '../../jobs/send-email.ts';
import { queueClassifyTicket } from '../../jobs/classify-ticket.ts';
import { createRateLimiter } from '../middleware/rate-limit.ts';
import { env } from '../../config/env.ts';
import { categoryFilter } from './category-rule.ts';
import type { Prisma, Ticket } from '../../generated/prisma/client.ts';

export const ticketsRouter: Router = Router();

ticketsRouter.use(requireAuth);

const TICKET_STATUSES = Object.values(TicketStatus) as [string, ...string[]];
const TICKET_CATEGORIES = Object.values(TicketCategory) as [string, ...string[]];

const listQuerySchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  assignedTo: z.string().trim().min(1).optional(),
  unassigned: z.coerce.boolean().optional(),
  sortBy: z.enum(['createdAt', 'updatedAt', 'subject']).default('createdAt'),
  sortDirection: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().positive().max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const ticketIdSchema = z.object({ ticketId: z.string().trim().min(1) });

const replyLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_REPLY,
  message: 'Too many replies sent, try again shortly',
});

const createBodySchema = z.object({
  subject: z.string().trim().min(1).max(300),
  studentEmail: z.email(),
  studentName: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(20_000).optional(),
  status: z.enum(TICKET_STATUSES).optional(),
  assignedCategory: z.enum(TICKET_CATEGORIES).optional(),
});

const updateBodySchema = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    category: z.enum(TICKET_CATEGORIES).optional(),
    assignedToId: z.string().trim().min(1).nullable().optional(),
  })
  .refine(
    (body) =>
      body.status !== undefined || body.category !== undefined || body.assignedToId !== undefined,
    { message: 'Provide a status, a category or an assignee to update' },
  );

const replyBodySchema = z.object({
  body: z.string().trim().min(1).max(20_000),
  status: z.enum(TICKET_STATUSES).optional(),
});

export type TicketSummary = {
  id: string;
  subject: string;
  status: string;
  assignedCategory: string | null;
  aiCategory: string | null;
  categoryStatus: AiStatus;
  assignedToId: string | null;
  assignedToName: string | null;
  studentEmail: string;
  studentName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TicketDetail = TicketSummary & {
  aiSummary: string | null;
  summaryStatus: AiStatus;
  messages: Array<{
    id: string;
    direction: string;
    body: string;
    author: string | null;
    createdAt: string;
  }>;
  events: Array<{
    id: string;
    type: string;
    actorId: string | null;
    createdAt: string;
  }>;
};

type TicketWithAssignee = Ticket & {
  assignedTo: { id: string; name: string } | null;
};

function toTicketSummary(ticket: TicketWithAssignee): TicketSummary {
  return {
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    assignedCategory: ticket.assignedCategory,
    aiCategory: ticket.aiCategory,
    categoryStatus: ticket.categoryStatus,
    assignedToId: ticket.assignedToId,
    assignedToName: ticket.assignedTo?.name ?? null,
    studentEmail: ticket.studentEmail,
    studentName: ticket.studentName,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}

export { categoryFilter } from './category-rule.ts';

function buildWhere(query: z.infer<typeof listQuerySchema>): Prisma.TicketWhereInput {
  const where: Prisma.TicketWhereInput = {};

  if (query.status) where.status = query.status as Ticket['status'];
  if (query.assignedTo) where.assignedToId = query.assignedTo;
  if (query.unassigned) where.assignedToId = null;

  if (query.category) {
    where.OR = categoryFilter(query.category as TicketCategory).OR;
  }

  if (query.search) {
    const contains = { contains: query.search, mode: 'insensitive' as const };
    where.AND = [
      {
        OR: [{ subject: contains }, { studentEmail: contains }, { studentName: contains }],
      },
    ];
  }

  return where;
}

ticketsRouter.post('/', async (req, res, next) => {
  try {
    const body = createBodySchema.parse(req.body);

    const created = await prisma.ticket.create({
      data: {
        subject: body.subject,
        studentEmail: body.studentEmail,
        studentName: body.studentName ?? null,
        ...(body.status ? { status: body.status as Ticket['status'] } : {}),
        ...(body.assignedCategory
          ? { assignedCategory: body.assignedCategory as Ticket['assignedCategory'] }
          : {}),
        ...(body.body
          ? {
              messages: {
                create: {
                  direction: 'inbound',
                  body: body.body,
                  author: body.studentEmail,
                },
              },
            }
          : {}),
      },
      include: { assignedTo: { select: { id: true, name: true } } },
    });

    res.status(201).json({ ticket: toTicketSummary(created as TicketWithAssignee) });
  } catch (error) {
    next(error);
  }
});

ticketsRouter.get('/', async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const where = buildWhere(query);

    const orderBy = {
      [query.sortBy]: query.sortDirection,
    } as Prisma.TicketOrderByWithRelationInput;

    const [tickets, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        orderBy,
        skip: query.offset,
        take: query.limit,
        include: { assignedTo: { select: { id: true, name: true } } },
      }),
      prisma.ticket.count({ where }),
    ]);

    res.json({
      tickets: tickets.map((ticket) => toTicketSummary(ticket as TicketWithAssignee)),
      total,
      limit: query.limit,
      offset: query.offset,
      sortBy: query.sortBy,
      sortDirection: query.sortDirection,
    });
  } catch (error) {
    next(error);
  }
});

ticketsRouter.get('/:ticketId', async (req, res, next) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);

    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        assignedTo: { select: { id: true, name: true } },
        messages: { orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!ticket) {
      throw AppError.notFound(`Ticket ${ticketId} does not exist`);
    }

    const detail: TicketDetail = {
      ...toTicketSummary(ticket as TicketWithAssignee),
      aiSummary: ticket.aiSummary,
      summaryStatus: ticket.summaryStatus,
      messages: ticket.messages.map((message) => ({
        id: message.id,
        direction: message.direction,
        body: message.body,
        author: message.author,
        createdAt: message.createdAt.toISOString(),
      })),
      events: ticket.events.map((event) => ({
        id: event.id,
        type: event.type,
        actorId: event.actorId,
        createdAt: event.createdAt.toISOString(),
      })),
    };

    res.json({ ticket: detail });
  } catch (error) {
    next(error);
  }
});

ticketsRouter.patch('/:ticketId', async (req, res, next) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);
    const body = updateBodySchema.parse(req.body);

    const existing = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!existing) {
      throw AppError.notFound(`Ticket ${ticketId} does not exist`);
    }

    if (body.assignedToId) {
      const assignee = await prisma.user.findUnique({ where: { id: body.assignedToId } });
      if (!assignee) {
        throw AppError.badRequest('The selected assignee does not exist');
      }
    }

    const data: Prisma.TicketUpdateInput = {};

    if (body.status !== undefined) data.status = body.status as Ticket['status'];
    if (body.category !== undefined) {
      data.assignedCategory = body.category as Ticket['assignedCategory'];
    }
    if (body.assignedToId !== undefined) {
      data.assignedTo =
        body.assignedToId === null ? { disconnect: true } : { connect: { id: body.assignedToId } };
    }

    const updated = await prisma.ticket.update({
      where: { id: ticketId },
      data,
      include: { assignedTo: { select: { id: true, name: true } } },
    });

    res.json({ ticket: toTicketSummary(updated as TicketWithAssignee) });
  } catch (error) {
    next(error);
  }
});

ticketsRouter.post('/:ticketId/reclassify', async (req, res, next) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);

    const existing = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!existing) {
      throw AppError.notFound(`Ticket ${ticketId} does not exist`);
    }

    if (!hasBoss()) {
      throw AppError.serviceUnavailable(
        'The classification queue is not available, try again shortly',
      );
    }

    const boss = getBoss();

    await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        categoryStatus: AiStatus.pending,
        summaryStatus: AiStatus.pending,
      },
    });

    const jobId = await queueClassifyTicket(boss, ticketId);

    await prisma.ticketEvent.create({
      data: {
        ticketId,
        actorId: req.user?.id ?? null,
        type: 'classification.requested',
        metadata: { jobId: jobId ?? null },
      },
    });

    res.status(202).json({ ticketId, status: 'queued' });
  } catch (error) {
    next(error);
  }
});

ticketsRouter.post('/:ticketId/reply', replyLimiter, async (req, res, next) => {
  try {
    const { ticketId } = ticketIdSchema.parse(req.params);
    const body = replyBodySchema.parse(req.body);

    const existing = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!existing) {
      throw AppError.notFound(`Ticket ${ticketId} does not exist`);
    }

    if (!hasBoss()) {
      throw AppError.serviceUnavailable('The mail queue is not available, try again shortly');
    }

    const boss = getBoss();

    const messageId = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          ticketId,
          direction: 'outbound',
          body: body.body,
          author: req.user?.email ?? null,
        },
        select: { id: true },
      });

      await queueSendEmail(
        boss,
        {
          ticketId,
          messageId: message.id,
          to: existing.studentEmail,
          subject: existing.subject.startsWith('Re:')
            ? existing.subject
            : `Re: ${existing.subject}`,
          body: body.body,
        },
        fromPrisma(tx as never),
      );

      if (body.status !== undefined) {
        await tx.ticket.update({
          where: { id: ticketId },
          data: { status: body.status as Ticket['status'] },
        });
      }

      await tx.ticketEvent.create({
        data: {
          ticketId,
          actorId: req.user?.id ?? null,
          type: 'reply.queued',
          metadata: { messageId: message.id },
        },
      });

      return message.id;
    });

    res.status(202).json({ messageId, status: 'queued' });
  } catch (error) {
    next(error);
  }
});
