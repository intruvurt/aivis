import { describe, expect, it } from 'vitest';
import { scoringCoverageText, type CanonicalAuditPayload } from '../routes/exportRoutes';

const base: CanonicalAuditPayload = {
  auditId: 'a1',
  url: 'https://example.com',
  analyzed_at: null,
  visibility_score: 90,
  scores: {},
  snapshot: null,
  result: null,
};

describe('export scoring coverage line', () => {
  it('returns null for audits without coverage (older records)', () => {
    expect(scoringCoverageText({ ...base })).toBeNull();
    expect(scoringCoverageText({ ...base, scoring_coverage: null })).toBeNull();
  });

  it('states the evaluated share and names unverified dimensions', () => {
    const text = scoringCoverageText({
      ...base,
      scoring_coverage: { coverage_pct: 60.4, unverified_dimensions: ['Trust', 'Citation'] },
    });
    expect(text).toBe('60% of applicable scoring weight evaluated; not evaluated: Trust, Citation');
  });

  it('omits the tail when every applicable family was evaluated', () => {
    expect(scoringCoverageText({ ...base, scoring_coverage: { coverage_pct: 100 } })).toBe(
      '100% of applicable scoring weight evaluated',
    );
  });
});
