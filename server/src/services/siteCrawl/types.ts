export type CrawlInputSource = "sitemap" | "deep_discovery" | "csv" | "json" | "txt";

export type CrawlJobStatus =
  | "pending"
  | "discovering"
  | "queued"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type PageJobStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "rate_limited";

import type { CanonicalTier } from '@aivis/shared-types';
export type { CanonicalTier };

export type CrawlDiscoveryMethod = "sitemap" | "navigation" | "hybrid";

export const CRAWL_CONCURRENCY: Record<CanonicalTier, number> = {
  observer: 0,
  starter: 2,
  alignment: 4,
  signal: 8,
  scorefix: 6,
  agency: 12,
};

export const DISCOVERY_CONFIG = {
  maxSitemapDepth: 3,
  maxRecursiveDepth: 4,
  maxPagesPerDomain: 2000,
  requestTimeoutMs: 10_000,
  discoveryTimeoutMs: 120_000,
  userAgent: "AiVIS Cite Ledger-SiteCrawler/1.0 (+https://aivis.biz/bot)",
  respectRobotsTxt: true,
  sitemapPaths: ["/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml", "/sitemaps/sitemap.xml"],
} as const;

export const WORKER_CONFIG = {
  pollIntervalMs: 2_000,
  pageTimeoutMs: 45_000,
  maxRetries: 3,
  retryBackoffMs: [5_000, 15_000, 45_000] as number[],
  rateLimitBackoffMs: 60_000,
  checkpointIntervalMs: 30_000,
} as const;

export interface SiteCrawlJob {
  id: string;
  user_id: string;
  workspace_id: string | null;
  tier: CanonicalTier;
  root_url: string;
  input_source: CrawlInputSource;
  status: CrawlJobStatus;
  total_urls: number;
  completed_urls: number;
  failed_urls: number;
  skipped_urls: number;
  page_cap: number;
  concurrency: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
  options: CrawlJobOptions;
  checkpoint_cursor: number;
  site_id?: string | null;
  discovery_method?: CrawlDiscoveryMethod | null;
}

export interface CrawlJobOptions {
  respectRobotsTxt: boolean;
  followExternalLinks: boolean;
  maxDepth: number;
  includePatterns: string[];
  excludePatterns: string[];
  deduplicateQueryStrings: boolean;
  overwriteExisting: boolean;
  /** sitemap = sitemap URLs only, navigation = internal links only, hybrid = both. */
  discoveryMethod?: CrawlDiscoveryMethod;
}

export interface PageCrawlJob {
  id: string;
  crawl_job_id: string;
  url: string;
  depth: number;
  discovered_from: string | null;
  status: PageJobStatus;
  attempt_count: number;
  audit_id: string | null;
  error: string | null;
  queued_at: string;
  started_at: string | null;
  completed_at: string | null;
  visibility_score: number | null;
}

export interface CrawlProgress {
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
  /** Job state, so a client can stop polling on failure or cancel. */
  status?: CrawlJobStatus;
  error?: string | null;
}

export interface DiscoveredUrl {
  url: string;
  depth: number;
  source: "sitemap" | "link" | "input" | "other";
  discovered_from: string | null;
}

export interface PageHealthSnapshot {
  http_status_code: number;
  response_time_ms: number;
  redirect_target: string | null;
  page_title: string | null;
  meta_description: string | null;
  meta_robots: string | null;
  h1: string | null;
  h2_count: number;
  word_count: number;
  canonical_url: string | null;
  is_indexable: boolean;
  outlinks: string[];
}

export type SiteHealthSeverity = "critical" | "warning" | "info";

export type SiteHealthIssueType =
  | "broken_link"
  | "redirect"
  | "duplicate_title"
  | "missing_title"
  | "duplicate_meta_description"
  | "missing_meta_description"
  | "generic_meta_description"
  | "missing_h1"
  | "thin_content"
  | "orphaned_page"
  | "no_index"
  | "slow_page"
  | "redirect_chain";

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

