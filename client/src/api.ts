/**
 * client/src/api.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * BACKWARD-COMPATIBLE RE-EXPORT LAYER
 *
 * All genuine implementation lives in `src/api/` (core.ts + domain modules).
 * This file re-exports everything from the original `api.ts` surface so that
 * any direct consumers — including `consentRetryQueue.ts` — continue to work
 * without any import-path changes.
 *
 * Register auth + workspace stores so api/core.ts can call them.
 * ─────────────────────────────────────────────────────────────────────────────
 */

// ── Store registration (must happen before any apiFetch call) ─────────────────
import { useAuthStore } from './stores/authStore.js';
import { useWorkspaceStore } from './stores/workspaceStore.js';
import { registerAuthStore, registerWorkspaceStore } from './api/core.js';

registerAuthStore(() => useAuthStore.getState());
registerWorkspaceStore(() => useWorkspaceStore.getState());

// ── Re-export core ───────────────────────────────────────────────────────────
export { apiFetch, default } from './api/core.js';
export type { ApiError, ApiFetchOptions } from './api/core.js';

// ── Analysis + Simulation ────────────────────────────────────────────────────
export {
  analyzeSite,
  runAnswerSimulation,
  getAnswerSimulationHistory,
} from './api/analysis.js';
export type {
  RunAnswerSimulationPayload,
  RunAnswerSimulationResponse,
  SimulationRunHistoryRow,
} from './api/analysis.js';

// ── Forge Entity Graph ────────────────────────────────────────────────────────
export {
  extractForgeEntityGraph,
} from './api/forge.js';
export type {
  ForgeSourcePagePayload,
  ForgeEntityNode,
  ForgeRelation,
  ForgeGraphData,
} from './api/forge.js';

// ── Crawl ─────────────────────────────────────────────────────────────────────
export {
  startSiteCrawl,
  listSiteCrawls,
  getSiteCrawl,
  startAiSiteCrawl,
  startSiteCrawlJob,
  getSiteCrawlJobProgress,
  getSiteCrawlJobReport,
  getSiteCrawlHealthReport,
  cancelSiteCrawlJob,
} from './api/crawl.js';
export type {
  SiteCrawlPage,
  SiteCrawlResult,
  SiteCrawlSummary,
  AiCrawlPage,
  AiSiteCrawlResult,
  SiteCrawlJobStartResponse,
  SiteCrawlJobProgress,
  SiteHealthSeverity,
  SiteHealthIssueType,
  SiteHealthIssue,
  SiteHealthPageDetail,
  SiteHealthReport,
} from './api/crawl.js';

// ── Citations ─────────────────────────────────────────────────────────────────
export {
  generateCitationQueries,
  startCitationTest,
  getCitationTest,
  listCitationTests,
  getCitationIdentity,
  authorityCheck,
} from './api/citations.js';
export type { CitationIdentityResponse } from './api/citations.js';

// ── Query Packs ───────────────────────────────────────────────────────────────
export {
  createQueryPack,
  listQueryPacks,
  getQueryPack,
  updateQueryPack,
  deleteQueryPack,
  executeQueryPack,
} from './api/queryPacks.js';
export type { QueryPack } from './api/queryPacks.js';

// ── Evidence ─────────────────────────────────────────────────────────────────
export {
  getCitationEvidence,
  curateEvidence,
  getRevCiteSuggestions,
} from './api/evidence.js';

// ── Compliance ────────────────────────────────────────────────────────────────
export {
  getCompliancePolicy,
  getComplianceStatus,
  getConsentRecords,
  upsertConsentRecord,
  sendMeasurementProtocolEvent,
} from './api/compliance.js';

// ── Tools ─────────────────────────────────────────────────────────────────────
export {
  checkServerHeaders,
  checkSchemaMarkup,
  checkRobotsAccess,
  checkContentExtractability,
  checkLanguage,
  generateAIFiles,
  getAIFilesGenerationJob,
} from './api/tools.js';
export type { ServerHeadersCheckResult } from './api/tools.js';

