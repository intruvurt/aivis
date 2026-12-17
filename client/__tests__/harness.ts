/**
 * AiVIS Cite Ledger E2E Smoke Test Harness
 * Railway-backed. Hits real endpoints. No mocks.
 * Every test here costs real compute, run deliberately.
 *
 * Required env:
 *   AIVIS_API_URL        = https://aivis.biz (or staging URL)
 *   AIVIS_TEST_EMAIL     = test account email
 *   AIVIS_TEST_PASSWORD  = test account password
 *   AIVIS_TEST_API_KEY   = pre-issued API key for API smoke tests
 *   STRIPE_TEST_SECRET   = sk_test_... for Stripe smoke
 *   MCP_TEST_TOKEN       = MCP bearer token for agent-to-agent tests
 */

import { strict as assert } from 'assert';

// ─── Config ──────────────────────────────────────────────────────────────────

export const CONFIG = {
  baseUrl: requireEnv('AIVIS_API_URL'),
  email: requireEnv('AIVIS_TEST_EMAIL'),
  password: requireEnv('AIVIS_TEST_PASSWORD'),
  apiKey: requireEnv('AIVIS_TEST_API_KEY'),
  mcpToken: process.env.MCP_TEST_TOKEN ?? '',
  stripeSecret: process.env.STRIPE_TEST_SECRET ?? '',

  // Real URLs to audit during scan smoke tests
  // Use aivis.biz itself, we know its expected score range
  testUrl: 'https://aivis.biz',
  lowScoreUrl: 'https://example.com', // known low-signal site

  timeouts: {
    scan: 90_000, // 90s, scan can take up to 90s per methodology
    export: 30_000,
    api: 10_000,
    mcp: 20_000,
    auth: 15_000,
  },
} as const;

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`[Smoke] Missing required env: ${key}`);
  return val;
}

// ─── HTTP Client ─────────────────────────────────────────────────────────────

export interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
  apiKey?: string;
  timeoutMs?: number;
  rawBody?: string;
  headers?: Record<string, string>;
}

export interface SmokeResponse<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
  elapsedMs: number;
  ok: boolean;
}

export async function req<T = unknown>(
  path: string,
  opts: RequestOptions = {}
): Promise<SmokeResponse<T>> {
  const url = path.startsWith('http') ? path : `${CONFIG.baseUrl}${path}`;
  const method = opts.method ?? (opts.body ? 'POST' : 'GET');
  const start = Date.now();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'AiVIS Cite Ledger-Smoke-Test/1.0',
    ...opts.headers,
  };

  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  if (opts.apiKey) headers['X-API-Key'] = opts.apiKey;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? CONFIG.timeouts.api);

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: opts.rawBody ?? (opts.body ? JSON.stringify(opts.body) : undefined),
      signal: controller.signal,
    });

    const elapsedMs = Date.now() - start;
    let body: T;

    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
      body = (await res.json()) as T;
    } else {
      body = (await res.text()) as unknown as T;
    }

    return { status: res.status, headers: res.headers, body, elapsedMs, ok: res.ok };
  } finally {
    clearTimeout(timeout);
  }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

let _sessionToken: string | null = null;

export async function getSessionToken(): Promise<string> {
  if (_sessionToken) return _sessionToken;

  // The login endpoint wraps its payload as { success, data: { token, user } }.
  // Fall back to the top level for older response shapes.
  const res = await req<{
    success?: boolean;
    data?: { token: string; user: { id: string; tier: string } };
    token?: string;
    user?: { id: string; tier: string };
  }>('/api/auth/login', {
    method: 'POST',
    body: { email: CONFIG.email, password: CONFIG.password },
    timeoutMs: CONFIG.timeouts.auth,
  });

  assert.equal(res.status, 200, `Auth failed: ${res.status}, ${JSON.stringify(res.body)}`);
  const token = res.body.data?.token ?? res.body.token;
  const user = res.body.data?.user ?? res.body.user;
  assert.ok(token, 'No token in auth response');

  _sessionToken = token;
  log('AUTH', `Session token acquired, tier: ${user?.tier}`);
  return _sessionToken;
}

export function resetSession(): void {
  _sessionToken = null;
}

// ─── Assertions ───────────────────────────────────────────────────────────────

export function assertStatus(res: SmokeResponse, expected: number, context = ''): void {
  assert.equal(
    res.status,
    expected,
    `${context}, expected ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`
  );
}

export function assertField<T>(obj: T, field: keyof T, context = ''): void {
  assert.ok(
    obj[field] !== undefined && obj[field] !== null,
    `${context}, missing field: ${String(field)}`
  );
}

export function assertRange(val: number, min: number, max: number, label = ''): void {
  assert.ok(val >= min && val <= max, `${label}, ${val} not in range [${min}, ${max}]`);
}

export function assertNoLeak(body: unknown, secrets: string[]): void {
  const str = JSON.stringify(body);
  for (const secret of secrets) {
    assert.ok(
      !str.includes(secret),
      `SECURITY: Response body contains secret string matching: ${secret.slice(0, 8)}...`
    );
  }
}

// ─── Poll Until ───────────────────────────────────────────────────────────────

export async function pollUntil<T>(
  fn: () => Promise<T>,
  predicate: (val: T) => boolean,
  opts: { intervalMs?: number; timeoutMs?: number; label?: string } = {}
): Promise<T> {
  const { intervalMs = 3000, timeoutMs = 90_000, label = 'pollUntil' } = opts;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const val = await fn();
    if (predicate(val)) return val;
    await sleep(intervalMs);
  }

  throw new Error(`${label}, timed out after ${timeoutMs}ms`);
}

// ─── Logger ──────────────────────────────────────────────────────────────────

export function log(tag: string, msg: string, data?: unknown): void {
  const ts = new Date().toISOString();
  const line = `[${ts}] [${tag}] ${msg}`;
  console.log(data !== undefined ? `${line}\n${JSON.stringify(data, null, 2)}` : line);
}

export function pass(name: string, elapsedMs?: number): void {
  const timing = elapsedMs !== undefined ? ` (${elapsedMs}ms)` : '';
  console.log(`  ✅ PASS  ${name}${timing}`);
}

export function fail(name: string, err: unknown): void {
  console.error(`  ❌ FAIL  ${name}`);
  console.error(`          ${err instanceof Error ? err.message : String(err)}`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runSuite(
  name: string,
  cases: Record<string, () => Promise<void>>
): Promise<{ passed: number; failed: number; skipped: number }> {
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`  Suite: ${name}`);
  console.log(`${'─'.repeat(60)}`);

  let passed = 0,
    failed = 0;
  const skipped = 0;

  for (const [caseName, fn] of Object.entries(cases)) {
    const start = Date.now();
    try {
      await fn();
      pass(caseName, Date.now() - start);
      passed++;
    } catch (err) {
      fail(caseName, err);
      failed++;
    }
  }

  console.log(`\n  Result: ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  return { passed, failed, skipped };
}
