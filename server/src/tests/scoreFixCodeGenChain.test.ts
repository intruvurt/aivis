import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: vi.fn() }),
  executeTransaction: vi.fn(),
  isDatabaseAvailable: () => false,
}));

import { codeGenChainFor } from '../services/autoScoreFixService.js';
import { normalizeAiProvider } from '../services/aiProviders.js';

const models = (choice: string | null | undefined) =>
  codeGenChainFor(choice).map((m) => normalizeAiProvider(m).model);

describe('codeGenChainFor', () => {
  it('runs the default chain when nothing is picked', () => {
    const chain = models(null);
    expect(chain[0]).toBe('google/gemini-2.5-flash-lite');
    expect(models('auto')).toEqual(chain);
    expect(models('not-offered')).toEqual(chain);
  });

  it('tries the picked model first, then the default chain as fallback', () => {
    const base = models(null);
    const picked = models('claude-opus-5.5');
    expect(picked[0]).toBe('anthropic/claude-opus-5.5');
    expect(picked.slice(1)).toEqual(base.filter((m) => m !== 'anthropic/claude-opus-5.5'));
  });

  it('does not run the same model twice', () => {
    for (const id of ['claude-haiku-5.5', 'gemini-3.1-pro', 'claude-opus-5.5']) {
      const chain = models(id);
      expect(new Set(chain).size).toBe(chain.length);
    }
  });
});
