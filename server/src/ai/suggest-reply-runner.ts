import { env } from '../config/env.ts';
import { completeWithClaude, type ClaudeResult } from './claude.ts';
import type { SuggestionRunner } from './suggest-reply.ts';

const stubRunner: SuggestionRunner = async (request) => {
  const articleIds = [...request.prompt.matchAll(/<article id="([^"]+)">/g)].map(
    (match) => match[1]!,
  );

  return {
    ok: true,
    data: {
      body: 'You can reset your password from the sign-in page.',
      answerable: articleIds.length > 0,
      citedArticleIds: articleIds.slice(0, 1),
    },
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    },
    model: 'stub',
    stopReason: 'end_turn',
  };
};

const claudeRunner: SuggestionRunner = async (request) =>
  completeWithClaude({
    systemBlocks: request.systemBlocks,
    prompt: request.prompt,
    schema: request.schema as never,
  }) as Promise<ClaudeResult<unknown>>;

export function resolveSuggestionRunner(): SuggestionRunner {
  return env.ANTHROPIC_STUB === 'true' ? stubRunner : claudeRunner;
}
