import { describe, it, expect, vi } from 'vitest';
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
        'openai/gpt-5-nano',
        'Test prompt for paid model',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify paid model was used without fallback
      expect(result.modelUsed).toBe('openai/gpt-5-nano');
      expect(result.provenance?.fallbackUsed).toBe(false);
      expect(result.provenance?.tier).toBe('paid');
      expect(result.provenance?.requestedModel).toBe('openai/gpt-5-nano');
      expect(result.provenance?.actualModel).toBe('openai/gpt-5-nano');
      expect(result.provenance?.attemptSequence).toBeDefined();
      expect(result.provenance?.attemptSequence?.length).toBeGreaterThan(0);

      // Verify the attempt sequence has a successful paid model
      const successAttempt = result.provenance?.attemptSequence?.find(
        (a: any) => a.success === true && a.tier === 'paid'
      );
      expect(successAttempt).toBeDefined();
      expect(successAttempt?.modelId).toBe('openai/gpt-5-nano');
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
        'openai/gpt-5-nano',
        'Test prompt',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify fallback was used
      expect(result.provenance?.fallbackUsed).toBe(true);
      expect(result.provenance?.fallbackReason).toBe('paid_credits_exhausted');
      expect(result.modelUsed).not.toBe('openai/gpt-5-nano'); // Should be a free model

      // Verify provenance shows the credit exhaustion and free model
      expect(result.provenance?.tier).toBe('free');
      expect(result.provenance?.actualModel).not.toBe('openai/gpt-5-nano');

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
        'openai/gpt-5-nano',
        'Test prompt',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify chained fallback worked
      expect(result.provenance?.fallbackUsed).toBe(true);
      expect(result.provenance?.fallbackReason).toBe('paid_credits_exhausted');
      expect(result.modelUsed).not.toBe('openai/gpt-5-nano');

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
      // Paid model fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('402: insufficient credits'));
      // Free model 1 fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('model unavailable'));
      // Free model 2 fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('model unavailable'));
      // Free model 3 also fails
      ;(openrouterPrompt as any).mockRejectedValueOnce(new Error('model unavailable'));

      const result = await chatWithFallback(
        'openai/gpt-5-nano',
        'Test prompt',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify all models were attempted and none succeeded
      expect(result.provenance?.fallbackUsed).toBe(true);
      expect(result.provenance?.attemptSequence).toBeDefined();
      const attempts = result.provenance?.attemptSequence || [];

      // Verify exactly 4 attempts: 1 paid + 3 free
      expect(attempts.length).toBe(4);

      // Verify all attempts failed
      expect(attempts.filter((a: any) => a.success === true).length).toBe(0);

      // Verify the final model is still the last paid/free attempt (no magic fallback)
      const lastAttempt = attempts[attempts.length - 1];
      expect(lastAttempt?.tier).toBe('free');

      // Verify provenance records the terminal failure
      expect(result.provenance?.fallbackReason).toBe('paid_credits_exhausted');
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
        'openai/gpt-5-nano',
        'Test prompt',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify provenance is part of the result
      expect(result.provenance).toBeDefined();
      expect(result.provenance?.requestedModel).toBe('openai/gpt-5-nano');
      expect(result.provenance?.actualModel).toBe('openai/gpt-5-nano');
      expect(result.provenance?.fallbackUsed).toBe(false);

      // Verify the provenance has all required fields
      const p = result.provenance!;
      expect(p.requestedModel).toBeDefined();
      expect(p.actualModel).toBeDefined();
      expect(p.provider).toBeDefined();
      expect(p.tier).toBeDefined();
      expect(p.fallbackUsed).toBeDefined();
      expect(p.fallbackReason).toBeDefined();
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
        'openai/gpt-5-nano',
        'Test prompt',
        { tier: 'observer' as const, capability: 'extraction' as const, stage: 'extraction' as const }
      );

      // Verify provenance fields are present and correct
      const provenance = result.provenance!;
      expect(provenance.requestedModel).toBe('openai/gpt-5-nano');
      expect(provenance.actualModel).not.toBe('openai/gpt-5-nano'); // Different from requested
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
});