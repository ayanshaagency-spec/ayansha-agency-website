# Ayansha Agency WhatsApp webhook backend

Node.js webhook service in the existing Ayansha Agency website repository. It does not replace the GitHub Pages website.

## Endpoints

- `GET /health` — health check and whether automatic replies are enabled.
- `GET /webhook` — Meta webhook verification using `WEBHOOK_VERIFY_TOKEN`.
- `POST /webhook` — validates Meta's `X-Hub-Signature-256`, records safe event diagnostics, and acknowledges the event.
- When explicitly enabled, text messages received on the subscribed `messages` webhook field get a configurable welcome reply through the WhatsApp Cloud API.

## Render environment variables

Required for webhook verification:
- `WEBHOOK_VERIFY_TOKEN`: long random value; must match Meta's Verify Token.
- `META_APP_SECRET`: App Secret from Meta App Dashboard.

Required only for outbound automatic replies:
- `WHATSAPP_ACCESS_TOKEN`: valid Meta access token with the required WhatsApp messaging permission. Keep private.
- `WHATSAPP_PHONE_NUMBER_ID`: the Cloud API phone number ID (not the visible phone number).
- `AUTO_REPLY_ENABLED`: keep `false` until the number is correctly onboarded for Cloud API and a safe test is ready. Set to `true` only after confirming the correct phone number ID and access token.
- `AUTO_REPLY_TEXT`: optional reply text.

The app replies only to incoming text messages. It does not reply to delivery/read status events, non-text messages, or its own outgoing messages. It keeps a bounded in-memory set of recently replied message IDs to reduce duplicate replies; this is not durable across restarts and is not a replacement for a database-backed idempotency store.

## Important rollout safety

The existing number is currently connected to Meta Business Suite Inbox. Do not disconnect it or enable automatic replies until Meta confirms the number's Cloud API / coexistence onboarding is complete and the correct Cloud API phone number ID and token are available. A test phone number and a production phone number have different IDs.

The starter does not yet store customers, messages, leads, or orders. It does not implement CRM, catalogue sync, consent management, billing, or multi-tenant white-label features.

## Tests and deploy

Requires Node.js 20 or newer.

```sh
npm test
npm start
```

Deploy this folder as a Node.js web service. Do not use the GitHub Pages URL as the webhook callback. Set Meta's callback to `https://YOUR-BACKEND-DOMAIN/webhook`, use the matching verify token, and subscribe to `messages`.
