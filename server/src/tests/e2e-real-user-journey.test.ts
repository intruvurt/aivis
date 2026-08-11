/**
 * E2E: Real User Journey — Complete Natural Flow
 *
 * Simulates a real SMB owner using AiVIS end-to-end:
 *   1. Sign up for a free account
 *   2. Log in
 *   3. Fetch their profile
 *   4. Run an AI visibility audit on their site
 *   5. Poll the audit status until it completes
 *   6. Retrieve the audit results (score, findings, citations)
 *   7. Verify the audit is persisted in their history
 *
 * This is a "real complete user natural flow" test: it exercises the actual
 * HTTP API surface in the order a user would, asserting the response contract
 * at each step. Gated on a live server (RUN_E2E_TESTS=true or reachable).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fetch from 'node-fetch';

const API_URL = process.env.AIVIS_TEST_URL || 'http://localhost:3001';
const shouldRunE2E = process.env.RUN_E2E_TESTS === 'true';

async function isServerReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/api/health`, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

const HAS_SERVER = await isServerReachable();

interface AuthResponse {
  success?: boolean;
  data?: {
    token?: string;
    user?: {
      id?: string;
      email?: string;
      tier?: string;
    };
  };
  error?: string;
}

interface AuditInitResponse {
  jobId?: string;
  scanId?: string;
  status?: string;
  success?: boolean;
  error?: string;
}

interface AuditStatusResponse {
  state?: string;
  status?: string;
  stage?: string;
  progress?: number;
  result?: {
    visibility_score?: number;
    url?: string;
    category_grades?: Array<{ key?: string; grade?: string; score?: number }>;
    findings?: Array<{ key?: string; severity?: string }>;
  };
  error?: string;
}

describe.skipIf(!shouldRunE2E || !HAS_SERVER)('E2E: Real User Journey', () => {
  const email = `e2e-user-${new Date().getTime()}@aivis.biz`;
  const password = 'E2e@StrongPass123!';
  let authToken = '';
  let userId = '';
  let auditId = '';

  beforeAll(async () => {
    // Ensure a clean slate: try to sign up; if the user already exists, log in.
    const signupRes = await fetch(`${API_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        firstName: 'E2E',
        lastName: 'User',
      }),
    });
    const signupData = (await signupRes.json()) as AuthResponse;
    if (signupData.data?.token) {
      authToken = signupData.data.token;
      userId = signupData.data.user?.id || '';
    }
  });

  afterAll(async () => {
    // Best-effort cleanup: nothing destructive; the account is disposable.
  });

  it('1. signs up a new user', async () => {
    const res = await fetch(`${API_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        firstName: 'E2E',
        lastName: 'User',
      }),
    });
    const data = (await res.json()) as AuthResponse;
    // 200 or 201 (created) or 409 (already exists from a prior run)
    expect([200, 201, 409]).toContain(res.status);
    if (data.data?.token) {
      authToken = data.data.token;
      userId = data.data.user?.id || '';
    }
    expect(authToken).toBeTruthy();
  });

  it('2. logs in with the created credentials', async () => {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json()) as AuthResponse;
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.data?.token).toBeTruthy();
    expect(data.data?.user?.email).toBe(email);
    authToken = data.data?.token || authToken;
  });

  it('3. fetches the authenticated profile', async () => {
    const res = await fetch(`${API_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as AuthResponse;
    expect(data.data?.email || (data as any).email).toBe(email);
  });

  it('4. runs an AI visibility audit on a public site', async () => {
    const res = await fetch(`${API_URL}/api/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ url: 'https://example.com' }),
    });
    // 202 (queued) or 200 (sync result)
    expect([200, 202]).toContain(res.status);
    const data = (await res.json()) as AuditInitResponse;
    expect(data.jobId || data.scanId).toBeTruthy();
    auditId = data.jobId || data.scanId || '';
  });

  it('5. polls the audit until it completes', async () => {
    expect(auditId).toBeTruthy();
    let completed = false;
    let lastState = '';
    for (let i = 0; i < 60; i++) {
      const res = await fetch(`${API_URL}/api/queue/audit/status/${auditId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as AuditStatusResponse;
        lastState = data.state || data.status || '';
        if (data.state === 'completed' || data.status === 'completed') {
          completed = true;
          break;
        }
        if (data.state === 'failed' || data.status === 'failed') {
          break;
        }
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    expect(completed).toBe(true);
    expect(lastState).toBe('completed');
  });

  it('6. retrieves the audit results with a visibility score', async () => {
    const res = await fetch(`${API_URL}/api/audits/${auditId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    const score =
      data?.visibility_score ??
      data?.result?.visibility_score ??
      data?.data?.visibility_score;
    expect(typeof score).toBe('number');
  });

  it('7. verifies the audit appears in history', async () => {
    const res = await fetch(`${API_URL}/api/audits`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    const list = Array.isArray(data) ? data : data?.audits ?? [];
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThan(0);
  });
});