import { describe, expect, it } from 'vitest';
import { buildAiCrawlResult, normalizeFailingRules, pickFailingRules } from '../services/siteCrawl/siteCrawlResults.js';
import type { CrawlPageDetailRow } from '../services/siteCrawl/siteCrawlDb.js';
import type { SiteCrawlJob } from '../services/siteCrawl/types.js';

const job: SiteCrawlJob = {
  id: '11111111-1111-1111-1111-111111111111',
  user_id: 'u1',
  workspace_id: 'w1',
  site_id: 's1',
  tier: 'alignment',
  root_url: 'https://example.com/',
  input_source: 'sitemap',
  status: 'completed',
  total_urls: 3,
  completed_urls: 2,
  failed_urls: 1,
  skipped_urls: 0,
  page_cap: 35,
  concurrency: 4,
  created_at: '2026-12-18T10:00:00Z',
  started_at: '2026-12-18T10:00:00Z',
  completed_at: '2026-12-18T10:01:30Z',
  error: null,
  options: {} as any,
  checkpoint_cursor: 0,
  discovery_method: 'hybrid',
};

function row(over: Partial<CrawlPageDetailRow>): CrawlPageDetailRow {
  return {
    url: 'https://example.com/',
    depth: 0,
    status: 'completed',
    error: null,
    visibility_score: 50,
    top_failing_rules: [],
    scrape_method: 'fetch',
    http_status_code: 200,
    page_title: 'Home',
    canonical_url: 'https://example.com/',
    word_count: 400,
    outlinks: 3,
    audit_id: null,
    audit_score: null,
    audit_at: null,
    nist_rmf_profile: null,
    ...over,
  };
}

describe('buildAiCrawlResult', () => {
  it('derives averages only from scored pages and keeps NIST averages null without audits', () => {
    const result = buildAiCrawlResult(
      job,
      [
        row({ url: 'https://example.com/', visibility_score: 60 }),
        row({ url: 'https://example.com/a', depth: 1, visibility_score: 30 }),
        row({ url: 'https://example.com/b', depth: 2, status: 'failed', visibility_score: null, error: 'timeout' }),
      ],
      [{ source: 'https://example.com/', target: 'https://example.com/a' }],
    );
    expect(result.aggregate.avg_readiness).toBe(45);
    expect(result.aggregate.pages_scored).toBe(2);
    expect(result.aggregate.pages_below_40).toBe(1);
    expect(result.aggregate.nist_profiled).toBe(0);
    expect(result.aggregate.avg_composite_trustworthiness).toBeNull();
    expect(result.counts).toEqual({ discovered: 3, analyzed: 2, failed: 1, skipped: 0, pending: 0 });
    expect(result.navigation_graph).toEqual({ root: job.root_url, nodes: 3, edges: 1, max_depth: 2 });
    expect(result.job.elapsed_ms).toBe(90_000);
    expect(result.calculation_version).toBe('site-crawl-v1');
  });

  it('returns null readiness when nothing could be scored', () => {
    const result = buildAiCrawlResult(job, [row({ status: 'failed', visibility_score: null })], []);
    expect(result.aggregate.avg_readiness).toBeNull();
  });

  it('uses the workspace audit NIST profile and remediation actions when present', () => {
    const profile = {
      composite_trustworthiness_score: 70,
      transparency_score: 60,
      findings: [{ remediation_action: 'Add Organization schema' }, { remediation_action: 'Add Organization schema' }],
    };
    const result = buildAiCrawlResult(
      job,
      [row({ audit_id: 'a1', audit_score: 72, audit_at: '2026-12-17T00:00:00Z', nist_rmf_profile: profile })],
      [],
    );
    expect(result.pages[0].audit).toEqual({ id: 'a1', score: 72, audited_at: '2026-12-17T00:00:00Z' });
    expect(result.aggregate.nist_profiled).toBe(1);
    expect(result.aggregate.avg_composite_trustworthiness).toBe(70);
    expect(result.aggregate.avg_reliability).toBeNull();
    expect(result.aggregate.top_remediations).toEqual([{ action: 'Add Organization schema', count: 2 }]);
  });

  it('counts failing rules by pages and attaches health issues', () => {
    const rule = { rule_id: 'S01', title: 'No Organization schema', severity: 'high', evidence_ids: ['EV-1'] };
    const result = buildAiCrawlResult(
      job,
      [
        row({ url: 'https://example.com/', top_failing_rules: [rule] }),
        row({ url: 'https://example.com/a', top_failing_rules: [rule] }),
      ],
      [],
      new Map([['https://example.com/a', ['missing_h1' as const]]]),
    );
    expect(result.aggregate.top_failing_rules).toEqual([{ rule_id: 'S01', title: 'No Organization schema', pages: 2 }]);
    expect(result.pages[1].issues).toEqual(['missing_h1']);
    expect(result.pages[0].failing_rules[0].evidence_ids).toEqual(['EV-1']);
  });
});

describe('failing rules', () => {
  it('keeps failed rules only, worst first, with evidence ids', () => {
    const picked = pickFailingRules([
      { ruleId: 'A', title: 'Has A', gapTitle: 'A missing', passed: false, severity: 'low', scoreImpact: 1, evidenceIds: ['e1'] },
      { ruleId: 'B', title: 'Has B', passed: true, severity: 'critical', scoreImpact: 9, evidenceIds: [] },
      { ruleId: 'C', title: 'Has C', passed: false, severity: 'critical', scoreImpact: 3, evidenceIds: ['e2'] },
    ]);
    expect(picked.map((r) => r.rule_id)).toEqual(['C', 'A']);
    expect(picked[1].title).toBe('A missing');
  });
  it('reads older string-only rows', () => {
    expect(normalizeFailingRules(['T03'])[0]).toMatchObject({ rule_id: 'T03', title: 'T03' });
    expect(normalizeFailingRules(null)).toEqual([]);
  });
});

