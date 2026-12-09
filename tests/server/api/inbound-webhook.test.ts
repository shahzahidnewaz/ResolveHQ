import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { prisma } from '../../../server/src/db/prisma.ts';
import {
  autoReplyPayload,
  inboundPayload,
  newEmailPayload,
  newThreadPayload,
  replyWithInReplyToPayload,
  replyWithReferencesPayload,
  replyWithoutThreadHeadersPayload,
  STUDENT_EMAIL,
} from '../fixtures/inbound-payloads.ts';

const app = createApp();

const username = 'inbound-user';
const password = 'inbound-password';

const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

const post = (payload: unknown, headers: Record<string, string> = {}) =>
  request(app)
    .post('/api/webhooks/inbound')
    .set(headers)
    .send(payload as object);

const postAuthenticated = (payload: unknown) => post(payload, { Authorization: authHeader });

const createdTicketIds: string[] = [];

async function cleanUp() {
  await prisma.inboundEmail.deleteMany({
    where: { postmarkMessageId: { startsWith: 'message-id-' } },
  });
  await prisma.ticket.deleteMany({ where: { studentEmail: STUDENT_EMAIL } });
}

afterAll(async () => {
  await cleanUp();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await cleanUp();
  createdTicketIds.length = 0;
});

describe('inbound webhook authentication', () => {
  it('rejects a request with no credentials', async () => {
    const response = await post(newEmailPayload);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthorized');
  });

  it('rejects a request with the wrong password', async () => {
    const wrong = `Basic ${Buffer.from(`${username}:wrong-password`).toString('base64')}`;

    const response = await post(newEmailPayload, { Authorization: wrong });

    expect(response.status).toBe(401);
  });

  it('rejects a request with the wrong username', async () => {
    const wrong = `Basic ${Buffer.from(`wrong:${password}`).toString('base64')}`;

    const response = await post(newEmailPayload, { Authorization: wrong });

    expect(response.status).toBe(401);
  });

  it('rejects a request with a malformed authorization header', async () => {
    const response = await post(newEmailPayload, {
      Authorization: 'Bearer token',
    });

    expect(response.status).toBe(401);
  });

  it('does not create a ticket when the credentials are wrong', async () => {
    await post(newEmailPayload, {
      Authorization: `Basic ${Buffer.from(`${username}:wrong`).toString('base64')}`,
    });

    const tickets = await prisma.ticket.count({
      where: { studentEmail: STUDENT_EMAIL },
    });

    expect(tickets).toBe(0);
  });

  it('sets a WWW-Authenticate header on a rejection', async () => {
    const response = await post(newEmailPayload);

    expect(response.headers['www-authenticate']).toContain('Basic');
  });
});

describe('inbound webhook payload validation', () => {
  it('rejects a payload with no MessageID', async () => {
    const response = await postAuthenticated({
      ...newEmailPayload,
      MessageID: undefined,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects a payload that is not an object', async () => {
    const response = await request(app)
      .post('/api/webhooks/inbound')
      .set('Authorization', authHeader)
      .set('Content-Type', 'application/json')
      .send('not json');

    expect(response.status).toBe(400);
  });
});

describe('inbound webhook ticket creation', () => {
  it('creates a ticket from a new email', async () => {
    const response = await postAuthenticated(newEmailPayload);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('created');

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: response.body.ticketId },
    });
    createdTicketIds.push(ticket.id);

    expect(ticket.subject).toBe('Help with my course');
    expect(ticket.studentEmail).toBe(STUDENT_EMAIL);
    expect(ticket.studentName).toBe('Student');
    expect(ticket.status).toBe('Open');
    expect(ticket.postmarkMessageId).toBe('message-id-1');
  });

  it('stores the first inbound message with the body', async () => {
    const response = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(response.body.ticketId);

    const messages = await prisma.message.findMany({
      where: { ticketId: response.body.ticketId },
    });

    expect(messages.length).toBe(1);
    expect(messages[0]?.direction).toBe('inbound');
    expect(messages[0]?.body).toBe('I cannot log in to my course.');
    expect(messages[0]?.author).toBe(STUDENT_EMAIL);
  });

  it('records the inbound email for deduplication', async () => {
    const response = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(response.body.ticketId);

    const inbound = await prisma.inboundEmail.findUnique({
      where: { postmarkMessageId: 'message-id-1' },
    });

    expect(inbound).not.toBeNull();
    expect(inbound?.ticketId).toBe(response.body.ticketId);
  });
});

describe('inbound webhook deduplication', () => {
  it('does not create a second ticket for a repeated MessageID', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const second = await postAuthenticated(newEmailPayload);

    expect(second.status).toBe(200);
    expect(second.body.status).toBe('duplicate');
    expect(second.body.ticketId).toBe(first.body.ticketId);

    const tickets = await prisma.ticket.count({
      where: { studentEmail: STUDENT_EMAIL },
    });

    expect(tickets).toBe(1);
  });

  it('does not add a second message for a repeated MessageID', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    await postAuthenticated(newEmailPayload);

    const messages = await prisma.message.count({
      where: { ticketId: first.body.ticketId },
    });

    expect(messages).toBe(1);
  });

  it('returns 200 for a duplicate so Postmark stops retrying', async () => {
    await postAuthenticated(newEmailPayload);

    const second = await postAuthenticated(newEmailPayload);

    expect(second.status).toBe(200);
  });
});

