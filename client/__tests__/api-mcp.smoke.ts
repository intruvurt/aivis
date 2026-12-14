/**
 * Smoke Tests, Public API + MCP Agent-to-Agent
 * Covers: API key auth, quota enforcement, rate limits,
 *         MCP tool calls, agent-to-agent WebMCP routing,
 *         incremental quota consumption
 */

import { strict as assert } from 'assert';
import {
  CONFIG,
  req,
  getSessionToken,
  assertStatus,
  assertField,
  assertRange,
  assertNoLeak,
  log,
  runSuite,
  sleep,
} from './harness.js';

// ─── API Smoke Tests ──────────────────────────────────────────────────────────

export async function runAPISmoke(): Promise<void> {
  await runSuite('Public API, Key Auth + Quota', {
    // ── API key auth works
    'api:valid key returns 200 on analyze endpoint': async () => {
      const res = await req<{ scanId: string }>('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        apiKey: CONFIG.apiKey,
      });
      assertStatus(res, 200, 'API analyze with valid key');
      assertField(res.body, 'scanId', 'API analyze response');
    },

    // ── No API key → 401
    'api:missing key returns 401': async () => {
      const res = await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
      });
      assertStatus(res, 401, 'Missing API key');
      assert.ok(
        (res.body as any).error || (res.body as any).message,
        '401 response missing error message, clients need to know why'
      );
    },

    // ── Wrong API key → 401 (not 403, don't confirm key existence)
    'api:invalid key returns 401 not 403': async () => {
      const res = await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        apiKey: 'aiv_invalid_key_smoke_test',
      });
      assertStatus(res, 401, 'Invalid API key');
    },

    // ── Quota consumption decrements correctly
    'api:quota decrements by 1 per call': async () => {
      // Check quota before
      const before = await req<{ quota: { remaining: number; limit: number } }>('/api/v1/quota', {
        apiKey: CONFIG.apiKey,
      });
      assertStatus(before, 200, 'Quota check before');
      const remainingBefore = before.body.quota.remaining;

      // Make one API call
      await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        apiKey: CONFIG.apiKey,
      });

      // Check quota after
      const after = await req<{ quota: { remaining: number } }>('/api/v1/quota', {
        apiKey: CONFIG.apiKey,
      });
      assertStatus(after, 200, 'Quota check after');

      assert.equal(
        after.body.quota.remaining,
        remainingBefore - 1,
        `Quota didn't decrement: before=${remainingBefore} after=${after.body.quota.remaining}`
      );
      log('API', `Quota: ${remainingBefore} → ${after.body.quota.remaining}`);
    },

    // ── Rate limit header present
    'api:rate limit headers present on every response': async () => {
      const res = await req('/api/v1/quota', { apiKey: CONFIG.apiKey });
      assertStatus(res, 200, 'Quota endpoint');

      // Standard rate limit headers, at least one set must be present
      const hasStandardHeaders =
        res.headers.get('x-ratelimit-limit') ||
        res.headers.get('ratelimit-limit') ||
        res.headers.get('x-quota-remaining');

      assert.ok(
        hasStandardHeaders,
        'No rate limit headers in response, clients cannot self-throttle'
      );
    },

    // ── API response contains no internal secrets
    'api:response exposes no secrets or internal paths': async () => {
      const res = await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        apiKey: CONFIG.apiKey,
      });
      assertNoLeak(res.body, [
        'DATABASE_URL',
        'REDIS_URL',
        'sk_test_',
        'sk_live_',
        'OPENROUTER',
        'DEEPSEEK',
        'host.docker.internal',
        '/home/',
        '/app/src/',
      ]);
    },

    // ── Invalid URL rejected cleanly
    'api:invalid URL returns 422 with clear error': async () => {
      const res = await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: 'not-a-real-url' },
        apiKey: CONFIG.apiKey,
      });
      assertStatus(res, 422, 'Invalid URL rejection');
      assert.ok(
        (res.body as any).error,
        '422 missing error field, client needs to know what was wrong'
      );
    },

    // ── Quota exhausted returns 429 with upgradeUrl
    'api:exhausted quota returns 429 with upgradeUrl': async () => {
      // Only runs if test API key has 0 remaining quota
      const quotaRes = await req<{ quota: { remaining: number } }>('/api/v1/quota', {
        apiKey: CONFIG.apiKey,
      });
      if (quotaRes.body.quota.remaining > 0) {
        log('API', `Skipping exhaustion test, ${quotaRes.body.quota.remaining} remaining`);
        return;
      }

      const res = await req('/api/v1/analyze', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        apiKey: CONFIG.apiKey,
      });
      assertStatus(res, 429, 'Quota exhaustion');
      assert.ok(
        (res.body as any).upgradeUrl,
        '429 missing upgradeUrl, users stuck with no path forward'
      );
    },
  });
}

