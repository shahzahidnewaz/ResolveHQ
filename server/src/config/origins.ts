import { env } from './env.ts';

export function parseOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const allowedOrigins = parseOrigins(env.CORS_ORIGIN);
