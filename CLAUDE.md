# CLAUDE.md

ResolveHQ is an AI-powered ticket management system for student support: emails become tickets, Claude classifies and summarises them, and agents reply from a knowledge base.

- Scope: [project-scope.md](project-scope.md)
- Stack and reasoning: [tech-stack.md](tech-stack.md)
- Phased tasks: [implementation-plan.md](implementation-plan.md)

## Current state

Phases 1 to 4 are done: setup, auth and user management, tickets, and email intake with the
Postmark webhook. Phase 5 (AI classification and summaries) is nearly done — the Claude client,
PII redaction, the background classification job, the two-field category rule and the summary
generation are in place, and the UI shows the pending, failed and complete states with a manual
reclassify action. Still to come in Phase 5: running the accuracy script against the live API.

Phase 6 (knowledge base and suggested replies) is built: the knowledge article model with an
admin-only CRUD API and an admin page, the Claude-backed reply suggestion with structured
output, an `answerable` flag and cited article IDs, the prompt-injection guardrails, and the
suggestion lifecycle (generate, save an edit, discard, send). The reply drafts are sent
through the pg-boss mail queue and recorded on the ticket as an outbound message. Measuring
reply quality and the answerable flag needs a real `ANTHROPIC_API_KEY`; the labelled sample
set itself is done.

Phase 7 (the dashboard) is built: `/api/dashboard/stats` returns ticket counts by status and
category, response time and suggestion usage over a chosen number of days, and the dashboard
page links each figure to the ticket list filtered the same way.

Phase 8 (deployment) has the buildable parts done: production Docker images, rate limiting,
security headers, structured logging with PII redaction, the containerised migrate step and a
CI job that smoke-tests the built image. What remains needs the deployment host and the
managed database, which are the Phase 0 decisions recorded in [tech-stack.md](tech-stack.md).

Phase 0 is now fully decided. The PII and data-handling policy is in
[docs/data-handling-policy.md](docs/data-handling-policy.md), the model IDs were re-verified on
2026-12-09, and the labelled sample set is in
[fixtures/classification-set.jsonl](fixtures/classification-set.jsonl).

## Layout

Bun workspaces:

- `server/`: Express 5 API, Prisma 7, Better Auth, pg-boss
- `client/`: React 19, Vite, Tailwind 4, TanStack Query. `/api` is proxied to the server.

## Commands

Run from the repository root. If `bun` is not found, it is in `%USERPROFILE%\.bun\bin`.

| Command | Purpose |
|---|---|
| `bun run dev` | Server on :3000, client on :5173 |
| `bun run lint` | oxlint, both packages |
| `bun run typecheck` | Both packages |
| `bun run test` | Server tests only. Needs Postgres running. |
| `bun run --filter client test` | Client unit tests |
| `bun run test:e2e` | Playwright. Start the API first; Playwright starts only the client. |
| `bun run db:generate` | Regenerate the Prisma client |
| `bun run db:migrate` | Create and apply a migration |
| `bun run db:seed` | Seed the admin account and sample tickets |
| `bun run jobs:migrate` | Apply the pg-boss schema |

Postgres: `bun run db:up` (Docker), or `bun run postgres:start` inside `server/` (embedded). Both use port 5432, so run only one.

## Conventions

