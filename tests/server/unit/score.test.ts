import { describe, expect, it } from 'vitest';
import {
  formatPercentage,
  OVERALL_TARGET,
  PER_CATEGORY_TARGET,
  scoreOutcomes,
  type ClassificationOutcome,
} from '../../../server/src/ai/score.ts';
import type { SampleEntry } from '../../../server/src/ai/sample-set.ts';

function entry(expectedCategory: string): SampleEntry {
  return {
    subject: 'A subject',
    body: 'A body',
    expectedCategory: expectedCategory as SampleEntry['expectedCategory'],
    expectedAnswerable: true,
    referenceAnswer: 'A reference answer',
  };
}

function outcome(
  expectedCategory: string,
  overrides: Partial<ClassificationOutcome> = {},
): ClassificationOutcome {
  return {
    entry: entry(expectedCategory),
    predictedCategory: expectedCategory,
    categoryCorrect: true,
    answerableCorrect: true,
    replyOverlap: 1,
    cosmeticEdit: true,
    failure: null,
    ...overrides,
  };
}

describe('the quality score', () => {
  it('passes when every sample is correct', () => {
    const report = scoreOutcomes([
      outcome('RefundRequest'),
      outcome('GeneralQuestion'),
      outcome('TechnicalQuestion'),
    ]);

    expect(report.classification.meetsTarget).toBe(true);
    expect(report.classification.percentage).toBe(1);
    expect(report.categoriesBelowTarget).toEqual([]);
    expect(report.meetsOverallTarget).toBe(true);
  });

  it('fails when the overall accuracy is below the target', () => {
    const outcomes = Array.from({ length: 20 }, () =>
      outcome('GeneralQuestion', { categoryCorrect: false, predictedCategory: 'RefundRequest' }),
    );

    const report = scoreOutcomes(outcomes);

    expect(report.classification.percentage).toBe(0);
    expect(report.classification.meetsTarget).toBe(false);
    expect(report.meetsOverallTarget).toBe(false);
  });

  it('fails when one category falls below its own target', () => {
    const outcomes = [
      ...Array.from({ length: 10 }, () => outcome('GeneralQuestion')),
      outcome('RefundRequest', { categoryCorrect: false, predictedCategory: 'GeneralQuestion' }),
    ];

    const report = scoreOutcomes(outcomes);

    expect(report.classification.meetsTarget).toBe(true);
    expect(report.categoriesBelowTarget).toEqual(['RefundRequest']);
    expect(report.byCategory.find((score) => score.category === 'RefundRequest')!.meetsTarget).toBe(
      false,
    );
  });

  it('leaves a failed sample out of the counts', () => {
    const report = scoreOutcomes([
      outcome('GeneralQuestion'),
      outcome('GeneralQuestion', { failure: 'the model timed out' }),
    ]);

    expect(report.total).toBe(2);
    expect(report.failed).toBe(1);
    expect(report.classification.correct).toBe(1);
    expect(report.classification.percentage).toBe(1);
  });

  it('scores the answerable flag only where it was measured', () => {
    const report = scoreOutcomes([
      outcome('GeneralQuestion', { answerableCorrect: true }),
      outcome('GeneralQuestion', { answerableCorrect: null }),
    ]);

    expect(report.answerable.scored).toBe(1);
    expect(report.answerable.percentage).toBe(1);
  });

  it('does not score the reply quality when there is no reference answer', () => {
    const report = scoreOutcomes([
      outcome('GeneralQuestion', { replyOverlap: null, cosmeticEdit: null }),
    ]);

    expect(report.replyQuality.scored).toBe(0);
    expect(report.replyQuality.percentage).toBeNull();
    expect(report.replyQuality.meetsTarget).toBe(false);
  });

  it('reports the categories with the lowest accuracy first', () => {
    const outcomes = [
      outcome('GeneralQuestion'),
      outcome('RefundRequest', { categoryCorrect: false, predictedCategory: 'GeneralQuestion' }),
    ];

    const report = scoreOutcomes(outcomes);

    expect(report.byCategory[0]!.category).toBe('RefundRequest');
  });
});

describe('the percentage formatting', () => {
  it('formats a value as a percentage', () => {
    expect(formatPercentage(0.855)).toBe('85.5%');
  });

  it('reports a missing value', () => {
    expect(formatPercentage(null)).toBe('n/a');
  });
});

describe('the targets', () => {
  it('holds the Phase 6 thresholds', () => {
    expect(OVERALL_TARGET).toBe(0.85);
    expect(PER_CATEGORY_TARGET).toBe(0.75);
  });
});
