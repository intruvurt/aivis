import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SSFREvidenceItem } from '../../../shared/types.js';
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
    const heading = result.categories.find((c) => c.category === 'heading_structure');
    expect(heading).toBeDefined();

    // (100*0.2 + 0*1.0) / (0.2 + 1.0) = 16.66.. -> 17
    expect(heading?.score_0_100).toBe(17);
  });

  it('chooses highest-confidence evidence for duplicate evidence keys', () => {
    const evidence: SSFREvidenceItem[] = [
      item('title_tag', 'missing', 0.4),
      item('title_tag', 'present', 0.9),
      item('meta_description', 'present', 0.9),
      item('og_tags', 'present', 0.9),
      item('twitter_card', 'present', 0.9),
      item('lang_attribute', 'present', 0.9),
    ];

    const result = scoreEvidence(evidence);
    const metadata = result.categories.find((c) => c.category === 'meta_tags_og');
    expect(metadata).toBeDefined();
    expect(metadata?.score_0_100).toBeGreaterThanOrEqual(80);
  });

  it('applies white-paper schema-zero cap at 52', () => {
    const fixture = loadFixture('site_2.json');
    const result = scoreEvidence(fixture.evidence);

    const schema = result.categories.find((c) => c.category === 'schema_structured_data');
    expect(schema?.score_0_100).toBe(0);
    expect(result.overall_score).toBeLessThanOrEqual(52);
    expect(result.score_cap).toBe(52);
    expect(result.hard_blockers.length).toBeGreaterThan(0);
  });
});
