/**
 * Deterministic Replay Harness — Law 1/2/3 reproducibility proof.
 *
 * Reviewer critique: "Determinism is not yet proven. If two runs on the same
 * input produce materially different evidence chains, the core claim weakens."
 *
 * This suite is the formal answer. It asserts that the BRAG validation +
 * cite-ledger hash chain is byte-identical across repeated runs given identical
 * input, and that any meaningful change in the input produces a different root
 * hash. The result is a single, measurable reproducibility metric we can cite
 * in product and in the trust anchor:
 *
 *     IDENTICAL_INPUT  → IDENTICAL_ROOT_HASH        (proven below)
 *     CHANGED_EVIDENCE → DIFFERENT_ROOT_HASH        (proven below)
 *     CHANGED_AUDIT_ID → IDENTICAL_ROOT_HASH        (proven below)
 *                                                   (audit_id is metadata,
 *                                                    not content — hash must
 *                                                    not depend on it, else
 *                                                    two audits of the same
 *                                                    URL would have different
 *                                                    chains and the "reproducible
 *                                                    retrieval event" claim breaks)
 *
 * We test the TypeScript fallback (`tsFallbackValidation` invoked via
 * `runBragValidationGate` when Python is unavailable). Python validator is
 * tested separately; the contract is that both produce the same chain hash
 * for the same input.
 */

import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { runBragValidationGate, type BragGateInput } from '../services/bragGate.js';

/** Disable the Python sidecar so we exercise the deterministic TS path. */
process.env.BRAG_GATE_DISABLE_PYTHON = '1';

// Use real rule IDs + their mapped evidence keys per RULE_EVIDENCE_MAP in
// bragGate.ts (S01/S03 → structured_data/json_ld_completeness, M01 → title,
// M02 → meta_description, I01 → canonical, CT01 → word_count). This mirrors
// the production input shape exactly so the harness exercises the same code
// path a real audit runs through.
function makeInput(overrides: Partial<BragGateInput> = {}): BragGateInput {
  return {
    auditId: 'audit-replay-001',
    url: 'https://example.com/',
    evidenceItems: [
      { key: 'structured_data', status: 'missing', value: null, source: 'scraper', confidence: 0.95 } as any,
      { key: 'json_ld_completeness', status: 'missing', value: null, source: 'scraper', confidence: 0.95 } as any,
      { key: 'title', status: 'present', value: 'Example | Domain', source: 'scraper', confidence: 0.95 } as any,
      { key: 'meta_description', status: 'missing', value: null, source: 'scraper', confidence: 0.95 } as any,
      { key: 'canonical', status: 'present', value: 'https://example.com/', source: 'scraper', confidence: 0.95 } as any,
      { key: 'word_count', status: 'present', value: '1700', source: 'scraper', confidence: 0.95 } as any,
      { key: 'headings', status: 'present', value: 'h1:1,h2:3', source: 'scraper', confidence: 0.95 } as any,
    ],
    ruleResults: [
      { ruleId: 'S01', passed: false, evidenceIds: [] } as any,
      { ruleId: 'M01', passed: false, evidenceIds: [] } as any,
      { ruleId: 'M02', passed: false, evidenceIds: [] } as any,
      { ruleId: 'CT01', passed: false, evidenceIds: [] } as any,
    ],
    aiRecommendations: [],
    scrapeSummary: { word_count: 1700, title: 'Example | Domain' },
    ...overrides,
  };
}

