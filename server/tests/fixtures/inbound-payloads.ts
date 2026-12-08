import type { InboundPayload } from '../../src/email/postmark.ts';

export const RUN = Date.now();

export const STUDENT_EMAIL = `inbound-student-${RUN}@example.com`;

export function inboundPayload(
  overrides: Partial<InboundPayload> = {},
): InboundPayload {
  return {
    From: `Student <${STUDENT_EMAIL}>`,
    FromFull: {
      Email: STUDENT_EMAIL,
      Name: 'Student',
      MailboxHash: '',
    },
    To: 'support@inbound.postmarkapp.com',
    Subject: 'Help with my course',
    MessageID: 'message-id-1',
    TextBody: 'I cannot log in to my course.',
    HtmlBody: '<p>I cannot log in to my course.</p>',
    Headers: [
      { Name: 'Message-ID', Value: '<original-message-id@example.com>' },
    ],
    ...overrides,
  };
}

export const newEmailPayload = inboundPayload();

export const replyWithInReplyToPayload = inboundPayload({
  MessageID: 'message-id-2',
  Subject: 'Re: Help with my course',
  TextBody: 'Still cannot log in.',
  Headers: [
    { Name: 'Message-ID', Value: '<reply-message-id@example.com>' },
    { Name: 'In-Reply-To', Value: '<original-message-id@example.com>' },
  ],
});

export const replyWithReferencesPayload = inboundPayload({
  MessageID: 'message-id-3',
  Subject: 'Re: Help with my course',
  TextBody: 'Still cannot log in.',
  Headers: [
    { Name: 'Message-ID', Value: '<reply-message-id@example.com>' },
    { Name: 'References', Value: '<original-message-id@example.com>' },
  ],
});

export const replyWithoutThreadHeadersPayload = inboundPayload({
  MessageID: 'message-id-4',
  Subject: 'Re: Help with my course',
  TextBody: 'Still cannot log in.',
  Headers: [{ Name: 'Message-ID', Value: '<reply-message-id@example.com>' }],
});

export const newThreadPayload = inboundPayload({
  MessageID: 'message-id-5',
  Subject: 'A different question entirely',
  TextBody: 'This is about something else.',
  Headers: [{ Name: 'Message-ID', Value: '<other-message-id@example.com>' }],
});

export const autoReplyPayload = inboundPayload({
  MessageID: 'message-id-6',
  Subject: 'Your ticket has been updated',
  TextBody: 'This is an automated notification.',
  StrippedTextReply: '',
  Headers: [
    { Name: 'Message-ID', Value: '<auto-reply-message-id@example.com>' },
    { Name: 'Auto-Submitted', Value: 'auto-replied' },
  ],
});
