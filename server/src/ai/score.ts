import type { SampleEntry } from './sample-set.ts';

export const OVERALL_TARGET = 0.85;
export const PER_CATEGORY_TARGET = 0.75;

export type ClassificationOutcome = {
  entry: SampleEntry;
  predictedCategory: string | null;
  categoryCorrect: boolean;
  answerableCorrect: boolean | null;
  replyOverlap: number | null;
  cosmeticEdit: boolean | null;
  failure: string | null;
};

export type CategoryScore = {
  category: string;
  total: number;
  correct: number;
  percentage: number;
  meetsTarget: boolean;
};

export type ScoreReport = {
  total: number;
  failed: number;
  classification: {
    correct: number;
    percentage: number;
    meetsTarget: boolean;
  };
  answerable: {
    scored: number;
    correct: number;
    percentage: number | null;
    meetsTarget: boolean;
  };
  replyQuality: {
    scored: number;
    sentUnchanged: number;
    cosmeticEdits: number;
    percentage: number | null;
    meetsTarget: boolean;
  };
  byCategory: CategoryScore[];
  meetsOverallTarget: boolean;
  categoriesBelowTarget: string[];
};

export function scoreOutcomes(outcomes: ClassificationOutcome[]): ScoreReport {
  const scored = outcomes.filter((outcome) => outcome.failure === null);

  const categoryCorrect = scored.filter((outcome) => outcome.categoryCorrect).length;

  const answerableScored = scored.filter((outcome) => outcome.answerableCorrect !== null);
  const answerableCorrect = answerableScored.filter(
    (outcome) => outcome.answerableCorrect === true,
  ).length;

  const replyScored = scored.filter((outcome) => outcome.replyOverlap !== null);
  const cosmeticEdits = replyScored.filter((outcome) => outcome.cosmeticEdit === true).length;

  const categories = new Map<string, { total: number; correct: number }>();
  for (const outcome of scored) {
    const key = outcome.entry.expectedCategory;
    const bucket = categories.get(key) ?? { total: 0, correct: 0 };
    bucket.total += 1;
    if (outcome.categoryCorrect) bucket.correct += 1;
    categories.set(key, bucket);
  }

  const byCategory: CategoryScore[] = [...categories.entries()]
    .map(([category, bucket]) => {
      const percentage = bucket.total === 0 ? 0 : bucket.correct / bucket.total;
      return {
        category,
        total: bucket.total,
        correct: bucket.correct,
        percentage,
        meetsTarget: percentage >= PER_CATEGORY_TARGET,
      };
    })
    .toSorted((a, b) => a.percentage - b.percentage);

  const classificationPercentage = scored.length === 0 ? 0 : categoryCorrect / scored.length;

  const answerablePercentage =
    answerableScored.length === 0 ? null : answerableCorrect / answerableScored.length;

  const replyPercentage = replyScored.length === 0 ? null : cosmeticEdits / replyScored.length;

  const categoriesBelowTarget = byCategory
    .filter((score) => !score.meetsTarget)
    .map((score) => score.category);

  return {
    total: outcomes.length,
    failed: outcomes.length - scored.length,
    classification: {
      correct: categoryCorrect,
      percentage: classificationPercentage,
      meetsTarget: classificationPercentage >= OVERALL_TARGET,
    },
    answerable: {
      scored: answerableScored.length,
      correct: answerableCorrect,
      percentage: answerablePercentage,
      meetsTarget: answerablePercentage === null ? false : answerablePercentage >= OVERALL_TARGET,
    },
    replyQuality: {
      scored: replyScored.length,
      sentUnchanged: 0,
      cosmeticEdits,
      percentage: replyPercentage,
      meetsTarget: replyPercentage === null ? false : replyPercentage >= OVERALL_TARGET,
    },
    byCategory,
    meetsOverallTarget: classificationPercentage >= OVERALL_TARGET,
    categoriesBelowTarget,
  };
}

export function formatPercentage(value: number | null): string {
  if (value === null) return 'n/a';
  return `${(value * 100).toFixed(1)}%`;
}