- Relative imports include the `.ts` / `.tsx` extension.
- Read configuration through `env` in `server/src/config/env.ts`. Add new variables to that schema and to `server/.env.example`.
- Log through `logger` in `server/src/config/logger.ts`, not `console`, in server application code.
- Throw `AppError` (`server/src/http/errors.ts`) for expected failures. Errors are returned as `{ error: { code, message, requestId } }`.
- Log a caught error with `describeError` from `server/src/config/describe-error.ts`. It drops Prisma messages, which quote query data.
- In the client, call the API through `client/src/lib/api.ts` so failures arrive as `ApiError`. Show them with `userMessage` and `ErrorAlert`, and give a failed query a retry.
- An unreachable or failing server must never be treated as signed out. Only a 401 or an empty session is.
- Queries retry network and 5xx errors only. Mutations are never retried automatically.
- Express 5: async errors reach the error handler without a wrapper, and wildcards are written `*splat`.
- The Better Auth handler must stay registered before `express.json()`.
- The Prisma client is generated into `server/src/generated/`. Don't edit or commit it. The datasource URL is in `server/prisma.config.ts`.
- pg-boss owns the `pgboss` schema. Don't model its tables in Prisma.
- Roles are the strings `admin` and `agent`, defined in `server/src/auth/roles.ts`. Protect routes with `requireAuth`, then `requireRole`.
- A user with no role, or a role the app does not recognise, is denied by `requireRole`. Don't map an unknown role to a default.
- Browser origins come from `CORS_ORIGIN` and are shared by the CORS middleware and Better Auth's `trustedOrigins`, via `server/src/config/origins.ts`. Keep them in one place: they drift silently otherwise.
- Better Auth disables its origin check when `NODE_ENV` is `test`. The test suite sets `BETTER_AUTH_FORCE_ORIGIN_CHECK=true` to turn it back on, so origin handling is actually covered.
- Mount each feature router at its **full** path prefix. `app.use('/api', router)` plus a router-level `requireAuth` makes every unknown `/api` path return 401 instead of 404, and `tests/server/api/health.test.ts` catches it.
- Public sign-up stays disabled.
- Deactivate a user by banning them through the admin plugin.
- Rate limit the expensive routes: reply suggestions, replies sent and the inbound webhook. The limiter is `server/src/http/middleware/rate-limit.ts` and the limits come from `RATE_LIMIT_*` in `env`.
- Set `TRUST_PROXY=true` only when a reverse proxy overwrites `X-Forwarded-For`. Otherwise a client can spoof its address and escape the rate limit.
- Security headers come from `server/src/config/security-headers.ts`. HSTS is sent in production only.
- The API serves the built client when `CLIENT_DIST_PATH` is set. `server/src/http/middleware/serve-client.ts` falls back to `index.html` for client-side routes, but never for a path under `/api`, which must still return a JSON 404.
- Every page must fit a phone viewport without the page scrolling sideways. `tests/e2e/responsive.spec.ts` checks this on every page at 390px and 768px. A wide table scrolls inside its own card, not the page.
- The end-to-end tests have their own `tests/e2e/tsconfig.json` with the DOM lib. Keep them out of the server's `tsconfig.json`, which is Node-only.

## Product rules

- Agents approve every AI reply before it is sent.
- An agent's category choice (`assignedCategory`) is never overwritten by AI, which writes `aiCategory`.
- A ticket's category for display and filtering is `assignedCategory`, falling back to `aiCategory` when it is null. Don't add a third category field.
- The category rule lives in one place: `server/src/http/routes/category-rule.ts` holds `displayCategory` and `categoryFilter`. The ticket list filters with `categoryFilter` and the dashboard counts with `displayCategory`, so the two cannot drift.
- Validate AI output before saving it. Treat email content as untrusted, both as HTML and as prompt input.
- Redact personal data before calling the Claude API and never log message bodies, names or email addresses.
- Mock Claude in automated tests. `server/src/ai/suggest-reply-runner.ts` picks the runner; `ANTHROPIC_STUB=true` answers with a deterministic stub so the end-to-end suite runs without an API key.
- A suggested reply is only answerable when the model says so **and** at least one cited article exists. A citation that does not resolve is dropped, and the reply is flagged unanswered.
- The inbound Postmark webhook uses HTTP Basic Auth and deduplicates on `MessageID`.
- The quality target is measured by `bun run accuracy` against `fixtures/classification-set.jsonl`. At least 85% overall, and no category below 75%. Phase 9 auto-send may only be enabled for a category that meets its own figure.
- The accuracy script refuses to run while `ANTHROPIC_STUB=true`. Measuring the stub produces a figure that says nothing about Claude, which is worse than no figure.
- The labelled sample set lives in the repository, not the database, so accuracy measurement is reproducible. Adding a ticket means adding a line to `fixtures/classification-set.jsonl` and updating the counts in `fixtures/README.md`.
- Label a category by what the student wants, not by the tone. When an email carries more than one request, label the one that needs the most work.
- The PII policy is in `docs/data-handling-policy.md`. The raw webhook payload is not stored; only the fields a ticket needs.
- The accuracy script resolves paths from its own location, not the working directory: `server/scripts/load-env.ts` holds `SERVER_ROOT` and `REPO_ROOT`, and a relative `--samples=` path is resolved from the repository root.
- `server/scripts/**/*.ts` is type-checked. Keep it in `server/tsconfig.json`'s `include` list.
- A test that needs an empty table must delete and restore rows **with their original ids and slugs**. Deleting without restoring the ids leaves the rows recreated under new ids, and the next run of the suite finds more rows than the last. `tests/server/ai/suggest-reply.test.ts` deletes the whole knowledge base to test the empty case and restores each row with its id.
- The seeded knowledge base must survive a test run. `tests/server/api/seed.test.ts` asserts the five seeded slugs are all present, so a test that wipes the table fails loudly instead of leaving the database full of test articles.
- The accuracy script and the knowledge base share a database. `bun run db:seed` must be run before `bun run accuracy`, and the seeded articles must be the real ones — a table full of test articles would make every reply look unanswered.
