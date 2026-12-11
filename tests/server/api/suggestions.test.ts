import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import { getBoss, JOB_QUEUES, startBoss, stopBoss } from '../../../server/src/jobs/boss.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `suggestions-admin-${run}@example.com`;
const agentEmail = `suggestions-agent-${run}@example.com`;

let adminCookie: string[] = [];
const ticketIds: string[] = [];
const suggestionIds: string[] = [];

type SentJob = {
  ticketId: string;
  messageId: string;
  to: string;
  subject: string;
  body: string;
};

const sentJobs: SentJob[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function createTicket(body = 'How do I reset my password?') {
  const created = await prisma.ticket.create({
    data: {
      subject: `Suggestions ${run}`,
      studentEmail: `suggestions-student-${run}@example.com`,
      status: 'Open',
      messages: {
        create: { direction: 'inbound', body, author: 'student@example.com' },
      },
    },
  });
  ticketIds.push(created.id);
  return created;
}

async function createSuggestion(status: 'pending' | 'edited' | 'sent' | 'discarded' = 'pending') {
  const ticket = await createTicket();
  const created = await prisma.replySuggestion.create({
    data: {
      ticketId: ticket.id,
      body: 'You can reset your password from the sign-in page.',
      status,
      answerable: true,
      citedArticleIds: [],
    },
  });
  suggestionIds.push(created.id);
  return created;
}

beforeAll(async () => {
  await startBoss();

  const boss = getBoss();
  const originalSend = boss.send.bind(boss);
  boss.send = (async (name: string, data: unknown, options?: unknown) => {
    if (name === JOB_QUEUES.sendEmail) {
      sentJobs.push(data as SentJob);
    }
    return originalSend(name as never, data as never, options as never);
  }) as typeof boss.send;

  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Suggestions Admin', role: 'admin' },
  });

  adminCookie = await signIn(adminEmail);

  await auth.api.createUser({
    body: { email: agentEmail, password, name: 'Suggestions Agent', role: 'agent' },
  });
});

afterAll(async () => {
  await prisma.replySuggestion.deleteMany({ where: { id: { in: suggestionIds } } });
  await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.user.deleteMany({ where: { email: { in: [adminEmail, agentEmail] } } });
  await stopBoss();
  await prisma.$disconnect();
});

