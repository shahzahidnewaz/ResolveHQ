import { headerValue, type EmailHeader, type InboundPayload } from './postmark.ts';

export type AutoReplyReason =
  | 'auto_submitted_header'
  | 'precedence_bulk'
  | 'x_autoreply_header'
  | 'list_unsubscribe'
  | 'empty_stripped_reply';

export type AutoReplyDetection = {
  isAutoReply: boolean;
  reasons: AutoReplyReason[];
};

export function detectAutoReply(
  payload: InboundPayload,
  headers: EmailHeader[],
): AutoReplyDetection {
  const reasons: AutoReplyReason[] = [];

  const autoSubmitted = headerValue(headers, 'Auto-Submitted');
  if (autoSubmitted && autoSubmitted.trim().toLowerCase() !== 'no') {
    reasons.push('auto_submitted_header');
  }

  const precedence = headerValue(headers, 'Precedence');
  if (precedence && ['bulk', 'junk', 'list'].includes(precedence.trim().toLowerCase())) {
    reasons.push('precedence_bulk');
  }

  if (headerValue(headers, 'X-Autoreply') !== null) {
    reasons.push('x_autoreply_header');
  }

  if (headerValue(headers, 'List-Unsubscribe') !== null) {
    reasons.push('list_unsubscribe');
  }

  const stripped = payload.StrippedTextReply;
  if (stripped !== null && stripped !== undefined && stripped.trim() === '') {
    reasons.push('empty_stripped_reply');
  }

  return { isAutoReply: reasons.length > 0, reasons };
}
