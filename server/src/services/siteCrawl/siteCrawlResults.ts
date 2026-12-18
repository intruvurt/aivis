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
export const NAVIGATION_GRAPH_VERSION = 'nav-graph-v1';
/** A completed audit older than this is shown with its date and a re-audit offer. */
export const AUDIT_STALE_DAYS = 30;

export type TrustProfileState =
  | 'available' // completed full audit with a NIST profile (may be stale)
  | 'not_audited' // no audit of this URL in the workspace
  | 'audit_running' // an audit is in progress
  | 'audit_failed' // latest audit failed and no earlier qualifying audit
  | 'audit_incomplete'; // audit completed but without a NIST profile

export interface TrustProfileEligibility {
  state: TrustProfileState;
  audit_id: string | null;
  audited_at: string | null;
  stale: boolean;
  reason: string | null;
}

const RUNNING_AUDIT_STATUSES = new Set(['queued', 'pending', 'scanning', 'analyzing', 'processing', 'running']);
const FAILED_AUDIT_STATUSES = new Set(['error', 'failed', 'cancelled', 'timeout']);

/**
 * Whether a page can show a NIST Trust Profile. Profiles come only from a
 * completed full audit (reused, never triggered by the crawl). A failed,
 * running or partial audit never produces a profile.
 */
