import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { diagnoseProblemType } from '../services/citationVerifier.js';
import { canClaimInstallation } from '../routes/githubAppRoutes.js';
import { isReasoningModel, reasoningControlFor } from '../lib/reasoningBudget.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(path.join(here, '..', rel), 'utf8');

describe('PR-P2-01: problem type is never diagnosed from hash-fallback relevance', () => {
  it('reports unsupported when relevance was not measured', () => {
    expect(diagnoseProblemType(true, 'none', null, null)).toBe('unsupported');
  });
  it('keeps the measured split when a real embedding scored relevance', () => {
    expect(diagnoseProblemType(true, 'none', 0.1, null)).toBe('out_of_context');
    expect(diagnoseProblemType(true, 'none', 0.6, null)).toBe('overgeneralized');
  });
});

describe('GitHub App installation claim', () => {
  const me = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const now = Date.parse('2026-12-15T19:00:00Z');
  it('refuses an installation owned by another AiVIS user', () => {
    expect(canClaimInstallation({ user_id: other, created_at: '2026-12-15T18:59:00Z' }, me, now)).toBe(false);
  });
  it('allows a fresh webhook placeholder, the owner, or no row yet', () => {
    expect(canClaimInstallation({ user_id: '583231', created_at: '2026-12-15T18:55:00Z' }, me, now)).toBe(true);
    expect(canClaimInstallation({ user_id: me, created_at: '2025-01-01T00:00:00Z' }, me, now)).toBe(true);
    expect(canClaimInstallation(null, me, now)).toBe(true);
  });
  it('refuses an old placeholder', () => {
    expect(canClaimInstallation({ user_id: '583231', created_at: '2026-12-15T17:00:00Z' }, me, now)).toBe(false);
  });
});

describe('reasoning budget for OpenRouter reasoning models', () => {
  it('sets low effort for gpt-5 and glm, nothing for others', () => {
    expect(reasoningControlFor('openai/gpt-5-mini')).toEqual({ effort: 'low' });
    expect(isReasoningModel('z-ai/glm-5.2')).toBe(true);
    expect(reasoningControlFor('perplexity/sonar')).toBeNull();
    expect(reasoningControlFor('anthropic/claude-sonnet-4.5')).toBeNull();
  });
});

describe('cross-tenant reads found in the body/query id sweep', () => {
  const server = read('server.ts');
  it('anonymised leaderboard no longer returns url, title or domain', () => {
    const start = server.indexOf('"/api/benchmarks/leaderboard"');
    const block = server.slice(start, server.indexOf('"/api/benchmarks/distribution"'));
    expect(block).not.toMatch(/^\s*url,\s*$/m);
    expect(block).not.toContain("result->>'title'");
    expect(block).not.toContain('canonical_domain');
  });
  it('cohort export only reads audits the caller can access', () => {
    const start = server.indexOf('"/api/benchmarks/export"');
    const block = server.slice(start, start + 6000);
    expect((block.match(/wm\.user_id = \$/g) || []).length).toBeGreaterThanOrEqual(2);
  });
  it('v1 PR and fix routes tie the fix and issue to the caller project', () => {
    const v1 = read('routes/v1Routes.ts');
    expect(v1).toContain('WHERE f.id = $1 AND a.project_id = $2');
    expect(v1).toContain('p.org_id = $2 AND p.id = $3');
    expect(v1).toContain('INSTALLATION_NOT_OWNED');
  });
  it('MCP export and remediation match worker-written audit status', () => {
    const mcp = read('routes/mcpServer.ts');
    expect(mcp).not.toMatch(/status = 'complete'`/);
  });
});
