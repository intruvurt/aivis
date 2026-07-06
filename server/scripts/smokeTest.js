#!/usr/bin/env node
/*
 * server/scripts/smokeTest.js
 * Simple smoke test for critical endpoints used by client smoke tests:
 *  - GET /api/billing/reconcile-check
 *  - POST /api/webhooks/stripe/test-replay
 *
 * Usage:
 *   node ./scripts/smokeTest.js --base http://localhost:3000 --admin-key your-admin-key --token your-jwt --eventId evt_123
 */

(async () => {
  const argv = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") opts.base = argv[++i];
    else if (a === "--admin-key") opts.adminKey = argv[++i];
    else if (a === "--token") opts.token = argv[++i];
    else if (a === "--eventId") opts.eventId = argv[++i];
  }

  const base = opts.base || process.env.BASE_URL || "http://localhost:3000";
  const adminKey = opts.adminKey || process.env.ADMIN_KEY || "";
  const token = opts.token || process.env.BEARER_TOKEN || "";
  const eventId =
    opts.eventId || process.env.TEST_STRIPE_EVENT_ID || "evt_test_dummy";

  function mkHeaders(contentType) {
    const h = {};
    if (adminKey) h["x-admin-key"] = adminKey;
    if (token) h["authorization"] = `Bearer ${token}`;
    if (contentType) h["content-type"] = contentType;
    return h;
  }

  async function fetchJson(url, opts = {}) {
    try {
      const res = await fetch(url, opts);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        data = text;
      }
      return { status: res.status, ok: res.ok, data };
    } catch (err) {
      return { status: 0, ok: false, data: String(err) };
    }
  }

  console.log("Base URL:", base);

  // 1) Reconcile check
  console.log("\n[1/2] GET /api/billing/reconcile-check");
  const recUrl = `${base.replace(/\/$/, "")}/api/billing/reconcile-check`;
  const rec = await fetchJson(recUrl, { method: "GET", headers: mkHeaders() });
  console.log("Status:", rec.status);
  console.log("Body:", JSON.stringify(rec.data, null, 2));

  // 2) Webhook replay
  console.log("\n[2/2] POST /api/webhooks/stripe/test-replay");
  const replayUrl = `${base.replace(/\/$/, "")}/api/webhooks/stripe/test-replay`;
  const replay = await fetchJson(replayUrl, {
    method: "POST",
    headers: mkHeaders("application/json"),
    body: JSON.stringify({ eventId }),
  });
  console.log("Status:", replay.status);
  console.log("Body:", JSON.stringify(replay.data, null, 2));

  const exitCode = rec.ok && replay.ok ? 0 : 2;
  process.exit(exitCode);
})();
