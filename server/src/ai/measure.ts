import { z } from 'zod/v4';
import { completeWithClaude, type ClaudeResult } from './claude.ts';
import {
  buildClassificationPrompt,
  CLASSIFICATION_SYSTEM_PROMPT,
  ClassificationSchema,
} from './classify-prompt.ts';
import {
  buildSuggestionPrompt,
  SUGGESTION_SYSTEM_PROMPT,
  SuggestionSchema,
  type SuggestionArticle,
} from './suggest-reply-prompt.ts';
import { isAnswerable, resolveCitedArticles } from './suggest-reply.ts';
import { isCosmeticEdit, tokenOverlap, type SampleEntry } from './sample-set.ts';
import type { ClassificationOutcome } from './score.ts';

export type ClassificationRunner = (prompt: string) => Promise<ClaudeResult<unknown>>;

export type SuggestionRunner = (request: {
  subject: string;
  body: string;
  articles: SuggestionArticle[];
}) => Promise<ClaudeResult<unknown>>;

export const claudeClassificationRunner: ClassificationRunner = async (prompt) =>
  completeWithClaude({
    system: CLASSIFICATION_SYSTEM_PROMPT,
    prompt,
    schema: ClassificationSchema,
  });

export const claudeSuggestionRunner: SuggestionRunner = async ({ subject, body, articles }) =>
  completeWithClaude({
    systemBlocks: [
      {
        type: 'text',
        text: SUGGESTION_SYSTEM_PROMPT,
        cache_control: { type: 'ephemeral' },
      },
    ],
    prompt: buildSuggestionPrompt({ subject, body }, articles),
    schema: SuggestionSchema,
  });

export type MeasureOptions = {
  classify: ClassificationRunner;
  suggest: SuggestionRunner;
  articles: SuggestionArticle[];
};

export async function measureEntry(
  entry: SampleEntry,
  options: MeasureOptions,
): Promise<ClassificationOutcome> {
  const classification = await options.classify(
    buildClassificationPrompt({ subject: entry.subject, body: entry.body }),
  );

  if (!classification.ok) {
    return {
      entry,
      predictedCategory: null,
      categoryCorrect: false,
      answerableCorrect: null,
      replyOverlap: null,
      cosmeticEdit: null,
      failure: classification.message,
    };
  }

  const classified = classification.data as { category: string };

  const suggestion = await options.suggest({
    subject: entry.subject,
    body: entry.body,
    articles: options.articles,
  });

  if (!suggestion.ok) {
    return {
      entry,
      predictedCategory: classified.category,
      categoryCorrect: classified.category === entry.expectedCategory,
      answerableCorrect: null,
      replyOverlap: null,
      cosmeticEdit: null,
      failure: suggestion.message,
    };
  }

  const drafted = suggestion.data as {
    body: string;
    answerable: boolean;
    citedArticleIds: string[];
  };

  const { valid } = resolveCitedArticles(
    drafted.citedArticleIds ?? [],
    options.articles.map((article) => article.id),
  );

  const answerable = isAnswerable(drafted.answerable, valid);

  const overlap = entry.referenceAnswer ? tokenOverlap(drafted.body, entry.referenceAnswer) : null;

  return {
    entry,
    predictedCategory: classified.category,
    categoryCorrect: classified.category === entry.expectedCategory,
    answerableCorrect: answerable === entry.expectedAnswerable,
    replyOverlap: overlap,
    cosmeticEdit: overlap === null ? null : isCosmeticEdit(drafted.body, entry.referenceAnswer!),
    failure: null,
  };
}

export async function measureAll(
  entries: SampleEntry[],
  options: MeasureOptions,
  concurrency = 4,
): Promise<ClassificationOutcome[]> {
  const batches: SampleEntry[][] = [];

  for (let index = 0; index < entries.length; index += concurrency) {
    batches.push(entries.slice(index, index + concurrency));
  }

  const outcomes: ClassificationOutcome[] = [];

  const measureBatches = async (remaining: SampleEntry[][]): Promise<void> => {
    const [batch, ...rest] = remaining;
    if (!batch) return;

    const measured = await Promise.all(batch.map((entry) => measureEntry(entry, options)));
    outcomes.push(...measured);

    await measureBatches(rest);
  };

  await measureBatches(batches);

  return outcomes;
}

export const MeasurementSchema = ClassificationSchema.extend({
  body: z.string().optional(),
});
