import { z } from 'zod';

const addressSchema = z.object({
  Email: z.email().optional(),
  Name: z.string().nullish(),
  MailboxHash: z.string().nullish(),
});

const headerSchema = z.object({
  Name: z.string(),
  Value: z.string(),
});

const attachmentSchema = z.object({
  Name: z.string().nullish(),
  Content: z.string().nullish(),
  ContentType: z.string().nullish(),
  ContentLength: z.number().nullish(),
  ContentID: z.string().nullish(),
});

export const inboundPayloadSchema = z.object({
  From: z.string().nullish(),
  FromName: z.string().nullish(),
  FromFull: addressSchema.optional(),
  To: z.string().nullish(),
  ToFull: z.array(addressSchema).optional(),
  Cc: z.string().nullish(),
  Bcc: z.string().nullish(),
  OriginalRecipient: z.string().nullish(),
  ReplyTo: z.string().nullish(),
  Subject: z.string().nullish(),
  MessageID: z.string().min(1),
  MessageStream: z.string().nullish(),
  MailboxHash: z.string().nullish(),
  Date: z.string().nullish(),
  TextBody: z.string().nullish(),
  HtmlBody: z.string().nullish(),
  StrippedTextReply: z.string().nullish(),
  Tag: z.string().nullish(),
  Headers: z.array(headerSchema).nullish(),
  Attachments: z.array(attachmentSchema).nullish(),
});

export type InboundPayload = z.infer<typeof inboundPayloadSchema>;

export type EmailHeader = { Name: string; Value: string };

export function headerValue(headers: EmailHeader[], name: string): string | null {
  const wanted = name.toLowerCase();
  for (const header of headers) {
    if (header.Name.toLowerCase() === wanted) return header.Value;
  }
  return null;
}

export function senderEmail(payload: InboundPayload): string | null {
  const structured = payload.FromFull?.Email;
  if (structured) return structured.toLowerCase();

  const raw = payload.From?.trim();
  if (!raw) return null;

  const angle = raw.match(/<([^>]+)>/);
  const candidate = angle?.[1] ?? raw;

  const trimmed = candidate.trim();
  if (!trimmed.includes('@')) return null;

  return trimmed.toLowerCase();
}

export function senderName(payload: InboundPayload): string | null {
  const structured = payload.FromFull?.Name;
  if (structured && structured.trim()) return structured.trim();

  if (payload.FromName && payload.FromName.trim()) return payload.FromName.trim();

  const raw = payload.From?.trim();
  if (!raw) return null;

  const display = raw.match(/^\s*"([^"]*)"/);
  if (display?.[1]?.trim()) return display[1].trim();

  return null;
}
