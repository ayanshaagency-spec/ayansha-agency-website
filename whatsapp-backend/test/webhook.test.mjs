import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import http from "node:http";
import net from "node:net";

const VERIFY_TOKEN = "test-verify-token-do-not-use-in-production";
const APP_SECRET = "test-app-secret-do-not-use-in-production";

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(err => err ? reject(err) : resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Server exited before becoming healthy");
    try {
      const response = await fetch(baseUrl + "/health");
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become healthy within 5 seconds");
}

function signedHeaders(payload) {
  const signature = createHmac("sha256", APP_SECRET).update(payload).digest("hex");
  return { "content-type": "application/json", "x-hub-signature-256": "sha256=" + signature };
}

test("health, Meta verification, signature validation and safe event diagnostics", async t => {
  const port = await freePort();
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, PORT: String(port), WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN, META_APP_SECRET: APP_SECRET },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  child.stdout.on("data", chunk => { logs += chunk.toString(); });
  child.stderr.on("data", chunk => { logs += chunk.toString(); });
  const base = `http://127.0.0.1:${port}`;
  t.after(() => child.kill("SIGTERM"));
  await waitForHealth(base, child);

  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    ok: true, service: "ayansha-whatsapp-webhook", autoReplyEnabled: false
  });

  const verified = await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=" + VERIFY_TOKEN + "&hub.challenge=challenge-123");
  assert.equal(verified.status, 200);
  assert.equal(await verified.text(), "challenge-123");

  const rejected = await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123");
  assert.equal(rejected.status, 403);

  const payload = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      messages: [{ id: "message-id-private", from: "15551234567", type: "text", text: { body: "hello private" } }],
      statuses: [{ id: "status-id-private" }]
    } }] }]
  });
  const accepted = await fetch(base + "/webhook", {
    method: "POST", headers: signedHeaders(payload), body: payload
  });
  assert.equal(accepted.status, 200);
  assert.equal(await accepted.text(), "EVENT_RECEIVED");

  const badSignature = await fetch(base + "/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + "0".repeat(64) },
    body: payload
  });
  assert.equal(badSignature.status, 401);

  await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(logs, /"messageEvents":1/);
  assert.match(logs, /"statusEvents":1/);
  assert.match(logs, /"eventTypes":\["messages"\]/);
  assert.equal(logs.includes("message-id-private"), false);
  assert.equal(logs.includes("status-id-private"), false);
  assert.equal(logs.includes("15551234567"), false);
  assert.equal(logs.includes("hello private"), false);
  assert.equal(logs.includes(VERIFY_TOKEN), false);
  assert.equal(logs.includes(APP_SECRET), false);
});

test("automatic text reply uses Cloud API and avoids duplicate message IDs in process", async t => {
  const graphPort = await freePort();
  const apiRequests = [];
  const graph = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    apiRequests.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString("utf8"))
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ messages: [{ id: "outgoing-id" }] }));
  });
  await new Promise(resolve => graph.listen(graphPort, "127.0.0.1", resolve));
  t.after(() => graph.close());

  const port = await freePort();
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: {
      ...process.env,
      PORT: String(port),
      WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN,
      META_APP_SECRET: APP_SECRET,
      WHATSAPP_ACCESS_TOKEN: "test-access-token",
      WHATSAPP_PHONE_NUMBER_ID: "test-phone-number-id",
      AUTO_REPLY_ENABLED: "true",
      AUTO_REPLY_TEXT: "Welcome to Ayansha",
      GRAPH_API_BASE_URL: `http://127.0.0.1:${graphPort}`
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  t.after(() => child.kill("SIGTERM"));
  await waitForHealth(`http://127.0.0.1:${port}`, child);

  const payload = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "test-phone-number-id" },
      messages: [{ id: "unique-inbound-id", from: "15550001111", type: "text", text: { body: "Hi" } }]
    } }] }]
  });
  for (let i = 0; i < 2; i++) {
    const response = await fetch(`http://127.0.0.1:${port}/webhook`, {
      method: "POST", headers: signedHeaders(payload), body: payload
    });
    assert.equal(response.status, 200);
  }
  assert.equal(apiRequests.length, 1);
  assert.equal(apiRequests[0].method, "POST");
  assert.equal(apiRequests[0].url, "/test-phone-number-id/messages");
  assert.equal(apiRequests[0].authorization, "Bearer test-access-token");
  assert.deepEqual(apiRequests[0].body, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "15550001111",
    type: "text",
    text: { preview_url: false, body: "Welcome to Ayansha" }
  });
});
