# The labelled sample set

`classification-set.jsonl` holds the labelled tickets that `bun run accuracy` measures the AI
against. One JSON object per line, no commas between lines.

Each line has:

| Field | Required | Meaning |
|---|---|---|
| `subject` | yes | The email subject |
| `body` | yes | The email body |
| `expectedCategory` | yes | `GeneralQuestion`, `TechnicalQuestion` or `RefundRequest` |
| `expectedAnswerable` | yes | Whether the knowledge base can answer this email |
| `referenceAnswer` | no | A reply that answers the email. Without it the reply quality is not scored |

Example:

```json
{"subject":"Video lectures will not load","body":"The lecture videos keep buffering forever.","expectedCategory":"TechnicalQuestion","expectedAnswerable":true,"referenceAnswer":"Clear the browser cache for the portal domain and reload. If that does not help, try a different network."}
```

## The targets

`bun run accuracy` measures three things and compares each against the Phase 6 threshold:

- **Classification accuracy** — does the AI pick the labelled category? At least 85% overall.
- **The answerable flag** — does the AI know whether the knowledge base can answer? At least 85%.
- **Reply quality** — is the suggested reply usable unchanged or with only cosmetic edits? At
  least 85%. This is only scored for the lines that carry a `referenceAnswer`.

It also reports the accuracy per category, and fails if any single category falls below 75%.
Phase 9 auto-send may only be enabled for a category that meets its own 75% figure.

## Writing the labels

Label the category by what the student wants, not by the tone of the message. A question that
needs a change to the system is `TechnicalQuestion`; a question about how something works is
`GeneralQuestion`; anything about money back is `RefundRequest`.

Set `expectedAnswerable` to false when the knowledge base in `server/prisma/seed.ts` does not
cover the email. There are articles on resetting a password, buffering videos, refunds,
deadline extensions and downloading course materials, so an email about, say, changing the
email address on an account cannot be answered from them.

Write `referenceAnswer` as the reply you would actually send. The measurement compares the
words, so write it the way you would write it rather than paraphrasing the source article.

## Running it

```bash
bun run db:seed        # the knowledge base the replies are drawn from
bun run accuracy       # uses fixtures/classification-set.jsonl
bun run accuracy -- --samples=fixtures/other-set.jsonl
```

The script needs `ANTHROPIC_API_KEY` in `server/.env`, and it calls the real Claude API for
every sample, so it costs one classification and one reply suggestion per line.

It refuses to run when `ANTHROPIC_STUB=true`. Measuring the stub would report a number that
says nothing about Claude, which is worse than reporting nothing. Set `ANTHROPIC_STUB=false`
for the run, and put it back afterwards if you were using the stub to work on the app.

A relative `--samples=` path is resolved from the repository root, the same place the default
sample set lives.
