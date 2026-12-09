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
reclassify action. Still to come in Phase 5: the accuracy script over the labelled sample set.
The knowledge base, suggested replies and dashboard have not been started. Check the code before
assuming a feature exists.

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
- Throw `AppError` (`server/src/http/errors.ts`) for expected failures. Errors are returned as `{ error: { code, message } }`.
- Express 5: async errors reach the error handler without a wrapper, and wildcards are written `*splat`.
- The Better Auth handler must stay registered before `express.json()`.
- The Prisma client is generated into `server/src/generated/`. Don't edit or commit it. The datasource URL is in `server/prisma.config.ts`.
- pg-boss owns the `pgboss` schema. Don't model its tables in Prisma.
- Roles are the strings `admin` and `agent`, defined in `server/src/auth/roles.ts`. Protect routes with `requireAuth`, then `requireRole`.
- A user with no role, or a role the app does not recognise, is denied by `requireRole`. Don't map an unknown role to a default.
- Browser origins come from `CORS_ORIGIN` and are shared by the CORS middleware and Better Auth's `trustedOrigins`, via `server/src/config/origins.ts`. Keep them in one place: they drift silently otherwise.
- Better Auth disables its origin check when `NODE_ENV` is `test`. The test suite sets `BETTER_AUTH_FORCE_ORIGIN_CHECK=true` to turn it back on, so origin handling is actually covered.
- Public sign-up stays disabled.
- Deactivate a user by banning them through the admin plugin.

## Product rules

- Agents approve every AI reply before it is sent.
- An agent's category choice (`assignedCategory`) is never overwritten by AI, which writes `aiCategory`.
- A ticket's category for display and filtering is `assignedCategory`, falling back to `aiCategory` when it is null. Don't add a third category field.
- Validate AI output before saving it. Treat email content as untrusted, both as HTML and as prompt input.
- Redact personal data before calling the Claude API and never log message bodies, names or email addresses.
- Mock Claude in automated tests.
- The inbound Postmark webhook uses HTTP Basic Auth and deduplicates on `MessageID`.
