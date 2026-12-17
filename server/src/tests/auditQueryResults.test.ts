import { describe, it, expect, vi, beforeEach } from 'vitest';

// aivis.biz public report (17 Dec 2026): branded questions such as
// "is aivis cite ledger legit" showed MISSING, share text stayed on
// "Live AI answer checks were still running" after they finished.

const callAIProvider = vi.fn();
vi.mock('../services/aiProviders.js', async (orig) => {
  const actual = await orig<typeof import('../services/aiProviders.js')>();
  return { ...actual, callAIProvider: (...args: unknown[]) => callAIProvider(...args) };
});

const queries: Array<{ sql: string; params?: unknown[] }> = [];
let linkRow: Record<string, unknown> | null = null;
vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM public_report_links')) return { rows: linkRow ? [linkRow] : [] };
      return { rows: [], rowCount: 1 };
    },
  }),
}));

import { probeQueryViaAI } from '../services/aiAnswerSimulationEngine.js';
import { refreshPublicReportLinkLiveChecks } from '../services/publicReportLinks.js';

beforeEach(() => {
  callAIProvider.mockReset();
  queries.length = 0;
  linkRow = null;
});

describe('probeQueryViaAI mention rule', () => {
  it('counts a brand named by one model (search-grounded only) as mentioned', async () => {
    callAIProvider.mockImplementation(async ({ providerInput }: any) =>
      /sonar/i.test(providerInput.model)
        ? 'AiVIS is an AI citation audit tool at aivis.biz that checks whether answer engines can extract and cite a site.\n{"entities_used":["AiVIS"],"cited_sources":["https://aivis.biz/"]}'
        : 'I am not aware of that product.\n{"entities_used":[],"cited_sources":[]}',
    );
    const out = await probeQueryViaAI('is aivis cite ledger legit', 'AiVIS Cite Ledger', ['AiVIS'], 'signal', 'k');
    expect(out.successful_models).toBeGreaterThan(2);
    expect(out.mentioned).toBe(true);
    // The alias match is not treated as a displaced entity.
    const sonar = Object.entries(out.models).find(([label]) => /sonar/i.test(label))![1];
    expect(sonar.entity_cited).toBe(true);
    expect(sonar.distortion_score).toBe(0);
  });

  it('stays not mentioned when no model names the brand', async () => {
    callAIProvider.mockResolvedValue('Try a generic SEO tool.\n{"entities_used":["Ahrefs"],"cited_sources":[]}');
    const out = await probeQueryViaAI('ai citation audit', 'AiVIS Cite Ledger', ['AiVIS'], 'signal', 'k');
    expect(out.mentioned).toBe(false);
  });
});

describe('refreshPublicReportLinkLiveChecks', () => {
  it('rewrites share text once live checks finish', async () => {
    linkRow = { slug: 'aivis-biz-x', entity_name: 'aivis.biz', visibility_score: 91, snapshot_json: { topGap: 'Thin FAQ' } };
    const ok = await refreshPublicReportLinkLiveChecks('a1', {
      answer_presence_status: 'ready',
      answer_presence: { queries_tested: 15, mentions_found: 4 },
    });
    expect(ok).toBe(true);
    const update = queries.find((q) => q.sql.includes('UPDATE public_report_links'))!;
    const share = String(update.params![4]);
    expect(share).toContain('4 of 15 test questions');
    expect(share).not.toContain('still running');
    expect(share).toContain('/audits/aivis-biz-x');
  });

  it('does nothing when the audit has no public link', async () => {
    expect(await refreshPublicReportLinkLiveChecks('a1', { answer_presence_status: 'ready' })).toBe(false);
    expect(queries.some((q) => q.sql.startsWith('UPDATE'))).toBe(false);
  });
});
