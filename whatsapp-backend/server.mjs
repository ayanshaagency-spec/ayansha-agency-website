import http from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 3000);
const VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN || "";
const APP_SECRET = process.env.META_APP_SECRET || "";
const MAX_BODY_BYTES = 1024 * 1024;

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

function validSignature(rawBody, header) {
  if (!APP_SECRET || !header?.startsWith("sha256=")) return false;
  const supplied = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", APP_SECRET).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("Payload too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, JSON.stringify({ ok: true, service: "ayansha-whatsapp-webhook" }), "application/json");
  }

  if (req.method === "GET" && url.pathname === "/webhook") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && VERIFY_TOKEN && token === VERIFY_TOKEN && challenge) {
      return send(res, 200, challenge);
    }
    return send(res, 403, "Webhook verification failed");
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    try {
      const rawBody = await readBody(req);
      if (!validSignature(rawBody, req.headers["x-hub-signature-256"])) {
        return send(res, 401, "Invalid webhook signature");
      }
      let payload;
      try {
        payload = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return send(res, 400, "Invalid JSON");
      }

      // Log event metadata only. Do not log customer phone numbers or message text.
      const entries = Array.isArray(payload.entry) ? payload.entry : [];
      let messageEvents = 0;
      let statusEvents = 0;
      for (const entry of entries) {
        for (const change of (entry.changes || [])) {
          const value = change.value || {};
          messageEvents += Array.isArray(value.messages) ? value.messages.length : 0;
          statusEvents += Array.isArray(value.statuses) ? value.statuses.length : 0;
        }
      }
      console.log(JSON.stringify({
        event: "whatsapp_webhook_received",
        object: payload.object || "unknown",
        entries: entries.length,
        messageEvents,
        statusEvents,
        receivedAt: new Date().toISOString()
      }));
      return send(res, 200, "EVENT_RECEIVED");
    } catch (error) {
      const status = error.message === "Payload too large" ? 413 : 400;
      return send(res, status, error.message || "Bad request");
    }
  }

  return send(res, 404, "Not found");
});

server.listen(PORT, () => {
  console.log(`Ayansha WhatsApp webhook listening on port ${PORT}`);
});
