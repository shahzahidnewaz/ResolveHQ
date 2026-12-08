// Tests run against a real database — the same Postgres the app uses. The
// unit tests in `tests/unit` need no database, but the API tests do, and a
// mocked database would let a broken migration pass CI.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://resolvehq:resolvehq@localhost:5432/resolvehq';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-value-that-is-at-least-32-chars-long';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.LOG_LEVEL ??= 'error';
