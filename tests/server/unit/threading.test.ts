import { describe, expect, it } from 'vitest';
import {
  findThreadReference,
  normaliseMessageId,
  normaliseSubject,
  referencedMessageIds,
  threadKey,
  type ThreadReference,
} from '../../../server/src/email/threading.ts';
import type { EmailHeader, InboundPayload } from '../../../server/src/email/postmark.ts';

function payload(overrides: Partial<InboundPayload> = {}): InboundPayload {
  return {
    MessageID: 'postmark-message-id',
    From: 'student@example.com',
    Subject: 'Help with my course',
    TextBody: 'Body',
    Headers: [],
    ...overrides,
  };
}

function headers(...pairs: Array<[string, string]>): EmailHeader[] {
  return pairs.map(([Name, Value]) => ({ Name, Value }));
}

const candidate: ThreadReference = {
  ticketId: 'ticket-1',
  postmarkMessageId: 'pm-1',
  rfcMessageId: '<original@example.com>',
  subject: 'Help with my course',
  senderEmail: 'student@example.com',
};

describe('normaliseMessageId', () => {
  it('removes angle brackets and lowercases', () => {
    expect(normaliseMessageId('<ABC@Example.com>')).toBe('abc@example.com');
  });

  it('leaves a bare identifier alone', () => {
    expect(normaliseMessageId('abc@example.com')).toBe('abc@example.com');
  });
});

describe('normaliseSubject', () => {
  it('strips a Re: prefix', () => {
    expect(normaliseSubject('Re: Help with my course')).toBe('help with my course');
  });

  it('strips a Re: prefix with a counter', () => {
    expect(normaliseSubject('Re[2]: Help with my course')).toBe('help with my course');
  });

  it('strips repeated prefixes', () => {
    expect(normaliseSubject('Re: Fwd: Help with my course')).toBe('help with my course');
  });

  it('strips an external mail client suffix', () => {
    expect(normaliseSubject('Help with my course [EXT]')).toBe('help with my course');
  });

  it('collapses whitespace and lowercases', () => {
    expect(normaliseSubject('  Help   With  My Course ')).toBe('help with my course');
  });

  it('handles a null subject', () => {
    expect(normaliseSubject(null)).toBe('');
  });
});

describe('threadKey', () => {
  it('matches a reply to the original subject and sender', () => {
    expect(threadKey('Re: Help with my course', 'student@example.com')).toBe(
      threadKey('Help with my course', 'student@example.com'),
    );
  });

  it('separates different senders', () => {
    expect(threadKey('Help', 'a@example.com')).not.toBe(threadKey('Help', 'b@example.com'));
  });
});

describe('referencedMessageIds', () => {
  it('reads In-Reply-To', () => {
    const result = referencedMessageIds(
      payload(),
      headers(['In-Reply-To', '<original@example.com>']),
    );

    expect(result).toEqual(['original@example.com']);
  });

  it('reads References', () => {
    const result = referencedMessageIds(
      payload(),
      headers(['References', '<first@example.com> <second@example.com>']),
    );

    expect(result).toEqual(['first@example.com', 'second@example.com']);
  });

  it('returns nothing when neither header is present', () => {
    expect(referencedMessageIds(payload(), headers())).toEqual([]);
  });

  it('ignores the header name case', () => {
    const result = referencedMessageIds(
      payload(),
      headers(['in-reply-to', '<original@example.com>']),
    );

    expect(result).toEqual(['original@example.com']);
  });
});

describe('findThreadReference', () => {
  it('matches a reply carrying In-Reply-To', () => {
    const match = findThreadReference(
      payload(),
      headers(['In-Reply-To', '<original@example.com>']),
      [candidate],
      'Re: Help with my course',
      'student@example.com',
    );

    expect(match?.ticketId).toBe('ticket-1');
  });

  it('matches a reply carrying only References', () => {
    const match = findThreadReference(
      payload(),
      headers(['References', '<unrelated@example.com> <original@example.com>']),
      [candidate],
      'Re: Help with my course',
      'student@example.com',
    );

    expect(match?.ticketId).toBe('ticket-1');
  });

  it('matches on subject and sender when the headers are absent', () => {
    const match = findThreadReference(
      payload(),
      headers(),
      [candidate],
      'Re: Help with my course',
      'student@example.com',
    );

    expect(match?.ticketId).toBe('ticket-1');
  });

  it('does not match a reply that starts a new thread', () => {
    const match = findThreadReference(
      payload(),
      headers(),
      [candidate],
      'A completely different subject',
      'student@example.com',
    );

    expect(match).toBeNull();
  });

  it('does not match a reply from a different sender', () => {
    const match = findThreadReference(
      payload(),
      headers(),
      [candidate],
      'Re: Help with my course',
      'someone-else@example.com',
    );

    expect(match).toBeNull();
  });

  it('prefers a header match over a subject match', () => {
    const other: ThreadReference = {
      ...candidate,
      ticketId: 'ticket-2',
      rfcMessageId: '<other@example.com>',
      subject: 'Re: Help with my course',
    };

    const match = findThreadReference(
      payload(),
      headers(['In-Reply-To', '<original@example.com>']),
      [other, candidate],
      'Re: Help with my course',
      'student@example.com',
    );

    expect(match?.ticketId).toBe('ticket-1');
  });

  it('matches a subject that carries a Re: prefix and a counter', () => {
    const match = findThreadReference(
      payload(),
      headers(),
      [candidate],
      'Re[3]: Help with my course',
      'student@example.com',
    );

    expect(match?.ticketId).toBe('ticket-1');
  });

  it('returns null when there are no candidates', () => {
    const match = findThreadReference(
      payload(),
      headers(['In-Reply-To', '<original@example.com>']),
      [],
      'Help with my course',
      'student@example.com',
    );

    expect(match).toBeNull();
  });
});
