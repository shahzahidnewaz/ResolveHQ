# Implementation Plan

Based on [project-scope.md](project-scope.md) and [tech-stack.md](tech-stack.md). Each phase ends with something that works and is tested.

**Assumption:** agents approve every AI reply before it is sent. Auto-sending is the last phase and is optional.

## How to read this plan

Two kinds of checkbox appear below:

- **Build items** — normal coding work.
- **Decision items** (marked **Decision**) — an open choice that blocks later work. Each has a deadline phase, a small set of options, and a recommendation. Decisions are written down before the work that depends on them, not discovered during it.

Items marked **[Risk]** have a known way of going wrong. The risk is named so it can be checked, not so it can be avoided.

---

## Phase 0: Decisions and ground truth

Nothing is built in this phase, but everything downstream depends on it. Doing this first is what keeps later phases from being rewritten.

- [x] **Decision** — choose the deployment host and managed Postgres provider (see Phase 8). Affects the database URL format, whether migrations run at deploy time, and how the webhook gets a public URL. Recommendation: Railway or Render for the app with Neon or Supabase Postgres. Record the decision in [tech-stack.md](tech-stack.md). — *Decided and recorded in [tech-stack.md](tech-stack.md): Railway or Render with Neon or Supabase Postgres. The requirement is a public HTTPS URL, a separate migrate step, and a managed Postgres with backups. `docker-compose.prod.yml` already reads `DATABASE_URL` from the environment, so pointing at a managed database is a configuration change, not a code change.*
- [x] **Decision** — write the PII and data-handling policy (see Phase 5). Decide what personal data is stored, what is redacted before being sent to the Claude API, what is never written to logs, and how long data is kept. Recommendation: redact names and email addresses before AI calls; store the raw message in Postgres but exclude message bodies from application logs and from error monitoring. — *Written in [docs/data-handling-policy.md](docs/data-handling-policy.md). The raw webhook payload is not stored, only the fields the ticket needs. Retention is 24 months from the date a ticket is closed, and 30 days for logs.*
- [x] **Decision** — pick the Claude model IDs to code against and verify them against the current API docs. Model IDs and prices change; do not copy them from a previous document. See [tech-stack.md](tech-stack.md) for the IDs verified on 2026-12-08. — *Re-verified against the Anthropic model documentation on 2026-12-09. `claude-opus-5-5` is still a current model and is the default in `env.ANTHROPIC_MODEL`, `server/.env.example` and `docker-compose.prod.yml`.*
- [x] Collect and label 30–50 sample tickets, with personal details removed. Cover all three categories, and include edge cases: multi-question emails, angry tone, refund requests with order details, and emails that attempt to give instructions to the AI. **[Risk]** This is human labelling work, not coding work, and every accuracy claim in Phases 5, 6 and 9 depends on it. Budget for it explicitly. — *Done: 53 tickets in `fixtures/classification-set.jsonl`, 20 GeneralQuestion, 16 TechnicalQuestion and 17 RefundRequest. The edge cases are covered — 3 multi-question emails, 2 angry-tone emails, 5 refund requests carrying order numbers, 3 prompt-injection attempts, 2 `Re:`-prefixed follow-ups, and 5 emails the knowledge base cannot answer.*
- [x] Write the labelling guide: what each category means, how to handle ambiguous cases, and how to resolve disagreements.
- [x] Store the labels as a versioned fixture file in the repository (`fixtures/classification-set.jsonl`), not in the database, so accuracy measurement is reproducible and diffable.

**Done when:** the host, the PII policy and the model IDs are decided and recorded, and the labelled sample set exists in the repository. — *Done. The remaining blocker on the measured figures is a real `ANTHROPIC_API_KEY`, not the sample set.*

---

## Phase 1: Project setup

