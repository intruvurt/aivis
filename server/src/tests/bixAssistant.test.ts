import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query: vi.fn() }) }));

import { getAssistantProviderChain, buildPlanFactsTable, buildAssistantModelOpts } from '../controllers/assistantController.js';
import { PRICING, TIER_LIMITS } from '@aivis/shared-types/server';

describe('BIX assistant provider chain', () => {
  it('never routes chat through grok-4.3 (times out / 404s under data policy)', () => {
    for (const tier of ['observer', 'starter', 'signal', 'agency'] as const) {
      expect(getAssistantProviderChain(tier).map((p) => p.model)).not.toContain('x-ai/grok-4.3');
    }
  });

  it('tries the fast model right after the primary model on paid tiers', () => {
    const models = getAssistantProviderChain('signal').map((p) => p.model);
    expect(models[0]).toBe('anthropic/claude-sonnet-4.5');
    expect(models[1]).toBe('google/gemini-2.5-flash-lite');
  });

  it('puts the fast paid model behind the free models for Observer', () => {
    const models = getAssistantProviderChain('observer').map((p) => p.model);
    const fast = models.indexOf('google/gemini-2.5-flash-lite');
    expect(fast).toBeGreaterThan(0);
    expect(fast).toBeLessThan(models.indexOf('anthropic/claude-sonnet-4.5'));
  });
});

describe('BIX plan facts', () => {
  const table = buildPlanFactsTable();

  it('quotes audit counts and prices from PRICING / TIER_LIMITS', () => {
    expect(table).toContain(`| ${TIER_LIMITS.signal.scansPerMonth} |`);
    expect(table).toContain(`$${PRICING.signal.billing.monthly}/mo`);
    expect(table).toContain(`| ${TIER_LIMITS.alignment.scansPerMonth} |`);
  });

  it('marks white-label as Agency-only', () => {
    const rows = table.split('\n');
    const signal = rows.find((r) => r.startsWith('| Signal'))!;
    const agency = rows.find((r) => r.startsWith('| Agency'))!;
    expect(signal.trim().endsWith('| no |')).toBe(true);
    expect(agency.trim().endsWith('| yes |')).toBe(true);
  });
});

describe('BIX model call options', () => {
  it('asks for plain text, not JSON mode (JSON mode rejected every prose reply)', () => {
    const opts = buildAssistantModelOpts({ maxTokens: 800, systemPrompt: 'sys', timeoutMs: 20_000 });
    expect(opts.responseFormat).toBe('text');
    expect(opts).toMatchObject({ max_tokens: 800, systemPrompt: 'sys', timeoutMs: 20_000 });
  });
});
