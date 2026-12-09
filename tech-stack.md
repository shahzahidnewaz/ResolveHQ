# Tech Stack

Proposed stack for the AI-Powered Ticket Management System described in [project-scope.md](project-scope.md). TypeScript is used throughout, so the app and its tests share one language.

## Overview

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + Vite, Tailwind CSS, shadcn/ui, TanStack Query, TanStack Table | The app is an internal dashboard, so it doesn't need server rendering. TanStack Table handles filtering and sorting. |
| Backend | Node.js + Express, Zod | A simple API layer that can be tested on its own, with validated input |
| Database | PostgreSQL + Prisma | Fits tickets, users and messages, and has built-in full-text search |
| Auth | Better Auth with database sessions | Supports the admin and agent roles without hand-written auth |
| Background jobs | pg-boss | Runs AI calls and email sending with retries, without adding Redis |
| Email | Postmark (inbound webhook and outbound) | Delivers incoming mail as JSON that becomes a ticket |
| AI | Claude API via `@anthropic-ai/sdk` | Classification, summaries and suggested replies |
| Testing | Vitest, Supertest, Playwright | Unit, API and end-to-end coverage |
| Delivery | Docker Compose, GitHub Actions | The same setup locally and in CI |

## AI

### Models

Model IDs and prices below were verified against the Anthropic model documentation on **2026-12-09**. Re-verify before starting work on the AI phases — model IDs and prices change, and a stale ID in code is a runtime error rather than a typo.

Start with `claude-opus-5-5` for all AI tasks. Once there are real sample tickets, test cheaper models and switch if quality holds.

| Model | Model ID | Price per million tokens (input / output) | Use |
|---|---|---|---|
| Claude Opus 5.5 | `claude-opus-5-5` | $4 / $20 | Starting point for all tasks |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 | Candidate for suggested replies |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 up to 100K-token prompts; $0.50 / $2.50 above | Candidate for classification and summaries |

`claude-opus-5-5` is the model the application uses by default, in `env.ANTHROPIC_MODEL` and in
`server/.env.example`. The verification on 2026-12-09 confirmed it is still a current model with
a 1M-token context window and a 128K maximum synchronous output.

Notes on the current generation:

- All three have a **1M token context window**, so the earlier 200K limit on older Haiku and Opus tiers no longer applies here. The older `claude-haiku-4-5` is the one with a 200K window.
- Prompt-cache reads are discounted: **5% of base input rate for Opus 5.5 and Sonnet 5.5**, 2.5% for Fable tiers. This is what makes the knowledge base in the prompt cheap.
- Batch API requests receive a 50% discount, which suits the offline accuracy-measurement script in Phase 5.
- `claude-haiku-5-5` is priced by prompt length. A request over 100K input tokens, counting cache reads and writes, pays the higher rate.
- The current lineup also includes `claude-fable-5-2` at $8 / $40, and the Fable and Mythos tiers are on limited access, so they are not practical defaults here.

### Knowledge base

If the knowledge base is small, include all of it in the prompt and use prompt caching. Add `pgvector` and an embeddings provider only if it outgrows that.

Deciding that the knowledge base cannot answer a ticket needs a written rule that can be tested — see Phase 6 of the [implementation plan](implementation-plan.md).

### Output handling

Ticket statuses (Open, Resolved, Closed) and categories (General Question, Technical Question, Refund Request) are database enums. The application validates AI output before saving it.

## Data handling and PII

Support emails contain student names, email addresses, and sometimes order or payment details. The full policy is in [docs/data-handling-policy.md](docs/data-handling-policy.md), which is the Phase 0 decision. The summary:

| Data | Stored | Sent to Claude API | Written to logs |
|---|---|---|---|
| Message body | Yes, in Postgres | Redacted | No |
| Student name | Yes | Redacted | No |
| Student email address | Yes | Masked | Masked |
| Order / payment identifiers | Yes | Redacted | No |
| Ticket metadata (status, category, timestamps) | Yes | Yes | Yes |
| Raw webhook payload | No | No | No |

