import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../../server/src/config/env.ts';

describe('loadEnv', () => {
  it('falls back to test defaults when NODE_ENV is test', () => {
    const env = loadEnv({ NODE_ENV: 'test' });

    expect(env.DATABASE_URL).toBe('postgres://resolvehq:resolvehq@localhost:5432/resolvehq');
    expect(env.BETTER_AUTH_SECRET).toBe('test-secret-value-that-is-at-least-32-chars-long');
  });

  it('lets real values override the test defaults', () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://other:other@localhost:5432/other',
    });

    expect(env.DATABASE_URL).toBe('postgres://other:other@localhost:5432/other');
  });

  it('fails loudly outside test mode when required values are missing', () => {
    expect(() => loadEnv({ NODE_ENV: 'development' })).toThrow(/Invalid environment configuration/);
  });

  it('rejects a non-postgres database url', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://localhost:3306/db',
        BETTER_AUTH_SECRET: 'x'.repeat(32),
      }),
    ).toThrow(/postgres/);
  });

  it('rejects a secret that is too short', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://localhost:5432/db',
        BETTER_AUTH_SECRET: 'too-short',
      }),
    ).toThrow(/32 characters/);
  });

  it('rejects a blank inbound username', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://localhost:5432/db',
        BETTER_AUTH_SECRET: 'x'.repeat(32),
        POSTMARK_INBOUND_USERNAME: '',
        POSTMARK_INBOUND_PASSWORD: 'password',
      }),
    ).toThrow(/POSTMARK_INBOUND_USERNAME/);
  });

  it('rejects a blank inbound password', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://localhost:5432/db',
        BETTER_AUTH_SECRET: 'x'.repeat(32),
        POSTMARK_INBOUND_USERNAME: 'user',
        POSTMARK_INBOUND_PASSWORD: '',
      }),
    ).toThrow(/POSTMARK_INBOUND_PASSWORD/);
  });

  it('requires the inbound credentials in production', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://localhost:5432/db',
        BETTER_AUTH_SECRET: 'x'.repeat(32),
      }),
    ).toThrow(/required in production/);
  });

  it('accepts a production config with the inbound credentials set', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://localhost:5432/db',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
      POSTMARK_INBOUND_USERNAME: 'user',
      POSTMARK_INBOUND_PASSWORD: 'password',
    });

    expect(env.POSTMARK_INBOUND_USERNAME).toBe('user');
  });
});