describe('inbound webhook threading', () => {
  it('threads a reply carrying In-Reply-To into the existing ticket', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const reply = await postAuthenticated(replyWithInReplyToPayload);

    expect(reply.status).toBe(200);
    expect(reply.body.status).toBe('threaded');
    expect(reply.body.ticketId).toBe(first.body.ticketId);

    const messages = await prisma.message.findMany({
      where: { ticketId: first.body.ticketId },
      orderBy: { createdAt: 'asc' },
    });

    expect(messages.length).toBe(2);
    expect(messages[1]?.body).toBe('Still cannot log in.');
  });

  it('threads a reply carrying only References into the existing ticket', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const reply = await postAuthenticated(replyWithReferencesPayload);

    expect(reply.body.status).toBe('threaded');
    expect(reply.body.ticketId).toBe(first.body.ticketId);
  });

  it('threads a reply with no thread headers by subject and sender', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const reply = await postAuthenticated(replyWithoutThreadHeadersPayload);

    expect(reply.body.status).toBe('threaded');
    expect(reply.body.ticketId).toBe(first.body.ticketId);
  });

  it('creates a separate ticket for a reply that starts a new thread', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const other = await postAuthenticated(newThreadPayload);
    createdTicketIds.push(other.body.ticketId);

    expect(other.body.status).toBe('created');
    expect(other.body.ticketId).not.toBe(first.body.ticketId);
  });

  it('stores the RFC message id so a later reply can reference it', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: first.body.ticketId },
    });

    expect(ticket.rfcMessageId).toBe('original-message-id@example.com');
  });
});

describe('inbound webhook auto-replies', () => {
  it('ignores an auto-reply and creates no ticket', async () => {
    const response = await postAuthenticated(autoReplyPayload);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('auto_reply');

    const tickets = await prisma.ticket.count({
      where: { studentEmail: STUDENT_EMAIL },
    });

    expect(tickets).toBe(0);
  });

  it('records the auto-reply so a retry does not create a ticket', async () => {
    await postAuthenticated(autoReplyPayload);

    const inbound = await prisma.inboundEmail.findUnique({
      where: { postmarkMessageId: 'message-id-6' },
    });

    expect(inbound).not.toBeNull();
    expect(inbound?.ticketId).toBeNull();
  });
});

describe('inbound webhook reopened tickets', () => {
  it('reopens a resolved ticket when the student replies', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    await prisma.ticket.update({
      where: { id: first.body.ticketId },
      data: { status: 'Resolved' },
    });

    await postAuthenticated(replyWithInReplyToPayload);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: first.body.ticketId },
    });

    expect(ticket.status).toBe('Open');
  });

  it('reopens a closed ticket when the student replies', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    await prisma.ticket.update({
      where: { id: first.body.ticketId },
      data: { status: 'Closed' },
    });

    await postAuthenticated(replyWithInReplyToPayload);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: first.body.ticketId },
    });

    expect(ticket.status).toBe('Open');
  });

  it('records a reopened event', async () => {
    const first = await postAuthenticated(newEmailPayload);
    createdTicketIds.push(first.body.ticketId);

    await prisma.ticket.update({
      where: { id: first.body.ticketId },
      data: { status: 'Resolved' },
    });

    await postAuthenticated(replyWithInReplyToPayload);

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: first.body.ticketId, type: 'ticket.reopened' },
    });

    expect(events.length).toBe(1);
  });
});

describe('inbound webhook content handling', () => {
  it('strips script tags from an html body', async () => {
    const response = await postAuthenticated(
      inboundPayload({
        MessageID: 'message-id-7',
        TextBody: 'Safe text',
        HtmlBody: '<p>Safe</p><script>alert(1)</script>',
      }),
    );
    createdTicketIds.push(response.body.ticketId);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: response.body.ticketId },
    });

    expect(ticket.subject).not.toContain('<script>');
  });

  it('falls back to the html body when there is no text body', async () => {
    const response = await postAuthenticated(
      inboundPayload({
        MessageID: 'message-id-8',
        TextBody: null,
        HtmlBody: '<p>Only html here</p>',
      }),
    );
    createdTicketIds.push(response.body.ticketId);

    const messages = await prisma.message.findMany({
      where: { ticketId: response.body.ticketId },
    });

    expect(messages[0]?.body).toBe('Only html here');
  });

  it('records a subject of "(no subject)" when the email has none', async () => {
    const response = await postAuthenticated(
      inboundPayload({ MessageID: 'message-id-9', Subject: null }),
    );
    createdTicketIds.push(response.body.ticketId);

    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: response.body.ticketId },
    });

    expect(ticket.subject).toBe('(no subject)');
  });
});
