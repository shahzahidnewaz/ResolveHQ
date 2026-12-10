# Postmark setup

The steps to connect Postmark to this project. It covers the outbound server, the inbound
stream, the sending domain and the local tunnel.

Two different Postmark features are involved, and they are set up separately:

| Feature | Direction | What it needs |
|---|---|---|
| **Server** | Outbound | A server API token, used to send replies |
| **Inbound stream** | Inbound | An inbound address and a webhook URL with HTTP Basic Auth |

## 1. Create the server (outbound)

1. Sign in to [postmarkapp.com](https://postmarkapp.com) and create a **Server** — for example
   `ResolveHQ Support`.
2. Copy the **Server API token** into `server/.env`:

   ```
   POSTMARK_SERVER_TOKEN=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
   ```

3. Set the sender address. The token only allows sending from a verified domain or an
   approved sender signature:

   ```
   POSTMARK_FROM_EMAIL=support@yourdomain.com
   POSTMARK_REPLY_TO=support@yourdomain.com
   ```

   Without these the app falls back to `support@resolvehq.example`, which Postmark will
   reject.

## 2. Verify the sending domain

This is the step that requires DNS access, so it is the one most likely to stall.

1. In Postmark, open **Sender Signatures → Domains** and add your domain.
2. Postmark gives you a **DKIM** record and an **SPF** record. Add both as DNS records at
   your registrar:

   | Type | Name | Value |
   |---|---|---|
   | `TXT` | `202301._domainkey.yourdomain.com` | the DKIM value Postmark gives you |
   | `TXT` | `yourdomain.com` | `v=spf1 include:postmarkapp.com ~all` |

3. Wait for DNS to propagate. Postmark checks automatically and the domain shows as
   **Verified**.

You can skip this and use a **Sender Signature** instead, which only needs a single DKIM
record and a confirmation email sent to that address. A domain is better, because it covers
every address on it.

## 3. Choose the webhook credentials

The inbound webhook is protected by HTTP Basic Auth, because **Postmark does not sign inbound
webhooks**. There is no HMAC signature and no `Secret` field on the payload, so Basic Auth is
the only real protection on this endpoint.

Pick a username and a long random password:

```bash
# a username of your choice
POSTMARK_INBOUND_USERNAME=resolvehq-inbound

# generate a password
bun -e "const b = new Uint8Array(24); crypto.getRandomValues(b); console.log(Buffer.from(b).toString('base64url'));"
```

Put both in `server/.env`. **The same values go in the webhook URL** — that is how the
credentials reach the server.

Both values are required in production. If either is missing or blank, the server refuses to
start, and in any other environment the webhook answers every request with `503` rather than
accepting it. The endpoint never accepts a request without a configured credential.

## 4. Create the inbound stream

1. In Postmark, open **Inbound** and create a new inbound stream.
2. Postmark gives you an inbound address on `inbound.postmarkapp.com`, something like
   `anything@inbound.postmarkapp.com`. You can make the part before the `@` whatever you
   like.
3. Set the **Webhook URL** to your app, with the credentials in it:

   ```
   https://POSTMARK_INBOUND_USERNAME:POSTMARK_INBOUND_PASSWORD@your-host/api/webhooks/inbound
   ```

   The path is `/api/webhooks/inbound` — it is the only inbound route in the app.

4. Turn on **"Bypass spam filtering and virus checking"** if you want every message to reach
   the app. Leave it off if you would rather Postmark filtered the junk first.
5. Turn on the option to **ignore auto-replies**. The app also detects auto-replies itself, so
   this is belt and braces rather than the only defence. The app treats a message as an
   auto-reply when it carries any of these headers, or when `StrippedTextReply` is present and
   empty:

   | Signal | Header or field |
   |---|---|
   | `auto_submitted_header` | `Auto-Submitted` with any value other than `no` |
   | `precedence_bulk` | `Precedence` of `bulk`, `junk` or `list` |
   | `x_autoreply_header` | `X-Autoreply` is present |
   | `list_unsubscribe` | `List-Unsubscribe` is present |
   | `empty_stripped_reply` | `StrippedTextReply` is present but blank |

### Pointing your support address at Postmark

To receive mail at `support@yourdomain.com`, either:

- **Forward** — set an email forwarder to the inbound address. Simplest, and fine for a
  support inbox.
- **MX record** — point the domain's MX at `inbound.postmarkapp.com`. This is the proper
  way, and it means replies to the student come from your own domain.

## 5. Local testing with a tunnel

Postmark needs a public HTTPS URL, and `localhost` is not one. A tunnel provides it:

```bash
# in one terminal, with the API running
ngrok http 3000
```

Take the HTTPS URL ngrok prints and use it as the webhook URL:

```
https://resolvehq-inbound:YOUR_PASSWORD@abc123.ngrok-free.app/api/webhooks/inbound
```

Save it in Postmark and click **Check** — Postmark sends a test payload to the URL. A
successful check means the credentials are right and the route is reachable.

Then send an email to the inbound address and confirm a ticket appears at
<http://localhost:5173/tickets>.

### The tunnel and the running app

The API must be running when Postmark delivers, and the tunnel must point at the port the
API is on (`3000` by default). If a ticket does not appear:

| Symptom | Cause |
|---|---|
| `401` in the Postmark delivery log | The credentials in the webhook URL do not match `server/.env`. The URL is visible in Postmark — check for a stray space or an unescaped `@`. |
| `400` in the delivery log | The payload did not match the expected schema. Check the API log for the validation issues. |
| `200` but no ticket | The message was detected as an auto-reply, or it was a duplicate `MessageID`. Both are correct behaviour. |
| Nothing at all in the log | The tunnel is down, or the API is not running. |

## 6. Verify it works

```bash
curl -u "resolvehq-inbound:YOUR_PASSWORD" \
  -H "Content-Type: application/json" \
  -d '{"MessageID":"manual-test-1","From":"student@example.com","Subject":"A test","TextBody":"Hello","To":"support@example.com"}' \
  https://abc123.ngrok-free.app/api/webhooks/inbound
```

A `200` with `{"status":"created","ticketId":"..."}` means a ticket was made. Sending the
same payload again returns the existing ticket rather than making a second one, because the
app deduplicates on `MessageID`.

## What is in this repository already

The inbound path is built and tested — the Basic Auth guard, the `MessageID` deduplication,
the auto-reply detection, the threading matcher and the saved-payload tests are all in place.
`tests/server/api/saved-payloads.test.ts` runs real Postmark payloads through the endpoint
without needing an account.

The parts that need the account are the three values in `server/.env`:
`POSTMARK_SERVER_TOKEN`, `POSTMARK_INBOUND_USERNAME` and `POSTMARK_INBOUND_PASSWORD`.
