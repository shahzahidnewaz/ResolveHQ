import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';

export type OutboundEmail = {
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  replyTo?: string;
  messageStream?: string;
};

export type SendResult = {
  ok: boolean;
  messageId?: string;
  error?: string;
};

export async function sendViaPostmark(email: OutboundEmail): Promise<SendResult> {
  const token = env.POSTMARK_SERVER_TOKEN;

  if (!token) {
    return { ok: false, error: 'POSTMARK_SERVER_TOKEN is not configured' };
  }

  const response = await fetch('https://api.postmarkapp.com/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Postmark-Server-Token': token,
    },
    body: JSON.stringify({
      From: env.POSTMARK_FROM_EMAIL ?? 'support@resolvehq.example',
      To: email.to,
      Subject: email.subject,
      TextBody: email.textBody,
      ...(email.htmlBody ? { HtmlBody: email.htmlBody } : {}),
      ...(email.replyTo || env.POSTMARK_REPLY_TO
        ? { ReplyTo: email.replyTo ?? env.POSTMARK_REPLY_TO }
        : {}),
      ...(email.messageStream ? { MessageStream: email.messageStream } : {}),
    }),
  });

  const body = (await response.json().catch(() => null)) as
    | { MessageID?: string; Message?: string; ErrorCode?: number }
    | null;

  if (!response.ok) {
    const message = body?.Message ?? `Postmark returned ${response.status}`;
    logger.error('postmark rejected the message', {
      status: response.status,
      errorCode: body?.ErrorCode,
    });
    return { ok: false, error: message };
  }

  return { ok: true, messageId: body?.MessageID };
}
