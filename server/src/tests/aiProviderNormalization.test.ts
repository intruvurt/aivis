import { describe, expect, it } from 'vitest';
import { normalizeAiProvider } from '../services/aiProviders.js';

describe('normalizeAiProvider', () => {
  it('routes OpenRouter namespace strings through the OpenRouter provider', () => {
    expect(normalizeAiProvider('anthropic/claude-sonnet-4.6')).toMatchObject({
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.6',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    });
  });

  it('routes split OpenRouter namespace configs through the OpenRouter provider', () => {
    expect(
      normalizeAiProvider({
        provider: 'anthropic',
        model: 'claude-sonnet-4.6',
      }),
    ).toMatchObject({
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.6',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    });

    expect(
      normalizeAiProvider({
        provider: 'x-ai',
        model: 'grok-4.1-fast',
      }),
    ).toMatchObject({
      provider: 'openrouter',
      model: 'x-ai/grok-4.1-fast',
    });

    expect(
      normalizeAiProvider({
        provider: 'openai',
        model: 'gpt-5-nano',
      }),
    ).toMatchObject({
      provider: 'openrouter',
      model: 'openai/gpt-5-nano',
    });
  });

  it('does not double-prefix already-qualified OpenRouter model configs', () => {
    expect(
      normalizeAiProvider({
        provider: 'anthropic',
        model: 'anthropic/claude-sonnet-4.6',
      }),
    ).toMatchObject({
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.6',
    });
  });
});
