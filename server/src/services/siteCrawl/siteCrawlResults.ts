/**
 * Builds the AI Site Crawl result view from stored crawl rows.
 *
 * Every number here is derived from what the crawl stored for this job:
 *   - readiness_score: the evidence-backed rule engine score computed when the
 *     page was fetched during this crawl (site_crawl_pages.visibility_score).
 *   - failing rules: the rule engine's failed rules for that page, with the
 *     evidence IDs behind each one.
 *   - NIST trust profile and audit score: only when the same workspace already
 *     ran a full audit of that exact URL. Pages without one carry null, and the
 *     NIST averages are null when no page has a profile (never 0 by default).
 *
 * Pure function, no database access, so it can be unit-tested.
 */

import type { CrawlPageDetailRow } from './siteCrawlDb.js';
import type { SiteCrawlJob, SiteHealthIssueType } from './types.js';

export const CRAWL_RESULT_CALCULATION_VERSION = 'site-crawl-v1';

export interface FailingRule {
  rule_id: string;
  title: string;
  severity: string;
  evidence_ids: string[];
}

export interface AiCrawlPageView {
  url: string;
  depth: number;
  status: 'ok' | 'error' | 'skipped' | 'pending';
  title: string | null;
  canonical_url: string | null;
  http_status_code: number | null;
  word_count: number;
  links_discovered: number;
  scrape_method: string | null;
  readiness_score: number | null;
  failing_rules: FailingRule[];
  issues: SiteHealthIssueType[];
  audit: { id: string; score: number | null; audited_at: string | null } | null;
  nist_rmf_profile: Record<string, unknown> | null;
  error: string | null;
}

export interface AiCrawlResultView {
  job: {
    id: string;
    site_id: string | null;
    root_url: string;
    status: string;
    discovery_method: string;
    page_cap: number;
    tier: string;
    created_at: string;
    started_at: string | null;
    completed_at: string | null;
    elapsed_ms: number | null;
    error: string | null;
  };
  counts: { discovered: number; analyzed: number; failed: number; skipped: number; pending: number };
  aggregate: {
    avg_readiness: number | null;
    pages_scored: number;
    pages_below_40: number;
    nist_profiled: number;
    avg_transparency: number | null;
    avg_interpretability: number | null;
    avg_reliability: number | null;
    avg_composite_trustworthiness: number | null;
    top_failing_rules: Array<{ rule_id: string; title: string; pages: number }>;
    top_remediations: Array<{ action: string; count: number }>;
  };
  navigation_graph: {
    root: string;
    nodes: number;
    edges: number;
    max_depth: number;
  };
  pages: AiCrawlPageView[];
  calculation_version: string;
}

export function normalizeFailingRules(raw: unknown): FailingRule[] {
  if (!Array.isArray(raw)) return [];
  const out: FailingRule[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ rule_id: item.trim(), title: item.trim(), severity: 'unknown', evidence_ids: [] });
    } else if (item && typeof item === 'object') {
      const r = item as Record<string, unknown>;
      const ruleId = String(r.rule_id ?? r.ruleId ?? '').trim();
      const title = String(r.title ?? ruleId).trim();
      if (!ruleId && !title) continue;
      out.push({
        rule_id: ruleId || title,
        title: title || ruleId,
        severity: String(r.severity ?? 'unknown'),
        evidence_ids: Array.isArray(r.evidence_ids) ? r.evidence_ids.map(String) : [],
      });
    }
  }
  return out;
}