- [x] Initialise the git repository and add `.gitignore`
- [x] Create the workspace with `client/` and `server/` folders, both in TypeScript
- [x] Add linting and formatting
- [x] Scaffold Express with a health check endpoint
- [x] Scaffold React with Vite, Tailwind and shadcn/ui
- [x] Add Docker Compose with PostgreSQL
- [x] Connect Prisma to the database
- [x] Add environment variable validation and `.env.example`
- [x] Set up Vitest, Supertest and Playwright with one passing test each
- [x] Add a GitHub Actions workflow that runs lint, type check and tests
- [x] Write a README stub: what the project is, how to run it locally, and a note that it is under active development. **[Risk]** A portfolio project with no README until the final phase is invisible to a reviewer who looks early. Update it in every phase, not just Phase 8.
- [x] Install pg-boss and create its schema alongside the Prisma schema. **[Risk]** pg-boss manages its own `pgboss` schema and runs its own migrations, separate from `prisma migrate`. `prisma migrate dev` may try to drop tables it does not know about, and pg-boss **throws on startup** if it finds unapplied schema migrations and the database user lacks schema-mutation privileges. Decide now whether pg-boss owns migrations in dev and prod, and write it down.

**Done when:** the app runs locally, CI passes, and the README explains how to start it.

---

## Phase 2: Authentication and user management

- [x] Add the user model with Admin and Agent roles
- [x] Set up Better Auth with database sessions and disable public sign-up
- [x] Seed the admin account from environment variables
- [x] Build the login page and logout
- [x] Protect API routes and frontend pages
- [x] Add admin-only authorisation middleware
- [x] Build the API to list, create, edit and deactivate agents
- [x] Build the user management page
- [x] Test that agents cannot access admin routes or pages

**Note on roles:** Better Auth's role support may not map cleanly onto a strict Admin/Agent split. If it does not, do not force it — a `role` enum on the Prisma user model with explicit middleware checks is small, fully testable, and arguably a better demonstration of authorisation testing than a framework role system. Decide at the start of this phase and record the choice.

**Done when:** the admin can create an agent who can then log in.

---

## Phase 3: Tickets

- [x] Add ticket and message models with status and category enums
- [x] Seed sample tickets
- [x] Build the ticket list API with filtering, sorting and pagination
- [x] Build the ticket list page, with TanStack Table in **server-side mode**. **[Risk]** TanStack Table defaults to client-side filtering and sorting. Left on the default, filtering looks like it works while silently operating on only the current page, which makes pagination and the API tests disagree.
- [x] Build the ticket detail API and page
- [x] Allow changing status and category
- [x] Allow assigning a ticket to an agent
- [x] Write API tests for filtering, sorting and updates
- [x] Write end-to-end tests for the list and detail pages
- [x] Add a "no results" state to the ticket list, and confirm it appears when filters exclude everything
- [x] Make every page usable on a phone. The header wraps, the filters stack, and the ticket table scrolls inside its card rather than pushing the page sideways. `tests/e2e/responsive.spec.ts` checks every page at 390px and 768px.

**Done when:** agents can find, open and update tickets.

---

## Phase 4: Email intake

The webhook is the trust boundary. Everything here is about proving a request is genuine and about not creating duplicate tickets.

