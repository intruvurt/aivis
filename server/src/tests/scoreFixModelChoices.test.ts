import { describe, expect, it } from 'vitest';
import {
  SCOREFIX_MODEL_CHOICES,
  canPickScoreFixModel,
  resolveScoreFixModelChoice,
  scoreFixModelChoiceById,
  scoreFixModelChoicesForTier,
} from '../services/scoreFixModelChoices.js';
import { SCOREFIX_CODE_GEN_CHAIN } from '../services/aiProviders.js';

const ids = (tier: string) => scoreFixModelChoicesForTier(tier).map((c) => c.id);

describe('Score Fix model choices by plan', () => {
  it('gives Observer and Starter no picker', () => {
    for (const tier of ['observer', 'starter', '', 'unknown-tier']) {
      expect(canPickScoreFixModel(tier)).toBe(false);
      expect(ids(tier)).toEqual([]);
    }
  });

  it('adds models plan by plan', () => {
    expect(ids('alignment')).toEqual(['claude-haiku-5.5']);
    expect(ids('signal')).toEqual(['claude-haiku-5.5', 'gemini-3.1-pro']);
    expect(ids('agency')).toEqual(['claude-haiku-5.5', 'gemini-3.1-pro', 'claude-opus-5.5']);
  });

  it('maps legacy tier names the same way as their current names', () => {
    expect(ids('core')).toEqual(ids('alignment'));
    expect(ids('premium')).toEqual(ids('signal'));
  });

  it('uses the OpenRouter ids checked on 19 Dec 2026', () => {
    expect(SCOREFIX_MODEL_CHOICES.map((c) => c.model)).toEqual([
      'anthropic/claude-haiku-5.5',
      'google/gemini-3.1-pro-preview',
      'anthropic/claude-opus-5.5',
    ]);
  });
});

describe('resolveScoreFixModelChoice', () => {
  it('treats empty and "auto" as the default chain for any plan', () => {
    for (const v of [undefined, null, '', '  ', 'auto']) {
      expect(resolveScoreFixModelChoice('observer', v)).toEqual({ ok: true, choice: null });
    }
  });

  it('accepts a choice within the plan', () => {
    const r = resolveScoreFixModelChoice('agency', 'claude-opus-5.5');
    expect(r.ok && r.choice?.model).toBe('anthropic/claude-opus-5.5');
  });

  it('refuses a pick below Alignment', () => {
    expect(resolveScoreFixModelChoice('starter', 'claude-haiku-5.5')).toMatchObject({
      ok: false,
      status: 403,
      code: 'MODEL_CHOICE_TIER',
    });
  });

  it('refuses a model above the plan instead of swapping it', () => {
    const r = resolveScoreFixModelChoice('signal', 'claude-opus-5.5');
    expect(r).toMatchObject({ ok: false, status: 403, code: 'MODEL_CHOICE_TIER' });
    expect(!r.ok && r.error).toMatch(/Agency plan/);
  });

  it('refuses unknown ids and raw vendor model ids', () => {
    for (const v of ['gpt-9', 'anthropic/claude-opus-5.5', 123]) {
      expect(resolveScoreFixModelChoice('agency', v)).toMatchObject({ ok: false, status: 400 });
    }
  });

  it('ignores stored ids that are no longer offered', () => {
    expect(scoreFixModelChoiceById('retired-model')).toBeNull();
    expect(scoreFixModelChoiceById(null)).toBeNull();
  });
});

describe('default Score Fix chain', () => {
  it('starts with Gemini 2.5 instead of GLM', () => {
    const models = SCOREFIX_CODE_GEN_CHAIN.map((m) => m.model);
    expect(models[0]).toBe('google/gemini-2.5-flash-lite');
    expect(models.some((m) => m.startsWith('z-ai/glm'))).toBe(false);
  });
});