// ─── MCP Smoke Tests ──────────────────────────────────────────────────────────

interface MCPToolCallRequest {
  tool: string;
  input: Record<string, unknown>;
  agentId?: string;
  traceId?: string;
}

interface MCPToolCallResponse {
  result: unknown;
  quotaConsumed: number;
  traceId: string;
  elapsedMs: number;
  agentId?: string;
}

export async function runMCPSmoke(): Promise<void> {
  if (!CONFIG.mcpToken) {
    console.log('\n  ⚠ Skipping MCP smoke tests, MCP_TEST_TOKEN not set');
    return;
  }

  await runSuite('MCP Agent-to-Agent', {
    // ── MCP tool: aivis_audit
    'mcp:aivis_audit tool returns scan result': async () => {
      const res = await req<MCPToolCallResponse>('/api/mcp/tools/call', {
        method: 'POST',
        body: {
          tool: 'aivis_audit',
          input: { url: CONFIG.testUrl },
          traceId: `smoke-${Date.now()}`,
        } satisfies MCPToolCallRequest,
        token: CONFIG.mcpToken,
        timeoutMs: CONFIG.timeouts.mcp,
      });

      assertStatus(res, 200, 'MCP aivis_audit tool');
      assertField(res.body, 'result', 'MCP response');
      assertField(res.body, 'quotaConsumed', 'MCP response');
      assertField(res.body, 'traceId', 'MCP response');
      assert.equal(res.body.quotaConsumed, 1, 'aivis_audit should consume exactly 1 quota unit');

      const result = res.body.result as any;
      assertRange(result.compositeScore, 0, 100, 'MCP audit compositeScore');
      log(
        'MCP',
        `aivis_audit: score=${result.compositeScore} quotaConsumed=${res.body.quotaConsumed}`
      );
    },

    // ── MCP tool: aivis_score, lightweight score-only call
    'mcp:aivis_score returns score without full finding set': async () => {
      const res = await req<MCPToolCallResponse>('/api/mcp/tools/call', {
        method: 'POST',
        body: {
          tool: 'aivis_score',
          input: { url: CONFIG.testUrl },
        } satisfies MCPToolCallRequest,
        token: CONFIG.mcpToken,
        timeoutMs: CONFIG.timeouts.mcp,
      });

      assertStatus(res, 200, 'MCP aivis_score');
      const result = res.body.result as any;
      assertRange(result.score, 0, 100, 'MCP score');

      // aivis_score should be cheaper than aivis_audit
      assert.ok(
        res.body.quotaConsumed <= 1,
        `aivis_score consumed ${res.body.quotaConsumed}, should be ≤1`
      );
    },

    // ── MCP tool: aivis_cite_ledger, CITE LEDGER check only
    'mcp:aivis_cite_ledger returns ledger entries': async () => {
      const res = await req<MCPToolCallResponse>('/api/mcp/tools/call', {
        method: 'POST',
        body: {
          tool: 'aivis_cite_ledger',
          input: { url: CONFIG.testUrl },
        } satisfies MCPToolCallRequest,
        token: CONFIG.mcpToken,
        timeoutMs: CONFIG.timeouts.mcp,
      });

      assertStatus(res, 200, 'MCP aivis_cite_ledger');
      const ledger = res.body.result as any[];
      assert.ok(Array.isArray(ledger), 'citeLedger result is not an array');
      assert.ok(ledger.length > 0, 'citeLedger is empty');

      for (const entry of ledger.slice(0, 2)) {
        assert.ok(entry.bragId, `Missing bragId in ledger entry`);
      }
    },

    // ── MCP tool call quota is isolated from web UI quota
    'mcp:tool quota debits from api allocation not scan allocation': async () => {
      const beforeApi = await req<{ quota: { api: number; scans: number } }>('/api/v1/quota', {
        apiKey: CONFIG.apiKey,
      });
      const scansBefore = beforeApi.body.quota.scans;
      const apiBefore = beforeApi.body.quota.api;

      await req('/api/mcp/tools/call', {
        method: 'POST',
        body: { tool: 'aivis_score', input: { url: CONFIG.testUrl } },
        token: CONFIG.mcpToken,
        timeoutMs: CONFIG.timeouts.mcp,
      });

      const afterApi = await req<{ quota: { api: number; scans: number } }>('/api/v1/quota', {
        apiKey: CONFIG.apiKey,
      });

      // Scan quota unchanged, MCP uses API quota
      assert.equal(
        afterApi.body.quota.scans,
        scansBefore,
        'MCP call debited scan quota, should debit API quota only'
      );
      assert.equal(afterApi.body.quota.api, apiBefore - 1, 'MCP call did not debit API quota');
    },

    // ── MCP unknown tool returns 404 (not 500)
    'mcp:unknown tool returns 404 not 500': async () => {
      const res = await req('/api/mcp/tools/call', {
        method: 'POST',
        body: { tool: 'does_not_exist', input: {} },
        token: CONFIG.mcpToken,
      });
      assertStatus(res, 404, 'Unknown MCP tool');
    },

    // ── MCP unauthenticated returns 401
    'mcp:unauthenticated tool call returns 401': async () => {
      const res = await req('/api/mcp/tools/call', {
        method: 'POST',
        body: { tool: 'aivis_score', input: { url: CONFIG.testUrl } },
        // no token
      });
      assertStatus(res, 401, 'Unauthenticated MCP call');
    },

    // ── MCP tool list endpoint works
    'mcp:tool list returns available tools': async () => {
      const res = await req<{ tools: Array<{ name: string; description: string }> }>(
        '/api/mcp/tools',
        { token: CONFIG.mcpToken }
      );
      assertStatus(res, 200, 'MCP tool list');
      assert.ok(Array.isArray(res.body.tools), 'tools not an array');
      assert.ok(res.body.tools.length > 0, 'No tools listed');

      const toolNames = res.body.tools.map((t) => t.name);
      assert.ok(toolNames.includes('aivis_audit'), 'aivis_audit not in tool list');
      assert.ok(toolNames.includes('aivis_score'), 'aivis_score not in tool list');
      log('MCP', `Available tools: ${toolNames.join(', ')}`);
    },

    // ── MCP trace ID flows through response
    'mcp:traceId echoed back in response for observability': async () => {
      const traceId = `smoke-trace-${Date.now()}`;
      const res = await req<MCPToolCallResponse>('/api/mcp/tools/call', {
        method: 'POST',
        body: {
          tool: 'aivis_score',
          input: { url: CONFIG.testUrl },
          traceId,
        },
        token: CONFIG.mcpToken,
        timeoutMs: CONFIG.timeouts.mcp,
      });

      assertStatus(res, 200, 'MCP trace echo');
      assert.equal(
        res.body.traceId,
        traceId,
        `traceId not echoed: sent ${traceId}, got ${res.body.traceId}`
      );
    },
  });
}