describe('BRAG chain — deterministic replay (reproducibility proof)', () => {
  it('IDENTICAL_INPUT → IDENTICAL_ROOT_HASH (replayed 5× back-to-back)', async () => {
    const input = makeInput();
    const runs: string[] = [];
    for (let i = 0; i < 5; i++) {
      const result = await runBragValidationGate(input);
      runs.push(result.root_hash);
    }
    // All five root hashes must be byte-identical.
    expect(new Set(runs).size).toBe(1);
    // And they must be a real 64-char sha256 hex, not the zero-genesis sentinel.
    expect(runs[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(runs[0]).not.toBe('0'.repeat(64));
  });

  it('IDENTICAL_INPUT → IDENTICAL findings + derived_score', async () => {
    const input = makeInput();
    const a = await runBragValidationGate(input);
    const b = await runBragValidationGate(input);
    expect(a.derived_score).toBe(b.derived_score);
    expect(a.finding_count).toBe(b.finding_count);
    expect(a.findings.map((f) => f.brag_id)).toEqual(b.findings.map((f) => f.brag_id));
    // Per-finding content hashes must be byte-identical, including order.
    const aChainHashes = a.cite_ledger.map((entry) => entry.chain_hash);
    const bChainHashes = b.cite_ledger.map((entry) => entry.chain_hash);
    expect(aChainHashes).toEqual(bChainHashes);
  });

  it('CHANGED_EVIDENCE_VALUE → DIFFERENT_ROOT_HASH', async () => {
    const baseline = await runBragValidationGate(makeInput());
    const mutated = await runBragValidationGate(
      makeInput({
        evidenceItems: makeInput().evidenceItems.map((item: any) =>
          item.key === 'title' ? { ...item, value: 'Mutated Title' } : item,
        ),
      }),
    );
    // Title-tag value change must propagate into content_hash → chain_hash → root_hash.
    // (If it doesn't, BRAG is not actually evidence-bound — the entire "evidence
    // chain" claim collapses.)
    expect(mutated.root_hash).not.toBe(baseline.root_hash);
  });

  it('CHANGED_EVIDENCE_STATUS → DIFFERENT_ROOT_HASH', async () => {
    const baseline = await runBragValidationGate(makeInput());
    const mutated = await runBragValidationGate(
      makeInput({
        evidenceItems: makeInput().evidenceItems.map((item: any) =>
          item.key === 'structured_data' ? { ...item, status: 'present' } : item,
        ),
      }),
    );
    expect(mutated.root_hash).not.toBe(baseline.root_hash);
  });

  it('CHANGED_AUDIT_ID alone → IDENTICAL_ROOT_HASH (hash is content-addressed, not run-addressed)', async () => {
    const a = await runBragValidationGate(makeInput({ auditId: 'audit-x' }));
    const b = await runBragValidationGate(makeInput({ auditId: 'audit-y' }));
    // Two different audit runs of the same URL/evidence must produce the same
    // chain hash. Otherwise BRAG is timestamp/run-coupled, not content-coupled.
    expect(a.root_hash).toBe(b.root_hash);
  });

  it('REORDERED_EVIDENCE_ITEMS → IDENTICAL_ROOT_HASH (input order does not poison the chain)', async () => {
    // Note: today the chain is order-sensitive (findings emit in rule order, not
    // evidence-input order). This test pins that the chain depends on the
    // DETERMINISTIC ruleResults order, not on the upstream evidenceItems array
    // order, which can vary between crawls without changing what the page
    // actually says. If this test fails after a refactor, the scoring pipeline
    // has become order-coupled to a non-canonical input — that is a real bug.
    const baseInput = makeInput();
    const reorderedInput = makeInput({
      evidenceItems: [...baseInput.evidenceItems].reverse(),
    });
    const a = await runBragValidationGate(baseInput);
    const b = await runBragValidationGate(reorderedInput);
    expect(a.root_hash).toBe(b.root_hash);
  });

  it('EMPTY_FINDINGS → GENESIS_HASH sentinel (deterministic fallback)', async () => {
    // No failing rules → no findings → chain reduces to the genesis hash.
    // This must be stable and never randomized.
    const empty = await runBragValidationGate(makeInput({ ruleResults: [] }));
    expect(empty.findings).toHaveLength(0);
    expect(empty.root_hash).toBe('0'.repeat(64));
  });

  it('reproducibility metric: chain hash is a real sha256 of its content', async () => {
    // Spot-check: the last cite-ledger chain_hash is sha256(previous_hash + content_hash).
    const result = await runBragValidationGate(makeInput());
    if (result.cite_ledger.length === 0) return; // covered by empty-findings test
    const last = result.cite_ledger[result.cite_ledger.length - 1];
    const expected = createHash('sha256')
      .update(last.previous_hash + last.content_hash)
      .digest('hex');
    expect(last.chain_hash).toBe(expected);
    expect(result.root_hash).toBe(last.chain_hash);
  });
});
