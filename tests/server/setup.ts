process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://resolvehq:resolvehq@localhost:5432/resolvehq';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-value-that-is-at-least-32-chars-long';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.LOG_LEVEL ??= 'error';

process.env.CORS_ORIGIN = 'http://localhost:5173';

process.env.BETTER_AUTH_FORCE_ORIGIN_CHECK = 'true';

process.env.POSTMARK_INBOUND_USERNAME ??= 'inbound-user';
process.env.POSTMARK_INBOUND_PASSWORD ??= 'inbound-password';

process.env.POSTMARK_SERVER_TOKEN = '';
process.env.POSTMARK_FROM_EMAIL ??= 'support@example.com';
process.env.POSTMARK_REPLY_TO ??= 'support@example.com';

process.env.RATE_LIMIT_WINDOW_MS ??= '60000';
process.env.RATE_LIMIT_SUGGESTION ??= '100000';
process.env.RATE_LIMIT_REPLY ??= '100000';
process.env.RATE_LIMIT_WEBHOOK ??= '100000';
