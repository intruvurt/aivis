import { beforeAll, describe, expect, it } from 'vitest';

const runE2E = process.env.RUN_E2E_TESTS === 'true';
const baseUrl = String(process.env.E2E_API_BASE_URL || process.env.API_BASE_URL || 'https://api.aivis.biz').replace(/\/+$/, '');
const bearerToken = String(process.env.E2E_BEARER_TOKEN || process.env.E2E_AUTH_TOKEN || '').trim();
const externalApiKey = String(process.env.E2E_EXTERNAL_API_KEY || '').trim();
const smokeUrl = String(process.env.E2E_SMOKE_URL || 'https://example.com').trim();

const placeholderTokens = new Set([
  'PASTE_VALID_USER_JWT_HERE',
  'YOUR_JWT_HERE',
  '<JWT>',
]);
const hasUsableBearerToken = Boolean(bearerToken) && !placeholderTokens.has(bearerToken);
const shouldRunRailwaySmoke = runE2E && hasUsableBearerToken;

type FeatureStatusPayload = {
  data?: {
    tier?: string;
    capabilities?: {
      hasExports?: boolean;
      hasApiAccess?: boolean;
    };
    usage?: {
      monthlyLimit?: number;
      usedThisMonth?: number;
      remainingThisMonth?: number;
    };
  };
};

type McpToolsPayload = {
  tools?: Array<{ name: string }>;
};

function authHeaders() {
  return {
    Authorization: `Bearer ${bearerToken}`,
  };
}

async function parseJsonSafe(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

describe.skipIf(!shouldRunRailwaySmoke)('Railway-backed smoke: scans, exports, API, MCP', () => {
  let featureStatus: FeatureStatusPayload | null = null;
  let tier = 'observer';
  let hasExports = false;
  let hasApiAccess = false;
  let remainingScans: number | null = null;

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/features/status`, {
      headers: authHeaders(),
    });

    if (res.status === 401) {
      const body = await parseJsonSafe(res);
      throw new Error(
        `E2E bearer token is invalid or expired for ${baseUrl}/api/features/status (401). ` +
          `Set E2E_BEARER_TOKEN to a fresh authenticated user JWT. Response: ${JSON.stringify(body)}`,
      );
    }

    expect(res.status).toBe(200);
    const body = (await parseJsonSafe(res)) as FeatureStatusPayload | null;
    expect(body).toBeTruthy();

    featureStatus = body;
    tier = String(body?.data?.tier || 'observer').toLowerCase();
    hasExports = Boolean(body?.data?.capabilities?.hasExports);
    hasApiAccess = Boolean(body?.data?.capabilities?.hasApiAccess);

    const rawRemaining = body?.data?.usage?.remainingThisMonth;
    remainingScans = Number.isFinite(Number(rawRemaining)) ? Number(rawRemaining) : null;
  });

  it('scan queue endpoint accepts real scan job requests', async () => {
    const res = await fetch(`${baseUrl}/api/audit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ url: smokeUrl, priority: 'normal' }),
    });

    if (remainingScans !== null && remainingScans <= 0) {
      expect([200, 403, 429]).toContain(res.status);
      return;
    }

    expect(res.status).toBe(200);
    const body = await parseJsonSafe(res);
    expect(body).toBeTruthy();
    expect(body?.success).toBe(true);
    expect(typeof body?.jobId).toBe('string');
    expect(String(body?.jobId || '').length).toBeGreaterThan(0);
  });

  it('export PDF endpoint enforces tier unlocks and returns a real PDF payload when enabled', async () => {
    const html = `<html><body><h1>Railway Smoke Export</h1><p>${'evidence '.repeat(32)}</p></body></html>`;

    const res = await fetch(`${baseUrl}/api/features/exports/generate-pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ html, branded: false }),
    });

    if (!hasExports) {
      expect(res.status).toBe(403);
      return;
    }

    expect(res.status).toBe(200);
    expect(String(res.headers.get('content-type') || '')).toContain('application/pdf');
    const bytes = await res.arrayBuffer();
    expect(bytes.byteLength).toBeGreaterThan(64);
  });

  it('API tooling routes respect hasApiAccess and remain callable when unlocked', async () => {
    const res = await fetch(`${baseUrl}/api/features/api-keys`, {
      headers: authHeaders(),
    });

    if (!hasApiAccess) {
      expect(res.status).toBe(403);
      return;
    }

    expect(res.status).toBe(200);
    const body = await parseJsonSafe(res);
    expect(body).toBeTruthy();
    expect(body?.success).toBe(true);
    expect(Array.isArray(body?.data || body?.keys || [])).toBe(true);
  });

  it('external API key usage endpoint responds when a real key is provided', async () => {
    if (!externalApiKey) {
      expect(true).toBe(true);
      return;
    }

    const res = await fetch(`${baseUrl}/api/v1/usage`, {
      headers: {
        Authorization: `Bearer ${externalApiKey}`,
      },
    });

    expect(res.status).toBe(200);
    const body = await parseJsonSafe(res);
    expect(body).toBeTruthy();
    expect(body?.success).toBe(true);
    expect(body?.data).toBeDefined();
  });

  it('MCP tools endpoint is reachable and tier-gated on the live deployment', async () => {
    const res = await fetch(`${baseUrl}/api/mcp/tools`, {
      headers: authHeaders(),
    });

    if (tier === 'observer') {
      expect(res.status).toBe(403);
      return;
    }

    expect(res.status).toBe(200);
    const body = (await parseJsonSafe(res)) as McpToolsPayload | null;
    expect(body).toBeTruthy();
    expect(Array.isArray(body?.tools)).toBe(true);
    expect((body?.tools || []).length).toBeGreaterThan(0);
  });

  it('WebMCP exposes tools and can execute get_methodology with real auth', async () => {
    const toolsRes = await fetch(`${baseUrl}/api/webmcp/tools`, {
      headers: authHeaders(),
    });

    expect(toolsRes.status).toBe(200);
    const toolsBody = await parseJsonSafe(toolsRes);
    const toolNames = ((toolsBody?.tools || []) as Array<{ name: string }>).map((tool) => tool.name);
    expect(toolNames).toContain('get_methodology');

    const invokeRes = await fetch(`${baseUrl}/api/webmcp/tools/get_methodology`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({}),
    });

    expect(invokeRes.status).toBe(200);
    const invokeBody = await parseJsonSafe(invokeRes);
    expect(invokeBody).toBeTruthy();
    expect(invokeBody?.tool).toBe('get_methodology');
    expect(invokeBody?.result).toBeDefined();
  });
});