describe('suggestion API', () => {
  it('lists the suggestions on a ticket', async () => {
    const suggestion = await createSuggestion();

    const response = await request(app)
      .get(`/api/tickets/${suggestion.ticketId}/suggestions`)
      .set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    expect(response.body.suggestions.length).toBeGreaterThan(0);
    expect(
      (response.body.suggestions as Array<{ id: string }>).some(
        (entry) => entry.id === suggestion.id,
      ),
    ).toBe(true);
  });

  it('edits a suggestion and marks it as edited', async () => {
    const suggestion = await createSuggestion();

    const response = await request(app)
      .patch(`/api/suggestions/${suggestion.id}`)
      .set('Cookie', adminCookie)
      .send({ body: 'You can reset it from the sign-in page. Let us know if that fails.' });

    expect(response.status).toBe(200);
    expect(response.body.suggestion.status).toBe('edited');
    expect(response.body.suggestion.body).toContain('Let us know if that fails.');
  });

  it('rejects an edit with an empty body', async () => {
    const suggestion = await createSuggestion();

    const response = await request(app)
      .patch(`/api/suggestions/${suggestion.id}`)
      .set('Cookie', adminCookie)
      .send({ body: '   ' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('refuses to edit a suggestion that has already been sent', async () => {
    const suggestion = await createSuggestion('sent');

    const response = await request(app)
      .patch(`/api/suggestions/${suggestion.id}`)
      .set('Cookie', adminCookie)
      .send({ body: 'A different reply.' });

    expect(response.status).toBe(400);
  });

  it('refuses to edit a suggestion that has been discarded', async () => {
    const suggestion = await createSuggestion('discarded');

    const response = await request(app)
      .patch(`/api/suggestions/${suggestion.id}`)
      .set('Cookie', adminCookie)
      .send({ body: 'A different reply.' });

    expect(response.status).toBe(400);
  });

  it('discards a suggestion', async () => {
    const suggestion = await createSuggestion();

    const response = await request(app)
      .post(`/api/suggestions/${suggestion.id}/discard`)
      .set('Cookie', adminCookie)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.suggestion.status).toBe('discarded');
  });

  it('refuses to discard a suggestion that has already been sent', async () => {
    const suggestion = await createSuggestion('sent');

    const response = await request(app)
      .post(`/api/suggestions/${suggestion.id}/discard`)
      .set('Cookie', adminCookie)
      .send({});

    expect(response.status).toBe(400);
  });

  it('sends a suggestion and queues the email', async () => {
    const suggestion = await createSuggestion();
    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: suggestion.ticketId },
    });

    const response = await request(app)
      .post(`/api/suggestions/${suggestion.id}/send`)
      .set('Cookie', adminCookie)
      .send({ body: suggestion.body });

    expect(response.status).toBe(202);
    expect(response.body.status).toBe('queued');
    expect(response.body.suggestion.status).toBe('sent');

    const job = sentJobs.find((entry) => entry.messageId === response.body.messageId);
    expect(job).toBeDefined();
    expect(job!.to).toBe(ticket.studentEmail);
    expect(job!.subject).toBe(`Re: Suggestions ${run}`);
    expect(job!.body).toBe(suggestion.body);
  });

  it('records that a suggestion was sent unchanged', async () => {
    const suggestion = await createSuggestion();

    await request(app)
      .post(`/api/suggestions/${suggestion.id}/send`)
      .set('Cookie', adminCookie)
      .send({ body: suggestion.body });

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: suggestion.ticketId, type: 'suggestion.sent' },
      orderBy: { createdAt: 'desc' },
    });

    expect(events.length).toBeGreaterThan(0);
    expect((events[0]!.metadata as { sentUnchanged: boolean }).sentUnchanged).toBe(true);
  });

  it('records that a suggestion was sent after being edited', async () => {
    const suggestion = await createSuggestion();

    await request(app)
      .post(`/api/suggestions/${suggestion.id}/send`)
      .set('Cookie', adminCookie)
      .send({ body: 'An edited reply that differs from the suggestion.' });

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: suggestion.ticketId, type: 'suggestion.sent' },
      orderBy: { createdAt: 'desc' },
    });

    expect(events.length).toBeGreaterThan(0);
    expect((events[0]!.metadata as { sentUnchanged: boolean }).sentUnchanged).toBe(false);
  });

  it('stores the sent reply as an outbound message on the ticket', async () => {
    const suggestion = await createSuggestion();

    await request(app)
      .post(`/api/suggestions/${suggestion.id}/send`)
      .set('Cookie', adminCookie)
      .send({ body: suggestion.body });

    const messages = await prisma.message.findMany({
      where: { ticketId: suggestion.ticketId, direction: 'outbound' },
    });

    expect(messages.length).toBe(1);
    expect(messages[0]!.body).toBe(suggestion.body);
  });

  it('refuses to send a suggestion a second time', async () => {
    const suggestion = await createSuggestion();
    const send = () =>
      request(app)
        .post(`/api/suggestions/${suggestion.id}/send`)
        .set('Cookie', adminCookie)
        .send({ body: suggestion.body });

    expect((await send()).status).toBe(202);

    const second = await send();

    expect(second.status).toBe(400);
    expect(sentJobs.filter((job) => job.ticketId === suggestion.ticketId)).toHaveLength(1);
  });

  it('sends one email when two requests arrive at the same moment', async () => {
    const suggestion = await createSuggestion();
    const send = () =>
      request(app)
        .post(`/api/suggestions/${suggestion.id}/send`)
        .set('Cookie', adminCookie)
        .send({ body: suggestion.body });

    const responses = await Promise.all([send(), send()]);

    expect(responses.map((response) => response.status).toSorted()).toEqual([202, 400]);

    const messages = await prisma.message.findMany({
      where: { ticketId: suggestion.ticketId, direction: 'outbound' },
    });
    expect(messages).toHaveLength(1);
  });

  it('gives an agent the titles of the cited articles', async () => {
    const article = await prisma.knowledgeArticle.findFirstOrThrow();
    const suggestion = await createSuggestion();
    await prisma.replySuggestion.update({
      where: { id: suggestion.id },
      data: { citedArticleIds: [article.id, 'deleted-article'] },
    });

    const response = await request(app)
      .get(`/api/tickets/${suggestion.ticketId}/suggestions`)
      .set('Cookie', await signIn(agentEmail));

    expect(response.status).toBe(200);
    expect(response.body.suggestions[0].citedArticles).toEqual([
      { id: article.id, title: article.title },
    ]);
  });

  it('refuses to send a suggestion that has been discarded', async () => {
    const suggestion = await createSuggestion('discarded');

    const response = await request(app)
      .post(`/api/suggestions/${suggestion.id}/send`)
      .set('Cookie', adminCookie)
      .send({ body: suggestion.body });

    expect(response.status).toBe(400);
  });

  it('returns not found for a missing suggestion', async () => {
    const response = await request(app)
      .patch('/api/suggestions/does-not-exist')
      .set('Cookie', adminCookie)
      .send({ body: 'A reply.' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('returns not found when generating for a missing ticket', async () => {
    const response = await request(app)
      .post('/api/tickets/does-not-exist/suggestions')
      .set('Cookie', adminCookie)
      .send({});

    expect(response.status).toBe(404);
  });

  it('requires a session', async () => {
    const ticket = await createTicket();

    const response = await request(app).post(`/api/tickets/${ticket.id}/suggestions`).send({});

    expect(response.status).toBe(401);
  });
});
