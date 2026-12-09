import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { TicketCategory, TicketStatus } from '../../../server/src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `seed-admin-${run}@example.com`;
const windowStart = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
const windowEnd = new Date(windowStart.getTime() + 60 * 60 * 1000);
const windowQuery = `?since=${windowStart.toISOString()}&until=${windowEnd.toISOString()}`;

const SEEDED_ARTICLE_SLUGS = [
  'resetting-your-course-password',
  'lecture-videos-will-not-load',
  'how-refunds-work',
  'course-deadlines-and-extensions',
  'finding-and-downloading-course-materials',
];

let adminCookie: string[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function stats(query = '') {
  const response = await request(app)
    .get(`/api/dashboard/stats${query}`)
    .set('Cookie', adminCookie);
  expect(response.status).toBe(200);
  return response.body as {
    total: number;
    range: { days: number; since: string };
    statuses: Array<{ status: string; count: number }>;
    categories: Array<{ category: string; count: number; unclassified: number }>;
    responseTime: { averageHours: number | null; resolvedCount: number };
    suggestions: { total: number };
  };
}

beforeAll(async () => {
  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Seed Admin', role: 'admin' },
  });
  adminCookie = await signIn(adminEmail);

  await prisma.ticket.create({
    data: {
      subject: `seed window open ${run}`,
      studentEmail: `seed-window-${run}@example.com`,
      status: TicketStatus.Open,
      createdAt: new Date(windowStart.getTime() + 1000),
    },
  });

  await prisma.ticket.create({
    data: {
      subject: `seed window resolved ${run}`,
      studentEmail: `seed-window-${run}@example.com`,
      status: TicketStatus.Resolved,
      assignedCategory: TicketCategory.RefundRequest,
      createdAt: new Date(windowStart.getTime() + 2000),
    },
  });

  await prisma.ticket.create({
    data: {
      subject: `seed window ai category ${run}`,
      studentEmail: `seed-window-${run}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: null,
      aiCategory: TicketCategory.TechnicalQuestion,
      createdAt: new Date(windowStart.getTime() + 3000),
    },
  });
});

afterAll(async () => {
  await prisma.ticket.deleteMany({
    where: { studentEmail: `seed-window-${run}@example.com` },
  });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await prisma.$disconnect();
});

describe('the seeded data', () => {
  it('seeds tickets in every status', async () => {
    const counts = await prisma.ticket.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const statuses = new Set(counts.map((row) => row.status));

    expect(statuses.has(TicketStatus.Open)).toBe(true);
    expect(statuses.has(TicketStatus.Resolved)).toBe(true);
    expect(statuses.has(TicketStatus.Closed)).toBe(true);
  });

  it('seeds tickets in every category', async () => {
    const counts = await prisma.ticket.groupBy({
      by: ['assignedCategory'],
      _count: { _all: true },
    });
    const categories = new Set(counts.map((row) => row.assignedCategory));

    for (const category of Object.values(TicketCategory)) {
      expect(categories.has(category)).toBe(true);
    }
  });

  it('seeds the knowledge base', async () => {
    const count = await prisma.knowledgeArticle.count();

    expect(count).toBeGreaterThan(0);
  });

  it('seeds every knowledge article under its own slug', async () => {
    const seeded = await prisma.knowledgeArticle.findMany({
      where: { slug: { in: SEEDED_ARTICLE_SLUGS } },
      select: { slug: true },
    });

    expect(seeded.map((article) => article.slug).toSorted()).toEqual(
      SEEDED_ARTICLE_SLUGS.toSorted(),
    );
  });

  it('reports the seeded tickets on the dashboard', async () => {
    const body = await stats(windowQuery);

    expect(body.total).toBeGreaterThan(0);
  });

  it('reports the seeded window tickets in the status figures', async () => {
    const body = await stats(windowQuery);

    const open = body.statuses.find((entry) => entry.status === TicketStatus.Open);
    const resolved = body.statuses.find((entry) => entry.status === TicketStatus.Resolved);

    expect(open!.count).toBeGreaterThanOrEqual(1);
    expect(resolved!.count).toBeGreaterThanOrEqual(1);
  });

  it('counts the seeded window tickets under the category the filter returns', async () => {
    const body = await stats(windowQuery);

    const refund = body.categories.find((entry) => entry.category === TicketCategory.RefundRequest);

    expect(refund!.count).toBe(1);
  });

  it('counts a ticket with only an AI category under that category', async () => {
    const body = await stats(windowQuery);

    const technical = body.categories.find(
      (entry) => entry.category === TicketCategory.TechnicalQuestion,
    );

    expect(technical!.count).toBe(1);
    expect(body.categories[0]!.unclassified).toBe(1);
  });

  it('adds up the status figures to the total', async () => {
    const body = await stats(windowQuery);

    const summed = body.statuses.reduce((sum, entry) => sum + entry.count, 0);

    expect(summed).toBe(body.total);
  });

  it('adds up the category figures to the total', async () => {
    const body = await stats(windowQuery);

    const summed = body.categories.reduce((sum, entry) => sum + entry.count, 0);

    expect(summed + body.categories[0]!.unclassified).toBe(body.total);
  });

  it('reports a response time once there are resolved tickets', async () => {
    const body = await stats(windowQuery);

    expect(body.responseTime.resolvedCount).toBeGreaterThan(0);
    expect(body.responseTime.averageHours).not.toBeNull();
  });
});
