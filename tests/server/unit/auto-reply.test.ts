import { describe, expect, it } from 'vitest';
import { detectAutoReply } from '../../../server/src/email/auto-reply.ts';
import type { EmailHeader, InboundPayload } from '../../../server/src/email/postmark.ts';

function payload(overrides: Partial<InboundPayload> = {}): InboundPayload {
  return {
    MessageID: 'postmark-message-id',
    From: 'student@example.com',
    Subject: 'Help',
    TextBody: 'Body',
    Headers: [],
    ...overrides,
  };
}

function headers(...pairs: Array<[string, string]>): EmailHeader[] {
  return pairs.map(([Name, Value]) => ({ Name, Value }));
}

describe('detectAutoReply', () => {
  it('does not flag an ordinary student email', () => {
    const result = detectAutoReply(payload(), headers());

    expect(result.isAutoReply).toBe(false);
    expect(result.reasons).toEqual([]);
  });

  it('flags an Auto-Submitted header', () => {
    const result = detectAutoReply(payload(), headers(['Auto-Submitted', 'auto-replied']));

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('auto_submitted_header');
  });

  it('does not flag an explicit Auto-Submitted: no', () => {
    const result = detectAutoReply(payload(), headers(['Auto-Submitted', 'no']));

    expect(result.isAutoReply).toBe(false);
  });

  it('flags a bulk precedence header', () => {
    const result = detectAutoReply(payload(), headers(['Precedence', 'bulk']));

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('precedence_bulk');
  });

  it('does not flag a normal precedence header', () => {
    const result = detectAutoReply(payload(), headers(['Precedence', 'first-class']));

    expect(result.isAutoReply).toBe(false);
  });

  it('flags an X-Autoreply header', () => {
    const result = detectAutoReply(payload(), headers(['X-Autoreply', 'yes']));

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('x_autoreply_header');
  });

  it('flags a List-Unsubscribe header', () => {
    const result = detectAutoReply(
      payload(),
      headers(['List-Unsubscribe', '<mailto:unsubscribe@example.com>']),
    );

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('list_unsubscribe');
  });

  it('flags an empty StrippedTextReply', () => {
    const result = detectAutoReply(payload({ StrippedTextReply: '' }), headers());

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('empty_stripped_reply');
  });

  it('flags a whitespace-only StrippedTextReply', () => {
    const result = detectAutoReply(payload({ StrippedTextReply: '   ' }), headers());

    expect(result.isAutoReply).toBe(true);
    expect(result.reasons).toContain('empty_stripped_reply');
  });

  it('does not flag a missing StrippedTextReply', () => {
    const result = detectAutoReply(payload({ StrippedTextReply: null }), headers());

    expect(result.isAutoReply).toBe(false);
  });

  it('does not flag a populated StrippedTextReply', () => {
    const result = detectAutoReply(
      payload({ StrippedTextReply: 'Thanks, that worked.' }),
      headers(),
    );

    expect(result.isAutoReply).toBe(false);
  });

  it('reports every reason it found', () => {
    const result = detectAutoReply(
      payload({ StrippedTextReply: '' }),
      headers(['Auto-Submitted', 'auto-generated'], ['Precedence', 'bulk']),
    );

    expect(result.reasons).toEqual([
      'auto_submitted_header',
      'precedence_bulk',
      'empty_stripped_reply',
    ]);
  });
});
