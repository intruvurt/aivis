/**
 * Golden snapshot suite for the canonical scorer (services/scoringEngine.scoreEvidence).
 *
 * Purpose: a drift safety net for the scoring-engine consolidation. The eventual
 * merge will migrate other scoring stacks (utils/, lib/utils/, ruleEngine) onto
 * this canonical scorer. These snapshots pin the EXACT current output of
 * scoreEvidence for a range of evidence sets, so any change to its behavior
 * during migration fails loudly instead of silently drifting committed scores.
 *
 * To (re)generate after an INTENTIONAL scoring change: `vitest run -u`.
 * Never update blindly — a snapshot diff during a no-op migration is a real bug.
 */

import { describe, expect, it } from 'vitest';
import type { SSFREvidenceItem } from '../../../shared/types.js';
import { scoreEvidence } from '../services/scoringEngine.js';

function item(
  evidence_key: string,
  status: SSFREvidenceItem['status'],
  confidence = 0.9,
): SSFREvidenceItem {
  return { family: 'signal', evidence_key, value: null, source: 'test', status, confidence };
}

/** Build an evidence set from (key -> status) pairs at a fixed confidence. */
function evidenceSet(pairs: Record<string, SSFREvidenceItem['status']>, confidence = 0.9): SSFREvidenceItem[] {
  return Object.entries(pairs).map(([k, s]) => item(k, s, confidence));
}

// Every evidence key the canonical scorer reads across the 7 dimensions.
const ALL_KEYS = [
  // schema_structured_data
  'organization_schema', 'json_ld_schemas', 'faq_schema',
  // content_depth
  'word_count', 'question_headings', 'tldr_block', 'fact_density_high', 'citation_readiness',
  // technical_seo
  'https_enabled', 'canonical_tag', 'robots_directive_valid', 'internal_link_density_good',
  // meta_tags_og
  'title_tag', 'meta_description', 'og_tags', 'twitter_card', 'lang_attribute',
  // ai_readability
  'llms_txt', 'ai_crawler_access',
  // heading_structure
  'h1_heading', 'heading_hierarchy',
  // security_trust
  'external_reference_links',
];

const SCENARIOS: Record<string, SSFREvidenceItem[]> = {
  // Everything present, high confidence — top of the range.
  all_present: ALL_KEYS.map((k) => item(k, 'present', 0.95)),
  // Everything missing — floor.
  all_missing: ALL_KEYS.map((k) => item(k, 'missing', 0.95)),
  // Schema zero (org + json-ld + faq all missing) — exercises the white-paper cap.
  schema_zero: evidenceSet({
    organization_schema: 'missing', json_ld_schemas: 'missing', faq_schema: 'missing',
    title_tag: 'present', meta_description: 'present', og_tags: 'present',
    h1_heading: 'present', heading_hierarchy: 'present', https_enabled: 'present',
    canonical_tag: 'present', word_count: 'present', fact_density_high: 'present',
  }),
  // Realistic mid-tier: good technical + meta, weak schema + content depth.
  mixed_typical: evidenceSet({
    organization_schema: 'present', json_ld_schemas: 'partial', faq_schema: 'missing',
    word_count: 'present', question_headings: 'missing', tldr_block: 'missing',
    fact_density_high: 'partial', citation_readiness: 'missing',
    https_enabled: 'present', canonical_tag: 'present', robots_directive_valid: 'present',
    internal_link_density_good: 'partial',
    title_tag: 'present', meta_description: 'present', og_tags: 'present',
    twitter_card: 'missing', lang_attribute: 'present',
    llms_txt: 'missing', ai_crawler_access: 'present',
    h1_heading: 'present', heading_hierarchy: 'partial',
    external_reference_links: 'partial',
  }),
  // Partial-everything — confidence-weighted averaging across the board.
  all_partial: ALL_KEYS.map((k) => item(k, 'partial', 0.7)),
};

describe('scoreEvidence golden snapshots (drift safety net)', () => {
  for (const [name, evidence] of Object.entries(SCENARIOS)) {
    it(`pins exact output for: ${name}`, () => {
      const result = scoreEvidence(evidence);
      // Snapshot the full deterministic shape: overall, cap, every category score.
      expect({
        overall_score: result.overall_score,
        score_cap: result.score_cap,
        hard_blocker_count: result.hard_blockers.length,
        categories: result.categories
          .map((c) => ({ category: c.category, score_0_100: c.score_0_100 }))
          .sort((a, b) => a.category.localeCompare(b.category)),
      }).toMatchSnapshot();
    });
  }

  it('emits all seven canonical categories, every scenario', () => {
    const expected = [
      'ai_readability', 'content_depth', 'heading_structure', 'meta_tags_og',
      'schema_structured_data', 'security_trust', 'technical_seo',
    ];
    for (const evidence of Object.values(SCENARIOS)) {
      const cats = scoreEvidence(evidence).categories.map((c) => c.category).sort();
      expect(cats).toEqual(expected);
    }
  });

  it('is byte-stable across repeated runs (determinism)', () => {
    for (const evidence of Object.values(SCENARIOS)) {
      const baseline = scoreEvidence(evidence);
      for (let i = 0; i < 10; i += 1) {
        expect(scoreEvidence(evidence)).toEqual(baseline);
      }
    }
  });

  it('preserves monotonicity: all-present outscores all-missing', () => {
    expect(scoreEvidence(SCENARIOS.all_present).overall_score)
      .toBeGreaterThan(scoreEvidence(SCENARIOS.all_missing).overall_score);
  });
});
