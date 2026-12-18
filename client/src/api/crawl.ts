/**
 * api/crawl.ts — Site Crawl + AI Visibility Site Crawl + job management
 */
import { apiFetch } from './core.js';

// ── SEO Site Crawl ────────────────────────────────────────────────────────────
export function startSiteCrawl(payload: { url: string; maxPages?: number; maxDepth?: number }) {
  return apiFetch<{ success: boolean; data: SiteCrawlResult }>('/api/seo/crawl', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listSiteCrawls() {
  return apiFetch<{ success: boolean; data: SiteCrawlSummary[] }>('/api/seo/crawls');
}

export function getSiteCrawl(id: string) {
  return apiFetch<{ success: boolean; data: SiteCrawlResult }>(
    `/api/seo/crawl/${encodeURIComponent(id)}`
  );
}

export interface SiteCrawlPage {
  url: string;
  depth: number;
  status: string;
  seo_diagnostics: Record<string, { status: string; label?: string; detail?: string }>;
  issues: string[];
  links_discovered: number;
  canonical_url?: string;
  word_count?: number;
  title?: string;
  error?: string;
}

export interface SiteCrawlResult {
  crawl_id: string;
  root_url: string;
  total_pages_crawled: number;
  max_pages: number;
  pages_with_errors: number;
  average_word_count: number;
  issue_counts: { pass: number; warn: number; fail: number };
  started_at: string;
  completed_at: string;
  pages: SiteCrawlPage[];
}

export interface SiteCrawlSummary {
  crawl_id: string;
  root_url: string;
  total_pages_crawled: number;
  max_pages: number;
  pages_with_errors: number;
  average_word_count: number;
  issue_counts: { pass: number; warn: number; fail: number };
  started_at: string;
  completed_at: string;
  created_at: string;
}

// ── AI Site Crawl (multisite job engine, /api/site-crawl) ────────────────────
export type CrawlDiscoveryMethod = 'sitemap' | 'navigation' | 'hybrid';

export interface CrawlFailingRule {
  rule_id: string;
  title: string;
  severity: string;
  evidence_ids: string[];
}

export interface AiCrawlPage {
  url: string;
  depth: number;
  status: 'ok' | 'error' | 'skipped' | 'pending';
  title: string | null;
  canonical_url: string | null;
  http_status_code: number | null;
  word_count: number;
  links_discovered: number;
  scrape_method: string | null;
  /** Evidence-backed readiness score computed during this crawl. */
  readiness_score: number | null;
  failing_rules: CrawlFailingRule[];
  issues: SiteHealthIssueType[];
  /** Latest full audit of this exact URL in the workspace, if any. */
  audit: { id: string; score: number | null; audited_at: string | null } | null;
  /** Only set when trust.state is 'available'. */
  nist_rmf_profile: Record<string, unknown> | null;
  trust: TrustProfileEligibility;
  error: string | null;
}

export type TrustProfileState =
  'available' | 'not_audited' | 'audit_running' | 'audit_failed' | 'audit_incomplete';

export interface TrustProfileEligibility {
  state: TrustProfileState;
  audit_id: string | null;
  audited_at: string | null;
  stale: boolean;
  reason: string | null;
}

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
  flags: {
    orphaned: boolean;
    highly_linked: boolean;
    deep: boolean;
    broken: boolean;
    unaudited: boolean;
  };
}

export interface NavGraphEdge {
  source: string;
  target: string;
  provenance: {
    crawl_job_id: string;
    observed_on: string;
    observed_at: string | null;
    method: string;
  };
}

export interface NavigationGraphData {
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

export function getSiteCrawlGraph(jobId: string) {
  return apiFetch<{ success: boolean; data: NavigationGraphData }>(
    `/api/site-crawl/${encodeURIComponent(jobId)}/graph`,
    { method: 'GET', timeoutMs: 30_000 }
  );
}

export interface AiSiteCrawlResult {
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
  counts: {
    discovered: number;
    analyzed: number;
    failed: number;
    skipped: number;
    pending: number;
  };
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
  navigation_graph: { root: string; nodes: number; edges: number; max_depth: number };
  pages: AiCrawlPage[];
  calculation_version: string;
}

export interface SiteCrawlQuota {
  success: boolean;
  enabled: boolean;
  allowed: boolean;
  tier: string;
  page_cap: number;
  max_depth: number;
  max_active_crawls: number;
  active_crawls: number;
  trial: {
    used_this_week: number;
    used_total: number;
    weekly_limit: number;
    total_limit: number;
    can_start: boolean;
    message: string | null;
  } | null;
}

export interface SiteCrawlJobSummary {
  id: string;
  site_id: string | null;
  root_url: string;
  status: string;
  discovery_method: string | null;
  page_cap: number;
  total_urls: number;
  completed_urls: number;
  failed_urls: number;
  skipped_urls: number;
  avg_score: number | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export function getSiteCrawlQuota() {
  return apiFetch<SiteCrawlQuota>('/api/site-crawl/quota');
}

export function listSiteCrawlJobs(siteId: string | null, limit = 10) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (siteId) q.set('siteId', siteId);
  return apiFetch<{ success: boolean; data: SiteCrawlJobSummary[] }>(`/api/site-crawl?${q}`);
}

export function getSiteCrawlResults(jobId: string) {
  return apiFetch<{ success: boolean; data: AiSiteCrawlResult }>(
    `/api/site-crawl/${encodeURIComponent(jobId)}/results`,
    { method: 'GET', timeoutMs: 30_000 }
  );
}

// ── Site Crawl Jobs ───────────────────────────────────────────────────────────
export interface SiteCrawlJobStartResponse {
  success: boolean;
  status: string;
  job_id: string;
  site_id: string;
  root_url: string;
  page_cap: number;
  max_depth: number;
  discovery_method: CrawlDiscoveryMethod;
  concurrency: number;
  trial: boolean;
}

export interface SiteCrawlJobProgress {
  job_id: string;
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  running: number;
  pending: number;
  percent: number;
  eta_seconds: number | null;
  avg_score: number | null;
  lowest_scoring: Array<{ url: string; score: number }>;
  top_issues: Array<{ rule: string; count: number }>;
  status?: string;
  error?: string | null;
}

export function startSiteCrawlJob(payload: {
  siteId: string;
  rootUrl?: string;
  pageCap?: number;
  maxDepth?: number;
  discoveryMethod?: CrawlDiscoveryMethod;
}) {
  return apiFetch<SiteCrawlJobStartResponse>('/api/site-crawl/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getSiteCrawlJobProgress(jobId: string) {
  return apiFetch<SiteCrawlJobProgress>(`/api/site-crawl/${encodeURIComponent(jobId)}/progress`, {
    method: 'GET',
    timeoutMs: 30_000,
  });
}

export function getSiteCrawlJobReport(jobId: string) {
  return apiFetch<{ success: boolean; report: Record<string, unknown> | null }>(
    `/api/site-crawl/${encodeURIComponent(jobId)}/report`,
    { method: 'GET', timeoutMs: 30_000 }
  );
}

export type SiteHealthSeverity = 'critical' | 'warning' | 'info';
export type SiteHealthIssueType =
  | 'broken_link'
  | 'redirect'
  | 'duplicate_title'
  | 'missing_title'
  | 'duplicate_meta_description'
  | 'missing_meta_description'
  | 'generic_meta_description'
  | 'missing_h1'
  | 'thin_content'
  | 'orphaned_page'
  | 'no_index'
  | 'slow_page'
  | 'redirect_chain';

export interface SiteHealthIssue {
  type: SiteHealthIssueType;
  severity: SiteHealthSeverity;
  url: string;
  detail: string;
}

export interface SiteHealthPageDetail {
  url: string;
  http_status_code: number | null;
  page_title: string | null;
  meta_description: string | null;
  h1: string | null;
  word_count: number | null;
  response_time_ms: number | null;
  is_indexable: boolean | null;
  visibility_score: number | null;
  inlink_count: number;
  issues: SiteHealthIssueType[];
}

export interface SiteHealthReport {
  job_id: string;
  root_url: string;
  generated_at: string;
  summary: {
    pages_crawled: number;
    pages_200: number;
    pages_404: number;
    pages_redirect: number;
    pages_error: number;
    pages_indexable: number;
    pages_thin_content: number;
    pages_missing_meta: number;
    pages_duplicate_meta: number;
    pages_missing_h1: number;
    pages_orphaned: number;
    avg_word_count: number;
    avg_response_time_ms: number;
    avg_visibility_score: number | null;
  };
  issues: SiteHealthIssue[];
  pages: SiteHealthPageDetail[];
}

export function getSiteCrawlHealthReport(jobId: string) {
  return apiFetch<{ success: boolean; report: SiteHealthReport }>(
    `/api/site-crawl/${encodeURIComponent(jobId)}/health`,
    { method: 'GET', timeoutMs: 30_000 }
  );
}

export function cancelSiteCrawlJob(jobId: string) {
  return apiFetch<{ success: boolean }>(`/api/site-crawl/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
}

// ── URL-list audits (part of the AI Site Crawl) ──────────────────────────────
export interface AuditListCost {
  count: number;
  fromMonthly: number;
  fromPackCredits: number;
  notCovered: number;
  monthlyRemaining: number | null;
  packCredits: number;
}

export interface AuditListEstimate {
  success: boolean;
  max_urls: number;
  urls: string[];
  invalid: string[];
  duplicates: number;
  over_limit: number;
  cost: AuditListCost;
  running_lists: number;
}

export type AuditListItemStatus = 'waiting' | 'auditing' | 'completed' | 'failed' | 'not_run';

export interface AuditListItem {
  id: string;
  position: number;
  url: string;
  status: AuditListItemStatus;
  audit_id: string | null;
  score: number | null;
  error: string | null;
  charged_via: 'monthly' | 'pack_credit' | null;
}

export interface AuditListSummary {
  id: string;
  name: string | null;
  status: 'running' | 'completed' | 'cancelled' | 'stopped';
  total: number;
  stop_reason: string | null;
  created_at: string;
  finished_at: string | null;
  completed_count?: number;
  failed_count?: number;
  not_run_count?: number;
  avg_score?: number | null;
}

export interface AuditListDetail extends AuditListSummary {
  counts: Partial<Record<AuditListItemStatus, number>>;
  items: AuditListItem[];
}

export function estimateAuditList(text: string) {
  return apiFetch<AuditListEstimate>('/api/site-crawl/audit-lists/estimate', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function startAuditList(urls: string[], confirmCount: number, name?: string) {
  return apiFetch<{ success: boolean; data: AuditListSummary; cost: AuditListCost }>(
    '/api/site-crawl/audit-lists',
    { method: 'POST', body: JSON.stringify({ urls, confirmCount, name }) }
  );
}

export function listAuditLists(limit = 10) {
  return apiFetch<{ success: boolean; data: AuditListSummary[] }>(
    `/api/site-crawl/audit-lists?limit=${limit}`
  );
}

export function getAuditList(listId: string) {
  return apiFetch<{ success: boolean; data: AuditListDetail }>(
    `/api/site-crawl/audit-lists/${encodeURIComponent(listId)}`
  );
}

export function cancelAuditList(listId: string) {
  return apiFetch<{ success: boolean }>(
    `/api/site-crawl/audit-lists/${encodeURIComponent(listId)}/cancel`,
    { method: 'POST' }
  );
}