function mapStatus(status: string): AiCrawlPageView['status'] {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'error';
  if (status === 'skipped') return 'skipped';
  return 'pending';
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

export function buildAiCrawlResult(
  job: SiteCrawlJob,
  rows: CrawlPageDetailRow[],
  edges: Array<{ source: string; target: string }>,
  healthIssuesByUrl: Map<string, SiteHealthIssueType[]> = new Map(),
): AiCrawlResultView {
  const pages: AiCrawlPageView[] = rows.map((r) => {
    const profile =
      r.nist_rmf_profile && typeof r.nist_rmf_profile === 'object' && !Array.isArray(r.nist_rmf_profile)
        ? r.nist_rmf_profile
        : null;
    const score = r.visibility_score == null ? null : Number(r.visibility_score);
    return {
      url: r.url,
      depth: Number(r.depth) || 0,
      status: mapStatus(r.status),
      title: r.page_title,
      canonical_url: r.canonical_url,
      http_status_code: r.http_status_code,
      word_count: Number(r.word_count) || 0,
      links_discovered: Number(r.outlinks) || 0,
      scrape_method: r.scrape_method,
      readiness_score: Number.isFinite(score as number) ? score : null,
      failing_rules: normalizeFailingRules(r.top_failing_rules),
      issues: healthIssuesByUrl.get(r.url) ?? [],
      audit: r.audit_id
        ? {
            id: r.audit_id,
            score: r.audit_score == null ? null : Number(r.audit_score),
            audited_at: r.audit_at,
          }
        : null,
      nist_rmf_profile: profile,
      error: r.error,
    };
  });

  const scored = pages.filter((p) => p.status === 'ok' && p.readiness_score != null);
  const profiles = pages.map((p) => p.nist_rmf_profile).filter((p): p is Record<string, unknown> => !!p);
  const field = (name: string) =>
    avgOrNull(profiles.map((p) => Number(p[name])).filter((v) => Number.isFinite(v)));

  const ruleCounts = new Map<string, { title: string; pages: number }>();
  for (const p of scored) {
    for (const rule of p.failing_rules) {
      const cur = ruleCounts.get(rule.rule_id) ?? { title: rule.title, pages: 0 };
      cur.pages += 1;
      ruleCounts.set(rule.rule_id, cur);
    }
  }

  const remediations = new Map<string, number>();
  for (const profile of profiles) {
    const findings = profile.findings;
    if (!Array.isArray(findings)) continue;
    for (const f of findings) {
      if (!f || typeof f !== 'object') continue;
      const action = String((f as Record<string, unknown>).remediation_action || '').trim();
      if (action) remediations.set(action, (remediations.get(action) || 0) + 1);
    }
  }

  const avgReadiness = avgOrNull(scored.map((p) => p.readiness_score as number));
  const started = job.started_at ? new Date(job.started_at).getTime() : null;
  const ended = job.completed_at ? new Date(job.completed_at).getTime() : null;

  return {
    job: {
      id: job.id,
      site_id: job.site_id ?? null,
      root_url: job.root_url,
      status: job.status,
      discovery_method: job.discovery_method ?? job.options?.discoveryMethod ?? 'hybrid',
      page_cap: job.page_cap,
      tier: job.tier,
      created_at: job.created_at,
      started_at: job.started_at,
      completed_at: job.completed_at,
      elapsed_ms: started && ended ? Math.max(0, ended - started) : null,
      error: job.error,
    },
    counts: {
      discovered: pages.length,
      analyzed: pages.filter((p) => p.status === 'ok').length,
      failed: pages.filter((p) => p.status === 'error').length,
      skipped: pages.filter((p) => p.status === 'skipped').length,
      pending: pages.filter((p) => p.status === 'pending').length,
    },
    aggregate: {
      avg_readiness: avgReadiness == null ? null : Math.round(avgReadiness),
      pages_scored: scored.length,
      pages_below_40: scored.filter((p) => (p.readiness_score as number) < 40).length,
      nist_profiled: profiles.length,
      avg_transparency: field('transparency_score'),
      avg_interpretability: field('interpretability_score'),
      avg_reliability: field('reliability_score'),
      avg_composite_trustworthiness: field('composite_trustworthiness_score'),
      top_failing_rules: [...ruleCounts.entries()]
        .sort((a, b) => b[1].pages - a[1].pages)
        .slice(0, 8)
        .map(([rule_id, v]) => ({ rule_id, title: v.title, pages: v.pages })),
      top_remediations: [...remediations.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([action, count]) => ({ action, count })),
    },
    navigation_graph: {
      root: job.root_url,
      nodes: pages.length,
      edges: edges.length,
      max_depth: pages.reduce((m, p) => Math.max(m, p.depth), 0),
    },
    pages,
    calculation_version: CRAWL_RESULT_CALCULATION_VERSION,
  };
}

/** Failed rule engine results to the stored shape, worst first. */
export function pickFailingRules(
  results: Array<{ ruleId: string; title: string; gapTitle?: string; passed: boolean; severity: string; scoreImpact: number; evidenceIds: string[] }>,
  limit = 5,
): FailingRule[] {
  const rank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return results
    .filter((r) => !r.passed)
    .sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || (b.scoreImpact || 0) - (a.scoreImpact || 0))
    .slice(0, limit)
    .map((r) => ({
      rule_id: r.ruleId,
      title: r.gapTitle || r.title,
      severity: r.severity,
      evidence_ids: Array.isArray(r.evidenceIds) ? r.evidenceIds.slice(0, 10) : [],
    }));
}
