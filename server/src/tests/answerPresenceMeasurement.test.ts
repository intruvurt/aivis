/**
 * E2E finding (2026-12-15): with every AI provider unreachable, 15 of 15 probes
 * failed and the audit still reported citation_coverage_score 100 and
 * answer_presence_score 60. Failed probes are neither hits nor misses.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/embeddingEnsemble.js', () => ({
  evaluateEmbeddingConsensus: vi.fn().mockResolvedValue({ ecsScore: 0 }),
}));

import { computeAnswerPresenceScores } from '../services/answerPresenceService.js';

const identity: any = {
  aliases: [],
  schemaTypes: [],
  entityGraph: { sameAs: [], alternateNames: [], wikipediaUrl: null },
  entitySignals: { ogSiteName: 'Example' },
};

const ev = (over: Record<string, unknown>) =>
  ({
    query: `q-${Math.random()}`,
    mentioned: false,
    position: null,
    citation_strength: 0,
    qualification: { retrievalSucceeded: true, categoryMatched: true },
    ...over,
  }) as any;

describe('answer presence scoring only counts probes that measured something', () => {
  it('reports not_measured and zero coverage when every probe failed', () => {
    const evidence = Array.from({ length: 15 }, () => ev({ qualification: { retrievalSucceeded: false } }));
    const s = computeAnswerPresenceScores(evidence, [], identity);
    expect(s.measurement_status).toBe('not_measured');
    expect(s.measured_query_count).toBe(0);
    expect(s.citation_coverage_score).toBe(0);
    expect(s.answer_presence_score).toBe(0);
  });

  it('uses only successful probes as the coverage denominator', () => {
    const ok = [ev({ mentioned: true, position: 1, citation_strength: 0.8 }), ev({}), ev({}), ev({})];
    const failed = [ev({ qualification: { retrievalSucceeded: false } }), ev({ qualification: { retrievalSucceeded: false } })];
    const gaps = ok.slice(1).map((e) => ({ query: e.query, type: 'citation', cause: 'absent', findingReliability: 1 }));
    const s = computeAnswerPresenceScores([...ok, ...failed], gaps as any, identity);
    expect(s.measurement_status).toBe('partial');
    expect(s.measured_query_count).toBe(4);
    // 3 reliable misses of 4 measured probes = 25%, not (6-3)/6 = 50%.
    expect(s.citation_coverage_score).toBe(25);
  });

  it('a fully measured run is marked measured', () => {
    const s = computeAnswerPresenceScores([ev({ mentioned: true, position: 1, citation_strength: 1 })], [], identity);
    expect(s.measurement_status).toBe('measured');
    expect(s.citation_coverage_score).toBe(100);
  });
});

describe('query trust summary does not report a finding when nothing was measured', () => {
  it('says "Not measured" when every probe failed', async () => {
    const { scoreAudit } = await import('../services/queryTrustEngine.js');
    const queries = [
      { text: 'best code hosting platform', intent: 'commercial' },
      { text: 'github alternatives', intent: 'comparison' },
    ];
    const evidence = queries.map((q) => ev({ query: q.text, qualification: { retrievalSucceeded: false } }));
    const out = scoreAudit(queries, evidence, ['github'], ['software']);
    expect(out.audit_confidence.human_readable).toMatch(/^Not measured/);
    expect(out.audit_confidence.human_readable).not.toMatch(/no meaningful AI answer visibility/);
  });
});
