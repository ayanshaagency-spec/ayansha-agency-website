# Ayansha Agency WhatsApp webhook backend

This small Node.js service is the server-side webhook endpoint for the existing Ayansha Agency website repository. It does not replace the GitHub Pages website.

## Endpoints

- `GET /health` — health check.
- `GET /webhook` — Meta webhook verification using `WEBHOOK_VERIFY_TOKEN`.
- `POST /webhook` — verifies Meta's `X-Hub-Signature-256` using `META_APP_SECRET`, counts incoming message/status events, and acknowledges the event.

For privacy, the starter logs event counts and timestamps only. It does not log message text, customer phone numbers, or access tokens, and it does not yet send outbound messages or save orders.

## Local run

Requires Node.js 20 or newer.

1. Copy `.env.example` to `.env` and set real values locally.
2. Run `npm start`.
3. Check `http://localhost:3000/health`.

Do not commit `.env`, Meta access tokens, app secrets, or webhook verification tokens.

## Deploy

Deploy this folder as a Node.js web service on a host that supports Node.js. Set these environment variables in the host dashboard:

- `WEBHOOK_VERIFY_TOKEN`: a long random value you choose; use the same value in Meta's Verify Token field.
- `META_APP_SECRET`: the App Secret from the Meta app dashboard (keep private).
- `PORT`: usually supplied automatically by the host; otherwise use 3000.

After deployment, set Meta's Callback URL to `https://YOUR-BACKEND-DOMAIN/webhook`, then verify and subscribe to the `messages` webhook field. Do not use the GitHub Pages website URL as the callback URL.

This is the webhook foundation only. Production message sending, catalog sync, persistence, consent management, and order/CRM workflows are separate follow-up work.
