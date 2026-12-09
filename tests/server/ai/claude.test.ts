import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod/v4';
import { env } from '../../../server/src/config/env.ts';
import { completeWithClaude } from '../../../server/src/ai/claude.ts';

const Schema = z.object({
  category: z.string(),
  confidence: z.number(),
});

const originalKey = env.ANTHROPIC_API_KEY;
const originalModel = env.ANTHROPIC_MODEL;

let client: Anthropic;
let originalParse: typeof client.messages.parse;

function stubParse(implementation: (...args: never[]) => Promise<unknown>) {
  client.messages.parse = implementation as unknown as typeof client.messages.parse;
}

function usage(
  overrides: Partial<{
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number | null;
    cache_creation_input_tokens: number | null;
  }> = {},
) {
  return {
    input_tokens: 120,
    output_tokens: 40,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    ...overrides,
  };
}

beforeEach(() => {
  env.ANTHROPIC_API_KEY = 'test-key';
  env.ANTHROPIC_MODEL = 'claude-opus-5-5';
  client = new Anthropic({ apiKey: 'test-key' });
  originalParse = client.messages.parse.bind(client.messages);
});

afterEach(() => {
  client.messages.parse = originalParse;
  env.ANTHROPIC_API_KEY = originalKey;
  env.ANTHROPIC_MODEL = originalModel;
});

describe('completeWithClaude', () => {
  it('returns the parsed output on success', async () => {
    stubParse(async () => ({
      parsed_output: { category: 'TechnicalQuestion', confidence: 0.9 },
      usage: usage(),
      stop_reason: 'end_turn',
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(true);

    if (!result.ok) return;

    expect(result.data).toEqual({
      category: 'TechnicalQuestion',
      confidence: 0.9,
    });
    expect(result.usage.inputTokens).toBe(120);
    expect(result.usage.outputTokens).toBe(40);
    expect(result.model).toBe('claude-opus-5-5');
  });

  it('reports the token usage from a cached request', async () => {
    stubParse(async () => ({
      parsed_output: { category: 'GeneralQuestion', confidence: 0.5 },
      usage: usage({
        input_tokens: 10,
        output_tokens: 20,
        cache_read_input_tokens: 5000,
        cache_creation_input_tokens: 300,
      }),
      stop_reason: 'end_turn',
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(true);

    if (!result.ok) return;

    expect(result.usage.cacheReadTokens).toBe(5000);
    expect(result.usage.cacheCreationTokens).toBe(300);
  });

  it('sends the system prompt, the prompt and the schema', async () => {
    let captured: Record<string, unknown> = {};

    stubParse(async (params: never) => {
      captured = params as unknown as Record<string, unknown>;
      return {
        parsed_output: { category: 'GeneralQuestion', confidence: 0.5 },
        usage: usage(),
        stop_reason: 'end_turn',
        model: 'claude-opus-5-5',
      };
    });

    await completeWithClaude(
      {
        system: 'You classify support tickets.',
        prompt: 'Classify this ticket.',
        schema: Schema,
        model: 'claude-haiku-5-5',
      },
      client,
    );

    expect(captured.system).toBe('You classify support tickets.');
    expect(captured.model).toBe('claude-haiku-5-5');
    expect(captured.max_tokens).toBe(2_000);
    expect(captured.messages).toEqual([{ role: 'user', content: 'Classify this ticket.' }]);
    expect(captured.output_config).toBeDefined();
  });

  it('reports a refusal as its own failure kind', async () => {
    stubParse(async () => ({
      parsed_output: null,
      usage: usage(),
      stop_reason: 'refusal',
      stop_details: {
        type: 'refusal',
        category: 'general_harms',
        explanation: 'The content fell outside the allowed policy.',
      },
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('refusal');
    expect(result.retryable).toBe(false);
    expect(result.message).toContain('outside the allowed policy');
  });

  it('reports a refusal with no explanation still as a refusal', async () => {
    stubParse(async () => ({
      parsed_output: null,
      usage: usage(),
      stop_reason: 'refusal',
      stop_details: null,
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('refusal');
    expect(result.message).toBe('Claude declined to answer this request');
  });

  it('fails when the model stops at the token limit', async () => {
    stubParse(async () => ({
      parsed_output: null,
      usage: usage(),
      stop_reason: 'max_tokens',
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('unknown');
    expect(result.message).toContain('complete answer');
  });

  it('fails when the context window is exceeded', async () => {
    stubParse(async () => ({
      parsed_output: null,
      usage: usage(),
      stop_reason: 'model_context_window_exceeded',
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('invalid_request');
    expect(result.message).toContain('too long');
  });

  it('fails when no structured answer comes back', async () => {
    stubParse(async () => ({
      parsed_output: null,
      usage: usage(),
      stop_reason: 'end_turn',
      model: 'claude-opus-5-5',
    }));

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('unknown');
    expect(result.message).toContain('structured answer');
  });

  it('reports a rate limit as retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.RateLimitError(429, undefined, 'slow down', new Headers());
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('rate_limited');
    expect(result.retryable).toBe(true);
  });

  it('reports a timeout as retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.APIConnectionTimeoutError({ message: 'timed out' });
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('timeout');
    expect(result.retryable).toBe(true);
  });

  it('reports an overloaded API as retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.OverloadedError(529, undefined, 'overloaded', new Headers());
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('overloaded');
    expect(result.retryable).toBe(true);
  });

  it('reports a rejected API key as not retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.AuthenticationError(401, undefined, 'bad key', new Headers());
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('authentication');
    expect(result.retryable).toBe(false);
  });

  it('reports a bad request as not retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.BadRequestError(400, undefined, 'bad request', new Headers());
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('invalid_request');
    expect(result.retryable).toBe(false);
  });

  it('reports a network failure as retryable', async () => {
    stubParse(async () => {
      throw new Anthropic.APIConnectionError({ message: 'no network' });
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('network');
    expect(result.retryable).toBe(true);
  });

  it('fails without calling the API when the key is missing', async () => {
    env.ANTHROPIC_API_KEY = '';

    let called = false;
    stubParse(async () => {
      called = true;
      return {
        parsed_output: { category: 'GeneralQuestion', confidence: 0.5 },
        usage: usage(),
        stop_reason: 'end_turn',
        model: 'claude-opus-5-5',
      };
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('not_configured');
    expect(result.retryable).toBe(false);
    expect(called).toBe(false);
  });

  it('does not throw when the SDK raises an unexpected error', async () => {
    stubParse(async () => {
      throw new Error('the ticket body leaked into the error');
    });

    const result = await completeWithClaude(
      { prompt: 'Classify this ticket.', schema: Schema },
      client,
    );

    expect(result.ok).toBe(false);

    if (result.ok) return;

    expect(result.kind).toBe('unknown');
    expect(result.message).not.toContain('the ticket body leaked into the error');
    expect(result.message).toBe('Claude failed for an unknown reason');
  });
});
