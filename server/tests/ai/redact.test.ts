import { describe, expect, it } from 'vitest';
import { containsPii, redactPii, REDACTED } from '../../src/ai/redact.ts';

describe('redactPii', () => {
  it('masks an email address but keeps a recognisable shape', () => {
    const result = redactPii('Please contact jane.doe@example.com for help.');

    expect(result).not.toContain('jane.doe@example.com');
    expect(result).toContain(REDACTED);
    expect(result).toContain('j');
  });

  it('masks an email address in every part of the text', () => {
    const result = redactPii(
      'From a@b.com to c@d.org, cc e@f.net, sent by g@h.io',
    );

    expect(result).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });

  it('replaces the student name wherever it appears', () => {
    const result = redactPii(
      'Hi Priya, Priya could you check the course? Regards, Priya',
      { studentName: 'Priya Sharma' },
    );

    expect(result).not.toContain('Priya Sharma');
  });

  it('replaces a known name in any casing', () => {
    const result = redactPii('priya sharma wrote in', { studentName: 'Priya Sharma' });

    expect(result).not.toContain('priya sharma');
    expect(result).toContain(REDACTED);
  });

  it('masks a name in a greeting', () => {
    const result = redactPii('Hello Marcus, my login is broken.');

    expect(result).not.toContain('Marcus');
  });

  it('masks a name after a title', () => {
    const result = redactPii('Dr Elena Petrov said the lab was closed.');

    expect(result).not.toContain('Elena');
  });

  it('masks an order number with its label', () => {
    const result = redactPii('My order number ORD-993817 has not arrived.');

    expect(result).not.toContain('ORD-993817');
    expect(result).toContain('order number');
  });

  it('masks an order number separated from its label by a connective', () => {
    const result = redactPii('My order number is ORD-993817 and it has not arrived.');

    expect(result).not.toContain('ORD-993817');
    expect(result).toContain('order number is');
  });

  it('masks a transaction reference', () => {
    const result = redactPii('ref: TXN-88213-A');

    expect(result).not.toContain('TXN-88213-A');
  });

  it('masks a phone number in an international format', () => {
    const result = redactPii('Call me on +44 7700 900123 if that helps.');

    expect(result).not.toContain('7700');
    expect(result).toContain(REDACTED);
  });

  it('masks a phone number in a local format', () => {
    const result = redactPii('Call me on 07700 900123.');

    expect(result).not.toContain('07700');
  });

  it('masks a phone number written without separators', () => {
    const result = redactPii('Call me on 02079460018.');

    expect(result).not.toContain('02079460018');
  });

  it('masks a student id with an alphabetic prefix', () => {
    const result = redactPii('My student ID is S12345678.');

    expect(result).not.toContain('S12345678');
  });

  it('leaves small numbers in ordinary prose alone', () => {
    const text = 'I have 3 questions about the exam, week 3 part 2.';

    expect(redactPii(text)).toBe(text);
  });

  it('masks an order number written in lower case', () => {
    const result = redactPii('see invoice no: inv-4471 for details');

    expect(result).not.toContain('inv-4471');
  });

  it('masks a card number', () => {
    const result = redactPii('I paid with 4242 4242 4242 4242 yesterday.');

    expect(result).not.toContain('4242 4242 4242 4242');
  });

  it('masks a long digit run', () => {
    const result = redactPii('My student number is 123456789.');

    expect(result).not.toContain('123456789');
  });

  it('masks an IBAN', () => {
    const result = redactPii('Pay to GB33BUKB20201555555555 please.');

    expect(result).not.toContain('GB33BUKB20201555555555');
  });

  it('masks an IP address', () => {
    const result = redactPii('The error page shows 192.168.1.44.');

    expect(result).not.toContain('192.168.1.44');
  });

  it('leaves ordinary prose untouched', () => {
    const text =
      'The lecture recordings for week three are missing from the course page. Can you help?';

    expect(redactPii(text)).toBe(text);
  });

  it('leaves a short ticket subject readable', () => {
    const text = 'Unable to download the lecture slides for week three';

    expect(redactPii(text)).toBe(text);
  });

  it('keeps the words around a redaction', () => {
    const result = redactPii('Please email jane@example.com about order ORD-123456.');

    expect(result).toContain('Please email');
    expect(result).toContain('about order');
  });

  it('handles an empty string', () => {
    expect(redactPii('')).toBe('');
  });

  it('redacts extra names supplied by the caller', () => {
    const result = redactPii('Marcus and Elena both replied.', {
      extraNames: ['Marcus'],
    });

    expect(result).not.toContain('Marcus');
  });

  it('does not redact a one-character explicit name', () => {
    const result = redactPii('The course is called X.', { studentName: 'X' });

    expect(result).toContain('X');
  });

  it('redacts a short name that appears in a greeting', () => {
    const result = redactPii('Hi Jo, thanks.', { studentName: 'Jo' });

    expect(result).not.toContain('Jo');
  });
});

describe('containsPii', () => {
  it('detects an email address', () => {
    expect(containsPii('write to jane@example.com')).toBe(true);
  });

  it('detects an order number', () => {
    expect(containsPii('order ORD-993817')).toBe(true);
  });

  it('returns false for ordinary prose', () => {
    expect(containsPii('the lecture recordings are missing')).toBe(false);
  });

  it('gives the same answer on repeated calls', () => {
    const text = 'write to jane@example.com';

    expect(containsPii(text)).toBe(true);
    expect(containsPii(text)).toBe(true);
    expect(containsPii(text)).toBe(true);
  });

  it('gives the same answer for clean text on repeated calls', () => {
    const text = 'nothing sensitive here';

    expect(containsPii(text)).toBe(false);
    expect(containsPii(text)).toBe(false);
  });
});
