import { describe, expect, it } from 'vitest';
import {
  isCosmeticEdit,
  parseSampleSet,
  tokenOverlap,
  tokenise,
} from '../../../server/src/ai/sample-set.ts';

const valid = JSON.stringify({
  subject: 'I need a refund',
  body: 'I bought module 3 and want my money back.',
  expectedCategory: 'RefundRequest',
  expectedAnswerable: true,
  referenceAnswer: 'We will review your refund request and reply within three working days.',
});

describe('the sample set parser', () => {
  it('reads one entry per line', () => {
    const result = parseSampleSet(`${valid}\n${valid}`);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.entries).toHaveLength(2);
      expect(result.entries[0]!.expectedCategory).toBe('RefundRequest');
      expect(result.entries[0]!.expectedAnswerable).toBe(true);
    }
  });

  it('ignores blank lines', () => {
    const result = parseSampleSet(`\n\n${valid}\n\n`);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.entries).toHaveLength(1);
    }
  });

  it('reports the line number of a line that is not JSON', () => {
    const result = parseSampleSet(`${valid}\nnot json`);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failures[0]!.line).toBe(2);
      expect(result.failures[0]!.reason).toContain('not valid JSON');
    }
  });

  it('reports a line with an unknown category', () => {
    const result = parseSampleSet(
      JSON.stringify({ ...JSON.parse(valid), expectedCategory: 'SomethingElse' }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failures[0]!.reason).toContain('expectedCategory');
    }
  });

  it('accepts an entry without a reference answer', () => {
    const result = parseSampleSet(
      JSON.stringify({
        subject: 'A subject',
        body: 'A body',
        expectedCategory: 'GeneralQuestion',
        expectedAnswerable: false,
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.entries[0]!.referenceAnswer).toBeUndefined();
    }
  });
});

describe('the token overlap', () => {
  it('scores an identical answer as one', () => {
    expect(tokenOverlap('the refund will be reviewed', 'the refund will be reviewed')).toBe(1);
  });

  it('scores an unrelated answer as zero', () => {
    expect(tokenOverlap('apple banana', 'refund policy order')).toBe(0);
  });

  it('ignores the words common in every reply', () => {
    const withStopWords = tokenise('the student can please see the refund');
    const withoutStopWords = tokenise('student can please see refund');

    expect(withStopWords).toEqual(withoutStopWords);
  });

  it('scores a partial match between the two', () => {
    const score = tokenOverlap(
      'we will review your refund and reply shortly',
      'we will review your refund request within three working days',
    );

    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });

  it('treats a reply that shares most of the reference as a cosmetic edit', () => {
    expect(
      isCosmeticEdit(
        'we will review your refund request and reply within three working days',
        'we will review your refund request and reply within three working days.',
      ),
    ).toBe(true);
  });

  it('treats a reply that says something else as more than a cosmetic edit', () => {
    expect(
      isCosmeticEdit(
        'the module is available in the materials section of the course page',
        'we will review your refund request and reply within three working days',
      ),
    ).toBe(false);
  });
});
