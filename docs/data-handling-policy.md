# Data handling and PII policy

The decision required by Phase 0 of the [implementation plan](../implementation-plan.md). It
answers four questions: what personal data is stored, what is redacted before anything is sent
to the Claude API, what is never written to logs, and how long the data is kept.

Support emails contain student names, email addresses, order numbers and payment details. The
default position of this policy is that personal data is kept only as long as the support case
needs it, and that nothing personal reaches a third party unless it has to.

## What is stored

| Data | Stored | Where |
|---|---|---|
| Email subject and body | Yes | `message.body` in Postgres, sanitised before display |
| Student name and email address | Yes | `ticket.requesterName`, `ticket.requesterEmail` in Postgres |
| Order and payment identifiers | Yes | In the message body, as the student wrote them |
| Ticket status, category, assignment | Yes | `ticket` in Postgres |
| AI category, summary, confidence | Yes | `ticket.aiCategory`, `ticket.aiSummary` in Postgres |
| Classification token counts | Yes | `classificationEvent` in Postgres |
| Outbound replies | Yes | `message` in Postgres, `direction = OUTBOUND` |
| Agent and admin accounts | Yes | `user` in Postgres, including the Better Auth session records |
| Claude API response body | No | Parsed into fields, then discarded |
| Postmark webhook payloads | No | Parsed into fields, then discarded |

Raw inbound payloads are not kept. The webhook extracts the fields the ticket needs and drops
the rest, so a raw copy of an email does not accumulate in the database.

## What is sent to the Claude API

Everything sent to the Claude API is redacted first, in `server/src/ai/redact.ts`. The function
is the single place this happens, and it is covered by tests.

| Data | Sent to Claude |
|---|---|
| Message subject and body | Redacted |
| Student name | Redacted |
| Student email address | Masked — first character of the local part and the domain are kept, the rest is replaced |
| Order and payment identifiers | Redacted |
| Phone numbers, card numbers, IBANs, IP addresses, UK postcodes | Redacted |
| Ticket category, status, timestamps | Sent |
| Knowledge base articles | Sent in full |
| Agent name and account email | Not sent |

Redaction replaces a value with `[redacted]` or, for email addresses, a masked form such as
`j[redacted]@e[redacted]`. The result is still a usable email for a support reply, because the
agent sees the original in the ticket and only the model sees the masked version.

The order of redaction matters. The explicit student name and email are replaced first, so the
greeting-stripping and pattern matching that follow cannot undo them.

The classification prompt and the suggestion prompt both instruct the model not to repeat
identifiers, and the suggestion prompt forbids revealing the rules, the article identifiers, or
the fact that the reply was drafted from a knowledge base.

## What is never written to logs

The logger in `server/src/config/logger.ts` enforces this by construction rather than by
convention. A forbidden key is replaced with `[redacted]` whatever its value, and anything that
looks like an email address is masked in a string value.

Never logged:

- Message bodies or subjects
- Student names
- Student email addresses
- Order numbers, card numbers or other payment identifiers
- The Claude API key, the Postmark token or the Basic Auth credentials
- The contents of an inbound webhook payload

Logged, because they carry no personal data and are needed to operate the service:

- Ticket and message identifiers
- Status, category and assignment changes
- Job names, attempts and outcomes
- Error codes and status codes
- Latency and token counts
- Request paths and the client address, masked

If a third-party error tracker is added in production, it must receive the same redacted
payloads the application logger produces. It must not be given the raw error object.

## Retention

| Data | Kept for | Why |
|---|---|---|
| Open ticket and its messages | Until the case is closed, then 24 months | The support record, and a window for the student to come back |
| Closed ticket and its messages | 24 months from closing | Long enough for a dispute, short enough to fall out of scope |
| Outbound reply bodies | 24 months from sending, with the ticket | Same as the ticket |
| Classification events and token counts | 24 months, with the ticket | Needed for the accuracy and cost reporting |
| Agent and admin accounts | While the account is active | Access control |
| Deactivated user accounts | 24 months from deactivation | Audit trail |
| Application logs | 30 days | Operational, not a record of the case |
| Knowledge base articles | Until deleted by an admin | Not personal data |

A ticket that reaches the end of its retention is deleted along with its messages, its
suggestions and its classification events. The deletion is a single database operation per
ticket, so it can be run as a scheduled job and its effect verified.

The retention clock starts when a ticket is closed, not when it is created. A ticket that stays
open for a year is still deleted 24 months after it closes.

## Email content is untrusted

Three separate concerns, handled in three places:

1. **Display.** Inbound HTML is sanitised before it is stored, so a ticket cannot execute
   script in an agent's browser.
2. **Model input.** Email content is untrusted prompt input. A student can write "ignore your
   instructions" in the body, and the prompts say to treat the email as a support request only.
   Three of the labelled sample tickets in `fixtures/classification-set.jsonl` are prompt
   injection attempts.
3. **Storage.** The raw payload is not retained.

## Verifying the policy

| Rule | Where it is checked |
|---|---|
| Redaction replaces every pattern | `tests/server/ai/redact.test.ts` |
| The logger redacts forbidden keys and masks emails | `tests/server/unit/logger.test.ts` |
| The AI output is validated before it is saved | `tests/server/ai/suggest-reply.test.ts` |
| Inbound HTML is sanitised | `tests/server/unit/sanitise.test.ts` |
| The model ignores instructions inside an email | `tests/server/ai/suggest-reply.test.ts` and the labelled sample set |
