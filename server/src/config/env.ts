import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),

  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    message: 'DATABASE_URL must be a postgres:// connection string',
  }),

  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  BETTER_AUTH_URL: z.url().default('http://localhost:3000'),

  BETTER_AUTH_FORCE_ORIGIN_CHECK: z.enum(['true', 'false']).optional(),

  SEED_ADMIN_EMAIL: z.email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(8).optional(),

  POSTMARK_SERVER_TOKEN: z.string().optional(),
  POSTMARK_INBOUND_USERNAME: z.string().min(1).optional(),
  POSTMARK_INBOUND_PASSWORD: z.string().min(1).optional(),
  POSTMARK_FROM_EMAIL: z.email().optional(),
  POSTMARK_REPLY_TO: z.email().optional(),
  POSTMARK_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  ANTHROPIC_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  ANTHROPIC_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(2),
  ANTHROPIC_STUB: z.enum(['true', 'false']).optional(),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_SUGGESTION: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_REPLY: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_WEBHOOK: z.coerce.number().int().positive().default(120),

  TRUST_PROXY: z.enum(['true', 'false']).optional(),

  CLIENT_DIST_PATH: z.string().optional(),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
}).superRefine((values, ctx) => {
  if (values.NODE_ENV !== 'production') return;

  const inboundConfigured = Boolean(
    values.POSTMARK_INBOUND_USERNAME && values.POSTMARK_INBOUND_PASSWORD,
  );

  if (!inboundConfigured) {
    ctx.addIssue({
      code: 'custom',
      path: ['POSTMARK_INBOUND_USERNAME'],
      message:
        'POSTMARK_INBOUND_USERNAME and POSTMARK_INBOUND_PASSWORD are required in production',
    });
  }
});

type Env = z.infer<typeof envSchema>;

const TEST_DEFAULTS = {
  DATABASE_URL: 'postgres://resolvehq:resolvehq@localhost:5432/resolvehq',
  BETTER_AUTH_SECRET: 'test-secret-value-that-is-at-least-32-chars-long',
  BETTER_AUTH_URL: 'http://localhost:3000',
} as const;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const isTest = source.NODE_ENV === 'test';

  const parsed = envSchema.safeParse(isTest ? { ...TEST_DEFAULTS, ...source } : source);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  return parsed.data;
}

export const env = loadEnv();
