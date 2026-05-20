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

export type CanonicalTier = "observer" | "starter" | "alignment" | "signal" | "scorefix" | "agency";

export const CRAWL_TIER_LIMITS: Record<CanonicalTier, number> = {
  observer: 0,
  starter: 50,
  alignment: 250,
  signal: 1000,
  scorefix: 500,
  agency: 2000,
};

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
}

export interface CrawlJobOptions {
  respectRobotsTxt: boolean;
  followExternalLinks: boolean;
  maxDepth: number;
  includePatterns: string[];
  excludePatterns: string[];
  deduplicateQueryStrings: boolean;
  overwriteExisting: boolean;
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
}

export interface DiscoveredUrl {
  url: string;
  depth: number;
  source: "sitemap" | "link" | "input" | "other";
  discovered_from: string | null;
}

