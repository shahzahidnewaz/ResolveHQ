import { z } from 'zod/v4';
import { prisma } from '../db/prisma.ts';
import { logger } from '../config/logger.ts';
import { redactPii } from './redact.ts';
import type { ClaudeResult } from './claude.ts';
import {
  buildSuggestionPrompt,
  SUGGESTION_SYSTEM_PROMPT,
  SuggestionSchema,
  type SuggestionArticle,
} from './suggest-reply-prompt.ts';

const MAX_BODY_LENGTH = 8_000;
const MAX_ARTICLE_CONTENT_LENGTH = 8_000;

export type SuggestionRunner = (request: {
  systemBlocks: { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }[];
  prompt: string;
  schema: z.ZodType<unknown>;
}) => Promise<ClaudeResult<unknown>>;

export type SuggestionOutcome =
  | {
      ok: true;
      body: string;
      answerable: boolean;
      citedArticleIds: string[];
      model: string;
      usage: {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheCreationTokens: number;
      };
    }
  | {
      ok: false;
      kind: string;
      message: string;
      retryable: boolean;
    };

export async function loadKnowledgeArticles(): Promise<SuggestionArticle[]> {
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

export function resolveCitedArticles(
  citedArticleIds: string[],
  availableArticleIds: string[],
): { valid: string[]; unknown: string[] } {
  const available = new Set(availableArticleIds);
  const valid: string[] = [];
  const unknown: string[] = [];

  for (const id of citedArticleIds) {
    if (available.has(id)) {
      if (!valid.includes(id)) valid.push(id);
    } else if (!unknown.includes(id)) {
      unknown.push(id);
    }
  }

  return { valid, unknown };
}

export function isAnswerable(answerable: boolean, validCitedIds: string[]): boolean {
  return answerable && validCitedIds.length > 0;
}

export async function suggestReply(
  ticketId: string,
  runner: SuggestionRunner,
): Promise<SuggestionOutcome> {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: {
      messages: {
        where: { direction: 'inbound' },
        orderBy: { createdAt: 'asc' },
        select: { body: true },
      },
    },
  });

  if (!ticket) {
    return {
      ok: false,
      kind: 'not_found',
      message: `Ticket ${ticketId} does not exist`,
      retryable: false,
    };
  }

  const articles = await loadKnowledgeArticles();

  if (articles.length === 0) {
    return {
      ok: false,
      kind: 'empty_knowledge_base',
      message: 'The knowledge base has no articles to draw on',
      retryable: false,
    };
  }

  const subject = redactPii(ticket.subject, {
    studentName: ticket.studentName,
    studentEmail: ticket.studentEmail,
  });

  const body = redactPii(
    ticket.messages
      .map((message) => message.body)
      .join('\n\n')
      .slice(0, MAX_BODY_LENGTH),
    {
      studentName: ticket.studentName,
      studentEmail: ticket.studentEmail,
    },
  );

  const prompt = buildSuggestionPrompt({ subject, body }, articles);

  const result = await runner({
    systemBlocks: [
      {
        type: 'text',
        text: SUGGESTION_SYSTEM_PROMPT,
        cache_control: { type: 'ephemeral' },
      },
    ],
    prompt,
    schema: SuggestionSchema,
  });

  if (!result.ok) {
    return {
      ok: false,
      kind: result.kind,
      message: result.message,
      retryable: result.retryable,
    };
  }

  const suggestion = result.data as {
    body: string;
    answerable: boolean;
    citedArticleIds: string[];
  };

  const { valid, unknown } = resolveCitedArticles(
    suggestion.citedArticleIds ?? [],
    articles.map((article) => article.id),
  );

  if (unknown.length > 0) {
    logger.warn('the suggestion cited articles that do not exist', {
      ticketId,
      count: unknown.length,
    });
  }

  const answerable = isAnswerable(suggestion.answerable, valid);

  const replyBody = redactPii(suggestion.body, {
    studentName: ticket.studentName,
    studentEmail: ticket.studentEmail,
  });

  return {
    ok: true,
    body: replyBody,
    answerable,
    citedArticleIds: valid,
    model: result.model,
    usage: result.usage,
  };
}
