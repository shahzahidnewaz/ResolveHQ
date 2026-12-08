import { headerValue, type EmailHeader, type InboundPayload } from './postmark.ts';

export type ThreadReference = {
  ticketId: string;
  postmarkMessageId: string;
  rfcMessageId: string | null;
  subject: string | null;
  senderEmail: string | null;
};

export type ThreadKeyInput = {
  subject: string | null;
  senderEmail: string | null;
};

export function normaliseMessageId(value: string): string {
  return value.trim().replace(/^<+/, '').replace(/>+$/, '').trim().toLowerCase();
}

export function normaliseSubject(subject: string | null): string {
  if (!subject) return '';

  let value = subject.trim().toLowerCase();

  value = value.replace(/^\s*((re|fw|fwd|aw|sv|vs|antw)\s*(\[\d+\])?\s*:\s*)+/g, '');

  value = value.replace(/\[ext\]\s*$/i, '');

  return value.replace(/\s+/g, ' ').trim();
}

export function threadKey(subject: string | null, senderEmail: string | null): string {
  return `${normaliseSubject(subject)}|${(senderEmail ?? '').toLowerCase()}`;
}

export function referencedMessageIds(
  payload: InboundPayload,
  headers: EmailHeader[],
): string[] {
  const ids = new Set<string>();

  const inReplyTo = headerValue(headers, 'In-Reply-To');
  if (inReplyTo) {
    for (const part of inReplyTo.split(/\s+/)) {
      const normalised = normaliseMessageId(part);
      if (normalised) ids.add(normalised);
    }
  }

  const references = headerValue(headers, 'References');
  if (references) {
    for (const part of references.split(/\s+/)) {
      const normalised = normaliseMessageId(part);
      if (normalised) ids.add(normalised);
    }
  }

  return [...ids];
}

export function ownMessageId(
  payload: InboundPayload,
  headers: EmailHeader[],
): string | null {
  const header = headerValue(headers, 'Message-ID');
  if (header) {
    const normalised = normaliseMessageId(header);
    if (normalised) return normalised;
  }

  return null;
}

export function findThreadReference(
  payload: InboundPayload,
  headers: EmailHeader[],
  candidates: ThreadReference[],
  subject: string | null,
  senderEmail: string | null,
): ThreadReference | null {
  const referenced = new Set(referencedMessageIds(payload, headers));

  if (referenced.size > 0) {
    for (const candidate of candidates) {
      if (candidate.rfcMessageId) {
        const normalised = normaliseMessageId(candidate.rfcMessageId);
        if (referenced.has(normalised)) return candidate;
      }
    }
  }

  const key = threadKey(subject, senderEmail);
  if (!key || key === '|') return null;

  for (const candidate of candidates) {
    const candidateKey = threadKey(candidate.subject ?? null, candidate.senderEmail);
    if (candidateKey === key) return candidate;
  }

  return null;
}
