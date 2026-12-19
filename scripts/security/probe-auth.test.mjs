// Run with: node --test scripts/security/probe-auth.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTokenExpired, requestWithRenewal } from "./probe-auth.mjs";

const expired = {
  status: 401,
  text: '{"error":"Token expired. Please sign in again.","code":"TOKEN_EXPIRED"}',
  json: { code: "TOKEN_EXPIRED" },
};
const denied = {
  status: 401,
  text: '{"error":"Unauthorized"}',
  json: { error: "Unauthorized" },
};
const ok = { status: 200, text: "[]", json: [] };

test("detects TOKEN_EXPIRED by json code and by body text", () => {
  assert.equal(isTokenExpired(expired), true);
  assert.equal(
    isTokenExpired({ status: 401, text: "Token expired", json: null }),
    false,
  );
  assert.equal(
    isTokenExpired({ status: 401, text: "TOKEN_EXPIRED", json: null }),
    true,
  );
});

test("a plain 401 or a 200 is not treated as expiry", () => {
  assert.equal(isTokenExpired(denied), false);
  assert.equal(isTokenExpired(ok), false);
  assert.equal(isTokenExpired(undefined), false);
});

test("no renewal when the first response is fine", async () => {
  let renewals = 0;
  const t = { token: "old" };
  const r = await requestWithRenewal(
    t,
    async () => ok,
    async () => {
      renewals++;
      return "new";
    },
  );
  assert.equal(r, ok);
  assert.equal(renewals, 0);
  assert.equal(t.token, "old");
});

test("renews once after expiry and returns the retried response", async () => {
  const seen = [];
  const t = { token: "old" };
  const r = await requestWithRenewal(
    t,
    async (token) => {
      seen.push(token);
      return token === "new" ? ok : expired;
    },
    async () => "new",
  );
  assert.equal(r, ok);
  assert.deepEqual(seen, ["old", "new"]);
  assert.equal(t.token, "new");
});

test("returns the expired response when no renewal is possible, so the check becomes SKIP", async () => {
  let calls = 0;
  const t = { token: "old" };
  const r = await requestWithRenewal(
    t,
    async () => {
      calls++;
      return expired;
    },
    async () => null,
  );
  assert.equal(isTokenExpired(r), true);
  assert.equal(calls, 1);
});

test("retries at most once even if the renewed token also expires", async () => {
  let calls = 0;
  const t = { token: "old" };
  const r = await requestWithRenewal(
    t,
    async () => {
      calls++;
      return expired;
    },
    async () => "new",
  );
  assert.equal(isTokenExpired(r), true);
  assert.equal(calls, 2);
});
