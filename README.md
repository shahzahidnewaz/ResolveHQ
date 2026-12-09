# ResolveHQ

AI-powered ticket management for student support. Support emails arrive as tickets, get classified
and summarised by Claude, and agents reply from a knowledge base.

**Status: under active development.** This repository currently covers Phase 1 of the
[implementation plan](implementation-plan.md) — project setup. The database, server-side
authentication and background job infrastructure are wired up. CI runs on every push and pull request to `main`. Ticket
management, email intake and AI features land in the following phases.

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

`SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` seed the initial admin account. Postmark and
Anthropic keys are optional in Phase 1 and become required in Phases 4 and 5.

## Project layout

```
server/          Express API
  prisma/        Prisma schema, migrations, seed script
  src/
    auth/        Better Auth setup, session and role middleware
    config/      Environment validation, structured logger with PII redaction
    db/          Prisma client
    http/        Routes, middleware, error handling
    jobs/        pg-boss queue setup
  scripts/       Local Postgres launcher
client/          React dashboard
  src/
    components/  UI primitives (shadcn/ui style)
    lib/         API client and helpers
    pages/       Route components
tests/           All tests live here
  server/        Vitest unit and API tests
  client/        Vitest component and unit tests
  e2e/           Playwright end-to-end tests
```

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

## Testing

Tests run against a real PostgreSQL database rather than a mock, so a broken migration fails CI
rather than passing against a fake.

```bash
bun run test        # unit + API tests
bun run test:e2e    # end-to-end tests (start the API first)
```

Playwright starts the Vite dev server itself, but not the API. Run `bun run dev:server` first.

## Migration ownership

`prisma migrate` and pg-boss manage **separate schemas**:

- Prisma owns the `public` schema and every table in `prisma/schema.prisma`.
- pg-boss owns the `pgboss` schema and runs its own migrations.

pg-boss tables are deliberately **not** modelled in `schema.prisma`, so `prisma migrate` can never
drop them. In production the pg-boss schema is applied as a deploy step (`bun run jobs:migrate`)
before the app starts, so the application process does not need schema-mutation privileges.

## Logging and PII

Support emails contain student names, email addresses and order details. The logger in
`server/src/config/logger.ts` redacts those fields by construction rather than by convention: a
forbidden key is replaced with `[redacted]`, and anything that looks like an email address is
masked in string values. `tests/server/unit/logger.test.ts` covers this behaviour.

## Roadmap

The full sequence is in [implementation-plan.md](implementation-plan.md):

1. **Phase 1 — Setup** (this repository)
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
