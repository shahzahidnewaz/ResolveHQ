import { REPO_ROOT } from './load-env.ts';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { prisma } from '../src/db/prisma.ts';
import { env } from '../src/config/env.ts';
import {
  claudeClassificationRunner,
  claudeSuggestionRunner,
  measureAll,
} from '../src/ai/measure.ts';
import { parseSampleSet } from '../src/ai/sample-set.ts';
import { formatPercentage, scoreOutcomes } from '../src/ai/score.ts';
import type { SuggestionArticle } from '../src/ai/suggest-reply-prompt.ts';

const DEFAULT_SAMPLE_PATH = path.join(REPO_ROOT, 'fixtures', 'classification-set.jsonl');

const MAX_ARTICLE_CONTENT_LENGTH = 8_000;

function readSamplePath(): string {
  const fromArgs = process.argv.find((arg) => arg.startsWith('--samples='));
  if (fromArgs) {
    const given = fromArgs.slice('--samples='.length);
    return path.isAbsolute(given) ? given : path.resolve(REPO_ROOT, given);
  }

  return DEFAULT_SAMPLE_PATH;
}

async function loadArticles(): Promise<SuggestionArticle[]> {
  const articles = await prisma.knowledgeArticle.findMany({
    orderBy: { title: 'asc' },
    select: { id: true, title: true, content: true },
  });

  return articles.map((article) => ({
    id: article.id,
    title: article.title,
    content: article.content.slice(0, MAX_ARTICLE_CONTENT_LENGTH),
  }));
}

function printExample(): void {
  console.error('Create the file with one JSON object per line:');
  console.error('');
  console.error(
    JSON.stringify(
      {
        subject: 'The subject of the email',
        body: 'The body of the email',
        expectedCategory: 'RefundRequest',
        expectedAnswerable: true,
        referenceAnswer: 'A reply that answers the email',
      },
      null,
      2,
    ),
  );
  console.error('');
  console.error('expectedCategory is one of GeneralQuestion, TechnicalQuestion, RefundRequest.');
  console.error('referenceAnswer is optional; without it the reply quality is not scored.');
}

async function main() {
  const samplePath = readSamplePath();

  if (!existsSync(samplePath)) {
    console.error(`The labelled sample set is missing: ${samplePath}`);
    console.error('');
    printExample();
    process.exitCode = 1;
    return;
  }

  if (!env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set, so there is nothing to measure against.');
    process.exitCode = 1;
    return;
  }

  if (env.ANTHROPIC_STUB === 'true') {
    console.error('ANTHROPIC_STUB is true, so the answers would come from the stub.');
    console.error('Measuring the stub tells you nothing about Claude. Set ANTHROPIC_STUB=false.');
    process.exitCode = 1;
    return;
  }

  const content = await readFile(samplePath, 'utf8');
  const parsed = parseSampleSet(content);

  if (!parsed.ok) {
    console.error('The labelled sample set could not be read:');
    for (const failure of parsed.failures) {
      console.error(`  line ${failure.line}: ${failure.reason}`);
    }
    process.exitCode = 1;
    return;
  }

  if (parsed.entries.length === 0) {
    console.error(`The labelled sample set is empty: ${samplePath}`);
    process.exitCode = 1;
    return;
  }

  const articles = await loadArticles();

  if (articles.length === 0) {
    console.error('The knowledge base is empty, so no reply can be suggested.');
    console.error('Run `bun run db:seed` to load the sample articles.');
    process.exitCode = 1;
    return;
  }

  console.log(`Measuring ${parsed.entries.length} samples from ${samplePath}`);
  console.log('');

  const outcomes = await measureAll(parsed.entries, {
    classify: claudeClassificationRunner,
    suggest: claudeSuggestionRunner,
    articles,
  });

  for (const [index, outcome] of outcomes.entries()) {
    const mark = outcome.failure === null ? 'ok' : 'failed';
    console.log(`  ${index + 1}/${outcomes.length} ${outcome.entry.expectedCategory} (${mark})`);
  }

  const report = scoreOutcomes(outcomes);

  console.log('');
  console.log('Results');
  console.log('-------');
  console.log(`Samples:            ${report.total}`);
  console.log(`Failures:           ${report.failed}`);
  console.log(
    `Classification:     ${report.classification.correct}/${report.total} ` +
      `(${formatPercentage(report.classification.percentage)}) ` +
      `target 85% ${report.classification.meetsTarget ? 'met' : 'not met'}`,
  );
  console.log(
    `Answerable flag:    ${report.answerable.correct}/${report.answerable.scored} ` +
      `(${formatPercentage(report.answerable.percentage)}) ` +
      `target 85% ${report.answerable.meetsTarget ? 'met' : 'not met'}`,
  );
  console.log(
    `Reply quality:      ${report.replyQuality.cosmeticEdits}/${report.replyQuality.scored} ` +
      `usable unchanged or cosmetically edited ` +
      `(${formatPercentage(report.replyQuality.percentage)}) ` +
      `target 85% ${report.replyQuality.meetsTarget ? 'met' : 'not met'}`,
  );

  console.log('');
  console.log('By category');
  console.log('-----------');
  for (const score of report.byCategory) {
    console.log(
      `  ${score.category.padEnd(20)} ${score.correct}/${score.total} ` +
        `(${formatPercentage(score.percentage)}) ` +
        `target 75% ${score.meetsTarget ? 'met' : 'not met'}`,
    );
  }

  console.log('');
  console.log('Mismatches');
  console.log('----------');
  let mismatchCount = 0;
  for (const outcome of outcomes) {
    if (outcome.failure !== null) {
      console.log(`  failed: ${outcome.failure}`);
      mismatchCount += 1;
      continue;
    }

    const problems: string[] = [];
    if (!outcome.categoryCorrect) {
      problems.push(`category ${outcome.predictedCategory} != ${outcome.entry.expectedCategory}`);
    }
    if (outcome.answerableCorrect === false) {
      problems.push(`answerable != ${outcome.entry.expectedAnswerable}`);
    }
    if (outcome.cosmeticEdit === false) {
      problems.push(`reply overlap ${outcome.replyOverlap?.toFixed(2)}`);
    }

    if (problems.length > 0) {
      console.log(`  "${outcome.entry.subject}": ${problems.join('; ')}`);
      mismatchCount += 1;
    }
  }

  if (mismatchCount === 0) {
    console.log('  none');
  }

  const passed =
    report.classification.meetsTarget &&
    report.answerable.meetsTarget &&
    report.replyQuality.meetsTarget &&
    report.categoriesBelowTarget.length === 0;

  console.log('');
  console.log(passed ? 'The quality target is met.' : 'The quality target is not met.');

  if (!passed) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
