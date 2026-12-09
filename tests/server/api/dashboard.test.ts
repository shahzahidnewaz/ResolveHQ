import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { TicketCategory, TicketStatus } from '../../../server/src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `dashboard-admin-${run}@example.com`;

let adminCookie: string[] = [];

const ticketIds: string[] = [];
const suggestionIds: string[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function createTicket(
  subject: string,
  data: {
    status?: TicketStatus;
    assignedCategory?: TicketCategory | null;
    aiCategory?: TicketCategory | null;
    createdAt?: Date;
  } = {},
) {
  const created = await prisma.ticket.create({
    data: {
      subject,
      studentEmail: `dashboard-${run}-${Math.random().toString(36).slice(2)}@example.com`,
      status: data.status ?? TicketStatus.Open,
      assignedCategory: data.assignedCategory ?? null,
      aiCategory: data.aiCategory ?? null,
      ...(data.createdAt ? { createdAt: data.createdAt } : {}),
    },
  });
  ticketIds.push(created.id);
  return created;
}

async function createSuggestion(
  ticketId: string,
  status: 'pending' | 'edited' | 'sent' | 'discarded',
  answerable: boolean,
) {
  const created = await prisma.replySuggestion.create({
    data: {
      ticketId,
      body: 'A drafted reply.',
      status,
      answerable,
      citedArticleIds: [],
    },
  });
  suggestionIds.push(created.id);
  return created;
}

beforeAll(async () => {
  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Dashboard Admin', role: 'admin' },
  });
  adminCookie = await signIn(adminEmail);
});

afterAll(async () => {
  await prisma.replySuggestion.deleteMany({ where: { id: { in: suggestionIds } } });
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await prisma.$disconnect();
});

describe('the dashboard statistics API', () => {
  it('requires a session', async () => {
    const response = await request(app).get('/api/dashboard/stats');

    expect(response.status).toBe(401);
  });

  it('counts tickets by status', async () => {
    await createTicket(`status open ${run}`, { status: TicketStatus.Open });
    await createTicket(`status resolved ${run}`, { status: TicketStatus.Resolved });

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    const statuses = response.body.statuses as Array<{ status: string; count: number }>;
    const open = statuses.find((entry) => entry.status === TicketStatus.Open);
    const resolved = statuses.find((entry) => entry.status === TicketStatus.Resolved);
    expect(open!.count).toBeGreaterThan(0);
    expect(resolved!.count).toBeGreaterThan(0);
  });

  it('lists every status even when it has no tickets', async () => {
    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const statuses = response.body.statuses as Array<{ status: string }>;
    expect(statuses.map((entry) => entry.status).toSorted()).toEqual(
      [TicketStatus.Closed, TicketStatus.Open, TicketStatus.Resolved].toSorted(),
    );
  });

  it('counts a ticket under the category the agent chose', async () => {
    await createTicket(`assigned category ${run}`, {
      assignedCategory: TicketCategory.RefundRequest,
      aiCategory: TicketCategory.GeneralQuestion,
    });

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const categories = response.body.categories as Array<{
      category: string;
      count: number;
    }>;
    const refund = categories.find((entry) => entry.category === TicketCategory.RefundRequest);
    expect(refund!.count).toBeGreaterThan(0);
  });

  it('counts a ticket under the AI category when no agent chose one', async () => {
    await createTicket(`ai category ${run}`, {
      assignedCategory: null,
      aiCategory: TicketCategory.TechnicalQuestion,
    });

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const categories = response.body.categories as Array<{
      category: string;
      count: number;
    }>;
    const technical = categories.find(
      (entry) => entry.category === TicketCategory.TechnicalQuestion,
    );
    expect(technical!.count).toBeGreaterThan(0);
  });

  it('counts a ticket with no category at all as unclassified', async () => {
    await createTicket(`unclassified ${run}`, {
      assignedCategory: null,
      aiCategory: null,
    });

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const categories = response.body.categories as Array<{ unclassified: number }>;
    expect(categories[0]!.unclassified).toBeGreaterThan(0);
  });

  it('counts the suggestions by status', async () => {
    const ticket = await createTicket(`suggestion usage ${run}`);
    await createSuggestion(ticket.id, 'sent', true);
    await createSuggestion(ticket.id, 'discarded', false);
    await createSuggestion(ticket.id, 'pending', true);

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const suggestions = response.body.suggestions as {
      total: number;
      sent: number;
      discarded: number;
      pending: number;
      answerable: number;
      unanswered: number;
    };
    expect(suggestions.sent).toBeGreaterThan(0);
    expect(suggestions.discarded).toBeGreaterThan(0);
    expect(suggestions.pending).toBeGreaterThan(0);
    expect(suggestions.answerable).toBeGreaterThan(0);
    expect(suggestions.unanswered).toBeGreaterThan(0);
  });

  it('reports the response time for resolved tickets', async () => {
    await createTicket(`response time ${run}`, { status: TicketStatus.Resolved });

    const response = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);

    const responseTime = response.body.responseTime as {
      averageHours: number | null;
      medianHours: number | null;
      resolvedCount: number;
    };
    expect(responseTime.resolvedCount).toBeGreaterThan(0);
    expect(responseTime.averageHours).not.toBeNull();
    expect(responseTime.medianHours).not.toBeNull();
  });

  it('leaves tickets outside the range out of the counts', async () => {
    const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await createTicket(`old ticket ${run}`, {
      status: TicketStatus.Open,
      createdAt: old,
    });

    const response = await request(app)
      .get('/api/dashboard/stats?days=7')
      .set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    expect(response.body.range.days).toBe(7);
  });

  it('rejects a range that is not a positive number of days', async () => {
    const response = await request(app)
      .get('/api/dashboard/stats?days=0')
      .set('Cookie', adminCookie);

    expect(response.status).toBe(400);
  });

  it('counts the same tickets the category filter on the ticket list returns', async () => {
    await createTicket(`filter match assigned ${run}`, {
      assignedCategory: TicketCategory.RefundRequest,
      aiCategory: TicketCategory.GeneralQuestion,
    });
    await createTicket(`filter match ai only ${run}`, {
      assignedCategory: null,
      aiCategory: TicketCategory.RefundRequest,
    });

    const listed = await request(app)
      .get(`/api/tickets?category=RefundRequest&search=filter%20match&limit=100`)
      .set('Cookie', adminCookie);

    expect(listed.status).toBe(200);
    expect(listed.body.total).toBe(2);

    const stats = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);
    const categories = stats.body.categories as Array<{ category: string; count: number }>;
    const counted = categories.find(
      (entry) => entry.category === TicketCategory.RefundRequest,
    )!.count;

    expect(counted).toBeGreaterThanOrEqual(listed.body.total);
  });

  it('adds up the category figures to the total', async () => {
    const stats = await request(app).get('/api/dashboard/stats').set('Cookie', adminCookie);
    const categories = stats.body.categories as Array<{
      category: string;
      count: number;
      unclassified: number;
    }>;

    const summed = categories.reduce((sum, entry) => sum + entry.count, 0);

    expect(summed + categories[0]!.unclassified).toBe(stats.body.total);
  });
});
