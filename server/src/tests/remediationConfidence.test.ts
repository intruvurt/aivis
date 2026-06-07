/**
 * Deterministic tests for the RemediationTier classifier.
 *
 * The classifier is the production safety boundary for autonomous
 * remediation — pin its behavior so a future LLM-driven "let's just
 * promote everything to verified" regression fails loud.
 */

import { describe, expect, it } from 'vitest';
import {
  computeRemediationTier,
  isAutoApplySafe,
  annotateRecommendation,
} from '../services/remediationConfidence.js';
import type { Recommendation } from '../../../shared/types.js';

function rec(overrides: Partial<Recommendation> = {}): Recommendation {
  return {
    priority: 'medium',
    category: 'schema',
    title: 'Add Organization schema',
    description: 'Page is missing Organization JSON-LD',
    impact: 'Improves entity recognition',
    difficulty: 'easy',
    implementation: 'Insert <script type="application/ld+json">...',
    ...overrides,
  };
}

describe('computeRemediationTier — deterministic tier assignment', () => {
  it('bare model output (no evidence_ids, no brag_id) → suggestion', () => {
    const r = computeRemediationTier(rec());
    expect(r.tier).toBe('suggestion');
    expect(r.confidence).toBeLessThan(0.35);
  });

  it('evidence-anchored but NOT BRAG-validated → still suggestion (hard floor)', () => {
    const r = computeRemediationTier(rec({ evidence_ids: ['ev_abc123'] }));
    expect(r.tier).toBe('suggestion');
  });

  it('BRAG-validated but NO evidence_ids → still suggestion (hard floor)', () => {
    const r = computeRemediationTier(rec({ brag_id: 'BRAG-rule-S01-deadbeef' }));
    expect(r.tier).toBe('suggestion');
  });

  it('BRAG-validated AND evidence-anchored → draft_patch', () => {
    const r = computeRemediationTier(
      rec({ brag_id: 'BRAG-rule-S01-deadbeef', evidence_ids: ['ev_abc123'] }),
    );
    expect(r.tier).toBe('draft_patch');
    expect(r.confidence).toBeGreaterThanOrEqual(0.6);
  });

  it('draft_patch + verified_by_rescan → verified_patch', () => {
    const r = computeRemediationTier(
      rec({
        brag_id: 'BRAG-rule-S01-deadbeef',
        evidence_ids: ['ev_abc123'],
        verified_by_rescan: true,
      }),
    );
    expect(r.tier).toBe('verified_patch');
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('draft_patch + verified_by_approval → verified_patch', () => {
    const r = computeRemediationTier(
      rec({
        brag_id: 'BRAG-rule-S01-deadbeef',
        evidence_ids: ['ev_abc123'],
        verified_by_approval: true,
      }),
    );
    expect(r.tier).toBe('verified_patch');
  });

  it('verified_by_rescan WITHOUT brag_id + evidence_ids does NOT promote to verified', () => {
    // The verified flag is necessary but never sufficient — promotion still
    // requires the draft_patch floor. Otherwise a misconfigured worker could
    // mark anything verified.
    const r = computeRemediationTier(rec({ verified_by_rescan: true }));
    expect(r.tier).toBe('suggestion');
  });

  it('confidence is monotonic across the three tiers', () => {
    const sug = computeRemediationTier(rec()).confidence;
    const draft = computeRemediationTier(
      rec({ brag_id: 'BRAG-x', evidence_ids: ['ev_1'] }),
    ).confidence;
    const verified = computeRemediationTier(
      rec({
        brag_id: 'BRAG-x',
        evidence_ids: ['ev_1'],
        verified_by_rescan: true,
        verified_by_approval: true,
      }),
    ).confidence;
    expect(draft).toBeGreaterThan(sug);
    expect(verified).toBeGreaterThan(draft);
    expect(verified).toBeLessThanOrEqual(1);
  });

  it('deterministic — same input twice → identical assignment', () => {
    const input = rec({
      brag_id: 'BRAG-rule-S01-deadbeef',
      evidence_ids: ['ev_abc123', 'ev_def456'],
      suggested_content: '<script type="application/ld+json">{"@type":"Organization"}</script>',
    });
    const a = computeRemediationTier(input);
    const b = computeRemediationTier(input);
    expect(a).toEqual(b);
  });
});

describe('isAutoApplySafe — production safety boundary', () => {
  it('only verified_patch is auto-apply safe', () => {
    expect(isAutoApplySafe({ remediation_tier: 'verified_patch' })).toBe(true);
    expect(isAutoApplySafe({ remediation_tier: 'draft_patch' })).toBe(false);
    expect(isAutoApplySafe({ remediation_tier: 'suggestion' })).toBe(false);
    expect(isAutoApplySafe({})).toBe(false); // missing tier → never auto-apply
  });
});

describe('annotateRecommendation — pipeline integration', () => {
  it('annotates tier + confidence without mutating input', () => {
    const input = rec({ brag_id: 'BRAG-x', evidence_ids: ['ev_1'] });
    const out = annotateRecommendation(input);
    expect(out.remediation_tier).toBe('draft_patch');
    expect(out.remediation_confidence).toBeGreaterThan(0);
    // Original untouched.
    expect((input as any).remediation_tier).toBeUndefined();
  });
});
