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
export { analyzeSite, runAnswerSimulation, getAnswerSimulationHistory } from './api/analysis.js';
export type {
  RunAnswerSimulationPayload,
  RunAnswerSimulationResponse,
  SimulationRunHistoryRow,
} from './api/analysis.js';

// ── Forge Entity Graph ────────────────────────────────────────────────────────
export { extractForgeEntityGraph } from './api/forge.js';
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
  startSiteCrawlJob,
  getSiteCrawlQuota,
  listSiteCrawlJobs,
  getSiteCrawlResults,
  getSiteCrawlGraph,
  getSiteCrawlJobProgress,
  getSiteCrawlJobReport,
  getSiteCrawlHealthReport,
  cancelSiteCrawlJob,
  estimateAuditList,
  startAuditList,
  listAuditLists,
  getAuditList,
  cancelAuditList,
} from './api/crawl.js';
export type {
  SiteCrawlPage,
  SiteCrawlResult,
  SiteCrawlSummary,
  AiCrawlPage,
  AiSiteCrawlResult,
  CrawlDiscoveryMethod,
  CrawlFailingRule,
  SiteCrawlQuota,
  NavigationGraphData,
  NavGraphNode,
  NavGraphEdge,
  NavNodeStatus,
  TrustProfileEligibility,
  TrustProfileState,
  SiteCrawlJobSummary,
  SiteCrawlJobStartResponse,
  SiteCrawlJobProgress,
  SiteHealthSeverity,
  SiteHealthIssueType,
  SiteHealthIssue,
  SiteHealthPageDetail,
  SiteHealthReport,
  AuditListCost,
  AuditListEstimate,
  AuditListItem,
  AuditListItemStatus,
  AuditListSummary,
  AuditListDetail,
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
export { getCitationEvidence, curateEvidence, getRevCiteSuggestions } from './api/evidence.js';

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
export type {
  AIFilesGenerationJob,
  AIFilesGenerationStatus,
  AIFilesJobResponse,
  ContentExtractabilityApiResponse,
  ContentExtractabilityResult,
  GenerateAIFilesResponse,
  LanguageCheckResult,
  LanguageCheckerApiResponse,
  LanguageHreflangTag,
  RobotsAccessResult,
  RobotsBotDirective,
  RobotsCheckerApiResponse,
  SchemaValidationResult,
  SchemaValidatorApiResponse,
  ServerHeadersCheckApiResponse,
  ServerHeadersCheckResult,
  ToolFailure,
  ToolFailureCode,
  ToolResponse,
} from './api/tools.js';

// ── Graph ─────────────────────────────────────────────────────────────────────
export { getGraphConflicts, getGraphSubjectResolution } from './api/graph.js';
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