// ── Graph ─────────────────────────────────────────────────────────────────────
export {
  getGraphConflicts,
  getGraphSubjectResolution,
} from './api/graph.js';
export type {
  GraphConflict,
  GraphSubjectResolutionMember,
  GraphSubjectResolutionCandidate,
  GraphSubjectResolution,
} from './api/graph.js';

// ── GitHub ────────────────────────────────────────────────────────────────────
export {
  getGitHubAppStatus,
  listGitHubAppRepos,
  listGitHubAppBranches,
  createGitHubAppPR,
} from './api/github.js';
export type {
  GitHubAppStatus,
  GitHubAppRepo,
  GitHubAppBranch,
  GitHubAppPRFile,
  CreateGitHubAppPRPayload,
} from './api/github.js';


type ApiError = Error & { status?: number; code?: string };

type BackoffState = {
  failures: number;
  blockedUntilMs: number;
};

const ANON_BACKOFF_BASE_MS = 3_000;
const ANON_BACKOFF_MAX_MS = 60_000;
const AUTH_REFRESH_HINT_KEY = 'aivis_auth_refresh_hint';
const anonBackoffByKey = new Map<string, BackoffState>();
const anonInFlightGetByKey = new Map<string, Promise<unknown>>();

function hasRefreshHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTH_REFRESH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function resolvePathname(path: string): string {
  try {
    const url = new URL(`${API_URL}${path}`);
    return url.pathname || path;
  } catch {
    return path;
  }
}

function buildAnonBackoffKey(path: string, method: string): string {
  return `${method.toUpperCase()}:${resolvePathname(path)}`;
}

function buildAnonInFlightGetKey(path: string): string {
  try {
    const url = new URL(`${API_URL}${path}`);
    return `GET:${url.pathname}${url.search}`;
  } catch {
    return `GET:${path}`;
  }
}

function isAuthPath(path: string): boolean {
  const normalized = String(path || '').toLowerCase();
  return normalized.startsWith('/api/auth');
}

function shouldIncludeCredentials(path: string, opts?: { includeCredentials?: boolean }): boolean {
  // ── NEW WIRING ADDED (Safe) ──
  // Preserve explicit opt-in/out behavior, but default cookie-first for auth/session-aware calls.
  if (typeof opts?.includeCredentials === 'boolean') return opts.includeCredentials;
  if (isAuthPath(path)) return true;
  // ── SAFE HARDENING ──
  // Include credentials for active authenticated sessions even if refresh hint is stale/missing.
  const auth = useAuthStore.getState();
  if (auth.isAuthenticated || !!auth.token) return true;
  return hasRefreshHint();
}

function shouldShortCircuitAnon(key: string): boolean {
  const state = anonBackoffByKey.get(key);
  if (!state) return false;
  return state.blockedUntilMs > Date.now();
}

function recordAnonDenied(key: string): void {
  const now = Date.now();
  const prev = anonBackoffByKey.get(key) || { failures: 0, blockedUntilMs: 0 };
  const failures = Math.min(prev.failures + 1, 8);
  const delayMs = Math.min(ANON_BACKOFF_BASE_MS * Math.pow(2, failures - 1), ANON_BACKOFF_MAX_MS);
  anonBackoffByKey.set(key, {
    failures,
    blockedUntilMs: now + delayMs,
  });
}

function clearAnonDenied(key: string): void {
  anonBackoffByKey.delete(key);
}

function safeJson(text: string): any {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    // If the server/proxy returned HTML or plain text, keep it readable
    return { error: text?.slice(0, 500) || "Invalid JSON response" };
  }
}

