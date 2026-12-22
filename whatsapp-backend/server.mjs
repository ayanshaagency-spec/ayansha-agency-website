import http from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 3000);
const VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN || "";
const APP_SECRET = process.env.META_APP_SECRET || "";
const ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || "";
const DEFAULT_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const AUTO_REPLY_ENABLED = process.env.AUTO_REPLY_ENABLED === "true";
const AUTO_REPLY_TEXT = process.env.AUTO_REPLY_TEXT || "Namaste! Ayansha Agency mein aapka swagat hai. Aapko kis service ki jankari chahiye?";
const GRAPH_API_BASE_URL = (process.env.GRAPH_API_BASE_URL || "https://graph.facebook.com/v23.0").replace(/\/$/, "");
const MAX_BODY_BYTES = 1024 * 1024;
const processedMessageIds = new Set();
const MAX_REMEMBERED_MESSAGE_IDS = 10000;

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

async function sendWhatsAppText(to, text, phoneNumberId) {
  if (!ACCESS_TOKEN) throw new Error("WHATSAPP_ACCESS_TOKEN is not configured");
  if (!phoneNumberId) throw new Error("WhatsApp phone number ID is missing");
  const response = await fetch(`${GRAPH_API_BASE_URL}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${ACCESS_TOKEN}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: text }
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    // Do not log response bodies: they may contain identifiers or other sensitive data.
    throw new Error(`WhatsApp send failed with HTTP ${response.status}`);
  }
}

async function processWebhook(payload) {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  let messageEvents = 0;
  let statusEvents = 0;
  let replyAttempts = 0;
  let replyFailures = 0;
  const eventTypes = new Set();

  for (const entry of entries) {
    for (const change of (entry.changes || [])) {
      const value = change.value || {};
      const field = change.field || "unknown";
      eventTypes.add(field);
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      messageEvents += messages.length;
      statusEvents += statuses.length;

      if (!AUTO_REPLY_ENABLED || field !== "messages") continue;
      const phoneNumberId = value.metadata?.phone_number_id || DEFAULT_PHONE_NUMBER_ID;
      for (const message of messages) {
        if (!message?.id || !message?.from || message.type !== "text" || processedMessageIds.has(message.id)) continue;
        replyAttempts += 1;
        try {
          await sendWhatsAppText(message.from, AUTO_REPLY_TEXT, phoneNumberId);
          processedMessageIds.add(message.id);
          if (processedMessageIds.size > MAX_REMEMBERED_MESSAGE_IDS) {
            const oldest = processedMessageIds.values().next().value;
            processedMessageIds.delete(oldest);
          }
        } catch (error) {
          replyFailures += 1;
          console.error(JSON.stringify({
            event: "whatsapp_auto_reply_failed",
            error: error.message,
            receivedAt: new Date().toISOString()
          }));
        }
      }
    }
  }

  console.log(JSON.stringify({
    event: "whatsapp_webhook_received",
    object: payload.object || "unknown",
    entries: entries.length,
    eventTypes: [...eventTypes],
    messageEvents,
    statusEvents,
    autoReplyEnabled: AUTO_REPLY_ENABLED,
    replyAttempts,
    replyFailures,
    receivedAt: new Date().toISOString()
  }));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, JSON.stringify({
      ok: true,
      service: "ayansha-whatsapp-webhook",
      autoReplyEnabled: AUTO_REPLY_ENABLED
    }), "application/json");
  }

  if (req.method === "GET" && url.pathname === "/webhook") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const verified = mode === "subscribe" && Boolean(VERIFY_TOKEN) && token === VERIFY_TOKEN && Boolean(challenge);
    console.log(JSON.stringify({
      event: "whatsapp_webhook_verification",
      verified,
      verifyTokenConfigured: Boolean(VERIFY_TOKEN),
      receivedAt: new Date().toISOString()
    }));
    if (verified) return send(res, 200, challenge);
    return send(res, 403, "Webhook verification failed");
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    console.log(JSON.stringify({
      event: "whatsapp_webhook_http_request",
      method: req.method,
      path: url.pathname,
      contentType: req.headers["content-type"] || null,
      contentLength: req.headers["content-length"] || null,
      signatureHeaderPresent: Boolean(req.headers["x-hub-signature-256"]),
      appSecretConfigured: Boolean(APP_SECRET),
      receivedAt: new Date().toISOString()
    }));
    try {
      const rawBody = await readBody(req);
      const signatureValid = validSignature(rawBody, req.headers["x-hub-signature-256"]);
      console.log(JSON.stringify({
        event: "whatsapp_webhook_signature_check",
        signatureValid,
        bodyBytes: rawBody.length,
        receivedAt: new Date().toISOString()
      }));
      if (!signatureValid) {
        return send(res, 401, "Invalid webhook signature");
      }
      let payload;
      try {
        payload = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return send(res, 400, "Invalid JSON");
      }
      await processWebhook(payload);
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
