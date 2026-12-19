// Tests for the isolation probe's expired-login handling.
// Run: node --test scripts/security/two-tenant-isolation-probe.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.PROBE_DELAY_MS = '0';
process.env.AIVIS_API_BASE = 'http://probe.test';
const { authed, judgeCross, judgeList, isExpiredLogin } = await import('./two-tenant-isolation-probe.mjs');

const EXPIRED = { status: 401, text: '{"error":"Token expired. Please sign in again.","code":"TOKEN_EXPIRED"}', json: { error: 'Token expired. Please sign in again.', code: 'TOKEN_EXPIRED' } };
const owner = { email: 'owner@example.com', userId: 'owner-user-0001', privateIds: new Set(['owner-ws-12345678']) };

// Stub fetch: returns queued responses in order and records each request.
let queue = [];
let seen = [];
const realFetch = globalThis.fetch;
function respond(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { 'content-type': 'application/json' } });
}
beforeEach(() => {
  queue = [];
  seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), method: init.method, auth: init.headers.Authorization || null });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request ${init.method} ${url}`);
    return respond(next[0], next[1]);
  };
});
process.on('exit', () => { globalThis.fetch = realFetch; });

test('recognises an expired login, and only that', () => {
  assert.equal(isExpiredLogin(EXPIRED), true);
  assert.equal(isExpiredLogin({ status: 401, text: 'jwt expired', json: null }), true);
  assert.equal(isExpiredLogin({ status: 401, text: '{"error":"Unauthorized"}', json: { error: 'Unauthorized' } }), false);
  assert.equal(isExpiredLogin({ status: 403, text: 'Token expired', json: null }), false);
});

test('an expired login is SKIP, never PASS, for cross and list checks', () => {
  assert.deepEqual(judgeCross(EXPIRED, owner, 'x').slice(0, 1), ['SKIP']);
  assert.deepEqual(judgeList(EXPIRED, owner).slice(0, 1), ['SKIP']);
});

test('real denials and leaks are judged as before', () => {
  const deny = { status: 404, text: '{"error":"not found"}', json: null };
  assert.equal(judgeCross(deny, owner, 'x')[0], 'PASS');
  assert.equal(judgeList({ status: 403, text: '{}', json: null }, owner)[0], 'PASS');
  assert.equal(judgeList({ status: 503, text: '{}', json: null }, owner)[0], 'WARN');
  const leak = { status: 200, text: '{"data":[{"email":"owner@example.com"}]}', json: null };
  assert.equal(judgeList(leak, owner)[0], 'FAIL');
  assert.equal(judgeCross(leak, owner, 'x')[0], 'FAIL');
});

test('renews an expired password login once and retries with the new token', async () => {
  const t = { label: 'A', token: 'old', relogin: null };
  let logins = 0;
  t.relogin = async () => { logins++; t.token = `new-${logins}`; };
  queue = [[401, EXPIRED.json], [200, { data: [] }]];
  const res = await authed(t, '/api/orgs');
  assert.equal(res.status, 200);
  assert.equal(logins, 1);
  assert.equal(t.renewals, 1);
  assert.deepEqual(seen.map((s) => s.auth), ['Bearer old', 'Bearer new-1']);
});

test('does not loop: a second expired answer is returned as-is and judged SKIP', async () => {
  const t = { label: 'A', token: 'old', relogin: async () => { t.token = 'new'; } };
  queue = [[401, EXPIRED.json], [401, EXPIRED.json]];
  const res = await authed(t, '/api/orgs');
  assert.equal(seen.length, 2);
  assert.equal(judgeList(res, owner)[0], 'SKIP');
});

test('a static token cannot be renewed: no retry, and the check is SKIP', async () => {
  const t = { label: 'B', token: 'static' };
  queue = [[401, EXPIRED.json]];
  const res = await authed(t, '/api/orgs');
  assert.equal(seen.length, 1);
  assert.equal(judgeCross(res, owner, 'x')[0], 'SKIP');
});

test('a failed renewal is reported as SKIP, not PASS', async () => {
  const t = { label: 'A', token: 'old', relogin: async () => { throw new Error('login refused'); } };
  queue = [[401, EXPIRED.json]];
  const res = await authed(t, '/api/orgs');
  assert.equal(judgeList(res, owner)[0], 'SKIP');
});

test('an ordinary 401 is not retried', async () => {
  let logins = 0;
  const t = { label: 'A', token: 'tok', relogin: async () => { logins++; } };
  queue = [[401, { error: 'Unauthorized' }]];
  const res = await authed(t, '/api/oauth/clients');
  assert.equal(res.status, 401);
  assert.equal(logins, 0);
  assert.equal(seen.length, 1);
});