// Refresh is centralized in authStore so retry behavior is gated consistently
// (signal checks, post-401 suppression, and cross-tab lock).
async function tryRefreshTokenOnce(): Promise<boolean> {
  try {
    const auth = useAuthStore.getState();
    const hasAuthSignal = !!auth.token || hasRefreshHint();
    if (!hasAuthSignal) return false;
    return await auth.refreshUser({ force: true });
  } catch {
    return false;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}, opts?: { includeCredentials?: boolean }): Promise<T> {
  const token = useAuthStore.getState().token;
  const isAuthenticated = useAuthStore.getState().isAuthenticated;
  const isAnon = !token && !isAuthenticated;
  const method = String(init.method || 'GET').toUpperCase();
  const anonBackoffKey = buildAnonBackoffKey(path, method);
  const anonInFlightGetKey = buildAnonInFlightGetKey(path);
  const wsHeaders = getWorkspaceHeader();
  const hadWorkspaceHeader = Object.keys(wsHeaders).length > 0;

  if (isAnon && method === 'GET') {
    const inFlight = anonInFlightGetByKey.get(anonInFlightGetKey) as Promise<T> | undefined;
    if (inFlight) {
      return await inFlight;
    }
  }

  const includeCredentials = shouldIncludeCredentials(path, opts);
  const credentialsMode: RequestCredentials = includeCredentials ? 'include' : 'omit';

  const run = (async (): Promise<T> => {
    if (isAnon && shouldShortCircuitAnon(anonBackoffKey)) {
      const err: ApiError = new Error('401_UNAUTHORIZED');
      err.status = 401;
      err.code = 'ANON_REQUEST_BACKOFF';
      throw err;
    }

    const headers = new Headers(init.headers || {});
    if (!headers.has("Content-Type") && init.body) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    for (const [k, v] of Object.entries(wsHeaders)) {
      if (!headers.has(k)) headers.set(k, v);
    }

    let res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      credentials: credentialsMode,
    });

    const text = await res.text();
    const data = safeJson(text);

    if (res.status === 401) {
      if (isAnon) {
        recordAnonDenied(anonBackoffKey);
      }
      console.error("[client/api] API unauthorized", { path, status: res.status, body: data });
      // One retry after attempting refresh (covers boot-time races)
      const refreshed = await tryRefreshTokenOnce();
      if (refreshed) {
        const token2 = useAuthStore.getState().token;
        const headers2 = new Headers(init.headers || {});
        if (!headers2.has("Content-Type") && init.body) headers2.set("Content-Type", "application/json");
        if (token2) headers2.set("Authorization", `Bearer ${token2}`);
        for (const [k, v] of Object.entries(wsHeaders)) {
          if (!headers2.has(k)) headers2.set(k, v);
        }

        const res2 = await fetch(`${API_URL}${path}`, {
          ...init,
          headers: headers2,
          credentials: credentialsMode,
        });

        const text2 = await res2.text();
        const data2 = safeJson(text2);

        if (res2.status === 401) {
          console.error("[client/api] API retry unauthorized", { path, status: res2.status, body: data2 });
          const err: ApiError = new Error("401_UNAUTHORIZED");
          err.status = 401;
          err.code = data2?.code;
          throw err;
        }
        if (!res2.ok) {
          console.error("[client/api] API retry failed", { path, status: res2.status, body: data2 });
          const err: ApiError = new Error(data2?.error || data2?.message || `Request failed (${res2.status})`);
          err.status = res2.status;
          err.code = data2?.code;
          throw err;
        }
        return data2 as T;
      }

      const err: ApiError = new Error("401_UNAUTHORIZED");
      err.status = 401;
      err.code = data?.code;
      throw err;
    }

    if (!res.ok) {
      if (isAnon && (res.status === 401 || res.status === 403)) {
        recordAnonDenied(anonBackoffKey);
      }
      let errorPayload = data;
      if (res.status === 403 && hadWorkspaceHeader) {
        const code = String(data?.code || "").toUpperCase();
        if (code === "WORKSPACE_ACCESS_DENIED") {
          try {
            useWorkspaceStore.getState().setActiveWorkspaceId(null);
          } catch {
            // Continue with original failure if workspace store update fails.
          }

          const retryHeaders = new Headers(init.headers || {});
          if (!retryHeaders.has("Content-Type") && init.body) retryHeaders.set("Content-Type", "application/json");
          const retryToken = useAuthStore.getState().token;
          if (retryToken) retryHeaders.set("Authorization", `Bearer ${retryToken}`);
          retryHeaders.delete("X-Workspace-Id");
          retryHeaders.delete("x-workspace-id");

          res = await fetch(`${API_URL}${path}`, {
            ...init,
            headers: retryHeaders,
            credentials: credentialsMode,
          });

          if (res.ok) {
            const retryText = await res.text();
            const retryData = safeJson(retryText);
            return retryData as T;
          }

          const retryText = await res.text();
          errorPayload = safeJson(retryText);
        }
      }

      console.error("[client/api] API request failed", { path, status: res.status, body: errorPayload });
      const err: ApiError = new Error(errorPayload?.error || errorPayload?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = errorPayload?.code;
      throw err;
    }

    if (isAnon) {
      clearAnonDenied(anonBackoffKey);
    }

    return data as T;
  })();

  if (isAnon && method === 'GET') {
    anonInFlightGetByKey.set(anonInFlightGetKey, run as Promise<unknown>);
    try {
      return await run;
    } finally {
      anonInFlightGetByKey.delete(anonInFlightGetKey);
    }
  }

  return await run;
}

