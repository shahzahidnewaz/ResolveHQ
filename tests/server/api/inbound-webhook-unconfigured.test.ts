import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const savedUsername = process.env.POSTMARK_INBOUND_USERNAME;
const savedPassword = process.env.POSTMARK_INBOUND_PASSWORD;

delete process.env.POSTMARK_INBOUND_USERNAME;
delete process.env.POSTMARK_INBOUND_PASSWORD;

const { createApp } = await import('../../../server/src/app.ts');
const { prisma } = await import('../../../server/src/db/prisma.ts');
const { inboundPayload } = await import('../fixtures/inbound-payloads.ts');

const app = createApp();

const emptyCredentialsHeader = `Basic ${Buffer.from(':').toString('base64')}`;

const attackerEmail = 'attacker-unconfigured@evil.example';

const payload = inboundPayload({
  MessageID: `message-id-unconfigured-webhook-${Date.now()}`,
  From: attackerEmail,
  FromFull: {
    Email: attackerEmail,
    Name: 'Attacker',
    MailboxHash: '',
  },
});

afterAll(async () => {
  if (savedUsername === undefined) delete process.env.POSTMARK_INBOUND_USERNAME;
  else process.env.POSTMARK_INBOUND_USERNAME = savedUsername;

  if (savedPassword === undefined) delete process.env.POSTMARK_INBOUND_PASSWORD;
  else process.env.POSTMARK_INBOUND_PASSWORD = savedPassword;

  await prisma.inboundEmail.deleteMany({
    where: { postmarkMessageId: { startsWith: 'message-id-unconfigured-webhook-' } },
  });
  await prisma.ticket.deleteMany({ where: { studentEmail: attackerEmail } });

  await prisma.$disconnect();
  vi.resetModules();
});

describe('inbound webhook with the credentials unset', () => {
  it('does not accept a request that presents empty credentials', async () => {
    const response = await request(app)
      .post('/api/webhooks/inbound')
      .set('Authorization', emptyCredentialsHeader)
      .send(payload);

    expect(response.status).not.toBe(200);
  });

  it('does not create a ticket when the credentials are unset', async () => {
    const before = await prisma.ticket.count({
      where: { studentEmail: attackerEmail },
    });

    await request(app)
      .post('/api/webhooks/inbound')
      .set('Authorization', emptyCredentialsHeader)
      .send(payload);

    const after = await prisma.ticket.count({
      where: { studentEmail: attackerEmail },
    });

    expect(after).toBe(before);
    expect(after).toBe(0);
  });
});
