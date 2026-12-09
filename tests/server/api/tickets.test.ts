import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { TicketCategory, TicketStatus } from '../../../server/src/generated/prisma/enums.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `tickets-admin-${run}@example.com`;
const agentEmail = `tickets-agent-${run}@example.com`;

let adminCookie: string[] = [];
let agentCookie: string[] = [];
let agentUserId = '';
let seedMarker = '';

const ticketIds: string[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

beforeAll(async () => {
  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Tickets Admin', role: 'admin' },
  });
  const agent = await auth.api.createUser({
    body: { email: agentEmail, password, name: 'Tickets Agent', role: 'agent' },
  });
  agentUserId = agent.user.id;

  adminCookie = await signIn(adminEmail);
  agentCookie = await signIn(agentEmail);

  const rows = [
    {
      subject: 'Alpha password reset',
      studentEmail: `alpha-${run}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: TicketCategory.TechnicalQuestion,
      assignedToId: agentUserId,
    },
    {
      subject: 'Beta refund request',
      studentEmail: `beta-${run}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: TicketCategory.RefundRequest,
      assignedToId: null,
    },
    {
      subject: 'Gamma lecture videos',
      studentEmail: `gamma-${run}@example.com`,
      status: TicketStatus.Resolved,
      assignedCategory: TicketCategory.TechnicalQuestion,
      assignedToId: null,
    },
    {
      subject: 'Delta course question',
      studentEmail: `delta-${run}@example.com`,
      status: TicketStatus.Closed,
      assignedCategory: TicketCategory.GeneralQuestion,
      assignedToId: agentUserId,
    },
    {
      subject: 'Epsilon nothing assigned',
      studentEmail: `epsilon-${run}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: TicketCategory.GeneralQuestion,
      assignedToId: null,
    },
  ];

  seedMarker = `Sortable${run}`;

  for (const row of rows) {
    const created = await prisma.ticket.create({
      data: { ...row, studentName: seedMarker },
    });
    ticketIds.push(created.id);
  }
});

afterAll(async () => {
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.user.deleteMany({
    where: { email: { in: [adminEmail, agentEmail] } },
  });
  await prisma.$disconnect();
});

const listTickets = (query?: Record<string, string>, cookie = adminCookie) =>
  request(app)
    .get('/api/tickets')
    .query(query ?? {})
    .set('Cookie', cookie);

describe('ticket list API', () => {
  it('lists tickets with pagination metadata', async () => {
    const response = await listTickets();

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.tickets)).toBe(true);
    expect(response.body.limit).toBe(20);
    expect(response.body.offset).toBe(0);
    expect(response.body.total).toBeGreaterThanOrEqual(5);
    expect(response.body.sortBy).toBe('createdAt');
    expect(response.body.sortDirection).toBe('desc');
  });

  it('filters across every page, not just the first one', async () => {
    const prefix = `Needle${run}`;

    const filler = Array.from({ length: 25 }, (_, index) => ({
      subject: `${prefix} filler ${index}`,
      studentEmail: `needle-filler-${run}-${index}@example.com`,
      status: TicketStatus.Open,
      assignedCategory: TicketCategory.GeneralQuestion,
      assignedToId: null,
    }));

    const created = [];
    for (const row of filler) {
      created.push(await prisma.ticket.create({ data: row }));
    }
    ticketIds.push(...created.map((ticket) => ticket.id));

    const target = await prisma.ticket.create({
      data: {
        subject: `${prefix} target`,
        studentEmail: `needle-target-${run}@example.com`,
        status: TicketStatus.Resolved,
        assignedCategory: TicketCategory.RefundRequest,
        assignedToId: null,
        createdAt: new Date('2000-01-01T00:00:00.000Z'),
      },
    });
    ticketIds.push(target.id);

    const unfiltered = await listTickets({ limit: '20', offset: '0' });
    expect(unfiltered.body.tickets.length).toBe(20);
    expect(
      unfiltered.body.tickets.some(
        (ticket: { subject: string }) => ticket.subject === `${prefix} target`,
      ),
    ).toBe(false);

    const filtered = await listTickets({
      search: prefix,
      limit: '20',
      offset: '0',
    });

    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(26);
    expect(filtered.body.tickets.length).toBe(20);

    const secondPage = await listTickets({
      search: prefix,
      limit: '20',
      offset: '20',
    });
    expect(secondPage.body.tickets.length).toBe(6);
    expect(
      secondPage.body.tickets.some(
        (ticket: { subject: string }) => ticket.subject === `${prefix} target`,
      ),
    ).toBe(true);
  });

  it('filters by status', async () => {
    const response = await listTickets({ status: 'Resolved' });

    expect(response.status).toBe(200);
    const tickets = response.body.tickets as Array<{
      subject: string;
      status: string;
    }>;
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((ticket) => ticket.status === 'Resolved')).toBe(true);
  });

  it('filters by category', async () => {
    const response = await listTickets({ category: 'TechnicalQuestion' });

    expect(response.status).toBe(200);
    const tickets = response.body.tickets as Array<{
      assignedCategory: string | null;
      aiCategory: string | null;
    }>;
    expect(tickets.length).toBeGreaterThan(0);
    expect(
      tickets.every(
        (ticket) =>
          ticket.assignedCategory === 'TechnicalQuestion' ||
          (ticket.assignedCategory === null && ticket.aiCategory === 'TechnicalQuestion'),
      ),
    ).toBe(true);
  });

  it('falls back to the AI category only while the agent has not chosen one', async () => {
    const subject = `Fallback${run}`;

    const aiOnly = await prisma.ticket.create({
      data: {
        subject,
        studentEmail: `ai-only-${run}@example.com`,
        status: TicketStatus.Open,
        assignedCategory: null,
        aiCategory: TicketCategory.TechnicalQuestion,
        assignedToId: null,
      },
    });
    ticketIds.push(aiOnly.id);

    const corrected = await prisma.ticket.create({
      data: {
        subject,
        studentEmail: `corrected-${run}@example.com`,
        status: TicketStatus.Open,
        assignedCategory: TicketCategory.GeneralQuestion,
        aiCategory: TicketCategory.TechnicalQuestion,
        assignedToId: null,
      },
    });
    ticketIds.push(corrected.id);

    const technical = await listTickets({
      category: 'TechnicalQuestion',
      search: subject,
    });
    const general = await listTickets({
      category: 'GeneralQuestion',
      search: subject,
    });

    const technicalEmails = (technical.body.tickets as Array<{ studentEmail: string }>).map(
      (ticket) => ticket.studentEmail,
    );
    const generalEmails = (general.body.tickets as Array<{ studentEmail: string }>).map(
      (ticket) => ticket.studentEmail,
    );

    expect(technicalEmails).toContain(`ai-only-${run}@example.com`);
    expect(technicalEmails).not.toContain(`corrected-${run}@example.com`);
    expect(generalEmails).toContain(`corrected-${run}@example.com`);
  });

  it('searches across subject, student email and student name', async () => {
    const bySubject = await listTickets({ search: 'Alpha password' });
    expect(bySubject.body.tickets.length).toBe(1);
    expect(bySubject.body.tickets[0].subject).toBe('Alpha password reset');

    const byEmail = await listTickets({ search: `beta-${run}` });
    expect(byEmail.body.tickets.length).toBe(1);
    expect(byEmail.body.tickets[0].subject).toBe('Beta refund request');
  });

  it('paginates with limit and offset', async () => {
    const first = await listTickets({
      limit: '2',
      offset: '0',
      sortBy: 'subject',
      sortDirection: 'asc',
    });
    const second = await listTickets({
      limit: '2',
      offset: '2',
      sortBy: 'subject',
      sortDirection: 'asc',
    });

    expect(first.body.tickets.length).toBe(2);
    expect(second.body.tickets.length).toBe(2);
    expect(first.body.limit).toBe(2);
    expect(second.body.offset).toBe(2);
    expect(first.body.total).toBeGreaterThanOrEqual(4);

    const firstSubjects = (first.body.tickets as Array<{ subject: string }>).map((t) => t.subject);
    const secondSubjects = (second.body.tickets as Array<{ subject: string }>).map(
      (t) => t.subject,
    );
    expect(firstSubjects).not.toEqual(secondSubjects);
  });

  it('sorts by subject in both directions', async () => {
    const seeded = [
      'Alpha password reset',
      'Beta refund request',
      'Gamma lecture videos',
      'Delta course question',
      'Epsilon nothing assigned',
    ];

    const ascending = await listTickets({
      sortBy: 'subject',
      sortDirection: 'asc',
      limit: '100',
      search: seedMarker,
    });
    const descending = await listTickets({
      sortBy: 'subject',
      sortDirection: 'desc',
      limit: '100',
      search: seedMarker,
    });

    const ascSubjects = (ascending.body.tickets as Array<{ subject: string }>).map(
      (t) => t.subject,
    );
    const descSubjects = (descending.body.tickets as Array<{ subject: string }>).map(
      (t) => t.subject,
    );

    expect(ascSubjects.filter((subject) => seeded.includes(subject))).toEqual(seeded.toSorted());
    expect(descSubjects.filter((subject) => seeded.includes(subject))).toEqual(
      seeded.toSorted().toReversed(),
    );
  });

  it('combines a status filter with a search term', async () => {
    const response = await listTickets({ status: 'Open', search: 'Alpha' });

    expect(response.status).toBe(200);
    const tickets = response.body.tickets as Array<{
      subject: string;
      status: string;
    }>;
    expect(tickets.length).toBe(1);
    expect(tickets[0]!.subject).toBe('Alpha password reset');
    expect(tickets[0]!.status).toBe('Open');
  });

  it('filters by assignee', async () => {
    const response = await listTickets({ assignedTo: agentUserId });

    expect(response.status).toBe(200);
    const tickets = response.body.tickets as Array<{ assignedToId: string }>;
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((ticket) => ticket.assignedToId === agentUserId)).toBe(true);
  });

  it('filters for unassigned tickets', async () => {
    const response = await listTickets({ unassigned: 'true' });

    expect(response.status).toBe(200);
    const tickets = response.body.tickets as Array<{
      assignedToId: string | null;
    }>;
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((ticket) => ticket.assignedToId === null)).toBe(true);
  });

  it('returns an empty list when a filter matches nothing', async () => {
    const response = await listTickets({ search: 'no-such-subject-anywhere' });

    expect(response.status).toBe(200);
    expect(response.body.tickets).toEqual([]);
    expect(response.body.total).toBe(0);
  });

  it('rejects an unknown status', async () => {
    const response = await listTickets({ status: 'Nonsense' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects an unknown category', async () => {
    const response = await listTickets({ category: 'Nonsense' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects a limit above the maximum', async () => {
    const response = await listTickets({ limit: '500' });

    expect(response.status).toBe(400);
  });

  it('requires a session', async () => {
    const response = await request(app).get('/api/tickets');

    expect(response.status).toBe(401);
  });

  it('lets an agent list tickets', async () => {
    const response = await listTickets({}, agentCookie);

    expect(response.status).toBe(200);
    expect(response.body.tickets.length).toBeGreaterThan(0);
  });
});

describe('ticket detail API', () => {
  it('returns a ticket with its messages and events', async () => {
    const target = ticketIds[0]!;
    await prisma.message.create({
      data: {
        ticketId: target,
        direction: 'inbound',
        body: 'Please help',
        author: 'student@example.com',
      },
    });

    const response = await request(app).get(`/api/tickets/${target}`).set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    expect(response.body.ticket.id).toBe(target);
    expect(response.body.ticket.messages.length).toBeGreaterThan(0);
    expect(response.body.ticket.messages[0].body).toBe('Please help');
    expect(Array.isArray(response.body.ticket.events)).toBe(true);
  });

  it('returns not found for a missing ticket', async () => {
    const response = await request(app)
      .get('/api/tickets/does-not-exist')
      .set('Cookie', adminCookie);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('requires a session', async () => {
    const response = await request(app).get(`/api/tickets/${ticketIds[0]!}`);

    expect(response.status).toBe(401);
  });
});

describe('ticket create API', () => {
  it('creates a ticket with an inbound message', async () => {
    const subject = `Created via API ${run}`;

    const response = await request(app)
      .post('/api/tickets')
      .set('Cookie', adminCookie)
      .send({
        subject,
        studentEmail: `created-${run}@example.com`,
        studentName: 'Created Student',
        body: 'My question is here.',
        assignedCategory: 'TechnicalQuestion',
      });

    expect(response.status).toBe(201);
    expect(response.body.ticket.subject).toBe(subject);
    expect(response.body.ticket.status).toBe('Open');
    expect(response.body.ticket.assignedCategory).toBe('TechnicalQuestion');
    expect(response.body.ticket.assignedToId).toBeNull();

    ticketIds.push(response.body.ticket.id);

    const detail = await request(app)
      .get(`/api/tickets/${response.body.ticket.id}`)
      .set('Cookie', adminCookie);

    expect(detail.status).toBe(200);
    expect(detail.body.ticket.messages.length).toBe(1);
    expect(detail.body.ticket.messages[0].body).toBe('My question is here.');
    expect(detail.body.ticket.messages[0].direction).toBe('inbound');
  });

  it('rejects a create request without a subject', async () => {
    const response = await request(app)
      .post('/api/tickets')
      .set('Cookie', adminCookie)
      .send({ studentEmail: `nosubject-${run}@example.com` });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects a create request with an invalid student email', async () => {
    const response = await request(app)
      .post('/api/tickets')
      .set('Cookie', adminCookie)
      .send({ subject: 'Bad email', studentEmail: 'not-an-email' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('requires a session', async () => {
    const response = await request(app)
      .post('/api/tickets')
      .send({ subject: 'Anonymous', studentEmail: 'anon@example.com' });

    expect(response.status).toBe(401);
  });
});

describe('ticket update API', () => {
  it('changes the status of a ticket', async () => {
    const target = ticketIds[4]!;

    const response = await request(app)
      .patch(`/api/tickets/${target}`)
      .set('Cookie', adminCookie)
      .send({ status: 'Resolved' });

    expect(response.status).toBe(200);
    expect(response.body.ticket.status).toBe('Resolved');

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: target },
    });
    expect(stored.status).toBe('Resolved');
  });

  it('changes the category of a ticket', async () => {
    const target = ticketIds[3]!;

    const response = await request(app)
      .patch(`/api/tickets/${target}`)
      .set('Cookie', adminCookie)
      .send({ category: 'RefundRequest' });

    expect(response.status).toBe(200);
    expect(response.body.ticket.assignedCategory).toBe('RefundRequest');

    const stored = await prisma.ticket.findUniqueOrThrow({
      where: { id: target },
    });
    expect(stored.assignedCategory).toBe('RefundRequest');
  });

  it('assigns a ticket to an agent and then unassigns it', async () => {
    const target = ticketIds[1]!;

    const assigned = await request(app)
      .patch(`/api/tickets/${target}`)
      .set('Cookie', adminCookie)
      .send({ assignedToId: agentUserId });

    expect(assigned.status).toBe(200);
    expect(assigned.body.ticket.assignedToId).toBe(agentUserId);
    expect(assigned.body.ticket.assignedToName).toBe('Tickets Agent');

    const unassigned = await request(app)
      .patch(`/api/tickets/${target}`)
      .set('Cookie', adminCookie)
      .send({ assignedToId: null });

    expect(unassigned.status).toBe(200);
    expect(unassigned.body.ticket.assignedToId).toBeNull();
    expect(unassigned.body.ticket.assignedToName).toBeNull();
  });

  it('rejects an assignee that does not exist', async () => {
    const target = ticketIds[2]!;

    const response = await request(app)
      .patch(`/api/tickets/${target}`)
      .set('Cookie', adminCookie)
      .send({ assignedToId: 'no-such-user' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('bad_request');
  });

  it('rejects an update with nothing to change', async () => {
    const response = await request(app)
      .patch(`/api/tickets/${ticketIds[0]!}`)
      .set('Cookie', adminCookie)
      .send({});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('returns not found when updating a missing ticket', async () => {
    const response = await request(app)
      .patch('/api/tickets/does-not-exist')
      .set('Cookie', adminCookie)
      .send({ status: 'Open' });

    expect(response.status).toBe(404);
  });

  it('requires a session', async () => {
    const response = await request(app)
      .patch(`/api/tickets/${ticketIds[0]!}`)
      .send({ status: 'Open' });

    expect(response.status).toBe(401);
  });
});
