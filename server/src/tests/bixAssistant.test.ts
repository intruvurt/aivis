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

  it('never routes chat through Claude on any tier (owner rule, 18 Dec 2026)', () => {
    for (const tier of ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'] as const) {
      for (const p of getAssistantProviderChain(tier)) {
        expect(p.provider).not.toBe('anthropic');
        expect(p.model.toLowerCase()).not.toContain('claude');
        expect(p.model.toLowerCase().startsWith('anthropic/')).toBe(false);
      }
    }
  });

  it('tries the fast model right after the primary model on paid tiers', () => {
    const models = getAssistantProviderChain('signal').map((p) => p.model);
    expect(models[1]).toBe('google/gemini-2.5-flash-lite');
  });

  it('gives Observer only free models (or self-hosted Ollama), never a paid one', () => {
    const chain = getAssistantProviderChain('observer');
    expect(chain.length).toBeGreaterThan(0);
    expect(chain[0].model).toBe('z-ai/glm-5.3:free');
    for (const p of chain) {
      const free = p.provider === 'ollama' || p.model.endsWith(':free') || p.model === 'openrouter/free';
      expect(free, `${p.model} is not free`).toBe(true);
    }
    expect(chain.map((p) => p.model)).not.toContain('google/gemini-2.5-flash-lite');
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