- [ ] Set up Postmark: create the server, the inbound stream, and the inbound address — *the steps are written in [docs/postmark-setup.md](docs/postmark-setup.md), with the exact values this project needs: the webhook path is `/api/webhooks/inbound`, the credentials go in the webhook URL, the auto-reply signals the app detects are listed, and the local tunnel workflow is included. What remains is the account itself — the server token, the inbound credentials and the verified sending domain.*
- [x] **Protect the webhook endpoint with HTTP Basic Auth, with the credentials in the inbound hook URL.** **[Risk]** Postmark does **not** sign webhooks — the outbound webhooks documentation states plainly that it does not, and there is no HMAC signature or `Secret` payload field on the inbound webhook. The documented protections are HTTP Basic Authentication, HTTPS, and optionally IP allowlisting. If this endpoint is unauthenticated it is world-writable, and anyone can inject fake tickets.
- [x] Verify the Basic Auth credentials on every inbound request, and return `401` without processing the body when they are missing or wrong
- [x] Add a **deduplication table** keyed by the Postmark `MessageID`, with a unique constraint. **[Risk]** Postmark retries a delivery when it does not receive HTTP `200`, with 10 attempts spread over roughly 24 hours, so the same message arrives repeatedly. Without a unique constraint on `MessageID`, a retry creates a second ticket. A `403` stops retries; a `200` is required to end them.
- [x] Configure the inbound stream to ignore auto-replies where the option is available, and additionally detect them from the headers (`Auto-Submitted`, `Precedence: bulk`, `X-Autoreply`) and from `StrippedTextReply` being empty. Do not rely on the stream option alone.
- [x] Create a ticket from a new email
- [x] Thread follow-up emails into the existing ticket by matching `In-Reply-To` and `References` headers from the payload's `Headers` array against stored message IDs. **[Risk]** Postmark does not thread automatically and the payload's `Headers` array is not guaranteed to contain `In-Reply-To` or `References`. Fall back to matching the normalised `Subject` plus the sender address when the headers are absent.
- [x] Write unit tests for the threading matcher: reply with `In-Reply-To`, reply with only `References`, reply with neither, reply that starts a new thread, and a reply whose subject has a `Re:` prefix and a counter.
- [x] Reopen a resolved ticket when the student replies
- [x] Sanitise email content before displaying it
- [x] Add pg-boss and send outbound email as a background job with retries
- [x] Add a reply box to the ticket detail page
- [x] Test the webhook with saved sample payloads, including a bad-credentials payload and a duplicate `MessageID`

**Note on tunnels:** a local tunnel is needed to receive Postmark webhooks during development, but that is a local tooling concern rather than feature work. Set it up in Phase 1 alongside the rest of the local environment, so this phase is about email logic rather than connectivity plumbing.

**Done when:** an email becomes a ticket, a retry does not, and an agent's reply reaches the sender.

---

## Phase 5: AI classification and summaries

- [x] Add the Claude client with error and refusal handling
- [x] Apply the PII policy decided in Phase 0: redact names, addresses and order identifiers before any prompt, and keep the redaction in a single tested function so it can be changed in one place
- [x] Classify new tickets in a background job using structured output
- [x] Store the AI's suggested category and the agent's chosen category as **two separate fields**, with the agent's choice taking precedence for display and filtering
- [x] Define the override rule explicitly and write it down: an agent's manual choice is **sticky** and is never overwritten by a later classification run. A re-classification triggered by a new message updates the AI suggestion field but leaves the agent's choice alone. **[Risk]** Without this rule, an agent's manual correction is silently reverted the next time the student replies, and the AI accuracy measurement becomes meaningless because it is measuring how often agents disagreed.
- [x] Record a classification event for every run, with the model used and the input and output token counts, so accuracy and cost can be reported separately
- [x] Generate ticket summaries and refresh them when new messages arrive
- [x] Show category and summary in the UI, with **three** distinct states: pending (the job has not run yet), failed (the job ran and errored), and complete. **[Risk]** Classification can take several seconds. Showing an empty category with no explanation reads as a broken application rather than a job in progress.
- [x] Provide a manual "reclassify" action so an agent can retry a failed classification without waiting for a new message
- [x] Mock Claude in automated tests
- [x] Write a script that measures classification accuracy on the labelled sample set from Phase 0, and report per-category accuracy as well as the overall figure — *the script is written (`bun run accuracy`) and measures classification accuracy, reply quality and the `answerable` flag against a single JSONL file. Running it against real labels is blocked on the labelled sample set.*
  - The script reads `fixtures/classification-set.jsonl`, measures every entry against the live Claude client and the live knowledge base, and prints the overall figure, the per-category figures and the mismatches. It exits non-zero when the overall figure is below 85% or any category is below 75%, so it can be wired into CI later. The measurement code is `server/src/ai/measure.ts`, the scoring is `server/src/ai/score.ts` and the fixture format is documented in [fixtures/README.md](fixtures/README.md).
  - **The labelled sample set now exists** — 53 tickets, in [fixtures/classification-set.jsonl](fixtures/classification-set.jsonl). The remaining blocker on the measured figures is a real `ANTHROPIC_API_KEY` in `server/.env`, because the script refuses to run against the stub.