import { buildNavigationGraph, deriveTrustEligibility, NAV_GRAPH_UNAVAILABLE } from '../services/siteCrawl/siteCrawlResults.js';

describe('NIST Trust Profile eligibility', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const none = { audit_id: null, audit_at: null, nist_rmf_profile: null, latest_audit_id: null, latest_audit_status: null, latest_audit_at: null, latest_audit_error: null };

  it('is available only from a completed audit with a profile', () => {
    const e = deriveTrustEligibility({ ...none, audit_id: 'a1', audit_at: '2026-12-10T00:00:00Z', nist_rmf_profile: { x: 1 }, latest_audit_id: 'a1', latest_audit_status: 'completed' }, now);
    expect(e).toMatchObject({ state: 'available', audit_id: 'a1', stale: false });
  });
  it('marks an old audit stale but still shows it', () => {
    const e = deriveTrustEligibility({ ...none, audit_id: 'a1', audit_at: '2026-10-01T00:00:00Z', nist_rmf_profile: { x: 1 } }, now);
    expect(e).toMatchObject({ state: 'available', stale: true });
  });
  it('is not available without an audit, while one runs, after a failure, or with partial evidence', () => {
    expect(deriveTrustEligibility(none, now).state).toBe('not_audited');
    expect(deriveTrustEligibility({ ...none, latest_audit_id: 'a2', latest_audit_status: 'analyzing' }, now).state).toBe('audit_running');
    const failed = deriveTrustEligibility({ ...none, latest_audit_id: 'a2', latest_audit_status: 'error', latest_audit_error: 'Page timed out' }, now);
    expect(failed).toMatchObject({ state: 'audit_failed', reason: 'Page timed out' });
    expect(deriveTrustEligibility({ ...none, latest_audit_id: 'a2', latest_audit_status: 'completed' }, now).state).toBe('audit_incomplete');
  });
  it('never hands a profile to a page whose audit is not eligible', () => {
    const r = buildAiCrawlResult(job, [row({ audit_id: null, nist_rmf_profile: { composite_trustworthiness_score: 90 } })], []);
    expect(r.pages[0].nist_rmf_profile).toBeNull();
    expect(r.aggregate.nist_profiled).toBe(0);
  });
});

describe('Navigation Graph', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const R = 'https://example.com/';
  const A = 'https://example.com/a';
  const B = 'https://example.com/b';
  const O = 'https://example.com/orphan';
  const X = 'https://example.com/dead';
  const U = 'https://example.com/not-crawled';

  it('says so instead of drawing a graph when no links were observed', () => {
    const g = buildNavigationGraph(job, [row({ url: R })], [], now);
    expect(g.available).toBe(false);
    expect(g.message).toBe(NAV_GRAPH_UNAVAILABLE);
    expect(g.nodes).toEqual([]);
  });

  it('uses only observed links, with provenance, and flags structure problems', () => {
    const rows = [
      row({ url: R, depth: 0, completed_at: '2026-12-18T10:00:00Z' } as any),
      row({ url: A, depth: 1, audit_id: 'a1', audit_at: '2026-12-15T00:00:00Z', nist_rmf_profile: { x: 1 } }),
      row({ url: B, depth: 3 }),
      row({ url: O, depth: 1 }),
      row({ url: X, depth: 1, status: 'skipped', http_status_code: 404, visibility_score: null }),
    ];
    const links = [
      { source: R, target: A, observed_at: '2026-12-18T10:00:00Z' },
      { source: R, target: B, observed_at: '2026-12-18T10:00:00Z' },
      { source: A, target: B, observed_at: null },
      { source: R, target: X, observed_at: null },
      { source: R, target: U, observed_at: null },
      { source: R, target: R, observed_at: null }, // self link ignored
      { source: R, target: A, observed_at: null }, // duplicate ignored
    ];
    const g = buildNavigationGraph(job, rows, links, now);
    expect(g.available).toBe(true);
    expect(g.edges).toHaveLength(5);
    expect(g.edges[0].provenance).toEqual({ crawl_job_id: job.id, observed_on: R, observed_at: '2026-12-18T10:00:00Z', method: 'html_anchor' });
    // No edge into the orphan: nothing was inferred from its URL.
    expect(g.edges.some((e) => e.target === O)).toBe(false);

    const n = Object.fromEntries(g.nodes.map((x) => [x.url, x]));
    expect(n[O].status).toBe('orphaned');
    expect(n[O].flags.orphaned).toBe(true);
    expect(n[R].flags.orphaned).toBe(false); // start page is never orphaned
    expect(n[A].status).toBe('audited');
    expect(n[B]).toMatchObject({ inbound: 2, status: 'crawled' });
    expect(n[B].flags.deep).toBe(true);
    expect(n[X].status).toBe('failed');
    expect(n[X].flags.broken).toBe(true);
    expect(n[U]).toMatchObject({ status: 'discovered', crawl_status: 'not_crawled', inbound: 1 });
    expect(n[R].outbound).toBe(4);
    expect(g.metrics).toMatchObject({ links: 5, orphaned: 1, broken: 1, deep: 1 });
    expect(g.metrics.unaudited).toBe(4); // crawled pages without a trust profile
  });
});