- Redaction happens in one function with tests, so it can be changed in a single place.
- The application log excludes message bodies, names and email addresses. This is enforced by the logger, not by convention.
- Retention: a ticket and its messages are kept for 24 months from the date it is closed. Logs are kept for 30 days. The retention clock starts when the ticket is closed, not when it is created.

## Known implementation details worth knowing

**Postmark webhook authentication.** Postmark does not sign its webhooks. There is no HMAC signature and no `Secret` field on the inbound webhook payload. The documented protections are:

- **HTTP Basic Auth** embedded in the inbound hook URL (`https://user:pass@host/inboundhook`) — use this.
- HTTPS.
- Optionally, IP allowlisting of Postmark's published ranges as a second factor.

Treat an unauthenticated inbound endpoint as world-writable.

**Postmark retries.** Postmark retries a delivery when it does not receive HTTP `200`, with 10 attempts spread over roughly 24 hours. A `403` response stops the retries. Deduplicate on the Postmark `MessageID` with a unique constraint in the database, or a retry will create a second ticket.

**Postmark threading.** The payload does not automatically thread conversations, and `In-Reply-To` and `References` are not guaranteed to be present in the `Headers` array. Match on those headers when available and fall back to subject plus sender.

**pg-boss and Prisma.** pg-boss owns its own `pgboss` schema and runs its own migrations, separate from `prisma migrate`. Two consequences:

- `prisma migrate dev` may attempt to drop tables it does not know about. Decide which tool owns migrations in dev and prod, and record it.
- pg-boss **throws on startup** if it finds pending schema migrations and the database user lacks schema-mutation privileges. In production, apply the pg-boss schema as a deploy step rather than relying on startup.

**TanStack Table.** Must be configured for server-side filtering and sorting. The default is client-side, which filters only the current page and makes pagination and the API tests disagree.

## Testing

- **Unit:** Vitest
- **API:** Supertest
- **End-to-end:** Playwright
- **AI behaviour:** Claude is mocked in automated tests. Classification and reply quality are measured separately against a set of labelled sample tickets stored in the repository as a fixture file, not in the database.

## Open Decision

**Auto-send or agent review:** the scope asks for both auto-generated responses and AI-suggested replies. The recommendation is that agents approve every reply at first, especially for refund requests. Auto-send is Phase 9 and is gated on the reply-quality threshold set in Phase 6.

**Deployment host and managed Postgres (decided in Phase 0):** the recommendation is **Railway or Render for the app, with Neon or Supabase Postgres**. Railway and Render both build a Dockerfile and give the app a public HTTPS URL, which is what the Postmark inbound webhook needs, and both can run the `migrate` service as a separate release step so the application process never needs schema-mutation privileges. Neon and Supabase supply a managed Postgres with backups and a connection string in the standard `postgres://` format, so the Prisma datasource URL does not change shape.

This choice affects three things, and the code is already shaped for it:

- The `DATABASE_URL` keeps the standard `postgres://` form. `docker-compose.prod.yml` reads it from the environment, so pointing at a managed database is a configuration change rather than a code change.
- Migrations run as a deploy step, in the order Prisma migrations, then the pg-boss schema, then the seed. The `migrate` service already does this.
- The inbound webhook needs a public HTTPS URL. The Basic Auth credentials go in the URL, and `TRUST_PROXY=true` is set so the rate limiter keys on the real client address behind the platform's proxy.

A host that cannot run a separate migrate step is workable but weaker: pg-boss throws on startup if it finds unapplied schema migrations and the database user lacks schema-mutation privileges, so the schema would have to be applied by hand before each release.

Any of the four combinations works. The requirement is a public HTTPS URL, a separate migrate step, and a managed Postgres with backups.

## Alternative

Next.js can replace both React + Vite and Express for less setup. The separate frontend and API are preferred here because each can be tested independently.