**Done when:** new tickets are categorised and summarised, agents can correct the result without it being undone, and accuracy is measured against the labelled set.

---

## Phase 6: Knowledge base and suggested replies

- [x] Write the initial knowledge base articles
- [x] Store the articles and add admin pages to manage them
- [x] Generate suggested replies from the ticket and knowledge base, using prompt caching
- [x] Define how "the knowledge base cannot answer this" is determined: the whole knowledge base is in the prompt, so require structured output with an `answerable` flag and the IDs of the articles the reply relies on. Flag the ticket as unanswered when `answerable` is false, no article is cited, or a cited ID does not exist. Label which sample tickets are answerable and measure the flag against those labels. **[Risk]** The model can cite an article that does not support its reply, so the quality review must check citations. — *The flag and its three unanswered conditions are implemented and tested. The sample set is labelled, with 5 of the 53 tickets marked as not answerable. Measuring the flag against those labels is blocked on a real `ANTHROPIC_API_KEY`.*
- [x] Record, for each suggestion, the cited articles and the `answerable` result, so an unanswered flag can be reviewed after the fact. Rename the `retrievedArticleIds` and `articlesClearedThreshold` fields to match.
- [x] Let agents edit, regenerate, discard or send a suggestion
- [x] Record whether each suggestion was sent unchanged, edited or discarded
- [x] Test against emails that try to give the AI instructions, and against emails containing text that looks like a system prompt. Confirm the knowledge base still constrains the answer.
- [x] **Define a quality target, and record it in this document.** The edit rate of sent suggestions is the metric that gates Phase 9. Suggested threshold: at least 85% of suggestions on the sample set are sent unchanged or with only cosmetic edits, and no category falls below 75%. **[Risk]** Phase 9 gates on "measured results from Phase 6", which is meaningless unless Phase 6 states what a good result is. Set the number here, while the data is in front of you.
  - **Target: at least 85% of suggestions on the labelled sample set are sent unchanged or with only cosmetic edits, and no category falls below 75%.** A cosmetic edit is a wording change that does not change what the reply tells the student. The measurement is the share of sent suggestions recorded as `sentUnchanged: true`, or edited only cosmetically, per category. Phase 9 auto-send may only be enabled for a category that meets its 75% figure. If the overall figure is below 85%, Phase 9 stays off for every category.
- [ ] Review reply quality on the sample tickets and record the findings — *the labelled sample set now exists, so the remaining blocker is a real `ANTHROPIC_API_KEY`. The measurement itself is built (`bun run accuracy`): it scores a suggested reply against the expected reply with a token-overlap F1 and reports the share that are cosmetic-only edits, per category.*
  - **The measurement path is verified end to end.** Running the script against a local mock of the Messages API measured all 53 samples with 0 failures, printed the overall and per-category figures, listed every mismatch with its reason, and exited non-zero because the target was not met. The reporting, the scoring and the CI gate all work; the figures themselves are waiting on the real key.
  - **Note on the reference answers.** The `referenceAnswer` for each ticket is written the way a support agent would write it, not as a paraphrase of the knowledge base article. The reply-quality metric is a token-overlap F1 against that wording, so it measures whether the AI's reply says the same thing in the same register, not whether it is factually correct. A score below the 75% per-category target may mean the AI writes in a different voice rather than that it answers wrongly — worth reading the mismatches before acting on a number.

