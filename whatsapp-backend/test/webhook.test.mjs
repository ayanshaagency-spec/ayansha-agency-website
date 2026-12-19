import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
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

test("HTTP health and Meta webhook verification/security", async t => {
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

  t.after(() => { child.kill("SIGTERM"); });

  await waitForHealth(base, child);

  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: "ayansha-whatsapp-webhook" });

  const verified = await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=" + VERIFY_TOKEN + "&hub.challenge=challenge-123");
  assert.equal(verified.status, 200);
  assert.equal(await verified.text(), "challenge-123");

  const rejected = await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123");
  assert.equal(rejected.status, 403);

  const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: "message-id" }], statuses: [{ id: "status-id" }] } }] }] });
  const signature = createHmac("sha256", APP_SECRET).update(payload).digest("hex");
  const accepted = await fetch(base + "/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + signature },
    body: payload
  });
  assert.equal(accepted.status, 200);
  assert.equal(await accepted.text(), "EVENT_RECEIVED");

  const badSignature = await fetch(base + "/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + "0".repeat(64) },
    body: payload
  });
  assert.equal(badSignature.status, 401);

  assert.equal(logs.includes("message-id"), false);
  assert.equal(logs.includes("status-id"), false);
  assert.equal(logs.includes(VERIFY_TOKEN), false);
  assert.equal(logs.includes(APP_SECRET), false);
});
