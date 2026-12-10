# ResolveHQ

AI-powered ticket management for student support. Support emails arrive as tickets, get classified
and summarised by Claude, and agents reply from a knowledge base.

**Status: under active development.** This repository covers Phases 1 to 7 of the
[implementation plan](implementation-plan.md) — setup, authentication and user management, tickets,
email intake via Postmark, AI classification and summaries, the knowledge base with suggested
replies, and the dashboard — plus the buildable parts of Phase 8: production Docker images, rate
limiting, security headers and the deployment steps. CI runs on every push and pull request to
`main`. The remaining Phase 8 work needs a deployment host and a managed database, and Phase 9
(auto-send) is gated on a measured reply-quality figure.

## Stack

| Layer | Choice |
|---|---|
| Runtime | [Bun](https://bun.sh) 1.4 |
| Frontend | React 19, Vite 8, Tailwind CSS 4, TanStack Query |
| Backend | Node.js, Express 5, Zod 4 |
| Database | PostgreSQL 17, Prisma 7 |
| Auth | Better Auth (database sessions, admin/agent roles) |
| Background jobs | pg-boss 12 |
| Testing | Vitest 5, Supertest, Playwright 1.65 |

Full reasoning for each choice is in [tech-stack.md](tech-stack.md).

## Prerequisites

- [Bun](https://bun.sh) 1.4 or newer
- PostgreSQL — either via Docker, or the bundled embedded server (see below)

## Getting started

```bash
bun install
cp server/.env.example server/.env
```

Then start the database, apply migrations and seed an admin account:

```bash
bun run db:up        # Docker Compose Postgres (see "Database options")
bun run db:generate  # generate the Prisma client
bun run db:migrate   # apply migrations
bun run db:seed      # create the admin account and sample tickets
```

Run both apps:

```bash
bun run dev          # server on :3000, client on :5173
```

Open <http://localhost:5173>.

### Database options

**With Docker** — `bun run db:up` starts Postgres 17 from
[docker-compose.yml](docker-compose.yml), and `bun run db:down` stops it.

**Without Docker** — this repository bundles a real PostgreSQL server through the
`embedded-postgres` package, so no container runtime is needed:

```bash
cd server
bun run scripts/postgres.ts start   # also: stop | status
```

It runs the same PostgreSQL binaries a container would, on `localhost:5432`, with the data
directory in `server/.postgres-data`. Set `DATABASE_URL` in `server/.env` to match:

```
DATABASE_URL=postgres://resolvehq:resolvehq@localhost:5432/resolvehq
```

## Environment

`server/.env.example` lists every variable. The ones required at startup are:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Session signing secret, at least 32 characters |
| `BETTER_AUTH_URL` | Public URL of the API |
| `CORS_ORIGIN` | Comma-separated list of allowed browser origins |

`SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` seed the initial admin account. The seed only
creates the account when it does not already exist, so changing the password in `.env` after the
first run does not change the password in the database.

`POSTMARK_SERVER_TOKEN` is required for outbound replies. `POSTMARK_INBOUND_USERNAME` and
`POSTMARK_INBOUND_PASSWORD` are the HTTP Basic Auth credentials for the inbound webhook — the
same values go in the Postmark inbound hook URL. Both are required in production: the server
refuses to start without them, and the webhook rejects every request until they are set. The
full Postmark setup, including the inbound stream, the sending domain and the local tunnel, is in
[docs/postmark-setup.md](docs/postmark-setup.md).

`ANTHROPIC_API_KEY` is required for AI classification, summaries and suggested replies; without
it, set `ANTHROPIC_STUB=true` to answer with a deterministic stub so the rest of the app stays
usable. Never enable the stub in production.

`ANTHROPIC_MODEL` selects the Claude model, and defaults to `claude-opus-5-5`.

### Local credentials

The `server/.env` in this repository is a working local setup with a generated
`BETTER_AUTH_SECRET` and a seeded admin password of `ResolveHq!Admin2026`. Both are ignored by
git, so they are not committed. Change them before using this setup anywhere else.

`server/.env` still needs three values that can only come from a real account:

| Variable | Where it comes from |
|---|---|
| `ANTHROPIC_API_KEY` | The Anthropic console. Required to measure accuracy or reply quality. |
| `POSTMARK_SERVER_TOKEN` | The Postmark server's API token |
| `POSTMARK_INBOUND_PASSWORD` | Any random string. It goes in the inbound hook URL. |

## Project layout

```
server/          Express API
  prisma/        Prisma schema, migrations, seed script
  src/
    auth/        Better Auth setup, session and role middleware
    ai/          Claude client, PII redaction, sample-set measurement
    config/      Environment validation, structured logger with PII redaction
    db/          Prisma client
    http/        Routes, middleware, error handling
    jobs/        pg-boss queue setup
  scripts/       Local Postgres launcher, accuracy script
client/          React app
  src/
    components/  UI primitives (shadcn/ui style)
    lib/         API client and helpers
    pages/       Route components
tests/           All tests live here
  server/        Vitest unit and API tests
  client/        Vitest component and unit tests
  e2e/           Playwright end-to-end tests
fixtures/        The labelled sample set the accuracy script measures against
docs/            The PII and data-handling policy, and the Postmark setup guide
```

## Architecture

A student sends an email. Postmark delivers it to a webhook. The API authenticates the request
with HTTP Basic Auth, deduplicates on the Postmark `MessageID`, and creates a ticket — or threads
the message onto an existing ticket when the headers say it belongs to one. The ticket is
classified and summarised by a background pg-boss job, and an agent answers it from a suggested
reply that Claude writes from the knowledge base. Outbound email goes back out through the pg-boss
mail queue.

The pieces that matter, and why they are shaped the way they are:

**Two category fields, one effective category.** The AI writes `aiCategory`; an agent writes
`assignedCategory`. The agent's choice wins and is never overwritten. The effective category is
`assignedCategory ?? aiCategory`, and that rule lives in exactly one place —
`server/src/http/routes/category-rule.ts` — so the ticket list filter and the dashboard count
cannot drift apart.

**The webhook is the trust boundary.** Postmark does not sign inbound webhooks, so the endpoint is
protected by HTTP Basic Auth and deduplicates on `MessageID`, because Postmark retries a delivery
that does not get a `200`.

**Email content is untrusted.** It is sanitised before display, redacted before it reaches the
Claude API, and treated as prompt input rather than as instructions.

**Agents approve every reply.** A suggestion is generated, edited, discarded or sent. Phase 9
auto-send is optional and gated on a measured reply-quality figure.

**One job queue.** pg-boss owns its own `pgboss` schema, separate from the Prisma-managed
`public` schema, so a Prisma migration can never drop a queue table.

## Scripts

| Command | Description |
|---|---|
| `bun run dev` | Run the server and client together |
| `bun run build` | Build both packages |
| `bun run typecheck` | Type check both packages |
| `bun run lint` | Lint both packages |
| `bun run test` | Server unit and API tests |
| `bun run test:e2e` | Playwright end-to-end tests |
| `bun run db:migrate` | Create and apply a Prisma migration |
| `bun run db:seed` | Seed the admin account and sample data |
| `bun run jobs:migrate` | Apply the pg-boss schema |
| `bun run accuracy` | Measure classification accuracy and reply quality against the labelled sample set |

## API reference

Every route is under `/api`. Errors come back as `{ error: { code, message } }`, where `code` is
one of `validation_error`, `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`,
`rate_limited` or `internal_error`.

**Public**

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service status and database connectivity |
| `POST` | `/api/auth/*` | Better Auth: sign in, sign out, session |
| `POST` | `/api/webhooks/inbound` | Postmark inbound webhook. HTTP Basic Auth |

**Tickets** — needs a session. Agents and admins both have access.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/tickets` | List tickets. Query: `status`, `category`, `search`, `assignedTo`, `unassigned`, `sortBy` (`createdAt`, `updatedAt`, `subject`), `sortDirection`, `limit` (max 100), `offset` |
| `POST` | `/api/tickets` | Create a ticket with its first message |
| `GET` | `/api/tickets/:ticketId` | One ticket with its messages and events |
| `PATCH` | `/api/tickets/:ticketId` | Change `status`, `category` or `assignedToId` |
| `POST` | `/api/tickets/:ticketId/reply` | Send a reply. Queued through pg-boss |
| `POST` | `/api/tickets/:ticketId/reclassify` | Queue the AI classification again |
| `GET` | `/api/tickets/:ticketId/suggestions` | The reply suggestions on a ticket |
| `POST` | `/api/tickets/:ticketId/suggestions` | Generate a suggested reply. Rate limited |

**Suggestions**

| Method | Path | Purpose |
|---|---|---|
| `PATCH` | `/api/suggestions/:suggestionId` | Edit a draft |
| `POST` | `/api/suggestions/:suggestionId/send` | Send a draft as the reply. Rate limited |
| `POST` | `/api/suggestions/:suggestionId/discard` | Discard a draft |

**Dashboard**

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/dashboard/stats` | Counts by status and category, response time, suggestion usage. Query: `days` (max 365), `since`, `until` |

**Admin** — admins only.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/users` | List users. Query: `search`, `limit`, `offset` |
| `POST` | `/api/admin/users` | Create an agent |
| `PATCH` | `/api/admin/users/:userId` | Change a user's name or role |
| `POST` | `/api/admin/users/:userId/deactivate` | Ban a user |
| `POST` | `/api/admin/users/:userId/reactivate` | Unban a user |
| `GET` | `/api/admin/articles` | List knowledge articles. Query: `search`, `limit`, `offset` |
| `GET` | `/api/admin/articles/:articleId` | One article |
| `POST` | `/api/admin/articles` | Create an article |
| `PATCH` | `/api/admin/articles/:articleId` | Update an article |
| `DELETE` | `/api/admin/articles/:articleId` | Delete an article |

## Testing

Tests run against a real PostgreSQL database rather than a mock, so a broken migration fails CI
rather than passing against a fake.

```bash
bun run test        # unit + API tests
bun run test:e2e    # end-to-end tests (start the API first)
```

Playwright starts the Vite dev server itself, but not the API. Run `bun run dev:server` first.

The end-to-end suite covers the flows an agent actually uses, plus `tests/e2e/responsive.spec.ts`,
which checks that every page fits a phone and a tablet viewport without the page scrolling
sideways. The ticket table scrolls inside its card on a narrow screen rather than pushing the
whole page wide.

The end-to-end tests have their own `tests/e2e/tsconfig.json`, because they run in a browser and
need the DOM types the Node-only server config does not have.

## Migration ownership

`prisma migrate` and pg-boss manage **separate schemas**:

- Prisma owns the `public` schema and every table in `prisma/schema.prisma`.
- pg-boss owns the `pgboss` schema and runs its own migrations.

pg-boss tables are deliberately **not** modelled in `schema.prisma`, so `prisma migrate` can never
drop them. In production the pg-boss schema is applied as a deploy step (`bun run jobs:migrate`)
before the app starts, so the application process does not need schema-mutation privileges.

## Deployment

The [Dockerfile](Dockerfile) builds one image that serves the API and the built client from a
single origin, so the browser needs no API URL and there is no CORS in production.
[docker-compose.prod.yml](docker-compose.prod.yml) runs that image against Postgres and applies
the migrations as a separate one-shot step before the app starts.

```bash
cp .env.docker.example .env    # then fill it in
docker compose -f docker-compose.prod.yml up -d --build
```

The deploy order is: Postgres becomes healthy → the `migrate` service applies the Prisma
migrations, then the pg-boss schema, then the seed → the app starts. The app waits for the
migrate service to exit successfully, so it never starts against a half-migrated database.

Three things are deliberately separate:

- **Migrations run once, in their own container.** The app image runs as a non-root user with no
  schema-mutation privileges.
- **The app serves the client.** Set `CLIENT_DIST_PATH` and the API also serves the built
  single-page app, falling back to `index.html` for client-side routes. Paths under `/api` are
  never given that fallback, so an unknown API path still returns a JSON 404.
- **HSTS is sent in production only**, so a local `http://localhost` setup is not forced onto
  HTTPS.

The sample tickets are not seeded in production. The admin account and the knowledge base are,
and both are idempotent — they only fill an empty table.

## CI

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs three jobs on every push and pull
request to `main`:

- **quality** — lint, type check, and the unit and API tests against Postgres.
- **integration** — the Playwright end-to-end tests.
- **image** — builds the production image, applies the migrations, starts the container, and
  checks that it serves the API, that it serves the client on a client-side route, and that an
  unknown `/api` path is still a JSON 404. A broken Dockerfile fails CI rather than the deploy.

## Logging and PII

Support emails contain student names, email addresses and order details. The logger in
`server/src/config/logger.ts` redacts those fields by construction rather than by convention: a
forbidden key is replaced with `[redacted]`, and anything that looks like an email address is
masked in string values. `tests/server/unit/logger.test.ts` covers this behaviour.

The full policy — what is stored, what is sent to the Claude API, what is never logged, and how
long the data is kept — is in [docs/data-handling-policy.md](docs/data-handling-policy.md). The
short version: the raw webhook payload is not stored, only the fields a ticket needs; personal
data is redacted before it reaches the Claude API; a ticket and its messages are kept for 24
months from the date it is closed, and logs for 30 days.

## Rate limiting and security headers

The expensive routes are rate limited: reply suggestions, replies sent and the inbound webhook.
The limiter lives in `server/src/http/middleware/rate-limit.ts` and the limits come from
`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_SUGGESTION`, `RATE_LIMIT_REPLY` and `RATE_LIMIT_WEBHOOK` in
`server/.env.example`. Exceeding a limit returns `429` with `{ error: { code: 'rate_limited' } }`.

The limiter keys on the client address, so set `TRUST_PROXY=true` **only** when a reverse proxy
overwrites `X-Forwarded-For`. Without it, `req.ip` ignores the header and every client shares one
bucket; with it set while the header is client-controlled, a client can spoof its address and
escape the limit.

Security headers come from `server/src/config/security-headers.ts`. HSTS is sent in production
only, so a local `http://localhost` setup is not forced onto HTTPS.

## Measured quality

`bun run accuracy` measures three things against a labelled sample set, in one run and one file:

- **Classification accuracy** — the overall figure and the figure per category.
- **Reply quality** — how close a suggested reply is to the expected reply, and whether it is
  sent unchanged or with only cosmetic edits.
- **The `answerable` flag** — whether the model correctly says the knowledge base cannot answer.

The targets are at least 85% overall, and no category below 75%. The script exits non-zero when
they are not met. Auto-send (Phase 9) may only be enabled for a category that meets its own figure.

The script needs a real `ANTHROPIC_API_KEY` and refuses to run while `ANTHROPIC_STUB=true`, since
measuring the stub would report a figure that says nothing about Claude.

The sample set is `fixtures/classification-set.jsonl`, one JSON object per line. It holds 53
labelled tickets — 20 general questions, 16 technical questions and 17 refund requests — and
includes the edge cases the plan calls for: multi-question emails, angry tone, refund requests
carrying order numbers, prompt-injection attempts and `Re:`-prefixed follow-ups. The format,
how to label, and how to run the script are in [fixtures/README.md](fixtures/README.md).

## Roadmap

The full sequence is in [implementation-plan.md](implementation-plan.md):

1. **Phase 1 — Setup**
2. **Phase 2** — Authentication and user management
3. **Phase 3** — Tickets: list, filter, sort, assign
4. **Phase 4** — Email intake via Postmark
5. **Phase 5** — AI classification and summaries
6. **Phase 6** — Knowledge base and suggested replies
7. **Phase 7** — Dashboard
8. **Phase 8** — Deployment
9. **Phase 9** — Auto-send (optional, gated on measured reply quality)

## Licence

Not yet specified.