export function deriveTrustEligibility(
  row: Pick<
    CrawlPageDetailRow,
    'audit_id' | 'audit_at' | 'nist_rmf_profile' | 'latest_audit_id' | 'latest_audit_status' | 'latest_audit_at' | 'latest_audit_error'
  >,
  now: Date = new Date(),
): TrustProfileEligibility {
  const hasProfile =
    !!row.audit_id && !!row.nist_rmf_profile && typeof row.nist_rmf_profile === 'object' && !Array.isArray(row.nist_rmf_profile);
  if (hasProfile) {
    const at = row.audit_at ? new Date(row.audit_at).getTime() : NaN;
    const stale = Number.isFinite(at) ? now.getTime() - at > AUDIT_STALE_DAYS * 24 * 60 * 60 * 1000 : false;
    return { state: 'available', audit_id: row.audit_id, audited_at: row.audit_at, stale, reason: null };
  }
  const status = String(row.latest_audit_status || '').toLowerCase();
  if (!row.latest_audit_id) {
    return { state: 'not_audited', audit_id: null, audited_at: null, stale: false, reason: null };
  }
  const base = { audit_id: row.latest_audit_id, audited_at: row.latest_audit_at ?? null, stale: false };
  if (RUNNING_AUDIT_STATUSES.has(status)) return { ...base, state: 'audit_running', reason: 'An audit of this page is still running.' };
  if (FAILED_AUDIT_STATUSES.has(status)) {
    return { ...base, state: 'audit_failed', reason: row.latest_audit_error?.trim() || 'The last audit of this page did not finish.' };
  }
  return {
    ...base,
    state: 'audit_incomplete',
    reason: 'The last audit of this page did not collect enough evidence for a trust profile.',
  };
}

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
  /** Only set when trust.state is 'available'. */
  nist_rmf_profile: Record<string, unknown> | null;
  trust: TrustProfileEligibility;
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
  now: Date = new Date(),
): AiCrawlResultView {
  const pages: AiCrawlPageView[] = rows.map((r) => {
    const trust = deriveTrustEligibility(r, now);
    const profile = trust.state === 'available' ? (r.nist_rmf_profile as Record<string, unknown>) : null;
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
      trust,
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

/* ── Navigation Graph ───────────────────────────────────────────────── */

export type NavNodeStatus = 'audited' | 'crawled' | 'discovered' | 'failed' | 'orphaned';

export interface NavGraphNode {
  id: string;
  url: string;
  title: string | null;
  depth: number | null;
  status: NavNodeStatus;
  crawl_status: 'checked' | 'failed' | 'skipped' | 'pending' | 'not_crawled';
  http_status_code: number | null;
  inbound: number;
  outbound: number;
  readiness_score: number | null;
  trust: TrustProfileEligibility | null;
  flags: { orphaned: boolean; highly_linked: boolean; deep: boolean; broken: boolean; unaudited: boolean };
}

export interface NavGraphEdge {
  source: string;
  target: string;
  provenance: { crawl_job_id: string; observed_on: string; observed_at: string | null; method: 'html_anchor' };
}

export interface NavigationGraphView {
  available: boolean;
  message: string | null;
  root: string;
  nodes: NavGraphNode[];
  edges: NavGraphEdge[];
  metrics: {
    pages: number;
    links: number;
    orphaned: number;
    highly_linked: number;
    deep: number;
    broken: number;
    unaudited: number;
    max_depth: number;
    highly_linked_threshold: number;
  };
  truncated: boolean;
  calculation_version: string;
}

export const NAV_GRAPH_UNAVAILABLE =
  'Navigation data collected. Interactive graph unavailable until link relationships are analyzed.';
/** Pages this many links or more from the start page count as deeply buried. */
export const DEEP_PAGE_DEPTH = 3;
const MAX_GRAPH_NODES = 1500;

function sameUrl(a: string, b: string): boolean {
  const norm = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Builds the Navigation Graph from links the crawl actually observed in page
 * HTML (site_crawl_links). No edge is inferred from URL paths or sitemap
 * order. Link targets the crawl saw but did not fetch appear as
 * "discovered" nodes.
 */
export function buildNavigationGraph(
  job: SiteCrawlJob,
  rows: CrawlPageDetailRow[],
  links: Array<{ source: string; target: string; observed_at: string | null }>,
  now: Date = new Date(),
): NavigationGraphView {
  const emptyMetrics = {
    pages: rows.length,
    links: 0,
    orphaned: 0,
    highly_linked: 0,
    deep: 0,
    broken: 0,
    unaudited: 0,
    max_depth: rows.reduce((m, r) => Math.max(m, Number(r.depth) || 0), 0),
    highly_linked_threshold: 0,
  };
  const observed = links.filter((l) => l.source && l.target && l.source !== l.target);
  if (observed.length === 0) {
    return {
      available: false,
      message: NAV_GRAPH_UNAVAILABLE,
      root: job.root_url,
      nodes: [],
      edges: [],
      metrics: emptyMetrics,
      truncated: false,
      calculation_version: NAVIGATION_GRAPH_VERSION,
    };
  }

  const byUrl = new Map(rows.map((r) => [r.url, r]));
  const nodeIds = new Set<string>(rows.map((r) => r.url));
  let truncated = false;
  for (const l of observed) {
    for (const u of [l.source, l.target]) {
      if (nodeIds.has(u)) continue;
      if (nodeIds.size >= MAX_GRAPH_NODES) {
        truncated = true;
        continue;
      }
      nodeIds.add(u);
    }
  }

  const edgeKeys = new Set<string>();
  const edges: NavGraphEdge[] = [];
  const inbound = new Map<string, number>();
  const outbound = new Map<string, number>();
  for (const l of observed) {
    if (!nodeIds.has(l.source) || !nodeIds.has(l.target)) continue;
    const key = `${l.source}\u0000${l.target}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push({
      source: l.source,
      target: l.target,
      provenance: { crawl_job_id: job.id, observed_on: l.source, observed_at: l.observed_at ?? null, method: 'html_anchor' },
    });
    inbound.set(l.target, (inbound.get(l.target) ?? 0) + 1);
    outbound.set(l.source, (outbound.get(l.source) ?? 0) + 1);
  }

  const inboundCounts = [...nodeIds].map((id) => inbound.get(id) ?? 0).sort((a, b) => a - b);
  const p90 = inboundCounts[Math.floor(inboundCounts.length * 0.9)] ?? 0;
  const highlyLinkedThreshold = Math.max(3, p90);

  const nodes: NavGraphNode[] = [...nodeIds].map((id) => {
    const r = byUrl.get(id);
    const inb = inbound.get(id) ?? 0;
    const outb = outbound.get(id) ?? 0;
    if (!r) {
      return {
        id,
        url: id,
        title: null,
        depth: null,
        status: 'discovered',
        crawl_status: 'not_crawled',
        http_status_code: null,
        inbound: inb,
        outbound: outb,
        readiness_score: null,
        trust: null,
        flags: { orphaned: false, highly_linked: inb >= highlyLinkedThreshold, deep: false, broken: false, unaudited: true },
      };
    }
    const crawlStatus: NavGraphNode['crawl_status'] =
      r.status === 'completed' ? 'checked' : r.status === 'failed' ? 'failed' : r.status === 'skipped' ? 'skipped' : 'pending';
    const code = r.http_status_code ?? null;
    const broken = crawlStatus === 'failed' || (crawlStatus === 'skipped' && (code == null || code === 0 || code >= 400)) || (code != null && code >= 400);
    const trust = deriveTrustEligibility(r, now);
    const isRoot = sameUrl(id, job.root_url);
    const orphaned = !isRoot && inb === 0 && !broken;
    const depth = Number.isFinite(Number(r.depth)) ? Number(r.depth) : null;
    const status: NavNodeStatus = broken
      ? 'failed'
      : orphaned
        ? 'orphaned'
        : trust.state === 'available'
          ? 'audited'
          : crawlStatus === 'checked'
            ? 'crawled'
            : 'discovered';
    const score = r.visibility_score == null ? null : Number(r.visibility_score);
    return {
      id,
      url: id,
      title: r.page_title,
      depth,
      status,
      crawl_status: crawlStatus,
      http_status_code: code,
      inbound: inb,
      outbound: outb,
      readiness_score: Number.isFinite(score as number) ? score : null,
      trust,
      flags: {
        orphaned,
        highly_linked: inb >= highlyLinkedThreshold,
        deep: depth != null && depth >= DEEP_PAGE_DEPTH,
        broken,
        unaudited: trust.state !== 'available',
      },
    };
  });

  const crawled = nodes.filter((n) => n.crawl_status !== 'not_crawled');
  return {
    available: true,
    message: null,
    root: job.root_url,
    nodes,
    edges,
    metrics: {
      pages: nodes.length,
      links: edges.length,
      orphaned: nodes.filter((n) => n.flags.orphaned).length,
      highly_linked: nodes.filter((n) => n.flags.highly_linked).length,
      deep: nodes.filter((n) => n.flags.deep).length,
      broken: nodes.filter((n) => n.flags.broken).length,
      unaudited: crawled.filter((n) => n.flags.unaudited).length,
      max_depth: crawled.reduce((m, n) => Math.max(m, n.depth ?? 0), 0),
      highly_linked_threshold: highlyLinkedThreshold,
    },
    truncated,
    calculation_version: NAVIGATION_GRAPH_VERSION,
  };
}
