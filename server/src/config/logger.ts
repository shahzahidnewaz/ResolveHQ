import { env } from './env.ts';

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const REDACTED = '[redacted]';

const FORBIDDEN_KEYS = new Set(
  [
    'body',
    'messageBody',
    'text',
    'html',
    'textBody',
    'htmlBody',
    'strippedText',
    'strippedHtml',
    'strippedTextReply',
    'name',
    'studentName',
    'senderName',
    'fromName',
    'toName',
    'email',
    'emailAddress',
    'studentEmail',
    'from',
    'fromFull',
    'to',
    'toFull',
    'cc',
    'ccFull',
    'bcc',
    'bccFull',
    'replyTo',
    'recipient',
    'originalRecipient',
    'subject',
    'headers',
    'attachments',
    'rawEmail',
    'password',
    'token',
    'secret',
    'authorization',
    'cookie',
    'apiKey',
  ].map((key) => key.toLowerCase()),
);

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function redactText(value: string): string {
  return value.replace(EMAIL_PATTERN, REDACTED);
}

export function redact(value: unknown, seen: WeakSet<object> = new WeakSet<object>()): unknown {
  if (typeof value === 'string') {
    return redactText(value);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[circular]';
  }
  seen.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => redact(item, seen));
    }

    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
        out[key] = REDACTED;
        continue;
      }
      out[key] = redact(item, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function emit(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[env.LOG_LEVEL]) {
    return;
  }

  const record = {
    level,
    time: new Date().toISOString(),

    message: redactText(message),
    ...(context ? (redact(context) as Record<string, unknown>) : {}),
  };

  const line = JSON.stringify(record);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
};
