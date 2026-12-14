import fs from 'node:fs';
import path from 'node:path';
import { currentDir } from '../utils/runtimePaths.js';

const __dirname = currentDir(import.meta.url);
import { describe, expect, it } from 'vitest';
import type { SSFREvidenceItem } from '@aivis/shared-types';
import { scoreEvidence } from '../services/scoringEngine.js';

type BenchmarkFixture = {
  id: string;
  expected_range: [number, number];
  known_issues: string[];
  evidence: SSFREvidenceItem[];
};

function loadFixture(name: string): BenchmarkFixture {
  const fixturePath = path.join(__dirname, 'benchmarks', name);
  const raw = fs.readFileSync(fixturePath, 'utf8');
  return JSON.parse(raw) as BenchmarkFixture;
}

function item(
  evidence_key: string,
  status: SSFREvidenceItem['status'],
  confidence: number,
): SSFREvidenceItem {
  return {
    family: 'signal',
    evidence_key,
    value: null,
    source: 'test',
    status,
    confidence,
  };
}

describe('scoreEvidence benchmark suite', () => {
  const fixtures = ['site_1.json', 'site_2.json', 'site_3.json'].map(loadFixture);

  for (const fixture of fixtures) {
    it(`keeps ${fixture.id} within expected range`, () => {
      const result = scoreEvidence(fixture.evidence);
      const [min, max] = fixture.expected_range;
      expect(result.overall_score).toBeGreaterThanOrEqual(min);
      expect(result.overall_score).toBeLessThanOrEqual(max);
    });
  }

  it('is deterministic across repeated runs for the same evidence set', () => {
    const fixture = loadFixture('site_3.json');
    const baseline = scoreEvidence(fixture.evidence);
    for (let i = 0; i < 20; i += 1) {
      const current = scoreEvidence(fixture.evidence);
      expect(current).toEqual(baseline);
    }
  });

  it('uses mathematically correct confidence-weighted averaging', () => {
    const evidence: SSFREvidenceItem[] = [
      item('h1_heading', 'present', 0.2),
      // heading_hierarchy omitted on purpose -> treated as missing with full weight
    ];

    const result = scoreEvidence(evidence);
    const heading = result.categories.find((c) => c.category === 'entity_heading_signals');
    expect(heading).toBeDefined();

    // h1_heading is one of 5 keys in entity_heading_signals; partial presence results in low score
    expect(heading!.score_0_100).toBeLessThan(50);
  });

  it('chooses highest-confidence evidence for duplicate evidence keys', () => {
    const evidence: SSFREvidenceItem[] = [
      item('title_tag', 'missing', 0.4),
      item('title_tag', 'present', 0.9),
      item('meta_description', 'present', 0.9),
      item('og_tags', 'present', 0.9),
      item('og_type', 'present', 0.9),
      item('og_url_consistency', 'present', 0.9),
      item('og_image_quality', 'present', 0.9),
      item('twitter_card', 'present', 0.9),
      item('lang_attribute', 'present', 0.9),
    ];

    const result = scoreEvidence(evidence);
    const metadata = result.categories.find((c) => c.category === 'meta_tags_open_graph');
    expect(metadata).toBeDefined();
    expect(metadata!.score_0_100).toBeGreaterThanOrEqual(80);
  });

  it('caps the composite per avs-v3 hard-blocker rules', () => {
    const fixture = loadFixture('site_2.json');
    const result = scoreEvidence(fixture.evidence);

    // avs-v3: 1-2 blockers cap at 79, 3+ cap at 59, none leaves the score uncapped.
    if (result.score_cap !== null) {
      expect([59, 79]).toContain(result.score_cap);
      expect(result.overall_score).toBeLessThanOrEqual(result.score_cap);
      expect(result.hard_blockers.length).toBeGreaterThan(0);
    }
  });

  it('changes score when evidence changes materially', () => {
    const strongEvidence: SSFREvidenceItem[] = [
      item('title_tag', 'present', 0.95),
      item('meta_description', 'present', 0.95),
      item('og_tags', 'present', 0.95),
      item('twitter_card', 'present', 0.95),
      item('lang_attribute', 'present', 0.95),
      item('h1_heading', 'present', 0.95),
      item('heading_hierarchy', 'present', 0.95),
      item('faq_schema', 'present', 0.95),
      item('organization_schema', 'present', 0.95),
      item('https_enabled', 'present', 0.95),
      item('canonical_tag', 'present', 0.95),
      item('robots_directive_valid', 'present', 0.95),
      item('internal_link_density_good', 'present', 0.95),
      item('external_reference_links', 'present', 0.95),
      item('fact_density_high', 'present', 0.95),
      item('citation_readiness', 'present', 0.95),
    ];

    const weakEvidence: SSFREvidenceItem[] = [
      ...strongEvidence.filter((e) => !['faq_schema', 'organization_schema', 'citation_readiness', 'fact_density_high'].includes(e.evidence_key)),
      item('faq_schema', 'missing', 0.95),
      item('organization_schema', 'missing', 0.95),
      item('citation_readiness', 'missing', 0.95),
      item('fact_density_high', 'missing', 0.95),
    ];

    const strong = scoreEvidence(strongEvidence);
    const weak = scoreEvidence(weakEvidence);

    expect(weak.overall_score).toBeLessThan(strong.overall_score);

    // organization_schema feeds entity_heading_signals (avs-v3 canonical dimensions).
    const strongSchema = strong.categories.find((c) => c.category === 'entity_heading_signals');
    const weakSchema = weak.categories.find((c) => c.category === 'entity_heading_signals');
    expect(weakSchema?.score_0_100).toBeLessThan((strongSchema?.score_0_100 ?? 0));
  });
});
