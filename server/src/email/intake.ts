import { prisma } from '../db/prisma.ts';
import { logger } from '../config/logger.ts';
import { getBoss, hasBoss } from '../jobs/boss.ts';
import { queueClassifyTicket } from '../jobs/classify-ticket.ts';
import { detectAutoReply } from './auto-reply.ts';
import { headerValue, senderEmail, senderName, type EmailHeader, type InboundPayload } from './postmark.ts';
import { normaliseLineEndings, sanitiseHtmlBody, stripHtml } from './sanitise.ts';
import {
  findThreadReference,
  ownMessageId,
  threadKey,
  type ThreadReference,
} from './threading.ts';

export type IntakeOutcome =
  | { status: 'created'; ticketId: string; messageId: string }
  | { status: 'threaded'; ticketId: string; messageId: string }
  | { status: 'duplicate'; ticketId: string | null; messageId: string }
  | { status: 'auto_reply'; ticketId: null; messageId: string; reasons: string[] };

function buildPlainText(payload: InboundPayload): string {
  const text = payload.TextBody?.trim();
  if (text) return normaliseLineEndings(text);

  const stripped = payload.StrippedTextReply?.trim();
  if (stripped) return normaliseLineEndings(stripped);

  if (payload.HtmlBody) {
    const plain = stripHtml(payload.HtmlBody);
    if (plain) return normaliseLineEndings(plain);
  }

  return '';
}

function buildHtmlBody(payload: InboundPayload): string | null {
  if (!payload.HtmlBody?.trim()) return null;
  return sanitiseHtmlBody(payload.HtmlBody);
}

async function scheduleClassification(ticketId: string): Promise<void> {
  if (!hasBoss()) {
    logger.warn('the ticket was not queued for classification because the queue is down', {
      ticketId,
    });
    return;
  }

  try {
    await queueClassifyTicket(getBoss(), ticketId);
  } catch (error) {
    logger.error('the ticket could not be queued for classification', {
      ticketId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

async function collectThreadCandidates(sender: string | null): Promise<ThreadReference[]> {
  const tickets = await prisma.ticket.findMany({
    where: {
      studentEmail: sender ?? undefined,
    },
    select: {
      id: true,
      postmarkMessageId: true,
      rfcMessageId: true,
      threadKey: true,
      subject: true,
      studentEmail: true,
      messages: {
        where: { direction: 'inbound' },
        select: { postmarkMessageId: true, rfcMessageId: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 25,
  });

  const candidates: ThreadReference[] = [];

  for (const ticket of tickets) {
    candidates.push({
      ticketId: ticket.id,
      postmarkMessageId: ticket.postmarkMessageId ?? '',
      rfcMessageId: ticket.rfcMessageId,
      subject: ticket.subject,
      senderEmail: ticket.studentEmail,
    });

    for (const message of ticket.messages) {
      if (!message.rfcMessageId) continue;
      candidates.push({
        ticketId: ticket.id,
        postmarkMessageId: message.postmarkMessageId ?? '',
        rfcMessageId: message.rfcMessageId,
        subject: ticket.subject,
        senderEmail: ticket.studentEmail,
      });
    }
  }

  return candidates;
}

export async function ingestInboundEmail(
  payload: InboundPayload,
): Promise<IntakeOutcome> {
  const messageId = payload.MessageID;
  const headers: EmailHeader[] = payload.Headers ?? [];

  const existing = await prisma.inboundEmail.findUnique({
    where: { postmarkMessageId: messageId },
  });

  if (existing) {
    logger.info('inbound email already processed', {
      messageId,
      ticketId: existing.ticketId,
    });
    return { status: 'duplicate', ticketId: existing.ticketId, messageId };
  }

  const autoReply = detectAutoReply(payload, headers);

  if (autoReply.isAutoReply) {
    await prisma.inboundEmail.create({
      data: { postmarkMessageId: messageId, ticketId: null },
    });
    logger.info('inbound email ignored as an auto-reply', {
      messageId,
      reasons: autoReply.reasons,
    });
    return { status: 'auto_reply', ticketId: null, messageId, reasons: autoReply.reasons };
  }

  const from = senderEmail(payload);
  const name = senderName(payload);
  const subject = payload.Subject?.trim() || '(no subject)';
  const body = buildPlainText(payload);
  const htmlBody = buildHtmlBody(payload);
  const rfcMessageId = ownMessageId(payload, headers);
  const inReplyTo = headerValue(headers, 'In-Reply-To');
  const references = headerValue(headers, 'References');

  const candidates = await collectThreadCandidates(from);
  const match = findThreadReference(payload, headers, candidates, subject, from);

  if (match) {
    const ticket = await prisma.ticket.update({
      where: { id: match.ticketId },
      data: {
        status: 'Open',
        messages: {
          create: {
            direction: 'inbound',
            body,
            author: from,
            postmarkMessageId: messageId,
            rfcMessageId,
            inReplyTo,
            referencesHeader: references,
          },
        },
        events: {
          create: {
            type: 'ticket.reopened',
            metadata: { reason: 'student_reply', messageId },
          },
        },
      },
      select: { id: true },
    });

    await prisma.inboundEmail.create({
      data: { postmarkMessageId: messageId, ticketId: ticket.id },
    });

    logger.info('inbound email threaded into an existing ticket', {
      messageId,
      ticketId: ticket.id,
    });

    await scheduleClassification(ticket.id);

    return { status: 'threaded', ticketId: ticket.id, messageId };
  }

  const created = await prisma.ticket.create({
    data: {
      subject,
      studentEmail: from ?? 'unknown@unknown.invalid',
      studentName: name,
      postmarkMessageId: messageId,
      rfcMessageId,
      threadKey: threadKey(subject, from),
      messages: {
        create: {
          direction: 'inbound',
          body,
          author: from,
          postmarkMessageId: messageId,
          rfcMessageId,
          inReplyTo,
          referencesHeader: references,
        },
      },
      events: {
        create: {
          type: 'ticket.created',
          metadata: { source: 'email', messageId },
        },
      },
    },
    select: { id: true },
  });

  await prisma.inboundEmail.create({
    data: { postmarkMessageId: messageId, ticketId: created.id },
  });

  logger.info('inbound email created a ticket', {
    messageId,
    ticketId: created.id,
    hasHtml: htmlBody !== null,
  });

  await scheduleClassification(created.id);

  return { status: 'created', ticketId: created.id, messageId };
}
