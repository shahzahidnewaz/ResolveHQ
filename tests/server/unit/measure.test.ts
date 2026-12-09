import { describe, expect, it } from 'vitest';
import { measureEntry, measureAll } from '../../../server/src/ai/measure.ts';
import { scoreOutcomes } from '../../../server/src/ai/score.ts';
import type { SampleEntry } from '../../../server/src/ai/sample-set.ts';
import type { SuggestionArticle } from '../../../server/src/ai/suggest-reply-prompt.ts';

const articles: SuggestionArticle[] = [
  {
    id: 'article-1',
    title: 'How refunds work',
    content: 'Refund requests are reviewed by the team.',
  },
];

const entry: SampleEntry = {
  subject: 'I want a refund for module 3',
  body: 'I bought module 3 and want my money back.',
  expectedCategory: 'RefundRequest',
  expectedAnswerable: true,
  referenceAnswer: 'We will review your refund request and reply within three working days.',
};

function success<T>(data: T) {
  return {
    ok: true as const,
    data,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
    model: 'stub',
    stopReason: 'end_turn',
  };
}

describe('the measurement', () => {
  it('records a correct classification and answerable flag', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () =>
        success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
      suggest: async () =>
        success({
          body: 'We will review your refund request and reply within three working days.',
          answerable: true,
          citedArticleIds: ['article-1'],
        }),
      articles,
    });

    expect(outcome.failure).toBeNull();
    expect(outcome.categoryCorrect).toBe(true);
    expect(outcome.answerableCorrect).toBe(true);
    expect(outcome.cosmeticEdit).toBe(true);
  });

  it('records a wrong classification', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () =>
        success({ category: 'GeneralQuestion', confidence: 0.5, summary: 'A question' }),
      suggest: async () =>
        success({ body: 'A reply', answerable: true, citedArticleIds: ['article-1'] }),
      articles,
    });

    expect(outcome.categoryCorrect).toBe(false);
    expect(outcome.predictedCategory).toBe('GeneralQuestion');
  });

  it('treats a draft that cites no article as unanswered', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () =>
        success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
      suggest: async () => success({ body: 'A reply', answerable: true, citedArticleIds: [] }),
      articles,
    });

    expect(outcome.answerableCorrect).toBe(false);
  });

  it('treats a citation that does not resolve as unanswered', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () =>
        success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
      suggest: async () =>
        success({ body: 'A reply', answerable: true, citedArticleIds: ['article-999'] }),
      articles,
    });

    expect(outcome.answerableCorrect).toBe(false);
  });

  it('records a classification failure without scoring it', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () => ({
        ok: false as const,
        kind: 'timeout' as const,
        message: 'Claude did not respond in time',
        retryable: true,
      }),
      suggest: async () =>
        success({ body: 'A reply', answerable: true, citedArticleIds: ['article-1'] }),
      articles,
    });

    expect(outcome.failure).toBe('Claude did not respond in time');
    expect(outcome.answerableCorrect).toBeNull();
    expect(outcome.replyOverlap).toBeNull();
  });

  it('records a suggestion failure without scoring the answerable flag', async () => {
    const outcome = await measureEntry(entry, {
      classify: async () =>
        success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
      suggest: async () => ({
        ok: false as const,
        kind: 'overloaded' as const,
        message: 'Claude is temporarily overloaded',
        retryable: true,
      }),
      articles,
    });

    expect(outcome.failure).toBe('Claude is temporarily overloaded');
    expect(outcome.categoryCorrect).toBe(true);
    expect(outcome.answerableCorrect).toBeNull();
  });

  it('leaves the reply quality unscored when there is no reference answer', async () => {
    const outcome = await measureEntry(
      { ...entry, referenceAnswer: undefined },
      {
        classify: async () =>
          success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
        suggest: async () =>
          success({
            body: 'We will review your refund request and reply within three working days.',
            answerable: true,
            citedArticleIds: ['article-1'],
          }),
        articles,
      },
    );

    expect(outcome.replyOverlap).toBeNull();
    expect(outcome.cosmeticEdit).toBeNull();
  });

  it('scores a whole set that reaches the target', async () => {
    const outcomes = await measureAll(
      Array.from({ length: 4 }, () => entry),
      {
        classify: async () =>
          success({ category: 'RefundRequest', confidence: 0.9, summary: 'A refund request' }),
        suggest: async () =>
          success({
            body: 'We will review your refund request and reply within three working days.',
            answerable: true,
            citedArticleIds: ['article-1'],
          }),
        articles,
      },
    );

    const report = scoreOutcomes(outcomes);

    expect(report.classification.meetsTarget).toBe(true);
    expect(report.answerable.meetsTarget).toBe(true);
    expect(report.replyQuality.meetsTarget).toBe(true);
    expect(report.categoriesBelowTarget).toEqual([]);
  });

  it('reports a set that does not reach the target', async () => {
    const outcomes = await measureAll([entry], {
      classify: async () =>
        success({ category: 'GeneralQuestion', confidence: 0.5, summary: 'A question' }),
      suggest: async () =>
        success({ body: 'Something else entirely', answerable: false, citedArticleIds: [] }),
      articles,
    });

    const report = scoreOutcomes(outcomes);

    expect(report.classification.meetsTarget).toBe(false);
    expect(report.categoriesBelowTarget).toEqual(['RefundRequest']);
  });
});
