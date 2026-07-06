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
import type { SSFREvidenceItem } from '@aivis/shared-types';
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

// Every evidence key the canonical scorer reads across the 10 dimensions (avs-v3, 2026+ framework).
const ALL_KEYS = [
  // entity_integrity
  'organization_schema', 'author_entity', 'same_as_links', 'schema_depth',
  // answer_readiness
  'word_count', 'question_headings', 'tldr_block', 'h1_heading', 'heading_hierarchy', 'chunk_quality', 'image_alt_coverage',
  // structured_data_quality
  'json_ld_schemas', 'faq_schema', 'llms_txt_depth', 'agent_routing', 'content_export',
  // retrieval_crawl_authority
  'robots_txt', 'sitemap_freshness', 'canonical_url', 'performance', 'internal_links', 'internal_link_quality', 'llms_txt', 'ai_crawler_access', 'cf_markdown_agents', 'docs_depth',
  // freshness_maintenance
  'article_dates',
  // external_corroboration
  'link_diversity', 'external_links', 'og_tags', 'twitter_card', 'og_image_quality',
  // interpretation_stability
  'title_tag', 'meta_description', 'lang_attribute', 'og_type', 'og_url_consistency',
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

  it('emits all ten canonical categories, every scenario', () => {
    // Expect the canonical families (sorted alphabetically to match .sort() below)
    const expected = [
      'authority_eeat',
      'citation_signal_quality',
      'content_depth',
      'crawlability_bot_access',
      'entity_heading_signals',
      'indexability_link_graph',
      'meta_tags_open_graph',
      'renderability_page_speed',
      'schema_structured_data',
      'security_trust_signals',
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
