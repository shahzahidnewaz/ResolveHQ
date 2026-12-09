import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod/v4';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';

export type ClaudeFailureKind =
  | 'not_configured'
  | 'refusal'
  | 'rate_limited'
  | 'timeout'
  | 'overloaded'
  | 'authentication'
  | 'invalid_request'
  | 'network'
  | 'unknown';

export type ClaudeUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
};

export type ClaudeSuccess<T> = {
  ok: true;
  data: T;
  usage: ClaudeUsage;
  model: string;
  stopReason: string | null;
};

export type ClaudeFailure = {
  ok: false;
  kind: ClaudeFailureKind;
  message: string;
  retryable: boolean;
  usage?: ClaudeUsage;
  model?: string;
};

export type ClaudeResult<T> = ClaudeSuccess<T> | ClaudeFailure;

export type ClaudeRequest<T> = {
  system?: string;
  systemBlocks?: SystemBlock[];
  prompt: string;
  schema: z.ZodType<T>;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  cacheControl?: { type: 'ephemeral' };
};

export type SystemBlock = {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
};

export type ClaudeTransport = {
  complete<T>(request: ClaudeRequest<T>): Promise<ClaudeResult<T>>;
};

export const DEFAULT_MAX_TOKENS = 2_000;

let cachedClient: Anthropic | null = null;

function getClient(): Anthropic {
  if (cachedClient) {
    return cachedClient;
  }

  cachedClient = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    timeout: env.ANTHROPIC_TIMEOUT_MS,
    maxRetries: env.ANTHROPIC_MAX_RETRIES,
  });

  return cachedClient;
}

export function resetClaudeClient(): void {
  cachedClient = null;
}

function classify(error: unknown): ClaudeFailure {
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return {
      ok: false,
      kind: 'timeout',
      message: 'Claude did not respond in time',
      retryable: true,
    };
  }

  if (error instanceof Anthropic.APIConnectionError) {
    return {
      ok: false,
      kind: 'network',
      message: 'Claude could not be reached',
      retryable: true,
    };
  }

  if (error instanceof Anthropic.AuthenticationError) {
    return {
      ok: false,
      kind: 'authentication',
      message: 'The Claude API key was rejected',
      retryable: false,
    };
  }

  if (error instanceof Anthropic.RateLimitError) {
    return {
      ok: false,
      kind: 'rate_limited',
      message: 'Claude is rate limiting the request',
      retryable: true,
    };
  }

  if (error instanceof Anthropic.OverloadedError) {
    return {
      ok: false,
      kind: 'overloaded',
      message: 'Claude is temporarily overloaded',
      retryable: true,
    };
  }

  if (error instanceof Anthropic.BadRequestError) {
    return {
      ok: false,
      kind: 'invalid_request',
      message: 'Claude rejected the request',
      retryable: false,
    };
  }

  if (error instanceof Anthropic.APIError) {
    return {
      ok: false,
      kind: 'unknown',
      message: `Claude returned an error (${error.status ?? 'unknown'})`,
      retryable: (error.status ?? 500) >= 500,
    };
  }

  return {
    ok: false,
    kind: 'unknown',
    message: 'Claude failed for an unknown reason',
    retryable: false,
  };
}

function readUsage(usage: {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number | null;
  cache_creation_input_tokens: number | null;
}): ClaudeUsage {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
  };
}

export async function completeWithClaude<T>(
  request: ClaudeRequest<T>,
  client: Anthropic = getClient(),
): Promise<ClaudeResult<T>> {
  if (!env.ANTHROPIC_API_KEY) {
    return {
      ok: false,
      kind: 'not_configured',
      message: 'ANTHROPIC_API_KEY is not configured',
      retryable: false,
    };
  }

  const model = request.model ?? env.ANTHROPIC_MODEL;

  try {
    const response = await client.messages.parse({
      model,
      max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      ...(request.system
        ? { system: request.system }
        : request.systemBlocks
          ? { system: request.systemBlocks }
          : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      messages: [{ role: 'user', content: request.prompt }],
      output_config: {
        format: zodOutputFormat(request.schema),
      },
    });

    const usage = readUsage(response.usage);

    if (response.stop_reason === 'refusal') {
      const details = response.stop_details;

      logger.error('claude refused the request', {
        model,
        category: details?.category ?? null,
      });

      return {
        ok: false,
        kind: 'refusal',
        message: details?.explanation ?? 'Claude declined to answer this request',
        retryable: false,
        usage,
        model,
      };
    }

    if (response.stop_reason === 'model_context_window_exceeded') {
      return {
        ok: false,
        kind: 'invalid_request',
        message: 'The request was too long for the model',
        retryable: false,
        usage,
        model,
      };
    }

    if (response.stop_reason === 'max_tokens') {
      return {
        ok: false,
        kind: 'unknown',
        message: 'Claude stopped before producing a complete answer',
        retryable: false,
        usage,
        model,
      };
    }

    if (response.parsed_output === null) {
      return {
        ok: false,
        kind: 'unknown',
        message: 'Claude did not return a structured answer',
        retryable: false,
        usage,
        model,
      };
    }

    return {
      ok: true,
      data: response.parsed_output,
      usage,
      model,
      stopReason: response.stop_reason,
    };
  } catch (error) {
    const failure = classify(error);

    logger.error('the claude request failed', {
      model,
      kind: failure.kind,
      message: failure.message,
    });

    return failure;
  }
}

export const claudeTransport: ClaudeTransport = {
  complete: (request) => completeWithClaude(request),
};
