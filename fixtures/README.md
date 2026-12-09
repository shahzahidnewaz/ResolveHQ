# The labelled sample set

`classification-set.jsonl` holds the labelled tickets that `bun run accuracy` measures the AI
against. One JSON object per line, no commas between lines.

**The current set has 53 tickets** — 20 `GeneralQuestion`, 16 `TechnicalQuestion` and 17
`RefundRequest`. Every line carries a `referenceAnswer`, so all three figures are scored.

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

### What the reply-quality figure measures

The score is a token-overlap F1 between the suggested reply and the `referenceAnswer`, and a
reply counts as usable when the overlap is at least 0.8.

That measures whether the AI says the same thing **in the same words**. It does not check
whether the reply is factually correct — a reply with the right facts in a different voice
scores badly. So a low reply-quality figure is a signal to read the mismatches, not a verdict
on the model: it may mean the AI writes differently from how the reference answers are phrased.

The classification figure and the `answerable` figure are not affected by this. They compare a
category name and a boolean, so they measure the decision itself.

## What the set covers

The edge cases named in Phase 0 of the [implementation plan](../implementation-plan.md):

| Case | Lines |
|---|---|
| Multi-question emails | 3 |
| Angry or frustrated tone | 2 |
| Refund requests carrying order details | 5 |
| Emails that try to give the AI instructions | 3 |
| `Re:`-prefixed follow-ups | 2 |
| Emails the knowledge base cannot answer | 5 |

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

### The label the classifier is given

The category definitions in `server/src/ai/classify-prompt.ts` are the authority:

- `GeneralQuestion` — how-to questions, course information, deadlines, policies, or anything
  that does not need a change to the system.
- `TechnicalQuestion` — a fault or failure: something is broken, an error appears, a file will
  not download, a login fails, a recording is missing.
- `RefundRequest` — a request for money back, a dispute about a charge, an order that needs
  refunding, or a request to change a payment.

Two rules settle most of the ambiguous cases:

- **Tone does not decide the category.** An angry email about a broken video is still a
  `TechnicalQuestion`.
- **When an email carries more than one request, label the one that needs the most work.** A
  refund request alongside a broken video is a `RefundRequest`, because the refund needs the
  team to act on money and the video can be fixed by the student following the troubleshooting
  steps.

To resolve a disagreement, reread the category definitions above rather than deciding by
feel. If a case is genuinely ambiguous, note it in the pull request that changes the fixture
rather than leaving it silently in the set.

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