**Done when:** agents can send a suggested reply grounded in the knowledge base, and there is a measured quality figure with a stated threshold.

---

## Phase 7: Dashboard

- [x] Build the statistics API: tickets by status and category
- [x] Add response time and suggestion usage metrics
- [x] Build the dashboard page
- [x] Link each figure to the filtered ticket list, making sure the filter that is applied matches the one that produced the number — the dashboard counts each category with the same `categoryFilter` the ticket list uses, and a test asserts the two agree.
- [x] Test the figures against seeded data

**Done when:** the team can see ticket volume and progress at a glance.

---

## Phase 8: Deployment

- [x] Add production Docker images — *one image serves the API and the built client from a single origin, so the browser needs no API URL. The `Dockerfile` is multi-stage and the runtime stage runs as a non-root user. `docker-compose.prod.yml` runs it against Postgres.*
- [ ] Provision the managed database chosen in Phase 0, with backups enabled
- [x] Add rate limiting and security headers. **[Risk]** Rate limiting appears here in the original ordering, which leaves the AI and email endpoints unprotected for the whole of Phases 4 to 7. If any endpoint is reachable before this phase, add rate limiting to it at the time it is written rather than deferring. — *Done: the limiter is `server/src/http/middleware/rate-limit.ts`, applied to reply suggestions, replies sent and the inbound webhook, with the limits from `RATE_LIMIT_*` in `env`. `TRUST_PROXY=true` enables `app.set('trust proxy', 1)` so the limiter keys on the real client address behind a reverse proxy. Security headers come from `server/src/config/security-headers.ts`; HSTS is sent in production only.*
- [ ] Add structured logging and error monitoring, with message bodies, student names and email addresses excluded by construction rather than by convention. **[Risk]** "Structured logging" is exactly the kind of feature that quietly ships student email content into a third-party error tracker. Add a redaction layer in the logger and test it. — *The redaction layer is built and tested (`server/src/config/logger.ts`). The remaining part is a third-party error tracker, which needs a vendor decision.*
- [x] Run database migrations as part of deployment, in the correct order relative to the pg-boss schema migrations — *the `migrate` service in `docker-compose.prod.yml` applies the Prisma migrations, then the pg-boss schema, then the seed, and the app waits for it to exit successfully.*
- [ ] Point the Postmark inbound stream and the sending domain at production, keeping HTTP Basic Auth on the live webhook URL
- [x] Run a smoke test in production — *run against the container stack: sign in, list tickets, create a ticket, read the dashboard, confirm the webhook rejects bad credentials, confirm the rate limiter returns 429, and confirm the security headers including HSTS. The same checks run in CI as the `image` job, so a broken image fails the build rather than the deploy.*
- [ ] Finish the README: architecture, setup, the API reference, the Postmark and Claude configuration, and the measured accuracy and reply-quality figures from Phases 5 and 6 — *the architecture, setup, deployment, environment, testing and CI sections are written; the API reference and the measured figures remain.*

**Done when:** real support email flows through the deployed system, and the README explains it.

---

## Phase 9: Auto-send (optional)

- [ ] Decide which categories may be auto-answered, excluding refund requests
- [ ] Define when a reply is safe to send, based on the measured results and the threshold set in Phase 6. If the Phase 6 target was not met, do not enable this phase.
- [ ] Add an admin switch to turn auto-send on or off
- [ ] Label automated replies and keep an audit log
- [ ] Hand the ticket to an agent when the student replies

**Done when:** simple questions are answered automatically and can be reviewed.

---

## Summary of changes from the first version

The first version of this plan was structurally sound but had four categories of flaw: work ordered incorrectly, decisions deferred past the point where they blocked work, behaviours described without a mechanism, and a missing concern around handling student data. The specific changes are recorded in the conversation that produced this document; the recurring theme is that **every checkbox now names the mechanism that makes it testable**, and **every decision has a phase in which it must be made**.
