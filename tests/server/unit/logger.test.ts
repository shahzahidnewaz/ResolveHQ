import { describe, expect, it, vi } from 'vitest';
import { logger, redact } from '../../../server/src/config/logger.ts';

describe('log redaction', () => {
  it('masks email addresses in string values', () => {
    const result = redact({
      note: 'contact alice.student@example.com for details',
    });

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

  it('does not mistake a repeated reference for a cycle', () => {
    const shared = { note: 'hello' };

    const result = redact({ a: shared, b: shared });

    expect(result).toEqual({ a: { note: 'hello' }, b: { note: 'hello' } });
  });

  it('does not mistake a repeated reference inside an array for a cycle', () => {
    const item = { x: 1 };

    const result = redact({ list: [item, item] });

    expect(result).toEqual({ list: [{ x: 1 }, { x: 1 }] });
  });

  it('still detects a cycle nested below a repeated reference', () => {
    const shared = { note: 'hello' };
    const circular: Record<string, unknown> = { shared };
    circular.self = circular;

    const result = redact({ a: shared, b: shared, c: circular }) as Record<string, unknown>;

    expect(result).toEqual({
      a: { note: 'hello' },
      b: { note: 'hello' },
      c: { shared: { note: 'hello' }, self: '[circular]' },
    });
  });

  it('leaves non-string scalars untouched', () => {
    const result = redact({ count: 3, active: true, missing: null });

    expect(result).toEqual({ count: 3, active: true, missing: null });
  });
});

describe('logger output', () => {
  it('redacts email addresses in the message string', () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((line: string) => {
      lines.push(line);
    });

    try {
      logger.error('inbound mail from alice.student@example.com');
    } finally {
      spy.mockRestore();
    }

    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    const record = JSON.parse(line);
    expect(record.message).toBe('inbound mail from [redacted]');
    expect(line).not.toContain('alice.student@example.com');
  });

  it('redacts email addresses in the message and the context together', () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((line: string) => {
      lines.push(line);
    });

    try {
      logger.error('ticket from bob@example.com', {
        note: 'also carol@example.com',
      });
    } finally {
      spy.mockRestore();
    }

    const record = JSON.parse(lines[0]!);
    expect(record.message).toBe('ticket from [redacted]');
    expect(record.note).toBe('also [redacted]');
  });
});