// Existing
export function analyzeSite(payload: { url: string;[k: string]: any }) {
  return apiFetch("/api/analyze", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface RunAnswerSimulationPayload {
  url: string;
  primaryEntity: string;
  aliases?: string[];
  queries?: string[];
  scanId?: string | null;
}

export interface RunAnswerSimulationResponse {
  success: boolean;
  data: SimulationRunResult;
  query_source: 'user_authored' | 'system_generated';
  system_generated_queries: boolean;
  resolved_queries: string[];
}

export interface SimulationRunHistoryRow {
  run_at: string;
  aggregate_avp: number;
  average_overlap: number;
  avp_delta: number | null;
  models_used: string[];
  query_count: number;
  execution_status: 'complete' | 'partial' | 'failed';
  scan_id: string | null;
}

export interface ForgeSourcePagePayload {
  id: string;
  title: string;
  content: string;
}

export interface ForgeEntityNode {
  id: string;
  name: string;
  type: 'entity' | 'metric' | 'topic';
  relevance: number;
  mentions: number;
  pageCount: number;
}

export interface ForgeRelation {
  source: string;
  target: string;
  type: 'co_occurrence';
  weight: number;
}

export interface ForgeGraphData {
  nodes: ForgeEntityNode[];
  links: ForgeRelation[];
}

export function runAnswerSimulation(payload: RunAnswerSimulationPayload) {
  return apiFetch<RunAnswerSimulationResponse>('/api/simulate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getAnswerSimulationHistory(url: string, limit = 20) {
  const params = new URLSearchParams({ url, limit: String(limit) });
  return apiFetch<{ success: boolean; data: SimulationRunHistoryRow[] }>(
    `/api/simulate/history?${params.toString()}`,
    { method: 'GET' },
  );
}

export function extractForgeEntityGraph(pages: ForgeSourcePagePayload[]) {
  return apiFetch<{ success: boolean; data: ForgeGraphData }>('/api/simulate/entity-graph', {
    method: 'POST',
    body: JSON.stringify({ pages }),
  });
}

// Site Crawl API
export function startSiteCrawl(payload: { url: string; maxPages?: number; maxDepth?: number }) {
  return apiFetch<{ success: boolean; data: SiteCrawlResult }>("/api/seo/crawl", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listSiteCrawls() {
  return apiFetch<{ success: boolean; data: SiteCrawlSummary[] }>("/api/seo/crawls");
}

export function getSiteCrawl(id: string) {
  return apiFetch<{ success: boolean; data: SiteCrawlResult }>(`/api/seo/crawl/${encodeURIComponent(id)}`);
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

// ── AI Visibility Site Crawl (/api/analyze/site-crawl) ──────────────────────
export interface AiCrawlPage {
  url: string;
  depth: number;
  status: 'ok' | 'error';
  title?: string;
  canonical_url?: string;
  word_count: number;
  links_discovered: number;
  scrape_method?: string;
  visibility_score: number;
  rule_score?: number;
  top_failing_rules?: string[];
  nist_rmf_profile: Record<string, unknown> | null;
  nist_profile_source: 'audit_cache' | 'none';
  issues: string[];
  error?: string;
}

export interface AiSiteCrawlResult {
  discovery: {
    method_used: string;
    total_urls_discovered: number;
    urls_analyzed: number;
    urls_queued: number;
    discovery_time_ms: number;
  };
  budget: {
    tier: string;
    max_pages: number;
    max_depth: number;
    processing_budget_ms: number;
    parallelism: number;
    elapsed_ms: number;
    timed_out: boolean;
  };
  pages: AiCrawlPage[];
  aggregate: {
    avg_visibility: number;
    avg_transparency: number;
    avg_interpretability: number;
    avg_reliability: number;
    avg_composite_trustworthiness: number;
    critical_pages: string[];
    top_remediations: { action: string; count: number }[];
  };
  navigation_graph: {
    root: string;
    nodes: { id: string; label: string; depth: number }[];
    edges: { source: string; target: string }[];
    depth: number;
  };
}

export function startAiSiteCrawl(payload: {
  url: string;
  maxPages?: number;
  maxDepth?: number;
  discoveryMethod?: 'sitemap' | 'navigation' | 'hybrid';
}) {
  return apiFetch<{ success: boolean; data: AiSiteCrawlResult }>('/api/analyze/site-crawl', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface SiteCrawlJobStartResponse {
  success: boolean;
  status: string;
  job_id: string;
  root_url: string;
  input_source: string;
  page_cap: number;
  concurrency: number;
  message: string;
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
}

export function startSiteCrawlJob(payload: {
  rootUrl: string;
  inputSource?: 'sitemap' | 'deep_discovery' | 'csv' | 'json' | 'txt';
  pageCap?: number;
  options?: Record<string, unknown>;
  urls?: string[];
}) {
  return apiFetch<SiteCrawlJobStartResponse>('/api/site-crawl/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getSiteCrawlJobProgress(jobId: string) {
  return apiFetch<SiteCrawlJobProgress>(`/api/site-crawl/${encodeURIComponent(jobId)}/progress`, {
    method: 'GET',
  });
}

export function getSiteCrawlJobReport(jobId: string) {
  return apiFetch<{ success: boolean; report: Record<string, unknown> | null }>(
    `/api/site-crawl/${encodeURIComponent(jobId)}/report`,
    { method: 'GET' }
  );
}

export type SiteHealthSeverity = 'critical' | 'warning' | 'info';

export type SiteHealthIssueType =
  | 'broken_link' | 'redirect' | 'duplicate_title' | 'missing_title'
  | 'duplicate_meta_description' | 'missing_meta_description'
  | 'generic_meta_description' | 'missing_h1' | 'thin_content'
  | 'orphaned_page' | 'no_index' | 'slow_page' | 'redirect_chain';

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
    { method: 'GET' }
  );
}

export function cancelSiteCrawlJob(jobId: string) {
  return apiFetch<{ success: boolean }>(`/api/site-crawl/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
}

// NEW: citations API
export function generateCitationQueries(payload: { url: string }) {
  return apiFetch("/api/citations/generate-queries", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function startCitationTest(payload: { url: string; queries: string[] }) {
  return apiFetch("/api/citations/test", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getCitationTest(id: string) {
  return apiFetch(`/api/citations/test/${encodeURIComponent(id)}`, {
    method: "GET",
  });
}

export function listCitationTests() {
  return apiFetch("/api/citations/tests", {
    method: "GET",
  });
}

export function getCitationIdentity(url: string) {
  return apiFetch<{ success?: boolean; identity?: CitationIdentityResponse }>(`/api/citations/identity?url=${encodeURIComponent(url)}`, {
    method: "GET",
  });
}

export function authorityCheck(payload: { target: string; officialUrl?: string; platforms?: string[] }) {
  return apiFetch<{ success: boolean; report: import("@aivis/shared-types").AuthorityCheckResponse }>("/api/citations/authority-check", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Query Pack API
// ────────────────────────────────────────────────────────────────────────────

export function createQueryPack(payload: {
  name: string;
  description?: string;
  queries: string[];
  tags?: string[];
  client_name?: string;
}) {
  return apiFetch<{ success?: boolean; pack: QueryPack }>("/api/citations/query-packs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listQueryPacks() {
  return apiFetch<{ success?: boolean; packs: QueryPack[] }>("/api/citations/query-packs", {
    method: "GET",
  });
}

export function getQueryPack(id: string) {
  return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, {
    method: "GET",
  });
}

export function updateQueryPack(id: string, payload: { name?: string; description?: string; queries?: string[]; tags?: string[] }) {
  return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteQueryPack(id: string) {
  return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function executeQueryPack(id: string, payload: { url: string; platforms?: string[] }) {
  return apiFetch<{ success?: boolean; test_id: string }>(`/api/citations/query-packs/${encodeURIComponent(id)}/execute`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Citation Evidence API
// ────────────────────────────────────────────────────────────────────────────

export function getCitationEvidence(testId: string) {
  return apiFetch(`/api/citations/test/${encodeURIComponent(testId)}/evidence`, {
    method: "GET",
  });
}

export function curateEvidence(
  id: string,
  payload: { starred?: boolean; curated?: boolean; curation_note?: string }
) {
  return apiFetch(`/api/citations/evidence/${encodeURIComponent(id)}/curate`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function getRevCiteSuggestions(id: string) {
  return apiFetch(`/api/citations/evidence/${encodeURIComponent(id)}/rev-cite`, {
    method: "GET",
  });
}

export function sendMeasurementProtocolEvent(payload: {
  eventName: string;
  eventParams?: Record<string, string | number | boolean>;
  clientId?: string;
}) {
  return apiFetch("/api/features/analytics/measurement-event", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getCompliancePolicy() {
  return apiFetch("/api/compliance/policy", {
    method: "GET",
  });
}

export function getComplianceStatus() {
  return apiFetch("/api/compliance/status", {
    method: "GET",
  });
}

export function getConsentRecords() {
  return apiFetch("/api/compliance/consent", {
    method: "GET",
  });
}

export function upsertConsentRecord(payload: {
  consentType: "analytics" | "marketing" | "terms" | "privacy" | "consumer_disclaimer";
  status: "accepted" | "declined" | "revoked";
  policyVersion?: string;
  source?: "web" | "ios" | "android";
  metadata?: Record<string, unknown>;
}) {
  return apiFetch("/api/compliance/consent", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkServerHeaders(payload: { url: string }) {
  return apiFetch<{ success: boolean; result: ServerHeadersCheckResult }>("/api/tools/server-headers-check", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkSchemaMarkup(payload: { url: string }) {
  return apiFetch<{ success: boolean; result: any }>("/api/tools/schema-validator", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkRobotsAccess(payload: { url: string }) {
  return apiFetch<{ success: boolean; result: any }>("/api/tools/robots-checker", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkContentExtractability(payload: { url: string }) {
  return apiFetch<{ success: boolean; result: any }>("/api/tools/content-extractability", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkLanguage(payload: { url: string }) {
  return apiFetch<{ success: boolean; result: any }>("/api/tools/language-checker", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function generateAIFiles(payload: { url: string }) {
  return apiFetch<{ success: boolean; jobId: string }>("/api/tools/ai-files-generator", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getAIFilesGenerationJob(jobId: string) {
  return apiFetch<{
    success: boolean;
    job: {
      status: 'pending' | 'crawling_sitemap' | 'crawling_pages' | 'generating' | 'completed' | 'error';
      progress: number;
      message: string;
      files?: Record<string, string>;
      errors?: string[];
      crawledPages?: Array<{ url: string; success: boolean; priority: number }>;
    };
  }>(`/api/tools/ai-files-generator?jobId=${encodeURIComponent(jobId)}`, { method: "GET" });
}

// ────────────────────────────────────────────────────────────────────────────
// Knowledge Graph API
// ────────────────────────────────────────────────────────────────────────────

export interface GraphConflict {
  id: string;
  scan_id: string;
  subject_id: string;
  predicate: string;
  object_value: string;
  confidence: number;
  source_url: string;
  created_at: string;
}

export interface GraphSubjectResolutionMember {
  claim_id: string;
  object_value: string;
  confidence: number;
}

export interface GraphSubjectResolutionCandidate {
  id: string;
  value: string;
  probability: number;
  support: number;
  status: 'VERIFIED' | 'DEGRADED' | 'CONTRADICTORY';
  created_at: string;
}

export interface GraphSubjectResolution {
  cluster_id: string;
  subject_id: string;
  predicate: string;
  resolutions: GraphSubjectResolutionCandidate[];
  members: GraphSubjectResolutionMember[];
}

export function getGraphConflicts(scanId: string) {
  return apiFetch<{ scanId: string; conflicts: GraphConflict[]; count: number }>(
    `/api/graph/conflicts/${encodeURIComponent(scanId)}`,
    { method: "GET" },
  );
}

export function getGraphSubjectResolution(subjectId: string, predicate: string) {
  return apiFetch<GraphSubjectResolution>(
    `/api/graph/subject-resolution/${encodeURIComponent(subjectId)}?predicate=${encodeURIComponent(predicate)}`,
    { method: "GET" },
  );
}

// ────────────────────────────────────────────────────────────────────────────
// GitHub App (Auto Score Fix PR) API
// ────────────────────────────────────────────────────────────────────────────

export interface GitHubAppStatus {
  configured: boolean;
  installed: boolean;
  workspace_id?: string;
  app?: { name?: string; slug?: string; installUrl?: string } | null;
  installation: {
    workspace_id: string | null;
    installation_id: number;
    account_login: string;
    account_type: string;
    repo_selection: 'all' | 'selected' | string;
    created_at?: string;
  } | null;
}

// Mirrors the server's listInstallationRepos() projection (no id/html_url).
export interface GitHubAppRepo {
  full_name: string;
  name: string;
  owner: string;
  default_branch: string;
  private: boolean;
}

export interface GitHubAppBranch {
  name: string;
  protected: boolean;
}

export interface GitHubAppPRFile {
  path: string;
  content: string;
  operation: 'create' | 'update';
  justification: string;
}

export interface CreateGitHubAppPRPayload {
  owner: string;
  repo: string;
  baseBranch: string;
  title: string;
  body: string;
  files: GitHubAppPRFile[];
}

export function getGitHubAppStatus() {
  return apiFetch<GitHubAppStatus>("/api/github-app/status", { method: "GET" });
}

export function listGitHubAppRepos(page = 1) {
  return apiFetch<{ repos: GitHubAppRepo[]; total: number }>(
    `/api/github-app/repos?page=${encodeURIComponent(String(page))}`,
    { method: "GET" },
  );
}

export function listGitHubAppBranches(owner: string, repo: string) {
  return apiFetch<{ branches: GitHubAppBranch[] }>(
    `/api/github-app/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
    { method: "GET" },
  );
}

export function createGitHubAppPR(payload: CreateGitHubAppPRPayload) {
  return apiFetch<{ pr_number: number; pr_url: string; branch: string }>(
    "/api/github-app/create-pr",
    { method: "POST", body: JSON.stringify(payload) },
  );
}
