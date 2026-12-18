import { afterEach, describe, it, expect, vi } from 'vitest';
import { openrouterPrompt } from '../config/aiProviders';
import { chatWithFallback } from '../config/aiFallbacks';
import { getTierModelPolicy } from '../config/modelPolicy';
import { FREE_MODEL_REGISTRY, PAID_MODEL_REGISTRY, TIER_MODEL_POLICY } from '../config/modelPolicy';

// Mock openrouterPrompt to avoid actual API calls
vi.mock('../config/aiProviders', () => {
  return {
    openrouterPrompt: vi.fn(),
  };
});

describe('Runtime Model Fallback + Provenance Verification', () => {
  // Drop any queued Once-values so one test's leftovers can't leak into the next.
  afterEach(() => {
    (openrouterPrompt as any).mockReset();
  });

  // Helper to get policy for a tier
  const getPolicy = (tier: string) => getTierModelPolicy(tier as any);

  describe('Test A: Paid Model Normal Execution', () => {
    it('should execute paid model successfully without fallback', async () => {
      // Mock successful paid model response
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'paid model response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

      const result = await chatWithFallback(
        'anthropic/claude-sonnet-4.5',
        'Test prompt for paid model',
        { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify paid model was used without fallback
      expect(result.modelUsed).toBe('anthropic/claude-sonnet-4.5');
      expect(result.provenance?.fallbackUsed).toBe(false);
      expect(result.provenance?.tier).toBe('paid');
      expect(result.provenance?.requestedModel).toBe('anthropic/claude-sonnet-4.5');
      expect(result.provenance?.actualModel).toBe('anthropic/claude-sonnet-4.5');
      expect(result.provenance?.attemptSequence).toBeDefined();
      expect(result.provenance?.attemptSequence?.length).toBeGreaterThan(0);

      // Verify the attempt sequence has a successful paid model
      const successAttempt = result.provenance?.attemptSequence?.find(
        (a: any) => a.success === true && a.tier === 'paid'
      );
      expect(successAttempt).toBeDefined();
      expect(successAttempt?.modelId).toBe('anthropic/claude-sonnet-4.5');
    });
  });

  describe('Test B: Credit Exhaustion → Free Fallback', () => {
    it('should detect credit exhaustion and fall back to free model', async () => {
      // First paid model call returns credit exhaustion (402)
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('402: insufficient credits'));
      // Free model call succeeds
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'free model response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

      const result = await chatWithFallback(
        'anthropic/claude-sonnet-4.5',
        'Test prompt',
        { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify fallback was used
      expect(result.provenance?.fallbackUsed).toBe(true);
      expect(result.provenance?.fallbackReason).toBe('paid_credits_exhausted');
      expect(result.modelUsed).not.toBe('anthropic/claude-sonnet-4.5'); // Should be a free model

      // Verify provenance shows the credit exhaustion and free model
      expect(result.provenance?.tier).toBe('free');
      expect(result.provenance?.actualModel).not.toBe('anthropic/claude-sonnet-4.5');

      // Verify attempt sequence has paid model failure then free model success
      expect(result.provenance?.attemptSequence).toBeDefined();
      const paidAttempt = result.provenance?.attemptSequence?.find(
        (a: any) => a.tier === 'paid' && a.success === false
      );
      const freeAttempt = result.provenance?.attemptSequence?.find(
        (a: any) => a.tier === 'free' && a.success === true
      );
      expect(paidAttempt).toBeDefined();
      expect(freeAttempt).toBeDefined();
    });
  });

  describe('Test C: Chained Fallback (Paid → Free#1 → Free#2 → Free#3)', () => {
    it('should execute through all fallback tiers with correct attempt sequence', async () => {
      // Paid model fails with credit exhaustion
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('402: insufficient credits'));
      // Free model 1 fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('model unavailable'));
      // Free model 2 fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('model unavailable'));
      // Free model 3 succeeds
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'free model 3 response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

      const result = await chatWithFallback(
        'anthropic/claude-sonnet-4.5',
        'Test prompt',
        { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify chained fallback worked
      expect(result.provenance?.fallbackUsed).toBe(true);
      expect(result.provenance?.fallbackReason).toBe('paid_credits_exhausted');
      expect(result.modelUsed).not.toBe('anthropic/claude-sonnet-4.5');

      // Verify attempt sequence has all 4 attempts
      expect(result.provenance?.attemptSequence).toBeDefined();
      expect(result.provenance?.attemptSequence?.length).toBe(4);

      // Verify the attempt sequence
      const attempts = result.provenance?.attemptSequence || [];
      expect(attempts.filter((a: any) => a.tier === 'paid' && a.success === false).length).toBe(1); // Paid failed
      expect(attempts.filter((a: any) => a.tier === 'free' && a.success === false).length).toBe(2); // Free #1 and #2 failed
      expect(attempts.filter((a: any) => a.tier === 'free' && a.success === true).length).toBe(1); // Free #3 succeeded

      // Verify the final actual model is free model 3
      const successAttempt = attempts.find((a: any) => a.success === true);
      expect(successAttempt).toBeDefined();
      expect(successAttempt?.tier).toBe('free');
    });
  });

  describe('Test D: Terminal Exhaustion (All Models Fail)', () => {
    it('should terminate controlledly when all models fail', async () => {
      // Paid model fails on credits, then every free fallback is unavailable.
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('402: insufficient credits'));
      ;(openrouterPrompt as any).mockRejectedValue(new Error('model unavailable'));

      // Terminal exhaustion is a controlled rejection naming every model tried,
      // not a fabricated success.
      await expect(
        chatWithFallback(
          'anthropic/claude-sonnet-4.5',
          'Test prompt',
          { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
        )
      ).rejects.toThrow(/All models in fallback chain .* failed: .*insufficient credits.*model unavailable/);

      // One paid attempt plus at least one free fallback attempt.
      expect((openrouterPrompt as any).mock.calls.length).toBeGreaterThan(1);
    });
  });

  describe('Test E: Persistence Through Audit Path', () => {
    it('should persist provenance through the audit/result path', async () => {
      // Set up: paid succeeds
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'test response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

      const result = await chatWithFallback(
        'anthropic/claude-sonnet-4.5',
        'Test prompt',
        { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify provenance is part of the result
      expect(result.provenance).toBeDefined();
      expect(result.provenance?.requestedModel).toBe('anthropic/claude-sonnet-4.5');
      expect(result.provenance?.actualModel).toBe('anthropic/claude-sonnet-4.5');
      expect(result.provenance?.fallbackUsed).toBe(false);

      // Verify the provenance has all required fields
      const p = result.provenance!;
      expect(p.requestedModel).toBeDefined();
      expect(p.actualModel).toBeDefined();
      expect(p.provider).toBeDefined();
      expect(p.tier).toBeDefined();
      expect(p.fallbackUsed).toBeDefined();
      // No fallback happened, so there is no fallback reason to record.
      expect(p.fallbackReason).toBeUndefined();
      expect(p.attemptSequence).toBeDefined();
      expect(p.stage).toBeDefined();
      expect(p.timestamp).toBeDefined();
    });
  });

  describe('Test F: API Round-Trip Verification', () => {
    it('should verify provenance survives API response shape', async () => {
      // Set up: paid succeeds
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'test response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

      const result = await chatWithFallback(
        'anthropic/claude-sonnet-4.5',
        'Test prompt',
        { tier: 'scorefix' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify provenance fields are present and correct
      const provenance = result.provenance!;
      expect(provenance.requestedModel).toBe('anthropic/claude-sonnet-4.5');
      expect(provenance.actualModel).toBe('anthropic/claude-sonnet-4.5'); // paid model served the request
      expect(provenance.tier).toBe('paid');
      expect(provenance.fallbackUsed).toBe(false);
      expect(provenance.attemptSequence).toBeDefined();
      expect(provenance.stage).toBe('extraction');

      // Verify the attempt sequence records the full path
      const attempts = provenance.attemptSequence!;
      expect(attempts.length).toBe(1); // Paid succeeded
      expect(attempts[0].tier).toBe('paid');
      expect(attempts[0].success).toBe(true);
    });
  });

  describe('Observer is free-only (owner rule, 18 Dec 2026)', () => {
    it('has no paid models in the Observer policy', () => {
      expect(PAID_MODEL_REGISTRY.observer).toEqual([]);
      for (const m of getPolicy('observer').free) {
        expect(m.tier).toBe('free');
        expect(m.modelId.endsWith(':free') || m.modelId === 'openrouter/free').toBe(true);
      }
    });

    it('serves an Observer request from a free model without any paid attempt', async () => {
      ;(openrouterPrompt as any).mockResolvedValueOnce({
        choices: [{ message: { content: 'free response' } }],
      });

      const result = await chatWithFallback('openai/gpt-5-mini', 'Test prompt', {
        tier: 'observer' as const,
        capability: 'extraction' as const,
        stage: 'extraction' as const,
      });

      expect(result.modelUsed).toBe('z-ai/glm-5.3:free');
      expect(result.provenance?.tier).toBe('free');
      expect(result.provenance?.attemptSequence?.every((a: any) => a.tier === 'free')).toBe(true);
    });
  });
});
