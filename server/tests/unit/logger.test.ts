import { describe, expect, it } from 'vitest';
import { redact } from '../../src/config/logger.ts';

describe('log redaction', () => {
  it('masks email addresses in string values', () => {
    const result = redact({ note: 'contact alice.student@example.com for details' });

    expect(result).toEqual({ note: 'contact [redacted] for details' });
  });

  it('replaces forbidden keys regardless of their value', () => {
    const result = redact({
      body: 'the full student message',
      studentName: 'Alice Student',
      email: 'alice@example.com',
      status: 'Open',
    });

    expect(result).toEqual({
      body: '[redacted]',
      studentName: '[redacted]',
      email: '[redacted]',
      status: 'Open',
    });
  });

  it('redacts Postmark inbound fields whatever their capitalisation', () => {
    const fields = [
      'From',
      'FromName',
      'FromFull',
      'To',
      'Subject',
      'TextBody',
      'HtmlBody',
      'StrippedTextReply',
      'Headers',
    ];
    const payload = Object.fromEntries(fields.map((key) => [key, 'Alice Student']));

    const result = redact({ ...payload, MessageID: 'abc-123' });

    expect(result).toEqual({
      ...Object.fromEntries(fields.map((key) => [key, '[redacted]'])),
      MessageID: 'abc-123',
    });
  });

  it('redacts nested objects and arrays', () => {
    const result = redact({
      ticket: { subject: 'Re: order', messages: [{ body: 'secret' }] },
      tags: ['a@b.com'],
    });

    expect(result).toEqual({
      ticket: { subject: '[redacted]', messages: [{ body: '[redacted]' }] },
      tags: ['[redacted]'],
    });
  });

  it('does not hang on circular references', () => {
    const circular: Record<string, unknown> = { name: 'loop' };
    circular.self = circular;

    const result = redact(circular) as Record<string, unknown>;

    expect(result.self).toBe('[circular]');
  });

  it('leaves non-string scalars untouched', () => {
    const result = redact({ count: 3, active: true, missing: null });

    expect(result).toEqual({ count: 3, active: true, missing: null });
  });
});
