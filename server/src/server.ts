// server/src/server.ts

// ── Silence AggregateError[ECONNREFUSED] spam ─────────────────────────────────
// ioredis / BullMQ duplicate connections call console.error(rawErrorObject)
// directly when a background service (Redis, Python sidecar) is unavailable.
// These log as `{ name: 'AggregateError', message: '', stack: '...' }` and
// bypass the unhandledRejection/uncaughtException handlers registered below.
// Intercept here — before any imports — so no retry cycle floods the logs.
{
  const _origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (first != null && typeof first === 'object') {
      const f = first as Record<string, unknown>;
      if (
        f['name'] === 'AggregateError' &&
        typeof f['stack'] === 'string' &&
        f['stack'].includes('ECONNREFUSED')
      ) return; // suppress: expected when background services are unavailable
    }
    if (
      first instanceof Error &&
      first.name === 'AggregateError' &&
      (first.stack || '').includes('ECONNREFUSED')
    ) return;
    _origConsoleError(...args);
  };
}

import { getBranding } from "./services/brandingService.js";
import { buildFacilitatorConfig } from "./lib/x402FacilitatorAuth.js";
import "./config/bootstrapEnv.js"; // loads dotenv + normalizes env aliases (must be first)

// ── Canonical scoring categories (typed, type‑inferred) ───────────────────────
// TypeScript infers `label: string` and `weight: number` from this shape.
// Every route that iterates `REQUIRED_CATEGORIES` depends on this definition.
type RequiredCategory = {
  label: string;
  weight: number;
};

const REQUIRED_CATEGORIES: readonly RequiredCategory[] = [
  { label: "Brand", weight: 1 },
  { label: "Products", weight: 1 },
  { label: "Audience", weight: 1 },
  { label: "Authority", weight: 1 },
  { label: "Content", weight: 1 },
];

// ── Type guard: narrow a category label to the canonical set ────────────────────
function isCanonicalCategoryLabel(value: string): value is (typeof REQUIRED_CATEGORIES)[number]["label"] {
  return REQUIRED_CATEGORIES.some((c) => c.label === value);
}

// ── Import‑safe alias: use this in route handlers so TypeScript can infer types ────
export { REQUIRED_CATEGORIES };

import type { Request, Response, NextFunction } from "express";
import systemRoutes from "./routes/systemRoutes.js";
import bragRoutes from "./routes/bragRoutes.js";

// Extend Request to carry the raw body buffer for webhook signature verification
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      rawBody?: string;
    }
  }
}

import express from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { readFile } from "fs/promises";
import { resolve as dnsResolve, lookup as dnsLookup } from "dns/promises";
import * as cheerio from "cheerio";
import mammoth from "mammoth";
import Tesseract from "tesseract.js";
import { createHash, timingSafeEqual, randomUUID } from "crypto";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import validator from "validator";
import * as Sentry from "@sentry/node";

import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import authRoutes from "./routes/authRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import auditQueueRoutes from "./routes/auditQueueRoutes.js";
import auditTraceRoutes from "./routes/auditTraceRoutes.js";
import analyzeCompilerRoutes from "./routes/analyzeCompilerRoutes.js";
import auditCitationRoutes from "./routes/auditCitationRoutes.js";
import internalCompilerRoutes from "./routes/internalCompilerRoutes.js";
import instantAuditRoutes from "./routes/instantAuditRoutes.js";
import publicScanRoutes from "./routes/publicScanRoutes.js";
import benchmarkRoutes from "./routes/benchmarkRoutes.js";
import { createLicenseAPI } from "./licensing/verification-api.js";
import competitorRoutes from "./routes/competitors.js";
import citationRoutes from "./routes/citations.js";
import heatmapRoutes from "./routes/heatmapRoutes.js";
import telemetryRoutes from "./routes/telemetryRoutes.js";
import llmTrackerRoutes from "./routes/llmTrackerRoutes.js";
import mentionRoutes from "./routes/mentions.js";
import entityRoutes from "./routes/entity.js";
import citeLedgerRoutes from "./routes/citeLedgerRoutes.js";
import evidenceRoutes from './routes/evidenceRoutes.js';
import brandIntegrityRoutes from "./routes/brandIntegrityRoutes.js";
import graphRoutes from "./routes/graphRoutes.js";
import a2aOAuthRoutes from "./routes/a2aOAuthRoutes.js";
import analysisAgentRoutes from "./routes/analysisAgentRoutes.js";
import a2aAnalysisRoutes from "./routes/a2aAnalysisRoutes.js";
import { getRssFeedXml } from "./services/rssFeedService.js";
import AutoScoreFixRoutes from "./routes/autoScoreFixRoutes.js";
import CCPRRoutes from "./routes/ccprRoutes.js";
import ScoreFixRoutes from "./routes/scoreFixRoutes.js";
import reverseEngineerApi from "./routes/reverseEngineerApi.js";
import schemaGeneratorRoutes from "./routes/schemaGeneratorRoutes.js";
import contentRoutes from "./routes/contentRoutes.js";
import promptIntelligenceMonitorRoutes from "./routes/promptIntelligenceMonitorRoutes.js";
import { queryScanRoutes } from "./routes/queryScanRoutes.js";
import auditTemplateRoutes from "./routes/auditTemplateRoutes.js";
import entityCopyRoutes from "./routes/entityCopyRoutes.js";
import workerProgressRoutes from "./routes/workerProgressRoutes.js";
import traceRoutes from "./routes/traceRoutes.js";
import publicMetricsRoutes from "./routes/publicMetricsRoutes.js";
import quickSnapshotRoutes from "./routes/quickSnapshotRoutes.js";
import {
  startExportQueueWorker,
  stopExportQueueWorker,
  requeueDeadLetterJob,
} from "./workers/exportQueueWorker.js";
import { startEventOutboxPublisher } from "./workers/eventOutboxPublisher.js";
import { enqueueExportJob } from "./infra/queues/exportQueue.js";
import { getPricingInfo } from "./controllers/paymentController.js";
import {
  AGENT_ACTION_PRICING,
  AGENT_CREDIT_RATE_USD,
  AGENT_SUITE_PLANS,
} from "./middleware/agentMeteringGate.js";
import { getUserById } from "./models/User.js";
import {
  TIER_LIMITS,
  PRICING,
  uiTierFromCanonical,
  meetsMinimumTier,
  getTierDisplayName,
} from "@aivis/shared-types";
// Imported from the types barrel: the package root's runtimeShims.js stubs
// shadow these (BRAG_TRAIL_LABEL = "brag-trail", getTextSummaryDepth() => 0).
import { BRAG_TRAIL_LABEL, getTextSummaryDepth } from "@aivis/shared-types/types/index";
import type { CanonicalTier, LegacyTier, PipelineScanStage, ScanEvent, StrictRubricSystem } from "@aivis/shared-types";
import { signUserToken, verifyRefreshToken, verifyUserToken } from "./lib/utils/jwt.js";
import {
  buildPublicSharedResult,
  toPublicBrandAuthorityEvidence,
} from "./utils/publicAuditSerialization.js";
import { clearSessionCookie, getRefreshCookieToken, getRequestAuthToken, setSessionCookie } from "./lib/authSession.js";
import { isWithinRefreshReuseGrace, resolveRefreshReuseGraceMs } from "./lib/refreshReuse.js";
import { getRedis } from "./infra/redis.js";
import { assessCitationStrength } from "./services/citationStrength.js";
import {
  extractPlatformSignals,
  computePlatformScores,
  buildPlatformIntelligencePromptBlock,
} from "./services/platformIntelligence.js";
import { assessEntityClarity } from "./services/entityClarity.js";
import { textMentionsBrand } from "./services/searchDisambiguation.js";
import { getFingerprint as getEntityFingerprint } from "./services/entityFingerprint.js";
import { analyzeReviewSentiment } from "./services/reviewSentiment.js";
import { validateLLMReadability } from "./services/llmReadabilityValidator.js";
import type { LLMReadabilityScore } from "./services/llmReadabilityValidator.js";
import { scoreSchema, deriveContentSignals } from "./services/schemaScorer.js";
import type { CitationStrength } from '@aivis/shared-types';
import { safeJsonParse } from "./lib/jsonUtils.js";
import { parseBoundedPagination } from "./lib/pagination.js";
import { reportAsyncError } from "./lib/asyncRuntime.js";
import { AnalysisCacheService } from "./services/cacheService.js";
import { getPublicBenchmarkPayload, type FixOutcomeStudy } from "./services/publicBenchmarkService.js";
import { renderPrompt } from "./services/promptRegistry.js";
import { validateAuditResponseStrict } from "./services/auditResponseValidator.js";
import {
  consumePackCredits,
  getAvailablePackCredits,
} from "./services/scanPackCredits.js";
import { chargeAuditPackCredit, PACK_CREDIT_GONE_RESPONSE } from "./services/auditPackCharge.js";
import { auditChargeFor } from "./services/auditChargeRefund.js";
import { createUserNotification } from "./services/notificationService.js";
import { notifyMonitorEvent } from "./services/monitorSettings.js";
import {
  buildAuditReportHtml,
  renderPdfFromHtml,
} from "./services/reportPdfService.js";
import { scrapeWebsite } from "./services/scraper.js";
import { isFirecrawlAvailable, getQueueStatus as getFirecrawlQueueStatus, healthCheck as firecrawlHealthCheck } from "./services/firecrawlService.js";
import {
  PROVIDERS,
  FREE_PROVIDERS,
  getObserverNonOpenRouterFallbacks,
  getPaidNonOpenRouterFallbacks,
  isOpenRouterPolicyBlockedError,
  SIGNAL_AI1,
  SIGNAL_AI2,
  SIGNAL_AI3,
  SCOREFIX_AI1,
  SCOREFIX_AI2,
  SCOREFIX_AI3,
  ALIGNMENT_PRIMARY,
  UPLOAD_AUDIT_PRIMARY,
  callAIProvider,
  isProviderInBackoff,
  clearProviderBackoff,
} from "./services/aiProviders.js";
import {
  getTierModelPolicy,
  getModelsForTier,
  getFreeModelsForTier,
  getPaidModelsForTier,
  isCreditExhaustionError,
  isProviderUnavailableError,
  isRateLimitError,
  classifyFallbackReason,
  selectBestFreeModel,
  buildAttemptSequence,
  createModelProvenance,
  type ModelRegistryEntry,
  type ModelProvenance,
  type ModelAttempt,
  type FallbackReason,
  type ModelCapability,
  type ModelTier,
  type TierModelPolicy,
} from "./config/modelPolicy.js";
import { runDeterministicProviderFallback } from "./services/aiContractGuard.js";
import { runCryptoScan } from "./services/cryptoScanner.js";
import { runPrivateExposureScan } from "./services/privateExposureScanService.js";
import { assessUrlRisk } from "./services/threatIntel.js";
import { buildCitationParityAudit } from "./services/citationParityAudit.js";
import { buildAuditApiResponse, normalizeFinalAuditSchema, type AudienceRole } from "./services/auditFormatter.js";
import { GraphRAGTelemetry } from "./services/graphRAGTelemetry.js";
import { AgentCrewOrchestrator } from "./agents/crewOrchestrator.js";
import { startProbeQueueWorker, stopProbeQueueWorker, enqueuePresenceProbe, enqueuePersistenceProbe, getProbeQueueStats } from "./workers/probeQueueWorker.js";
import { graphRAGTelemetryService } from "./telemetry/graphRAGTelemetryService.js";

// ── Helper: Map user tier to audience role for voice-specific explanations ────
function inferAudienceRole(userTier: string | undefined): AudienceRole {
  const tier = String(userTier || "observer").toLowerCase();
  if (tier === "founder" || tier === "startup") return "founder";
  if (tier === "agency" || tier === "enterprise") return "agency";
  if (tier === "freelancer") return "freelancer";
  if (tier === "developer" || tier === "engineer") return "developer";
  if (tier === "observer" || tier === "free") return "generic";
  // Default: infer from workspace metadata (fallback to generic)
  return "generic";
}
import { computeGoogleSchemaComplianceFromResult } from "./services/schemaComplianceService.js";
import { authRequired } from "./middleware/authRequired.js";
import { bindTenantRls } from "./services/requestContext.js";
import { bindTraceContext, enrichTraceContext, getTraceString, getTraceContext, runWithTraceContext } from "./services/traceContext.js";
import { requireFeature, attachEntitlements } from "./middleware/featureGate.js";
import { loadAccessibleAudit, loadAccessibleAuditWithColumns, personalWorkspaceAuditCondition, userCanDeleteAudit } from "./services/auditAccess.js";
import { workspaceRequired } from "./middleware/workspaceRequired.js";
import { requireWorkspacePermission } from "./middleware/workspacePermission.js";
import { usageGate } from "./middleware/usageGate.js";
import { incrementUsage } from "./middleware/incrementUsage.js";
import { refundSyntheticAuditUsage } from "./services/syntheticAuditBilling.js";
import { billingUsageGate, consumeBillingAuditUsage } from "./middleware/billingEntitlementGate.js";
import { enforceApiProtection } from "./middleware/apiProtection.js";
import { x402PaymentGate, logPaymentEvents, verifyX402Payment, x402Config, isX402SettlementReady } from "./middleware/x402PaymentGate.js";
import { csrfSessionGuard } from "./middleware/csrfGuard.js";
import { executionSupervisorGuard } from "./middleware/executionSupervisorGuard.js";
import { handleAssistantMessage } from "./controllers/assistantController.js";
import { intelligenceAnalyzeHandler } from "./controllers/intelligenceAnalyzeController.js";
import {
  closePool,
  runMigrations,
  getPool,
  healthCheck,
  getDatabaseStatus,
  executeTransaction,
  resetPool,
  startDatabaseSelfHealLoop,
} from "./services/postgresql.js";
import { resolveWorkspaceForUser } from "./services/tenantService.js";
import { siteScopeFromRequest } from "./services/siteScope.js";
import { mergeAuditResultFields, persistAuditRecord } from "./services/auditPersistenceService.js";
import { evaluateSampleReportEligibility } from "./services/sampleReportEligibility.js";
import { deriveAuditLifecycle, toAuditStorageStatus } from "./services/auditLifecycle.js";
import {
  createAnalysisLedgerContext,
  fireLedgerEvent,
} from "./services/analysisPipelineLedger.js";
import {
  appendAuditEvent,
  createAuditSession,
  getAuditSessionById,
} from "./services/auditTraceSessionService.js";
import { enqueueAuditJob, getAuditJob } from "./infra/queues/auditQueue.js";
import {
  getCitationGuideReferenceIds,
  getCitationGuideReferences,
} from "./constants/citationGuideRegistry.js";
import { getPublicBenchmarkData } from "./services/benchmarkService.js";
import { extractContactsFromHtml } from "./lib/contactUtils.js";
import featureRoutes from "./routes/featureRoutes.js";
import monitorRoutes from "./routes/monitorRoutes.js";
import workspaceRoutes from "./routes/workspaceRoutes.js";
import teamFeatureRoutes from "./routes/teamFeatureRoutes.js";
import { startTeamDigestLoop } from "./services/teamFeaturesService.js";
import externalApiV1, { widgetPublicRouter } from "./routes/externalApiV1.js";
import complianceRoutes from "./routes/complianceRoutes.js";
import {
  autoSeedScheduledRescans,
  startCompetitorAutopilotLoop,
  startRescanLoop,
  stopRescanLoop,
} from "./services/scheduledRescanService.js";
import { discoverHighIntentMonitoringUrlsFromScrape } from "./services/monitoringUrlDiscoveryService.js";
import {
  startFrontierRecoveryLoop,
  stopFrontierRecoveryLoop,
} from "./infra/queues/frontierQueue.js";
import {
  startFrontierConsumerWorker,
  stopFrontierConsumerWorker,
} from "./workers/frontierConsumerWorker.js";
import {
  startCitationRevalidationLoop,
  stopCitationRevalidationLoop,
} from "./services/citationRevalidationService.js";
import {
  createDeployVerificationJob,
  startDeployVerificationLoop,
} from "./services/deployVerificationService.js";
import {
  setMcpAnalyzer,
  startMcpAuditLoop,
  stopMcpAuditLoop,
} from "./services/mcpAuditProcessor.js";
import {
  startMcpCreditDeductionRecoveryLoop,
  stopMcpCreditDeductionRecoveryLoop,
  getMcpDeductionRecoverySnapshot,
} from "./services/mcpBillingService.js";
import {
  extractDeployHookPayload,
  resolveDeployHookBySecret,
} from "./services/deployHookService.js";
import { dispatchWebhooks } from "./services/webhookService.js";
import { dispatchAuditReportDeliveries } from "./services/reportDeliveryService.js";
import { generateTextSummary } from "./services/textSummaryGenerator.js";
import { bootstrapScheduler } from "./services/citationScheduler.js";
import { runNicheRanking } from "./services/citationRankingEngine.js";
import { buildStrategicBreakdown } from "./services/strategicBreakdownService.js";
import { decideAnalyzeCacheUsage } from "./services/analyzeCachePolicy.js";
import { seedValidatedFixes } from "./services/validatedFixSeeder.js";
import {
  classifyProviderFailureReason,
  getProviderFailureSnapshot,
  recordProviderFailure,
} from "./services/providerFailureTelemetry.js";
import { toClientSafeProviderFailures } from "./services/providerFailureSanitizer.js";
import { settleReferralCreditsIfEligible } from "./services/referralCredits.js";
import {
  startNewsletterLoop,
  stopNewsletterLoop,
  buildNewsletterEmailPayload,
  getCurrentNewsletterEditionKey,
  runNewsletterDispatchCycle,
  getNewsletterDispatchSettings,
  upsertNewsletterDispatchSettings,
} from "./services/newsletterService.js";
import {
  startMentionDigestLoop,
  stopMentionDigestLoop,
  runMentionDigestCycle,
} from "./services/mentionDigestService.js";
import {
  startRescanQueueWorker,
  stopRescanQueueWorker,
} from "./workers/rescanWorker.js";
import {
  startAutoScoreFixExpiryLoop,
  startAutoScoreFixWorkerLoop,
  startAutoScoreFixPostMergeLoop,
  stopAllAutoScoreFixLoops,
} from "./services/autoScoreFixService.js";
import { startBrandIntegrityLoop, stopBrandIntegrityLoop } from "./services/brandIntegrityService.js";
import { startCCPRLoop, stopCCPRLoop } from "./services/citationControlPlane.js";
import {
  startScheduledPlatformNotificationLoop,
  stopScheduledPlatformNotificationLoop,
} from "./services/scheduledPlatformNotifications.js";
import {
  startExtractionCacheCleanupLoop,
  stopExtractionCacheCleanupLoop,
} from "./services/extractionCacheCleanupService.js";
import { startMemoryConsolidationScheduler } from "./services/memory/consolidationScheduler.js";
import { bootstrapSupervisor } from "./agents/supervisor/index.js";
import {
  renderPlatformNewsletterEmail,
  sendPlatformNewsletterEmail,
  renderBroadcastEmail,
  sendBroadcastEmail,
} from "./services/emailService.js";
import {
  isGoogleMeasurementConfigured,
  sendMeasurementEvent,
} from "./services/googleMeasurement.js";
import { IS_PRODUCTION, NODE_ENV } from "./config/runtime.js";
import { getPythonEngineConfig } from "./config/pythonEngine.js";
import { RUNTIME_MODEL_PROFILE } from "./config/runtimeModelProfile.js";
import { validateRuntimeEnvironment, isPlaceholderValue } from "./config/envValidation.js";
import { evaluateStartupCapabilities, verifySharedTypesExports, verifyRequiredEnvVars } from "./lib/startupChecks.js";
import { prewarmBrowser } from "./services/scraper.js";
import {
  normalizeAndResolvePublicHttpUrl,
  normalizePublicHttpUrl,
  isPrivateOrLocalHost,
} from "./lib/urlSafety.js";
import { installConsoleRedaction, redactSensitive } from "./lib/safeLogging.js";
import {
  logInvalidApiKey,
  logInvalidUpload,
  logInsufficientTier,
  logMalformedPayload,
  logPrivateHostAttempt,
} from "./lib/securityEventLogger.js";
import {
  enforceEffectiveTier,
  getAllowlistedElevatedEmails,
} from "./services/entitlementGuard.js";
import {
  applySecurityMiddleware,
  analyzeRequestSchema,
  sendHtmlWithNonce,
} from "./middleware/securityMiddleware.js";
import {
  createOrRefreshPublicReportLink,
  resolvePublicReportReference,
  liveChecksFromResult,
} from "./services/publicReportLinks.js";
import { runProductionHardChecks } from "./services/deterministicContractService.js";
import {
  getPublicEntityNode,
  listPublicEntitySitemapEntries,
} from "./services/publicEntityNodes.js";
import trialRoutes from "./routes/trialRoutes.js";
import ogRoutes from "./routes/ogRoutes.js";
import openApiSpec, { OPENAPI_SPEC } from "./routes/openApiSpec.js";
import oauthRoutes from "./routes/oauthRoutes.js";
import {
  buildOAuthAuthorizationServerMetadata,
  buildOAuthProtectedResourceMetadata,
} from "./lib/oauthDiscoveryMetadata.js";
import mcpServer from "./routes/mcpServer.js";
import webMcpRouter from "./routes/webMcp.js";
import mcpToolsRouter from "./routes/mcpTools.routes.js";
import knowledgeManifestRouter from "./routes/knowledgeManifest.js";
import contactRouter from "./routes/contactRoute.js";
import { enrichKeywords } from "./services/keywordEnrichment.js";
import supportRoutes from "./routes/supportRoutes.js";
import agentRoutes from "./routes/agentRoutes.js";
import ssfrRoutes from "./routes/ssfrRoutes.js";
import freeToolsRoutes from "./routes/freeToolsRoutes.js";
import gscRoutes from "./routes/gscRoutes.js";
import realtimeVisibilityRoutes from "./routes/realtimeVisibilityRoutes.js";
import autoVisibilityFixRoutes from "./routes/autoVisibilityFixRoutes.js";
import aloeRoutes from "./routes/aloeRoutes.js";
import seoAuditRoutes from "./routes/seoAuditRoutes.js";
import githubAppRoutes from "./routes/githubAppRoutes.js";
import selfHealingRoutes from "./routes/selfHealingRoutes.js";
import simulationRoutes from "./routes/simulationRoutes.js";
import pipelineRoutes from "./routes/pipelineRoutes.js";
import deterministicLoopRoutes from "./routes/deterministicLoopRoutes.js";
import analyticsGatewayRoutes from "./routes/analyticsGatewayRoutes.js";
import cloudflareRoutes from "./routes/cloudflareRoutes.js";
import portfolioRoutes from "./routes/portfolioRoutes.js";
import growthEngineRoutes from "./routes/growthEngineRoutes.js";
import platformV1Routes from "./routes/platformV1Routes.js";
import agentCrewRoutes from "./routes/agentCrewRoutes.js";
import promptBindingRoutes from "./routes/promptBindingRoutes.js";
import orgRoutes from "./routes/orgRoutes.js";
import v1Routes from "./routes/v1Routes.js";
import v1WebhookRoutes from "./routes/v1WebhookRoutes.js";
import agreementRoutes from "./routes/agreementRoutes.js";
import paypalRoutes from "./routes/paypalRoutes.js";
import badgeRoutes from "./routes/badgeRoutes.js";
import trackingRoutes from "./routes/trackingRoutes.js";
import visibilityIntelligenceRoutes from "./routes/visibilityIntelligenceRoutes.js";
import probeLabRoutes from "./routes/probeLabRoutes.js";
import datasetRoutes from "./routes/datasetRoutes.js";
import domainAuditRoutes from "./routes/domainAuditRoutes.js";
import extensionRoutes from "./routes/extensionRoutes.js";
import ecommerceRoutes from "./routes/ecommerceRoutes.js";
import fixpackCorrelationRoutes from "./routes/fixpackCorrelationRoutes.js";
import sonarBenchmarkRoutes from "./routes/sonarBenchmarkRoutes.js";
import forensicWorkbenchRoutes from "./routes/forensicWorkbenchRoutes.js";
import featureFlagsRoutes from "./routes/featureFlagsRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import auditTraceSessionRoutes from "./routes/auditTraceSessionRoutes.js";
import siteCrawlRouter from "./routes/siteCrawlRouter.js";
import { resumeInterruptedCrawls } from "./controllers/siteCrawlController.js";
import { resumeInterruptedAuditLists } from "./controllers/auditListController.js";
import {
  startTrialExpiryLoop,
  stopTrialExpiryLoop,
} from "./services/trialService.js";
import { settleScheduledAuditTasks, startTaskWorker } from "./services/agentTaskService.js";
import { startUserAgentWorker } from "./services/userAgentService.js";
import { startAuditWorkerLoop, stopAuditWorkerLoop } from "./workers/auditWorker.js";
import { startDomainAuditWorker } from "./workers/domainAuditWorker.js";
import { startFixWorker } from "./workers/fixWorker.js";
import { startCompetitorFixWorker } from "./workers/competitorFixWorker.js";
import { startTrackingWorker } from "./workers/trackingWorker.js";
import { startPRWorker } from "./workers/prWorker.js";
import { startRawDocumentWorker } from "./workers/rawDocument.worker.js";
import { startAnalyzeCompilerWorker } from "./workers/analyzeCompilerWorker.js";
import { startDatasetVisibilityWorker } from "./workers/datasetVisibilityWorker.js";
import { startGraphRagWorker, stopGraphRagWorker } from "./workers/graphRagWorker.js";
import { startCitationWorker } from "./workers/citationWorker.js";
import { startGscPullWorker, stopGscPullWorker } from "./workers/gscPullWorker.js";
import { getCitationProbeChainHealth } from "./services/auditCitationMeasurement.js";
import { runCategoryOwnershipAnalysis } from "./services/categoryOwnershipEngine.js";
import { computeCitationPersistence } from "./services/citationPersistenceService.js";
import { recordDiscoveryContext } from "./services/discoveryContextStore.js";
import { startCiteLedgerWorker, stopCiteLedgerWorker } from "./workers/citeLedgerWorker.js";
import { getProgressTracker } from "./services/workerProgressSSE.js";
import { getQueueObservabilitySnapshot } from "./services/queueObservability.js";
import { bootstrapInfrastructureOrchestrator } from "./services/infrastructureOrchestrator.js";
import { startScheduler, stopScheduler } from "./services/scheduler.js";
import { startSelfHealingLoop } from "./services/selfHealingService.js";
import { startBillingReconciliationLoop } from "./services/billingReconciliation.js";
import { detectTokenAnomalies } from "./services/modelTelemetry.js";
import { bootstrapAgencyAutomation } from "./services/agencyAutomationService.js";
import { startDbCleanupLoop, runDbCleanupNow } from "./services/dbCleanup.js";
import { recordTimelinePoint } from "./services/visibilityTimeline.js";
import {
  listSocialShareEvents,
  logSocialShareEvent,
} from "./services/socialShareEventService.js";
import { recordFixOutcome } from "./services/fixLearning.js";
import { getSonarVisibilitySourceDiagnostics } from "./services/sonarBenchmarkService.js";
import { initAnalytics, trackEvent } from "./lib/analytics.js";
import {
  tieredRateLimit,
  ipRateLimit,
} from "./middleware/tieredRateLimiter.js";
import {
  createRequestLogger,
  getRecentLogs,
  getRequestStats,
  createLogsEndpoint,
} from "./middleware/requestLogger.js";
import {
  runDeterministicAuditLayer,
  buildDeterministicResponseAdditions,
  attachDeterministicToAudit,
} from "./services/audit/deterministicPipeline.js";
import { loadEvidenceForRun, extractEvidenceFromScrapedData } from "./services/audit/evidenceLedger.js";
import { evaluateRules, computeScore as computeRuleScore, persistRuleResults, persistScoreSnapshot } from "./services/audit/ruleEngine.js";
import { runBragValidationGate, persistBragTrail, persistCiteLedger } from "./services/bragGate.js";
import { migrationsRan, verifyCriticalSchema, dbConfigured } from "./services/postgresql.js";
import { runCiteLedgerPipeline } from "./services/citeLedgerService.js";
import { buildAuditProvenance } from "./services/audit/forensicProvenance.js";
import statusRoutes from "./routes/statusRoutes.js";
import { runAnswerPresenceAnalysis } from "./services/answerPresenceService.js";
import {
  extractEvidenceFromScrape,
  enrichEvidenceFromAnalysis,
} from "./services/evidenceExtractor.js";
import { scoreEvidence, computeCitationDivergence } from "./services/scoringEngine.js";
import { computeEntityClarity, buildGroundedAudit } from "./services/audit/grounding/index.js";
import { buildPreviewResult } from "./services/previewScanner.js";
import { runScan } from "./services/scanOrchestrator.js";
import { appendScanEvent, readScanEvents } from "./services/scanEventStream.js";
import {
  evaluateSSFRRules,
  buildSSFRSummary,
} from "./services/ssfrRuleEngine.js";
import { supervisorIntercept, pruneExecutionTraces } from "./services/executionContract.js";
import { generateFixpacks } from "./services/fixpackGenerator.js";
import { persistSSFRResults } from "./services/ssfrVerificationService.js";
import {
  isPythonServiceAvailable,
  getCachedPythonAvailability,
  getPythonServiceResolutionStatus,
  analyzeContentDeep,
  recordEvidenceLedger,
  generateFingerprint,
  ocrCrossCheck,
} from "./services/deepAnalysisClient.js";
import {
  buildOcrEvidenceBlock,
  computeOcrCoverage,
} from "./services/ocrService.js";
import type { OcrPageResult } from "./services/ocrService.js";
import { computeNistRmfProfile } from "./utils/nistRmfComputation.js";
import { computeGoogleAiOptimizationChecklist } from "./services/googleAiOptimizationChecklist.js";
import {
  backfillAnalysisGaps,
  classifyReasons,
  extractDeterministicEntities,
  extractDeterministicKeywords,
} from "./services/auditFallbackEnrichment.js";

installConsoleRedaction();

// ─────────────────────────────────────────────────────────────────────────────
// Render / proxy timeout realities
// HARD PROXY WINDOW ≈ 60s
// Safe pipeline cap: 52s (leaves buffer for serialization + network flush).
// ─────────────────────────────────────────────────────────────────────────────
function readBoundedMsEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

const PROXY_HARD_LIMIT_MS = 75_000;
const ANALYZE_ROUTE_TIMEOUT_MS = readBoundedMsEnv(
  "ANALYZE_ROUTE_TIMEOUT_MS",
  66_000,
  20_000,
  PROXY_HARD_LIMIT_MS - 1_000,
);
// Overall wall-clock budget for the upload AI step (all provider attempts together).
// Must finish before the 55s response timer and the 66s route timer fire.
const UPLOAD_AI_BUDGET_MS = readBoundedMsEnv(
  "UPLOAD_AI_BUDGET_MS",
  40_000,
  10_000,
  50_000,
);
const PIPELINE_DEADLINE_MS = readBoundedMsEnv(
  'PIPELINE_DEADLINE_MS',
  63_000,
  20_000,
  PROXY_HARD_LIMIT_MS - 1_000,
);
const PIPELINE_FLUSH_BUFFER_MS = readBoundedMsEnv(
  'PIPELINE_FLUSH_BUFFER_MS',
  4_000,
  1_000,
  12_000,
);
const MIN_AI_BUDGET_MS = readBoundedMsEnv(
  'MIN_AI_BUDGET_MS',
  10_000,
  3_500,
  30_000,
);
// AI1 per-provider time caps. The audit JSON contract is ~3-4k output tokens;
// a 20s primary cap timed out before typical models could finish, forcing the
// deterministic fallback on most runs. The reserve logic in the AI1 loop still
// keeps MIN_FALLBACK_BUDGET_MS free for one fallback attempt.
const AI1_PRIMARY_CAP_MS = readBoundedMsEnv('AI1_PRIMARY_CAP_MS', 40_000, 10_000, 60_000);
const AI1_FALLBACK_CAP_MS = readBoundedMsEnv('AI1_FALLBACK_CAP_MS', 20_000, 8_000, 45_000);
// How much page body text AI1 sees. 2000 chars (~300 words) was usually only
// nav and hero copy, so content, claim and entity judgements were made blind.
const AI1_BODY_CHARS = Math.max(
  1_000,
  Math.min(20_000, Number(process.env.AI1_BODY_CHARS) || 6_000),
);

/** Wraps a fire-and-forget promise with a hard timeout to prevent background task leaks. */
const BACKGROUND_TASK_TIMEOUT_MS = 120_000; // 2 minutes
function backgroundWithTimeout<T>(
  label: string,
  promise: Promise<T>,
  timeoutMs = BACKGROUND_TASK_TIMEOUT_MS,
): void {
  const timer = setTimeout(() => {
    console.warn(
      `[Background] ${label} exceeded ${timeoutMs}ms deadline , abandoned`,
    );
  }, timeoutMs);
  promise
    .catch((err: any) =>
      console.warn(`[Background] ${label} failed (non-fatal):`, err?.message),
    )
    .finally(() => clearTimeout(timer));
}

function normalizeOrigin(origin: string): string {
  const raw = String(origin || "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .replace(/\/+$/, "");
  if (!raw) return "";
  try {
    return new URL(raw).origin.toLowerCase().replace(/\/+$/, "");
  } catch {
    return raw.toLowerCase().replace(/\/+$/, "");
  }
}

const app = express();

// Temporary: respond to favicon requests to prevent Cloudflare 502 noise
app.get('/favicon.ico', (_req, res) => {
  // Return no content so gateways get a valid origin response while static file is resolved later
  res.sendStatus(204);
});
console.log('[routes] mounted /favicon.ico -> 204');
// mount quick snapshot route
app.use('/api/quick-snapshot', quickSnapshotRoutes);

// Law 6: Observability Before Features
// Bind trace context FIRST (before all other middleware) so every request, job,
// and operation carries trace_id, span_id, audit_id, tenant_id, worker_id.
// Without a trace, the event does not exist.
app.use(bindTraceContext);

const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    // Keep CORS checks aligned with the universal handler below so blocked origins
    // don't throw middleware errors that surface as 500/503 without CORS headers.
    if (!origin) {
      callback(null, true);
      return;
    }

    const allowOrigin = isAllowedCorsOrigin(origin) || isTrustedAivisOrigin(origin);
    callback(null, allowOrigin);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'X-Service-Key',
    'x-workspace-id',
    'x-request-id',
    'x-trace-id',
    'X-Forwarded-For',
    'traceparent',
  ],
  exposedHeaders: ['X-Total-Count', 'x-trace-id', 'x-span-id'],
  optionsSuccessStatus: 204,
  maxAge: 86400,
};
app.use(cors(corsOptions));
// Express 5 path-to-regexp no longer accepts bare "*" route patterns.
// Use a RegExp catch-all for preflight handling to avoid startup crashes.
app.options(/.*/, cors(corsOptions));
app.disable("x-powered-by");
const AUTH_CORS_ALLOWLIST = [
  "https://aivis.biz",
  "https://www.aivis.biz",
].map((origin) => String(origin).trim().replace(/\/+$/, "").toLowerCase());

app.get("/api/cors-check", (req: Request, res: Response) => {
  res.json({
    ok: true,
    origin: req.headers.origin || null,
    host: req.headers.host,
    path: req.path,
    time: new Date().toISOString(),
  });
});

// Keep platform liveness probes independent from downstream middleware/runtime state.

// Railway health checks: root-level probes.
// /health   → deployment fingerprint + status
// /ready    → readiness for traffic (liveness only, not dependency checks)
// /live     → basic liveness
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json(buildHealthPayload());
});

app.get('/readiness', async (_req: Request, res: Response) => {
  try {
    await getPool().query('SELECT 1');
    const payload = buildHealthPayload();
    const ready = payload.requiredFailures.length === 0;
    return res.status(ready ? 200 : 503).json({ ...payload, status: ready ? 'ready' : 'not_ready' });
  } catch {
    return res.status(503).json({ ...buildHealthPayload(), status: 'not_ready', requiredFailures: ['database'] });
  }
});

app.get('/liveness', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'alive', timestamp: new Date().toISOString() });
});

app.get('/metrics', (_req: Request, res: Response) => {
  const capabilities = STARTUP_CAPABILITY_SUMMARY?.capabilities || [];
  const queueDepth = buildHealthPayload().queue.depth;
  res.type('text/plain').send([
    '# TYPE aivis_capability_available gauge',
    ...capabilities.map((cap) => `aivis_capability_available{name="${cap.name}"} ${cap.available ? 1 : 0}`),
    `aivis_startup_degraded ${STARTUP_CAPABILITY_SUMMARY?.degraded ? 1 : 0}`,
    `aivis_queue_depth ${queueDepth}`,
    `aivis_workers_available ${buildHealthPayload().workers.auditWorkersStatus === 'unavailable' ? 0 : 1}`,
  ].join('\n') + '\n');
});

app.get('/ready', async (_req: Request, res: Response) => {
  try {
    await getPool().query('SELECT 1');
    res.status(200).json({ status: 'ready', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'not_ready', reason: 'database_unavailable', timestamp: new Date().toISOString() });
  }
});

app.get('/live', (_req: Request, res: Response) => {
  // Liveness probe: heartbeat only.
  res.status(200).json({
    status: 'alive',
    timestamp: new Date().toISOString(),
  });
});

// --- API aliases for platform health probes (keeps external configs stable) ---
// Many deployment platforms probe `/api/health`, `/api/ready`, `/api/live`.
// Provide lightweight aliases that mirror the root-level endpoints above.
app.get('/api/health', (_req: Request, res: Response) => {
  return res.status(200).json(buildHealthPayload());
});

app.get('/api/readiness', async (_req: Request, res: Response) => {
  try {
    await getPool().query('SELECT 1');
    const payload = buildHealthPayload();
    const ready = payload.requiredFailures.length === 0;
    return res.status(ready ? 200 : 503).json({ ...payload, status: ready ? 'ready' : 'not_ready' });
  } catch {
    return res.status(503).json({ ...buildHealthPayload(), status: 'not_ready', requiredFailures: ['database'] });
  }
});

app.get('/api/liveness', (_req: Request, res: Response) => {
  return res.status(200).json({ status: 'alive', timestamp: new Date().toISOString() });
});

app.get('/api/metrics', (_req: Request, res: Response) => {
  const capabilities = STARTUP_CAPABILITY_SUMMARY?.capabilities || [];
  const health = buildHealthPayload();
  return res.type('text/plain').send([
    '# TYPE aivis_capability_available gauge',
    ...capabilities.map((cap) => `aivis_capability_available{name="${cap.name}"} ${cap.available ? 1 : 0}`),
    `aivis_startup_degraded ${STARTUP_CAPABILITY_SUMMARY?.degraded ? 1 : 0}`,
    `aivis_queue_depth ${health.queue.depth}`,
    `aivis_workers_available ${health.workers.auditWorkersStatus === 'unavailable' ? 0 : 1}`,
  ].join('\n') + '\n');
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  try {
    await getPool().query('SELECT 1');
    return res.status(200).json({ status: 'ready', timestamp: new Date().toISOString() });
  } catch {
    return res.status(503).json({ status: 'not_ready', reason: 'database_unavailable', timestamp: new Date().toISOString() });
  }
});

app.get('/api/live', (_req: Request, res: Response) => {
  return res.status(200).json({ status: 'alive', timestamp: new Date().toISOString() });
});

// Public status snapshot for the /status page: API, database, AI providers.
// Cached server-side (30s) so it cannot be used to amplify upstream probes.
app.use('/api/status', statusRoutes);

// Robots.txt for search engine crawlers
app.get('/robots.txt', (_req: Request, res: Response) => {
  res.type('text/plain');
  res.send(`User-agent: *
# Content usage preferences (https://contentsignals.org/):
# search: indexing permitted | ai-input: RAG/answer grounding permitted | ai-train: model training permitted
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /

# Disallow private API endpoints
Disallow: /internal/
Disallow: /admin/

# Sitemaps
Sitemap: https://aivis.biz/sitemap.xml
`);
});

// Public app metadata for OAuth / crawler verification.
// This endpoint is intentionally unauthenticated and minimal to make it
// easy for verification systems (Google) and crawlers to validate app details.
app.get('/.well-known/app-info', (_req, res) => {
  const siteUrl = String(process.env.FRONTEND_URL || 'https://aivis.biz').replace(/\/+$/, '');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json({
    name: 'AiVIS Cite Ledger',
    homepage: siteUrl + '/',
    privacy: siteUrl + '/privacy',
    terms: siteUrl + '/terms',
    description: 'AiVIS Cite Ledger | evidence-backed AI visibility and citation readiness with code or content fixes.',
  });
});

// Detailed API health endpoints (legacy + new specialized checks)
app.get("/api/health/scoring", (_req: Request, res: Response) => {
  const llmKey = process.env.CITE_LEDGER_KEY || process.env.OPENROUTER_API_KEY;
  const llmModel =
    process.env.AI_SCORING_MODEL ||
    process.env.SCORING_MODEL ||
    process.env.SIGNAL_AI1 ||
    process.env.ALIGNMENT_PRIMARY ||
    process.env.OPENROUTER_MODEL;
  const llmTimeout = Number(process.env.AI_PROVIDER_TIMEOUT_MS || 40000);
  const scoringEnabled = String(process.env.SCORING_ENABLED ?? "true").toLowerCase() !== "false";
  const fallbackMode = String(process.env.ALLOW_DETERMINISTIC_AUDIT_FALLBACK ?? "true").toLowerCase() === "true";

  const llmStatus = !llmKey
    ? "missing_key"
    : !llmModel
      ? "missing_model"
      : !Number.isFinite(llmTimeout) || llmTimeout <= 0
        ? "invalid_config"
        : "ok";

  const ok = llmStatus === "ok";

  res.status(200).json({
    ok: ok && scoringEnabled,
    providers: {
      llm: llmStatus,
      // Same rule as the startup capability matrix (lib/startupChecks.ts):
      // embeddings run on OPENAI_API_KEY, else OpenRouter's embedding model.
      embeddings:
        String(process.env.OPENAI_API_KEY || "").trim() ||
        String(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || "").trim()
          ? "ok"
          : "unavailable",
      // No live probe exists for these two; say so instead of reporting an outage.
      citationConfidence: "not_monitored",
      entityResolution: "not_monitored",
    },
    scoringEnabled,
    fallbackMode,
    strictProductionMode: !ALLOW_DETERMINISTIC_AUDIT_FALLBACK,
    timestamp: new Date().toISOString(),
  });
});
app.get("/api/health/analyze", async (_req: Request, res: Response) => {
  let database = "unavailable";
  let redis = "unavailable";
  try {
    await getPool().query("SELECT 1");
    database = "ok";
  } catch {
    database = "unavailable";
  }
  try {
    redis = getRedis() ? "ok" : "unavailable";
  } catch {
    redis = "unavailable";
  }

  const llmKey = process.env.CITE_LEDGER_KEY || process.env.OPENROUTER_API_KEY;
  const llmModel = String(
    process.env.AI_SCORING_MODEL ||
    process.env.SCORING_MODEL ||
    process.env.SIGNAL_AI1 ||
    process.env.ALIGNMENT_PRIMARY ||
    process.env.OPENROUTER_MODEL || ""
  ).trim();
  const scoringEnabled = String(process.env.SCORING_ENABLED ?? "true").toLowerCase() !== "false";
  const scoringIssues: string[] = [];
  if (!llmKey) scoringIssues.push("missing_api_key");
  if (!llmModel) scoringIssues.push("missing_model");
  const scoring = scoringIssues.length ? "degraded" : "ok";

  const workerStatus = buildAuditWorkerRuntimeStatus();
  const api = "ok";
  const ok = api === "ok" && database === "ok" && (workerStatus.auditWorkersStatus !== "unavailable");
  return res.status(200).json({
    ok,
    api,
    database,
    redis,
    auditWorkers: workerStatus.auditWorkersStatus,
    scoring,
    scoringIssues,
    scoringEnabled,
    workerRole: workerStatus.role,
    strictProductionMode: workerStatus.strictProductionMode,
    timestamp: new Date().toISOString(),
  });
});

// One-click blank-audit diagnostic. Open in the browser while signed in:
//   https://api.aivis.biz/api/diagnostics/audit-trace
// Returns the per-stage execution trace for YOUR most recent audits, scoped by
// the audits you own. The presence of this endpoint + the `marker` field also
// confirms the latest build (with the reuse guard + trace table) is deployed.
app.get("/api/diagnostics/audit-trace", authRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || "").trim();
  if (!userId) return res.status(401).json({ ok: false, error: "Unauthorized" });
  const limit = Math.max(1, Math.min(200, Number(req.query.limit || 40)));
  try {
    const { rows } = await getPool().query(
      `SELECT t.stage, t.elapsed_ms, t.fields, t.created_at, t.trace_id, t.job_id,
              a.url, a.visibility_score, a.status
         FROM audit_execution_trace t
         JOIN audits a ON a.id::text = t.job_id
        WHERE a.user_id = $1
        ORDER BY t.id DESC
        LIMIT $2`,
      [userId, limit],
    );
    return res.status(200).json({
      ok: true,
      marker: "audit-trace-diagnostics-v1",
      build_includes_reuse_guard: true,
      count: rows.length,
      hint:
        rows.length === 0
          ? "No trace rows for your audits. Run ONE scan, then refresh. If still empty, the server build with the worker trace + reuse guard is NOT deployed."
          : "Newest stage first. Read top-to-bottom per trace_id: INSTANT_MODE_CACHE_REJECTED → SCRAPE_COMPLETED(textBytes) → EXTRACTION_COMPLETED → SCORE_COMPUTED(finalScore) → AUDIT_PERSISTED, or AUDIT_ABORT(reason).",
      trace: rows,
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ ok: false, error: String(err?.message || err).slice(0, 300) });
  }
});

app.get("/api/health/workers", async (_req: Request, res: Response) => {
  const workerStatus = buildAuditWorkerRuntimeStatus();
  const queueObs = getQueueObservabilitySnapshot();
  const redis = getRedis();
  const queueDepth = queueObs.depth
    .filter((item) => item.queueName === "audit-queue")
    .reduce((sum, item) => sum + item.waiting + item.active + item.delayed, 0);
  const stuckScans = queueObs.depth
    .filter((item) => item.queueName === "audit-queue")
    .reduce((sum, item) => sum + item.failed, 0);
  const remoteAuditWorkerConnected = hasHealthyAuditWorkerHeartbeat();
  const queueCoreWorkersEnabled =
    workerStatus.queueWorkersExpectedHere || remoteAuditWorkerConnected;
  const auditWorker = workerStatus.queueWorkersExpectedHere
    ? (workerStatus.redisAvailable ? "connected" : "unhealthy")
    : (remoteAuditWorkerConnected ? "connected" : "missing");

  return res.status(200).json({
    ok: Boolean(redis),
    apiRole: workerStatus.role,
    queueCoreWorkers: queueCoreWorkersEnabled ? "enabled" : "disabled",
    auditWorker,
    fixWorker:
      workerStatus.role === "fix" || workerStatus.role === "all"
        ? "enabled"
        : "disabled",
    prWorker:
      workerStatus.role === "fix" || workerStatus.role === "all"
        ? "enabled"
        : "disabled",
    redis: redis ? "ok" : "unavailable",
    queueDepth,
    stuckScans,
  });
});
// ── System telemetry: Graph RAG + Agent Crew health ─────────────────────────
app.get("/api/health/graph-rag", authRequired, (_req: Request, res: Response) => {
  res.json({
    ok: true,
    graphRAG: GraphRAGTelemetry.snapshot(),
    agentCrew: {
      running: AgentCrewOrchestrator.running,
      agents: AgentCrewOrchestrator.health(),
    },
    timestamp: new Date().toISOString(),
  });
});

// ── Perplexity Probe API ────────────────────────────────────────────────────
/**
 * POST /api/probe/presence
 * Enqueue a presence probe (is entity/claim present?)
 */
app.post("/api/probe/presence", authRequired, async (req: Request, res: Response) => {
  const { url, target_entities, content_snippet, scanId } = req.body || {};

  if (!url || !Array.isArray(target_entities) || target_entities.length === 0) {
    return res.status(400).json({
      error: "Missing required: url, target_entities (array)",
      code: "INVALID_INPUT",
    });
  }

  try {
    const job = await enqueuePresenceProbe(
      { url, target_entities, content_snippet },
      scanId,
    );

    if (!job) {
      return res.status(503).json({
        error: "Probe queue unavailable",
        code: "QUEUE_UNAVAILABLE",
      });
    }

    res.status(202).json({
      ok: true,
      job_id: job.id,
      status: "queued",
      message: "Presence probe enqueued",
    });
  } catch (err: any) {
    console.error("[Probe API] Presence enqueue failed:", err?.message);
    res.status(500).json({
      error: "Failed to enqueue probe",
      code: "PROBE_ENQUEUE_FAILED",
      details: err?.message,
    });
  }
});

/**
 * POST /api/probe/persistence
 * Enqueue a persistence probe (detect drift vs historical)
 */
app.post("/api/probe/persistence", authRequired, async (req: Request, res: Response) => {
  const { url, current, historical_brag, scanId } = req.body || {};

  if (!url || !current) {
    return res.status(400).json({
      error: "Missing required: url, current",
      code: "INVALID_INPUT",
    });
  }

  try {
    const job = await enqueuePersistenceProbe(
      { url, current, historical_brag },
      scanId,
    );

    if (!job) {
      return res.status(503).json({
        error: "Probe queue unavailable",
        code: "QUEUE_UNAVAILABLE",
      });
    }

    res.status(202).json({
      ok: true,
      job_id: job.id,
      status: "queued",
      message: "Persistence probe enqueued",
    });
  } catch (err: any) {
    console.error("[Probe API] Persistence enqueue failed:", err?.message);
    res.status(500).json({
      error: "Failed to enqueue probe",
      code: "PROBE_ENQUEUE_FAILED",
      details: err?.message,
    });
  }
});

/**
 * GET /api/health/probes
 * Check probe queue status
 */
app.get("/api/health/probes", authRequired, async (_req: Request, res: Response) => {
  const stats = await getProbeQueueStats();

  res.json({
    ok: true,
    probes: {
      queue: stats || { disabled: "Redis unavailable" },
      timestamp: new Date().toISOString(),
    },
  });
});

function setAgentDiscoveryLinkHeaders(res: Response) {
  // RFC 8288 Link headers for agent / tool discovery (RFC 9727 §3 compliant).
  //
  // rel="api-catalog"   — machine-readable catalog of available APIs (IANA registered).
  // rel="service-doc"   — human-readable API documentation.
  // rel="service-desc"  — machine-readable service description (OpenAPI spec).
  //                       RFC 9727 §3 distinguishes service-doc (human) from
  //                       service-desc (machine); both should be present.
  // rel="describedby"   — points to the JSON-LD / schema description of this resource,
  //                       enabling semantic agents to resolve entity context.
  // Absolute URLs: api-catalog/openapi live on api.aivis.biz; api-docs/llms.txt
  // on aivis.biz. Absolute form avoids relative-path resolving to the wrong host.
  res.append("Link", '<https://api.aivis.biz/.well-known/api-catalog>; rel="api-catalog"');
  res.append("Link", '<https://aivis.biz/api-docs>; rel="service-doc"');
  res.append("Link", '<https://api.aivis.biz/api/v1/openapi.json>; rel="service-desc"; type="application/json"');
  res.append("Link", '<https://aivis.biz/llms.txt>; rel="describedby"; type="text/plain"');
}

function getOAuthIssuer(): string {
  return String(process.env.API_URL || "https://api.aivis.biz").replace(/\/+$/, "");
}

type AgentSkillEntry = {
  name: string;
  type: string;
  description: string;
  url: string;
  sha256: string;
};

function skillDigest(input: Omit<AgentSkillEntry, "sha256">): string {
  const canonical = `${input.name}|${input.type}|${input.description}|${input.url}`;
  return createHash("sha256").update(canonical).digest("hex");
}

function buildAgentSkillsIndex() {
  const issuer = getOAuthIssuer();
  const skillsSeed: Array<Omit<AgentSkillEntry, "sha256">> = [
    {
      name: "AiVIS Cite Ledger API OpenAPI",
      type: "openapi",
      description:
        "Machine-readable OpenAPI description for audit, citation, analytics, and visibility APIs.",
      url: `${issuer}/api/v1/openapi.json`,
    },
    {
      name: "AiVIS Cite Ledger MCP Tools",
      type: "mcp",
      description:
        "Model Context Protocol tool listing and invocation endpoints for AiVIS Cite Ledger analysis workflows.",
      url: `${issuer}/.well-known/mcp/server-card.json`,
    },
    {
      name: "AiVIS Cite Ledger API Documentation",
      type: "documentation",
      description:
        "Human-readable API docs for authentication, OAuth, webhooks, and endpoint usage.",
      url: "https://aivis.biz/api-docs",
    },
    {
      name: "AiVIS Cite Ledger Stripe Idempotency Skill",
      type: "skill",
      description:
        "Operational hardening guide for Stripe webhook idempotency, replay safety, and entitlement integrity.",
      url: "https://github.com/intruvurt/aivis/blob/main/agent-skills/skills/user/stripe-idempotency/SKILL.md",
    },
  ];

  const skills: AgentSkillEntry[] = skillsSeed.map((skill) => ({
    ...skill,
    sha256: skillDigest(skill),
  }));

  return {
    $schema: "https://agentskills.io/schemas/agent-skills-index-v0.2.0.json",
    version: "0.2.0",
    generated_at: new Date().toISOString(),
    skills,
  };
}

function envFlagEnabled(value: string | undefined): boolean {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parseBooleanFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
  }
  return false;
}

async function configureX402Middleware(app: express.Express): Promise<void> {
  if (!envFlagEnabled(process.env.X402_ENABLED)) return;
  if (!isX402SettlementReady()) {
    // CDP facilitator without CDP_API_KEY_ID/SECRET: every facilitator call
    // would 401. Skip it; agents use accounts/API keys until keys are added.
    console.log("[x402] Settlement not configured (CDP API keys missing); pay-per-call is off, account access only.");
    return;
  }

  const payTo = String(
    process.env.X402_PAY_TO || process.env.X402_WALLET_ADDRESS || process.env.AIVIS_WALLET || "",
  ).trim();
  if (!payTo) {
    console.warn(
      "[x402] X402_ENABLED is true but no pay-to wallet is configured (X402_PAY_TO / X402_WALLET_ADDRESS / AIVIS_WALLET); x402 middleware disabled.",
    );
    return;
  }

  const facilitatorUrl = String(
    process.env.X402_FACILITATOR_URL || "https://api.cdp.coinbase.com/platform/v2/x402",
  ).trim();
  type X402Network = `${string}:${string}`;
  const defaultNetwork: X402Network = "eip155:84532";
  const networkInput = String(process.env.X402_NETWORK || defaultNetwork).trim();
  const network: X402Network = /^[^:\s]+:[^:\s]+$/.test(networkInput)
    ? (networkInput as X402Network)
    : defaultNetwork;
  if (networkInput !== network) {
    console.warn(`[x402] Invalid X402_NETWORK "${networkInput}"; falling back to ${defaultNetwork}`);
  }
  const checkoutPrice = String(process.env.X402_PRICE_CHECKOUT || "$49.00").trim();
  const scanPackPrice = String(process.env.X402_PRICE_SCAN_PACK || "$19.00").trim();

  try {
    const [
      { paymentMiddleware },
      { x402ResourceServer, HTTPFacilitatorClient },
      { registerExactEvmScheme },
    ] = await Promise.all([
      import("@x402/express"),
      import("@x402/core/server"),
      import("@x402/evm/exact/server"),
    ]);

    const facilitatorClient = new HTTPFacilitatorClient(buildFacilitatorConfig(facilitatorUrl));

    const resourceServer = new x402ResourceServer(facilitatorClient);
    registerExactEvmScheme(resourceServer, {
      networks: [network],
    });

    // Some x402 implementations initialize asynchronously and may reject
    // later; explicitly await initialization if available so we can catch
    // and handle failures here rather than letting an unhandled rejection
    // crash the process.
    try {
      if (typeof (resourceServer as any).initialize === 'function') {
        await (resourceServer as any).initialize();
      }
    } catch (initErr: any) {
      console.warn('[x402] resourceServer.initialize failed, disabling x402 middleware:', initErr?.message || initErr);
      return; // Skip applying payment middleware to avoid unhandled rejections
    }

    // Card checkout endpoints must never sit behind an x402 paywall: their
    // handlers create Stripe sessions and never read an x402 payment, so the
    // old paywall here would answer 402 to every browser checkout (and charge
    // USDC just to open a card checkout) as soon as CDP keys were configured.
    // Paid agent tools are gated per route by mcpTools.routes instead, so this
    // function now only proves the facilitator answers at boot.
    void paymentMiddleware;
    void checkoutPrice;
    void scanPackPrice;
    void payTo;
    console.log(`[x402] Facilitator ready on ${network} via ${facilitatorUrl} (card checkout is not x402-gated)`);
  } catch (err: any) {
    console.warn(`[x402] Failed to initialize middleware: ${err?.message || err}`);
  }
}

// ── CANONICAL REDIRECT ───────────────────────────────────────────────────────
// Enforces canonical URLs across all frontend paths:
//   1. https:// (http → https in production)
//   2. Non-www (www.aivis.biz → aivis.biz)
//   3. No trailing slash (except root "/")
//   4. Strips unfilled SearchAction template variable (?url={target_url})
// Runs BEFORE CORS so redirect responses still carry correct CORS headers.
// Skips /api/*, /.well-known/*, /assets/* , no canonicalization for those.
app.use((req: Request, res: Response, next: NextFunction) => {
  const p = req.path;
  // Skip API, internal, and static asset paths
  if (
    p === "/api" ||
    p.startsWith("/api/") ||
    p.startsWith("/.well-known/") ||
    p.startsWith("/assets/")
  ) {
    return next();
  }

  const host = req.hostname;
  const proto = req.protocol; // populated via X-Forwarded-Proto when trust proxy is set

  // 1. http → https (only enforce in production; dev runs on http)
  if (proto === "http" && process.env.NODE_ENV === "production") {
    return res.redirect(301, `https://${host}${req.originalUrl}`);
  }

  // 2. www → non-www
  if (host.startsWith("www.")) {
    const bare = host.slice(4);
    return res.redirect(301, `${proto}://${bare}${req.originalUrl}`);
  }

  // 3. Trailing slash → no trailing slash (skip root "/")
  if (p.length > 1 && p.endsWith("/")) {
    const qs = req.originalUrl.includes("?")
      ? req.originalUrl.slice(req.originalUrl.indexOf("?"))
      : "";
    return res.redirect(301, p.slice(0, -1) + qs);
  }

  // 4. Strip literal SearchAction template variable leak (/analyze?url={target_url})
  if (p === "/analyze" && (req.query as Record<string, string>)["url"] === "{target_url}") {
    return res.redirect(301, "/analyze");
  }

  next();
});

// ── UNIVERSAL CORS HANDLER ────────────────────────────────────────────────────
// Runs BEFORE all other middleware to ensure CORS headers are set on every response,
// including errors, OPTIONS preflight, and redirects.
// Must run BEFORE Helmet/applySecurityMiddleware so that security headers don't
// interfere with CORS responses.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin as string | undefined;
  const normalizedPath = req.path.length > 1 ? req.path.replace(/\/+$/, "") : req.path;
  const isPublicCorsPath =
    normalizedPath === "/api/health" ||
    normalizedPath === "/health" ||
    normalizedPath === "/api/public/audit/session/latest" ||
    normalizedPath.startsWith("/api/public/audit/session/latest/");

  // Use the same NORMALIZED_ALLOWED_ORIGINS list built at startup
  // (includes FRONTEND_URL, EXTRA_CORS_ORIGINS, and hardcoded origins).

  // Allow all responses to include CORS headers if origin is valid
  if (origin) {
    const allowOrigin =
      isPublicCorsPath || isAllowedCorsOrigin(origin) || isTrustedAivisOrigin(origin);
    if (allowOrigin) {
      if (isPublicCorsPath) {
        res.setHeader("Access-Control-Allow-Origin", "*");
      } else {
        res.setHeader("Access-Control-Allow-Origin", origin);
        // Ensure credentials header is set for cross-site cookie flows
        res.setHeader("Access-Control-Allow-Credentials", "true");
        // Expose cookies to client JavaScript for debug in non-production only
        if (process.env.NODE_ENV !== 'production') {
          res.setHeader('Access-Control-Expose-Headers', 'Set-Cookie');
        }
      }
      res.setHeader("Vary", "Origin");

      // Preflight response
      if (req.method === "OPTIONS") {
        res.setHeader(
          "Access-Control-Allow-Methods",
          isPublicCorsPath
            ? "GET, OPTIONS"
            : "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        );
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization, X-CSRF-Token, X-Admin-Key, X-Requested-With, X-Request-Id, X-Workspace-Id, X-Service-Key, Cache-Control, Pragma, Accept, Origin",
        );
        res.setHeader("Access-Control-Max-Age", "86400");
        return res.status(204).end();
      }
    }
  }

  next();
});

applySecurityMiddleware(app);

// Add request logging for diagnostics (tracks all requests)
app.use(createRequestLogger());

// Open a request-scoped tenant store (AsyncLocalStorage) for RLS enforcement.
// Must run before route handlers / resolveTenantContext so the workspace context
// is available to withTenantConnection(). No-op until enforcement is enabled.
app.use(bindTenantRls);

const STRICT_STARTUP_ENV_RAW = String(
  process.env.STRICT_STARTUP_ENV || "",
).trim().toLowerCase();
const STRICT_STARTUP_ENV_ENABLED = ["1", "true", "yes", "on"].includes(
  STRICT_STARTUP_ENV_RAW,
);
// HTTP server port: use HTTP_PORT if set, otherwise check if PORT is reasonable
// (Railway sometimes injects PORT=5432 from PostgreSQL, which we must avoid).
// Valid HTTP ports are typically 3000-9999; reject low numbers like 5432.
const HTTP_PORT = (() => {
  const httpPort = process.env.HTTP_PORT ? Number(process.env.HTTP_PORT) : null;
  if (httpPort && httpPort > 1024 && httpPort < 65535) return httpPort;

  const port = process.env.PORT ? Number(process.env.PORT) : null;
  if (port && port > 1024 && port < 65535 && port !== 5432) return port;

  return 3000; // Fallback for local dev
})();

/** Forensic-telemetry deployment fingerprint for determinism traceability. */
const DEPLOYMENT_FINGERPRINT = {
  status: 'ok',
  commit_sha: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_SHA || 'unknown',
  build_time: process.env.BUILD_TIME || new Date().toISOString(),
  version: process.env.APP_VERSION || '1.0.0',
  environment: process.env.NODE_ENV || 'development',
  railway: Boolean(process.env.RAILWAY_ENVIRONMENT),
  timestamp: new Date().toISOString(),
};

let STARTUP_CAPABILITY_SUMMARY: Awaited<ReturnType<typeof evaluateStartupCapabilities>> | null = null;

function buildHealthPayload() {
  const capabilities = STARTUP_CAPABILITY_SUMMARY?.capabilities || [];
  const queueSnapshot = getQueueObservabilitySnapshot();
  const queueDepth = queueSnapshot.depth.reduce(
    (total, item) => total + item.waiting + item.active + item.delayed,
    0,
  );
  const missingOptional = capabilities
    .filter((cap) => !cap.required && !cap.available)
    .map((cap) => cap.name);
  return {
    ...DEPLOYMENT_FINGERPRINT,
    status: STARTUP_CAPABILITY_SUMMARY?.requiredFailures?.length ? 'degraded' : 'ready',
    degraded: Boolean(STARTUP_CAPABILITY_SUMMARY?.degraded),
    missingOptional,
    requiredFailures: STARTUP_CAPABILITY_SUMMARY?.requiredFailures || [],
    capabilities,
    workers: buildAuditWorkerRuntimeStatus(),
    queue: {
      depth: queueDepth,
      retryStormQueues: queueSnapshot.retryStormQueues,
    },
  };
}
let PUBLIC_REPORT_SIGNING_SECRET =
  process.env.PUBLIC_REPORT_SIGNING_SECRET || process.env.JWT_SECRET || "";
if (!PUBLIC_REPORT_SIGNING_SECRET && process.env.NODE_ENV === "production") {
  if (STRICT_STARTUP_ENV_ENABLED) {
    throw new Error(
      "PUBLIC_REPORT_SIGNING_SECRET or JWT_SECRET must be set in production",
    );
  }
  PUBLIC_REPORT_SIGNING_SECRET = `runtime-unsafe-${new Date().getTime()}`;
  console.warn(
    "[Startup] Missing PUBLIC_REPORT_SIGNING_SECRET/JWT_SECRET; using ephemeral in-memory fallback (degraded mode)",
  );
}
// Warn when report signing secret shares the same value as JWT_SECRET.
// A JWT secret rotation would also invalidate all existing share links.
// Set PUBLIC_REPORT_SIGNING_SECRET to a distinct value to avoid this coupling.
if (
  IS_PRODUCTION &&
  process.env.PUBLIC_REPORT_SIGNING_SECRET &&
  process.env.JWT_SECRET &&
  process.env.PUBLIC_REPORT_SIGNING_SECRET === process.env.JWT_SECRET
) {
  console.warn(
    "[Startup] WARNING: PUBLIC_REPORT_SIGNING_SECRET and JWT_SECRET are identical. " +
    "Rotating JWT_SECRET will invalidate all existing public share links. " +
    "Set PUBLIC_REPORT_SIGNING_SECRET to a separate secret value.",
  );
}
const ANALYZE_REENTRANCY_GUARD_ENABLED =
  String(
    process.env.ANALYZE_REENTRANCY_GUARD_ENABLED ?? "true",
  ).toLowerCase() !== "false";
const ANALYZE_LOCK_TTL_MS = Number(process.env.ANALYZE_LOCK_TTL_MS || 120_000);
const STRICT_LIVE_SOFT_FAIL_ENABLED =
  String(process.env.STRICT_LIVE_SOFT_FAIL_ENABLED ?? "true").toLowerCase() !==
  "false";
const ALLOW_DETERMINISTIC_AUDIT_FALLBACK =
  String(process.env.ALLOW_DETERMINISTIC_AUDIT_FALLBACK ?? "true").toLowerCase() ===
  "true";
const REQUIRE_LOCAL_AUDIT_WORKERS =
  String(process.env.REQUIRE_LOCAL_AUDIT_WORKERS ?? "false").toLowerCase() === "true";
const ANALYZE_METERING_FAILFAST_ENABLED =
  String(process.env.ANALYZE_METERING_FAILFAST_ENABLED ?? "false").toLowerCase() ===
  "true";
type InflightAnalyzeLock = {
  startedAt: number;
  requestId: string;
};
const inflightAnalyzeLocks = new Map<string, InflightAnalyzeLock>();

function getGaClientIdFromRequest(req: Request): string {
  const fromHeader = String(req.headers["x-ga-client-id"] || "").trim();
  const fromBody = String((req.body as any)?.gaClientId || "").trim();
  return fromHeader || fromBody;
}

function fireMeasurementEvent(
  eventName: string,
  req: Request,
  params?: Record<string, string | number | boolean>,
) {
  if (!isGoogleMeasurementConfigured()) return;
  const userId = String((req as any).user?.id || "").trim();
  if (!userId) return;

  const providedClientId = getGaClientIdFromRequest(req);
  const clientId = providedClientId || `${userId}.${new Date().getTime()}`;

  sendMeasurementEvent({
    eventName,
    clientId,
    userId,
    params,
  }).catch((err: any) => {
    console.warn(
      `[GA4] Failed to send event ${eventName}:`,
      err?.message || err,
    );
  });
}

function acquireAnalyzeLock(lockKey: string, requestId: string): {
  acquired: boolean;
  active?: InflightAnalyzeLock;
} {
  const now = new Date().getTime();
  const existing = inflightAnalyzeLocks.get(lockKey);
  if (existing && now - existing.startedAt < ANALYZE_LOCK_TTL_MS) {
    return {
      acquired: true,
      active: existing,
    };
  }

  inflightAnalyzeLocks.set(lockKey, { startedAt: now, requestId });
  return { acquired: true };
}

function releaseAnalyzeLock(lockKey: string) {
  if (!lockKey) return;
  inflightAnalyzeLocks.delete(lockKey);
}

function buildAuditWorkerRuntimeStatus() {
  const rawRole = String(process.env.WORKER_ROLE || "web").trim().toLowerCase();
  const role = rawRole === "api" ? "web" : rawRole;
  const componentRaw = String(process.env.WORKER_COMPONENTS || "").trim().toLowerCase();
  const components = new Set(
    componentRaw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
  const roleRunsQueue = role === "queue" || role === "audit" || role === "fix" || role === "all";
  const componentRunsQueue =
    components.has("queue-core") || components.has("queue");
  const queueWorkersExpectedHere = roleRunsQueue || componentRunsQueue;
  const redisAvailable = Boolean(getRedis());
  const strictProductionMode = !ALLOW_DETERMINISTIC_AUDIT_FALLBACK;
  const localAuditWorkerUnavailable =
    !queueWorkersExpectedHere &&
    (REQUIRE_LOCAL_AUDIT_WORKERS || role === "fix");

  return {
    role,
    workerComponents: componentRaw || "default",
    queueWorkersExpectedHere,
    redisAvailable,
    strictProductionMode,
    localAuditWorkerUnavailable,
    auditWorkersStatus: localAuditWorkerUnavailable
      ? "unavailable"
      : queueWorkersExpectedHere
        ? redisAvailable
          ? "ok"
          : "unavailable"
        : "skipped",
  } as const;
}

function hasHealthyAuditWorkerHeartbeat(): boolean {
  const snapshot = getQueueObservabilitySnapshot();
  const nowMs = Date.now();
  const heartbeatWindowMs = Math.max(
    15_000,
    Number(process.env.AUDIT_WORKER_HEARTBEAT_WINDOW_MS || 90_000),
  );
  return snapshot.queues.some((queue) => {
    if (queue.queueName !== "audit-queue") return true;
    const heartbeatMs = Date.parse(String(queue.heartbeatAt || ""));
    return Number.isFinite(heartbeatMs) && nowMs - heartbeatMs <= heartbeatWindowMs;
  });
}

// Periodic cleanup of expired inflight locks (prevents memory leak from abandoned requests)
setInterval(() => {
  const now = new Date().getTime();
  for (const [key, ts] of inflightAnalyzeLocks) {
    if (now - ts.startedAt >= ANALYZE_LOCK_TTL_MS) {
      inflightAnalyzeLocks.delete(key);
    }
  }
}, ANALYZE_LOCK_TTL_MS).unref();

function verifyRecommendationEvidence<T extends { evidence_ids?: string[] }>(
  recommendations: T[],
  validEvidenceIds: Set<string>,
) {
  const pickValidEvidenceId = (candidates: string[]): string | undefined => {
    for (const candidate of candidates) {
      if (validEvidenceIds.has(candidate)) return candidate;
    }
    return undefined;
  };

  const inferEvidenceIds = (rec: any): string[] => {
    const text = [
      rec?.title,
      rec?.description,
      rec?.category,
      rec?.implementation,
    ]
      .map((value) => String(value || "").toLowerCase())
      .join(" ");

    const inferred: string[] = [];
    if (/schema|json-ld|faq/.test(text)) {
      const id = pickValidEvidenceId(["ev_schema"]);
      if (id) inferred.push(id);
    }
    if (/h1|heading/.test(text)) {
      const id = pickValidEvidenceId(["ev_h1_count", "ev_h1"]);
      if (id) inferred.push(id);
    }
    if (/meta|description|snippet/.test(text)) {
      const id = pickValidEvidenceId(["ev_meta_description", "ev_meta_desc"]);
      if (id) inferred.push(id);
    }
    if (/canonical|duplicate/.test(text)) {
      const id = pickValidEvidenceId(["ev_canonical"]);
      if (id) inferred.push(id);
    }
    if (/https|tls|ssl|security/.test(text)) {
      const id = pickValidEvidenceId(["ev_https"]);
      if (id) inferred.push(id);
    }
    if (/word|content|depth|readability|citability/.test(text)) {
      const id = pickValidEvidenceId(["ev_word_count"]);
      if (id) inferred.push(id);
    }
    if (/internal link|link architecture|anchor/.test(text)) {
      const id = pickValidEvidenceId(["ev_links_int"]);
      if (id) inferred.push(id);
    }

    return Array.from(new Set(inferred));
  };

  let recommendationsWithEvidence = 0;
  let verifiedRecommendations = 0;
  let partialRecommendations = 0;
  let unverifiedRecommendations = 0;
  let totalEvidenceRefs = 0;
  let totalValidEvidenceRefs = 0;

  const enriched = recommendations.map((rec) => {
    const rawEvidenceIds = Array.isArray(rec.evidence_ids)
      ? rec.evidence_ids.filter((id): id is string => typeof id === "string")
      : [];
    const inferredEvidenceIds = inferEvidenceIds(rec);
    const candidateEvidenceIds = Array.from(
      new Set([...rawEvidenceIds, ...inferredEvidenceIds]),
    );
    const validRefs = candidateEvidenceIds.filter((id) =>
      validEvidenceIds.has(id),
    );

    totalEvidenceRefs += candidateEvidenceIds.length;
    totalValidEvidenceRefs += validRefs.length;

    let verificationStatus: "verified" | "partial" | "unverified" =
      "unverified";
    if (candidateEvidenceIds.length > 0) {
      recommendationsWithEvidence += 1;
      if (validRefs.length === candidateEvidenceIds.length) {
        verificationStatus = "verified";
      } else if (validRefs.length > 0) {
        verificationStatus = "partial";
      }
    }

    const proofScore =
      candidateEvidenceIds.length > 0
        ? Math.round((validRefs.length / candidateEvidenceIds.length) * 100)
        : 0;

    if (verificationStatus === "verified") verifiedRecommendations += 1;
    else if (verificationStatus === "partial") partialRecommendations += 1;
    else unverifiedRecommendations += 1;

    return {
      ...rec,
      evidence_ids: validRefs,
      verification_status: verificationStatus,
      verified_evidence_count: validRefs.length,
      total_evidence_refs: candidateEvidenceIds.length,
      evidence_benchmark: {
        proof_status: verificationStatus,
        proof_score: proofScore,
        inferred_evidence_ids: inferredEvidenceIds,
        benchmark_label:
          verificationStatus === "verified"
            ? `${BRAG_TRAIL_LABEL}: verified`
            : verificationStatus === "partial"
              ? `${BRAG_TRAIL_LABEL}: partial`
              : `${BRAG_TRAIL_LABEL}: unverified`,
      },
    };
  });

  const total = enriched.length;
  const evidenceCoveragePercent =
    total > 0 ? Math.round((recommendationsWithEvidence / total) * 100) : 0;
  const evidenceRefIntegrityPercent =
    totalEvidenceRefs > 0
      ? Math.round((totalValidEvidenceRefs / totalEvidenceRefs) * 100)
      : 100;

  return {
    recommendations: enriched,
    summary: {
      total_recommendations: total,
      recommendations_with_evidence: recommendationsWithEvidence,
      recommendations_without_evidence: total - recommendationsWithEvidence,
      verified_recommendations: verifiedRecommendations,
      partial_recommendations: partialRecommendations,
      unverified_recommendations: unverifiedRecommendations,
      evidence_coverage_percent: evidenceCoveragePercent,
      evidence_ref_integrity_percent: evidenceRefIntegrityPercent,
    },
  };
}

function detectPeerCritiqueEvidenceConflicts(
  text: string,
  facts: {
    hasTldr: boolean;
    metaDescriptionLength: number;
    h1Count: number;
    questionH2Count?: number;
    schemaJsonLdCount?: number;
    hasFaqSchema?: boolean;
    externalLinkCount?: number;
    wordCount?: number;
  },
): string[] {
  const normalized = String(text || "").toLowerCase();
  if (!normalized) return [];

  const conflicts = new Set<string>();
  const mentionsMissingTldr =
    /(missing|no|lack(?:ing)?|without|add|include).{0,40}(tl;?dr|summary block|summary section|key takeaways)/i.test(
      normalized,
    ) ||
    /(tl;?dr|summary block|summary section|key takeaways).{0,40}(missing|not detected|absent)/i.test(
      normalized,
    );
  const mentionsBadMeta =
    /(truncated|incomplete|too long|too short).{0,40}meta description/i.test(
      normalized,
    ) ||
    /meta description.{0,40}(truncated|incomplete|too long|too short)/i.test(
      normalized,
    ) ||
    /complete the truncated meta description/i.test(normalized);
  const mentionsBadH1 =
    /(missing|no).{0,20}h1/i.test(normalized) ||
    /multiple h1/i.test(normalized) ||
    /add (a|an) h1/i.test(normalized);
  const mentionsNeedMoreQuestionHeadings =
    /(question[- ]format|question style|q&a).{0,40}(h2|h3|heading)/i.test(
      normalized,
    ) ||
    /(convert|add|more).{0,40}(h2|h3|heading).{0,40}(question|q&a)/i.test(
      normalized,
    );
  const mentionsNeedMoreSchema =
    /(add|more|increase|enhance).{0,50}(structured data|schema|json-ld)/i.test(
      normalized,
    ) ||
    /(structured data|schema|json-ld).{0,50}(missing|insufficient|limited|increase)/i.test(
      normalized,
    );
  const mentionsNeedMoreExternalCitations =
    /(add|more|increase|strengthen).{0,50}(authoritative|external).{0,40}(citation|citations|links?)/i.test(
      normalized,
    ) ||
    /(external).{0,30}(citation|citations|links?).{0,30}(missing|weak|insufficient)/i.test(
      normalized,
    );
  const mentionsNeedMoreContentDepth =
    /(enhance|increase|expand|improve).{0,40}(content depth|word count)/i.test(
      normalized,
    ) || /(word count).{0,30}(low|insufficient|thin)/i.test(normalized);

  if (facts.hasTldr && mentionsMissingTldr) {
    conflicts.add("TLDR/summary already detected in crawl evidence");
  }

  if (
    facts.metaDescriptionLength >= 120 &&
    facts.metaDescriptionLength <= 155 &&
    mentionsBadMeta
  ) {
    conflicts.add(
      `Meta description already within target range (${facts.metaDescriptionLength} chars)`,
    );
  }

  if (facts.h1Count === 1 && mentionsBadH1) {
    conflicts.add("Exactly one H1 already detected in crawl evidence");
  }

  if ((facts.questionH2Count || 0) >= 2 && mentionsNeedMoreQuestionHeadings) {
    conflicts.add(
      `Question-format headings already strong (${facts.questionH2Count})`,
    );
  }

  if (
    (facts.schemaJsonLdCount || 0) >= 5 &&
    facts.hasFaqSchema &&
    mentionsNeedMoreSchema
  ) {
    conflicts.add(
      `Structured data coverage already strong (${facts.schemaJsonLdCount} JSON-LD blocks incl. FAQPage)`,
    );
  }

  if (
    (facts.externalLinkCount || 0) >= 3 &&
    mentionsNeedMoreExternalCitations
  ) {
    conflicts.add(
      `External citation/link signals already present (${facts.externalLinkCount} external links)`,
    );
  }

  if ((facts.wordCount || 0) >= 1200 && mentionsNeedMoreContentDepth) {
    conflicts.add(
      `Content depth already within target range (${facts.wordCount} words)`,
    );
  }

  return Array.from(conflicts);
}

function evaluateAi2PenaltyGate(facts: {
  hasTldr: boolean;
  metaDescriptionLength: number;
  h1Count: number;
  questionH2Count?: number;
  schemaJsonLdCount?: number;
  hasFaqSchema?: boolean;
  externalLinkCount?: number;
  wordCount?: number;
}): {
  allowNegativePenalty: boolean;
  passedChecks: string[];
  failedChecks: string[];
  passCount: number;
} {
  const checks = [
    { pass: !!facts.hasTldr, label: "TLDR/summary present" },
    {
      pass:
        facts.metaDescriptionLength >= 110 &&
        facts.metaDescriptionLength <= 170,
      label: `Meta description in target range (${facts.metaDescriptionLength} chars)`,
    },
    { pass: facts.h1Count === 1, label: `Exactly one H1 (${facts.h1Count})` },
    {
      pass: (facts.questionH2Count || 0) >= 1,
      label: `Question-format heading(s) present (${facts.questionH2Count || 0})`,
    },
    {
      pass: (facts.schemaJsonLdCount || 0) >= 4,
      label: `Schema JSON-LD depth adequate (${facts.schemaJsonLdCount || 0})`,
    },
    { pass: !!facts.hasFaqSchema, label: "FAQ schema present" },
    {
      pass: (facts.externalLinkCount || 0) >= 3,
      label: `External link/citation signals present (${facts.externalLinkCount || 0})`,
    },
    {
      pass: (facts.wordCount || 0) >= 1200,
      label: `Content depth threshold met (${facts.wordCount || 0} words)`,
    },
  ];

  const passedChecks = checks.filter((c) => c.pass).map((c) => c.label);
  const failedChecks = checks.filter((c) => !c.pass).map((c) => c.label);
  const passCount = passedChecks.length;

  return {
    allowNegativePenalty: passCount < 6,
    passedChecks,
    failedChecks,
    passCount,
  };
}

function dedupeRecommendations<
  T extends {
    id?: string;
    priority?: string;
    category?: string;
    title?: string;
    description?: string;
    impact?: string;
    difficulty?: string;
    implementation?: string;
    evidence_ids?: string[];
  },
>(recommendations: T[]): T[] {
  const priorityRank = (priority?: string): number => {
    if (priority === "high") return 3;
    if (priority === "medium") return 2;
    if (priority === "low") return 1;
    return 0;
  };

  const norm = (value: unknown): string =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const score = (rec: T): number => {
    const evidence = Array.isArray(rec.evidence_ids)
      ? rec.evidence_ids.length
      : 0;
    const descriptionLen = String(rec.description || "").length;
    return (
      evidence * 100 +
      priorityRank(rec.priority) * 10 +
      Math.min(9, Math.floor(descriptionLen / 80))
    );
  };

  const grouped = new Map<string, T>();

  for (const rec of recommendations) {
    const key = `${norm(rec.category)}|${norm(rec.title)}`;
    if (!key || key === "|") continue;

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, rec);
      continue;
    }

    const existingEvidence = Array.isArray(existing.evidence_ids)
      ? existing.evidence_ids.filter(
        (id): id is string => typeof id === "string",
      )
      : [];
    const currentEvidence = Array.isArray(rec.evidence_ids)
      ? rec.evidence_ids.filter((id): id is string => typeof id === "string")
      : [];
    const mergedEvidence = Array.from(
      new Set([...existingEvidence, ...currentEvidence]),
    );

    const pickCurrent = score(rec) > score(existing);
    const base = pickCurrent ? rec : existing;
    const fallback = pickCurrent ? existing : rec;

    grouped.set(key, {
      ...base,
      id: base.id || fallback.id,
      description:
        String(base.description || "").length >=
          String(fallback.description || "").length
          ? base.description
          : fallback.description,
      implementation:
        String(base.implementation || "").length >=
          String(fallback.implementation || "").length
          ? base.implementation
          : fallback.implementation,
      impact:
        String(base.impact || "").length >= String(fallback.impact || "").length
          ? base.impact
          : fallback.impact,
      evidence_ids: mergedEvidence,
    } as T);
  }

  return Array.from(grouped.values());
}

const DETERMINISTIC_CATEGORY_LABELS = new Set([
  "Content Depth",
  "Heading Structure",
  "Schema & Structured Data",
  "Meta Tags & Open Graph",
  "Technical Trust",
  "AI Readability",
  "Security & Trust",
]);

function normalizeAuditTargetKey(input: string): string {
  const raw = String(input || "").trim();
  if (!raw) return "";
  if (raw.startsWith("upload://")) return raw.toLowerCase();

  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === "http:") parsed.protocol = "https:";
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return normalized.toLowerCase();
  }
}

function roundCreditAmount(value: number): number {
  return Math.round(Math.max(0, Number(value || 0)) * 100) / 100;
}

function buildAuditCreditPlan(args: {
  retryRequested: boolean;
  hasFindabilityGoals: boolean;
}) {
  const reasons: string[] = [];
  let total = 0;

  if (args.retryRequested) {
    total += 0.5;
    reasons.push("Forced audit retry");
  }

  if (args.hasFindabilityGoals) {
    total += 1.33;
    reasons.push("Findability goal validation");
  }

  return {
    total: roundCreditAmount(total),
    reasons,
  };
}

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(String(value || "").trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function applyDimensionAliases(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };
  // New canonical keys (first) → legacy fallback keys (second)
  const aliasPairs: ReadonlyArray<readonly [string, string]> = [
    ["entity_integrity", "schema_structured_data"],
    ["answer_readiness", "content_depth"],
    ["structured_data_quality", "schema_structured_data"],
    ["retrieval_crawl_authority", "technical_seo"],
    ["freshness_maintenance", "technical_seo"],
    ["external_corroboration", "security_trust"],
    ["interpretation_stability", "meta_tags_og"],
    // retain legacy aliases for stored audit rows
    ["schema_structured_data", "schema_readiness"],
    ["content_depth", "content_depth_quality"],
    ["technical_seo", "technical_trust"],
    ["meta_tags_og", "meta_tags_open_graph"],
  ];

  for (const [canonical, legacy] of aliasPairs) {
    const canonicalValue = out[canonical];
    const legacyValue = out[legacy];
    const resolved =
      Number.isFinite(Number(canonicalValue)) && canonicalValue !== null
        ? Number(canonicalValue)
        : Number.isFinite(Number(legacyValue)) && legacyValue !== null
          ? Number(legacyValue)
          : null;

    if (resolved !== null) {
      out[canonical] = resolved;
      out[legacy] = resolved;
    }
  }

  return out;
}

function normalizeJavascriptDetection(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };

  const scrape = isRecord(out.scrape) ? { ...out.scrape } : null;
  const candidate =
    (isRecord(out.javascript_detection) ? out.javascript_detection : null) ||
    (isRecord(out.javascriptDetection) ? out.javascriptDetection : null) ||
    (scrape && isRecord(scrape.javascript_detection)
      ? scrape.javascript_detection
      : null) ||
    (scrape && isRecord(scrape.javascriptDetection)
      ? scrape.javascriptDetection
      : null);

  if (!candidate) return out;

  out.javascript_detection = candidate;
  if (scrape) {
    scrape.javascript_detection = candidate;
    out.scrape = scrape;
  }

  return out;
}

function normalizeAuditResultDimensions(result: unknown): unknown {
  if (!isRecord(result)) return result;

  const next: Record<string, unknown> = normalizeJavascriptDetection(
    applyDimensionAliases(result),
  );
  const scoreContainerKeys = [
    "scores",
    "category_scores",
    "categoryScores",
    "dimension_scores",
    "dimensions",
  ] as const;

  for (const key of scoreContainerKeys) {
    const value = next[key];
    if (isRecord(value)) {
      next[key] = applyDimensionAliases(value);
    }
  }

  // Backfill ai_platform_scores for queue-worker audits that never computed it.
  // Uses a deterministic proportional projection from the stored visibility_score.
  if (!isRecord(next.ai_platform_scores)) {
    const base = Number(next.visibility_score || 0);
    next.ai_platform_scores = {
      chatgpt: clampScore(base * 0.95),
      perplexity: clampScore(base * 0.8),
      google_ai: clampScore(base * 0.9),
      claude: clampScore(base * 0.85),
    };
  }

  // NOTE: category_grades backfill from retrieval_state was REMOVED.
  // Synthesizing a 5-dimension grade set from retrieval_state produced a
  // different record than the visibility_score (which derives from the
  // rule-engine familyScores). That mismatch caused the "score card shows 79
  // but dimensions show all F" contradiction. category_grades must come only
  // from the audit worker's scoreSnapshot.familyScores so the score card and
  // the dimensions grid always agree.

  // Backfill recommendations from BRAG findings when the array is absent.
  if (!Array.isArray(next.recommendations)) {
    const brag = isRecord(next.brag_validation) ? next.brag_validation : null;
    const findings = Array.isArray(brag?.findings) ? (brag!.findings as unknown[]) : [];
    next.recommendations = findings
      .filter((f) => isRecord(f))
      .map((f) => {
        const finding = f as Record<string, unknown>;
        const sev = String(finding.severity || "medium").toLowerCase();
        const priority = sev === "critical" || sev === "high" ? "high"
          : sev === "medium" ? "medium" : "low";
        return {
          id: String(finding.brag_id || finding.id || ""),
          priority,
          category: String(finding.category || finding.dimension || "visibility"),
          title: String(finding.title || finding.label || "Visibility gap detected"),
          description: String(finding.description || finding.detail || ""),
          impact: String(finding.impact || "Improves AI citation readiness"),
          difficulty: "medium" as const,
          implementation: String(finding.remediation || finding.fix || ""),
        };
      });
  }

  return next;
}

function escapeHtmlInline(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function getPublicAuditEvidenceSnapshot(
  result: Record<string, unknown>,
): Array<{ id: string; title: string; status: string; excerpt: string }> {
  const manifest = result.evidence_manifest;
  if (!isRecord(manifest)) return [];

  return Object.entries(manifest)
    .slice(0, 12)
    .map(([id, raw]) => {
      const entry = isRecord(raw) ? raw : {};
      const title = String(
        entry.title || entry.label || entry.signal || entry.name || id,
      )
        .trim()
        .slice(0, 180);
      const status = String(entry.status || entry.severity || "unknown")
        .trim()
        .toLowerCase()
        .slice(0, 32);
      const excerpt = String(
        entry.raw_excerpt || entry.excerpt || entry.detail || entry.evidence || "",
      )
        .trim()
        .slice(0, 280);
      return {
        id,
        title,
        status,
        excerpt,
      };
    });
}

function buildPublicAuditStructuredData(args: {
  canonicalUrl: string;
  auditId: string;
  pageUrl: string;
  createdAt: string;
  visibilityScore: number;
  aiPlatformScores: Record<string, unknown>;
  recommendationsCount: number;
  evidenceSnapshot: Array<{ id: string; title: string; status: string; excerpt: string }>;
}): Record<string, unknown> {
  const scoreNames = Object.keys(args.aiPlatformScores || {});
  return {
    "@context": "https://schema.org",
    "@type": "Report",
    "@id": `${args.canonicalUrl}#report`,
    url: args.canonicalUrl,
    name: `AI Visibility Audit - ${args.pageUrl}`,
    description:
      "Server-rendered evidence-backed AI visibility audit including score, per-engine citation signals, recommendations, and traceable evidence snapshot.",
    datePublished: args.createdAt,
    dateModified: args.createdAt,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": args.canonicalUrl,
      url: args.canonicalUrl,
    },
    publisher: {
      "@type": "Organization",
      name: "AiVIS Cite Ledger",
      url: "https://aivis.biz",
    },
    about: {
      "@type": "Thing",
      name: args.pageUrl,
      identifier: args.auditId,
    },
    additionalProperty: [
      {
        "@type": "PropertyValue",
        name: "visibility_score",
        value: args.visibilityScore,
      },
      {
        "@type": "PropertyValue",
        name: "recommendations_count",
        value: args.recommendationsCount,
      },
      {
        "@type": "PropertyValue",
        name: "evidence_snapshot_count",
        value: args.evidenceSnapshot.length,
      },
      {
        "@type": "PropertyValue",
        name: "ai_platforms_measured",
        value: scoreNames.join(", "),
      },
    ],
  };
}

function renderPublicAuditHtml(args: {
  nonce: string;
  canonicalUrl: string;
  slug: string;
  period: string;
  auditId: string;
  pageUrl: string;
  createdAt: string;
  visibilityScore: number;
  summary: string;
  aiPlatformScores: Record<string, unknown>;
  recommendations: Array<{ title: string; priority: string; description: string }>;
  evidenceSnapshot: Array<{ id: string; title: string; status: string; excerpt: string }>;
  structuredData: Record<string, unknown>;
}): string {
  const platformCards = Object.entries(args.aiPlatformScores)
    .map(
      ([name, value]) => `<li><strong>${escapeHtmlInline(name.replace(/_/g, " "))}:</strong> ${escapeHtmlInline(value)}/100</li>`,
    )
    .join("");

  const recommendationCards = args.recommendations.length
    ? args.recommendations
      .map(
        (rec) => `<li><strong>${escapeHtmlInline(rec.title)}</strong> (${escapeHtmlInline(rec.priority)}): ${escapeHtmlInline(rec.description)}</li>`,
      )
      .join("")
    : '<li>No recommendations were returned for this report.</li>';

  const evidenceCards = args.evidenceSnapshot.length
    ? args.evidenceSnapshot
      .map(
        (item) => `<li><strong>${escapeHtmlInline(item.title)}</strong> [${escapeHtmlInline(item.status)}] - ${escapeHtmlInline(item.excerpt || 'No excerpt available.')}</li>`,
      )
      .join("")
    : '<li>No evidence snapshot entries were available for this report.</li>';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AI Visibility Audit - ${escapeHtmlInline(args.pageUrl)}</title>
  <meta name="description" content="Evidence-backed AI visibility audit for ${escapeHtmlInline(args.pageUrl)} with score, recommendations, and citation evidence snapshot." />
  <link rel="canonical" href="${escapeHtmlInline(args.canonicalUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="AI Visibility Audit - ${escapeHtmlInline(args.pageUrl)}" />
  <meta property="og:description" content="Visibility score ${escapeHtmlInline(args.visibilityScore)} with evidence-backed recommendations and citation snapshot." />
  <meta property="og:url" content="${escapeHtmlInline(args.canonicalUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <script nonce="${escapeHtmlInline(args.nonce)}" type="application/ld+json">${escapeJsonForScript(args.structuredData)}</script>
  <script nonce="${escapeHtmlInline(args.nonce)}" type="application/ld+json">
    ${escapeJsonForScript({
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "AiVIS Cite Ledger",
    "url": "https://aivis.biz",
    "logo": "https://aivis.biz/og-logo.png",
    "sameAs": ["https://twitter.com/aivis_biz", "https://github.com/intruvurt"]
  })}
  </script>
  <script nonce="${escapeHtmlInline(args.nonce)}" type="application/ld+json">
    ${escapeJsonForScript({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": "AiVIS Cite Ledger",
    "url": "https://aivis.biz",
    "applicationCategory": "WebApplication",
    "creator": { "@type": "Organization", "name": "AiVIS Cite Ledger" }
  })}
  </script>
  <script nonce="${escapeHtmlInline(args.nonce)}" type="application/ld+json">
    ${escapeJsonForScript({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [
      {
        "@type": "Question",
        "name": "What is AI citation-readiness?",
        "acceptedAnswer": { "@type": "Answer", "text": "AI citation-readiness measures whether AI systems can reliably trace answers to authoritative sources on your site; it combines structured data, extractable content, and citation signals." }
      },
      {
        "@type": "Question",
        "name": "How can I improve my visibility score quickly?",
        "acceptedAnswer": { "@type": "Answer", "text": "Add Organization and FAQ JSON-LD, ensure pages have H1 and canonical links, expose evidence with clear anchor text, and add a public sitemap,these quick fixes typically move the needle fast." }
      },
      {
        "@type": "Question",
        "name": "How do I re-run this audit?",
        "acceptedAnswer": { "@type": "Answer", "text": "Use the AiVIS dashboard to re-run an AI Visibility Audit, or request a re-scan via the public share link to verify fixes." }
      }
    ]
  })}
  </script>
  <script nonce="${escapeHtmlInline(args.nonce)}" type="application/json" id="aivis-public-audit-state">${escapeJsonForScript({
    auditId: args.auditId,
    slug: args.slug,
    period: args.period,
    url: args.pageUrl,
    visibility_score: args.visibilityScore,
    ai_platform_scores: args.aiPlatformScores,
    recommendations_count: args.recommendations.length,
    evidence_snapshot_count: args.evidenceSnapshot.length,
  })}</script>
  <style>
    body { font-family: Arial, sans-serif; margin: 0; padding: 24px; color: #0f172a; background: #f8fafc; }
    main { max-width: 960px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 28px; }
    h2 { margin-top: 28px; font-size: 20px; }
    .meta { color: #475569; font-size: 14px; margin-bottom: 18px; }
    .score { font-size: 40px; font-weight: 700; margin: 8px 0 2px; }
    .summary { line-height: 1.6; color: #1e293b; }
    ul { line-height: 1.6; }
    li { margin-bottom: 8px; }
  </style>
</head>
<body>
  <main>
    <h1>AI Visibility Audit</h1>
    <p class="meta">
      URL: ${escapeHtmlInline(args.pageUrl)}<br />
      Audit ID: ${escapeHtmlInline(args.auditId)}<br />
      Period: ${escapeHtmlInline(args.period)}<br />
      Published: ${escapeHtmlInline(args.createdAt)}
    </p>
    <section>
      <h2>Visibility Score</h2>
      <div class="score">${escapeHtmlInline(args.visibilityScore)} / 100</div>
      <p class="summary">${escapeHtmlInline(args.summary)}</p>
    </section>
    <section>
      <h2>Per-Engine Scores</h2>
      <ul>${platformCards || '<li>No per-engine scores were returned.</li>'}</ul>
    </section>
    <section>
      <h2>Evidence Snapshot</h2>
      <ul id="evidence-list">${evidenceCards}</ul>
      <div style="margin-top:12px;font-size:13px;color:#334155">Each evidence item links to the AiVIS evidence ledger; use these anchors to review source material and add explicit anchor text on your site to strengthen citations.</div>
    </section>
    <section>
      <h2>Evidence & Citations (Actionable)</h2>
      <ol>
        ${args.evidenceSnapshot
      .map(
        (it, idx) =>
          `<li id="evidence-${escapeHtmlInline(it.id)}">` +
          `<strong>${escapeHtmlInline(it.title)}</strong> , ${escapeHtmlInline(it.status)}. ` +
          `<a href="/evidence/${encodeURIComponent(String(it.id))}">View ledger entry</a>` +
          `</li>`,
      )
      .join("")}
      </ol>
      <p style="color:#475569;font-size:13px">Quick fix: add anchor links from the audited page to the linked source pages above using descriptive anchor text (e.g., "AiVIS citation study on AI visibility").</p>
    </section>
    <section>
      <h2>Recommended Actions</h2>
      <ul>${recommendationCards}</ul>
    </section>
  </main>
</body>
</html>`;
}

// Re-export from utility module for testability.
// buildPublicSharedResult and toPublicBrandAuthorityEvidence are defined in
// server/src/utils/publicAuditSerialization.ts and re-exported here so route
// handlers continue to use the same implementations.

/**
 * Strip technical implementation details from Observer tier responses.
 * Observer gets: scores, grades, summaries, key takeaways, top 3 recommendations
 * (title + description only), and a soft upgrade CTA.
 * Does NOT get: implementation code, content_highlights, keyword_intelligence,
 * evidence_manifest, evidence_fix_plan, citation_parity_audit, etc.
 */
function stripObserverResult(result: any): any {
  if (!result || typeof result !== "object") return result;

  const recommendations = Array.isArray(result.recommendations)
    ? result.recommendations
    : [];
  const strippedRecommendations = recommendations
    .slice(0, 3)
    .map((rec: any) => ({
      id: rec.id,
      title: rec.title,
      description: rec.description,
      priority: rec.priority,
      category: rec.category,
      impact: rec.impact,
      verification_status: rec.verification_status,
      evidence_ids: rec.evidence_ids,
      verified_evidence_count: rec.verified_evidence_count,
      total_evidence_refs: rec.total_evidence_refs,
      evidence_benchmark: rec.evidence_benchmark,
      // No implementation, no evidence_references, no code examples
    }));

  // Soft upgrade CTA for Observer tier explaining missing citation details
  const observerCitationNote = {
    message: 'To view detailed citation evidence, entity discovery details, and full recommendations, upgrade your plan.',
    upgrade_to: 'starter',
  };

  return {
    ...result,
    recommendations: strippedRecommendations,
    content_highlights: undefined,
    citation_upgrade_note: observerCitationNote,
    keyword_intelligence: undefined,
    // evidence_manifest kept so Observer users can resolve BRAG evidence IDs
    evidence_fix_plan: undefined,
    citation_parity_audit: undefined,
    rail_evidence_audit: undefined,
    strict_rubric: undefined,
    recommendation_evidence_summary: undefined,
    llm_readability: undefined,
    contradiction_report: undefined,
    // DEFENSIVE: NIST RMF profile is alignment+ tier only
    nist_rmf_profile: undefined,
    upgrade_cta: {
      message:
        "Unlock full implementation fixes, all recommendations, competitor tracking, and advanced tools.",
      target_tier: "alignment",
      recommendations_hidden: Math.max(0, recommendations.length - 3),
      features_locked: [
        "Step-by-step implementation code",
        "All recommendations (not just top 3)",
        "Content highlights & keyword intelligence",
        "Evidence fix plans",
        "Competitor tracking",
        "Export & share reports",
      ],
    },
  };
}

/**
 * Alignment tier: full recommendations with implementation, keyword intelligence,
 * content highlights - but no deep evidence artifacts (those are Signal/scorefix only).
 */
function stripAlignmentResult(result: any): any {
  if (!result || typeof result !== "object") return result;
  return {
    ...result,
    // Alignment keeps: recommendations (all), keyword_intelligence, content_highlights, evidence_manifest
    // Alignment strips: deep evidence/verification artifacts (Signal+ only)
    evidence_fix_plan: undefined,
    citation_parity_audit: undefined,
    rail_evidence_audit: undefined,
    strict_rubric: undefined,
    recommendation_evidence_summary: undefined,
    contradiction_report: undefined,
  };
}

/**
 * Starter tier: all recommendations with implementation code, content highlights,
 * PDF export, shareable links - but no keyword intelligence, competitor tracking,
 * or deep evidence artifacts.
 */
function stripStarterResult(result: any): any {
  if (!result || typeof result !== "object") return result;
  return {
    ...result,
    // Starter keeps: recommendations (all), implementation code, content_highlights, evidence_manifest
    // Starter strips: keyword intel, deep evidence artifacts, competitor features
    keyword_intelligence: undefined,
    evidence_fix_plan: undefined,
    citation_parity_audit: undefined,
    rail_evidence_audit: undefined,
    strict_rubric: undefined,
    recommendation_evidence_summary: undefined,
    contradiction_report: undefined,
    // DEFENSIVE: NIST RMF profile is alignment+ tier only
    nist_rmf_profile: undefined,
  };
}

/**
 * Apply tier-appropriate result stripping.
 * Observer: minimal (top 3 recs, no implementation, no deep artifacts)
 * Starter: standard (all recs + implementation, no keyword intel or evidence artifacts)
 * Alignment: standard (all recs + implementation, no evidence artifacts)
 * Signal/scorefix: full (everything returned)
 */
function applyTierResultStripping(result: any, tier: string): any {
  const canonicalTier = uiTierFromCanonical(
    (tier || "observer") as CanonicalTier | LegacyTier,
  );
  const tierLabel = getTierDisplayName(
    (tier || "observer") as CanonicalTier | LegacyTier,
  );
  const tierMeta = {
    analysis_tier: canonicalTier,
    analysis_tier_display: tierLabel,
  };
  let baseResult: any;
  if (tier === "observer") {
    baseResult = { ...stripObserverResult(result), ...tierMeta };
  } else if (tier === "starter") {
    baseResult = { ...stripStarterResult(result), ...tierMeta };
  } else if (tier === "alignment") {
    baseResult = { ...stripAlignmentResult(result), ...tierMeta };
  } else {
    baseResult = { ...result, ...tierMeta }; // signal + scorefix get everything
  }

  return {
    ...baseResult,
    google_ai_optimization_checklist:
      baseResult.google_ai_optimization_checklist ||
      computeGoogleAiOptimizationChecklist({
        url: baseResult.url,
        data: {
          html: baseResult.html,
          body: baseResult.body,
          title: baseResult.page_title,
          canonical: baseResult.canonical,
          wordCount: baseResult.content_analysis?.word_count,
        },
        technical_signals: baseResult.technical_signals,
        schema_markup: baseResult.schema_markup,
        content_analysis: baseResult.content_analysis,
        javascript_detection: baseResult.javascript_detection,
      }),
  };
}

const FRONTEND_URL =
  process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || "";
function assertCriticalEnvForProduction(): void {
  if (!IS_PRODUCTION) return;

  const hasAiProviderKey = Boolean(
    process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY,
  );
  const missing: string[] = [];

  if (!process.env.DATABASE_URL?.trim()) missing.push("DATABASE_URL");
  if (!process.env.JWT_SECRET?.trim()) missing.push("JWT_SECRET");
  if (!process.env.API_KEY_PEPPER?.trim()) missing.push("API_KEY_PEPPER");
  if (!FRONTEND_URL.trim()) missing.push("FRONTEND_URL");
  if (!hasAiProviderKey)
    missing.push("OPEN_ROUTER_API_KEY (or OPEN_ROUTER_API_KEY)");
  if (!process.env.STRIPE_WEBHOOK_SECRET?.trim())
    missing.push("STRIPE_WEBHOOK_SECRET");

  if (missing.length > 0) {
    const missingText = missing.join(", ");
    if (STRICT_STARTUP_ENV_ENABLED) {
      console.error(
        `[Startup] Missing required production env vars: ${missingText}`,
      );
      process.exit(1);
    }
    console.warn(
      `[Startup] Missing production env vars (degraded mode): ${missingText}`,
    );
    console.warn(
      "[Startup] Set STRICT_STARTUP_ENV=true to enforce fail-fast startup in production",
    );
  }
}

assertCriticalEnvForProduction();

// EXTRA_CORS_ORIGINS: comma-separated list of additional allowed origins.
// Use this to add Cloudflare Pages preview URLs (e.g. https://aivis-d24.pages.dev)
// without changing FRONTEND_URL, which is used for OAuth redirects.
const EXTRA_CORS_ORIGINS = process.env.EXTRA_CORS_ORIGINS || "";

const PROD_CORS_ORIGINS = [
  normalizeOrigin("https://aivis.biz"),
  normalizeOrigin("https://www.aivis.biz"),
  normalizeOrigin("https://api.aivis.biz"),
];
const DEV_CORS_ORIGINS = [
  normalizeOrigin("http://localhost:5173"),
  normalizeOrigin("http://localhost:3000"),
];

const ALLOWED_ORIGINS = [
  ...new Set([
    ...PROD_CORS_ORIGINS,
    ...(!IS_PRODUCTION ? DEV_CORS_ORIGINS : []),
    ...(FRONTEND_URL
      ? FRONTEND_URL.split(",")
        .map((o: string) => normalizeOrigin(o.trim()))
        .filter(Boolean)
      : []),
    ...(EXTRA_CORS_ORIGINS
      ? EXTRA_CORS_ORIGINS.split(",")
        .map((o: string) => normalizeOrigin(o.trim()))
        .filter(Boolean)
      : []),
  ]),
];
const NORMALIZED_ALLOWED_ORIGINS = [
  ...new Set(ALLOWED_ORIGINS.map(normalizeOrigin)),
];

// Cloudflare Pages preview support (optional, enabled by default).
// This prevents rotating preview subdomains from being blocked while still
// scoping to a project prefix (default: aivis-*.pages.dev).
const ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS =
  String(process.env.ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS || "true")
    .trim()
    .toLowerCase() !== "false";
const CLOUDFLARE_PAGES_PREVIEW_PREFIX = String(
  process.env.CLOUDFLARE_PAGES_PREVIEW_PREFIX || "aivis-",
)
  .trim()
  .toLowerCase();

const ALLOWED_ORIGIN_HOSTNAMES = new Set(
  NORMALIZED_ALLOWED_ORIGINS.map((origin) => {
    try {
      return new URL(origin).hostname.toLowerCase();
    } catch {
      return "";
    }
  }).filter(Boolean),
);

const isAllowedCloudflarePagesPreviewOrigin = (normalizedOrigin: string): boolean => {
  if (!ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS) return false;
  try {
    const parsed = new URL(normalizedOrigin);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:") return false;
    if (!host.endsWith(".pages.dev")) return false;
    if (!CLOUDFLARE_PAGES_PREVIEW_PREFIX) return false;
    return host.startsWith(CLOUDFLARE_PAGES_PREVIEW_PREFIX);
  } catch {
    return false;
  }
};

const isAllowedCorsOrigin = (origin: string): boolean => {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (NORMALIZED_ALLOWED_ORIGINS.includes(normalized)) return true;
  if (isAllowedCloudflarePagesPreviewOrigin(normalized)) return true;

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" && ALLOWED_ORIGIN_HOSTNAMES.has("localhost")) {
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    }
    return ALLOWED_ORIGIN_HOSTNAMES.has(host);
  } catch {
    return false;
  }
};

const isTrustedAivisOrigin = (origin: string): boolean => {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return (
      host === "aivis.biz" ||
      host === "www.aivis.biz" ||
      host === "api.aivis.biz" ||
      host.endsWith(".aivis.biz")
    );
  } catch {
    return false;
  }
};

const RAW_ENV_CORS_ORIGINS = [
  ...(FRONTEND_URL
    ? FRONTEND_URL.split(",")
      .map((o: string) => String(o || "").trim().replace(/^['"]+|['"]+$/g, ""))
      .filter(Boolean)
    : []),
  ...(EXTRA_CORS_ORIGINS
    ? EXTRA_CORS_ORIGINS.split(",")
      .map((o: string) => String(o || "").trim().replace(/^['"]+|['"]+$/g, ""))
      .filter(Boolean)
    : []),
];

const RAW_ENV_ORIGINS_WITH_TRAILING_SLASH = RAW_ENV_CORS_ORIGINS.filter((origin) =>
  /\/$/.test(origin),
);
const NORMALIZED_ORIGINS_WITH_TRAILING_SLASH = NORMALIZED_ALLOWED_ORIGINS.filter((origin) =>
  /\/$/.test(origin),
);

const CORS_STARTUP_DIAGNOSTICS = {
  frontend_url_env_raw: String(process.env.FRONTEND_URL || ""),
  extra_cors_origins_env_raw: String(process.env.EXTRA_CORS_ORIGINS || ""),
  env_origins_sanitized: RAW_ENV_CORS_ORIGINS,
  env_origins_normalized: [...new Set(RAW_ENV_CORS_ORIGINS.map(normalizeOrigin).filter(Boolean))],
  allowed_origins_normalized: NORMALIZED_ALLOWED_ORIGINS,
  raw_has_trailing_slash: RAW_ENV_ORIGINS_WITH_TRAILING_SLASH.length > 0,
  raw_trailing_slash_entries: RAW_ENV_ORIGINS_WITH_TRAILING_SLASH,
  normalized_has_trailing_slash: NORMALIZED_ORIGINS_WITH_TRAILING_SLASH.length > 0,
  normalized_trailing_slash_entries: NORMALIZED_ORIGINS_WITH_TRAILING_SLASH,
};

console.log(
  "[CORS] Startup diagnostics:",
  JSON.stringify(CORS_STARTUP_DIAGNOSTICS),
);
if (RAW_ENV_ORIGINS_WITH_TRAILING_SLASH.length > 0) {
  console.warn(
    "[CORS] Startup warning: env origin inputs contain trailing slash entries; normalization will trim them at runtime:",
    RAW_ENV_ORIGINS_WITH_TRAILING_SLASH,
  );
}
if (NORMALIZED_ORIGINS_WITH_TRAILING_SLASH.length > 0) {
  console.warn(
    "[CORS] Startup warning: normalized allowlist still contains trailing slash entries after normalization; inspect origin builder for runtime drift:",
    NORMALIZED_ORIGINS_WITH_TRAILING_SLASH,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sentry - init is handled by instrument.ts via --import flag.
// If running without --import (e.g. dev), fall back to inline init.
// ─────────────────────────────────────────────────────────────────────────────
if (process.env.SENTRY_DSN) {
  const client = Sentry.getClient();
  if (!client) {
    // Fallback: instrument.ts was not loaded via --import
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: NODE_ENV,
      tracesSampleRate: IS_PRODUCTION ? 0.1 : 1.0,
      integrations: [Sentry.httpIntegration()],
    } as any);
    console.log("[Sentry] Initialized (inline fallback)");
  }
} else {
  console.warn("[Sentry] SENTRY_DSN not configured - error tracking disabled");
}

// Trust proxy (Render / Vercel / etc) - use 1 to trust only the first hop
app.set("trust proxy", 1);

// ─────────────────────────────────────────────────────────────────────────────
// Rate limiting
// ─────────────────────────────────────────────────────────────────────────────
// trust proxy is set above — req.ip is the verified client IP (not spoofable via XFF header)
const getRateLimitClientIp = (req: Request): string => {
  return req.ip || (req.socket?.remoteAddress ?? "");
};

const normalizeRateLimitPath = (value: string): string => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "/";
  const withoutQuery = trimmed.split("?")[0] || "/";
  const normalized = withoutQuery.startsWith("/")
    ? withoutQuery
    : `/${withoutQuery}`;
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
};

const getRateLimitPathCandidates = (req: Request): string[] => {
  const candidates = new Set<string>();
  for (const raw of [req.originalUrl, req.path, req.url]) {
    const normalized = normalizeRateLimitPath(String(raw || ""));
    if (!normalized) continue;
    candidates.add(normalized);
  }
  return [...candidates];
};

const matchesRateLimitPath = (req: Request, target: string): boolean => {
  const normalizedTarget = normalizeRateLimitPath(target);
  return getRateLimitPathCandidates(req).some(
    (candidate) => candidate === normalizedTarget,
  );
};

const startsWithRateLimitPath = (req: Request, prefix: string): boolean => {
  const normalizedPrefix = normalizeRateLimitPath(prefix);
  return getRateLimitPathCandidates(req).some(
    (candidate) =>
      candidate === normalizedPrefix ||
      candidate.startsWith(`${normalizedPrefix}/`),
  );
};

// ── Rate-limit owner exemption (cached, sync check) ──────────────────────────
const _rlOwnerIds = new Set<string>();
let _rlOwnerCacheReady = false;

function refreshRateLimitOwnerCache(): void {
  const raw = String(
    process.env.ELEVATED_TIER_ALLOWLIST_EMAILS ||
    process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS ||
    "",
  );
  const emails = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (emails.length === 0) {
    _rlOwnerCacheReady = true;
    return;
  }
  getPool()
    .query(`SELECT id FROM users WHERE LOWER(email) = ANY($1::text[])`, [
      emails,
    ])
    .then(({ rows }: { rows: Array<{ id: string }> }) => {
      _rlOwnerIds.clear();
      rows.forEach((r) => _rlOwnerIds.add(String(r.id)));
      _rlOwnerCacheReady = true;
    })
    .catch(() => {
      _rlOwnerCacheReady = true;
    });
}
setTimeout(refreshRateLimitOwnerCache, 3_000);
setInterval(refreshRateLimitOwnerCache, 5 * 60 * 1000);

// Prune execution_traces rows older than 90 days — runs once per day at startup + daily thereafter
pruneExecutionTraces(90)
  .then(n => { if (n > 0) console.log(`[ExecutionTraces] Startup prune: deleted ${n} rows older than 90 days`); })
  .catch(err => console.warn('[ExecutionTraces] Startup prune failed (non-fatal):', err?.message));
setInterval(() => {
  pruneExecutionTraces(90)
    .then(n => { if (n > 0) console.log(`[ExecutionTraces] Daily prune: deleted ${n} rows older than 90 days`); })
    .catch(err => console.warn('[ExecutionTraces] Daily prune failed (non-fatal):', err?.message));
}, 24 * 60 * 60 * 1000).unref();

function isRateLimitExempt(req: Request): boolean {
  if (!_rlOwnerCacheReady || _rlOwnerIds.size === 0) return false;
  const auth = String(req.get("authorization") || "").trim();
  if (!/^Bearer\s+/i.test(auth)) return false;
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;
  try {
    const payload = verifyUserToken(token);
    return payload?.userId ? _rlOwnerIds.has(payload.userId) : false;
  } catch {
    return false;
  }
}

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: IS_PRODUCTION ? 300 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const auth = String(req.get("authorization") || "").trim();
    if (/^Bearer\s+/i.test(auth)) {
      const token = auth.replace(/^Bearer\s+/i, "").trim();
      if (token) {
        try {
          const payload = verifyUserToken(token);
          if (payload?.userId) return `user:${payload.userId}`;
        } catch {
          // fall through to IP-based key
        }
      }
    }

    return `ip:${ipKeyGenerator(getRateLimitClientIp(req))}`;
  },
  message: {
    error: "Too many requests, please try again later",
    retryAfter: 60,
    code: "RATE_LIMIT_EXCEEDED",
  },
  skip: (req) => {
    // Owner allowlist exemption
    if (isRateLimitExempt(req)) return true;
    // Refresh uses dedicated anti-abuse controls and should not consume the global API budget.
    if (matchesRateLimitPath(req, "/api/user/refresh")) return true;
    // Exempt lightweight polling and health checks from the global budget
    if (
      matchesRateLimitPath(req, "/api/health") ||
      matchesRateLimitPath(req, "/health")
    )
      return true;
    if (
      req.method === "GET" &&
      (matchesRateLimitPath(req, "/api/features/status") ||
        matchesRateLimitPath(req, "/features/status"))
    )
      return true;
    if (
      req.method === "GET" &&
      (startsWithRateLimitPath(req, "/api/features/notifications") ||
        startsWithRateLimitPath(req, "/features/notifications"))
    )
      return true;
    if (
      req.method === "GET" &&
      (matchesRateLimitPath(req, "/api/auth/profile") ||
        matchesRateLimitPath(req, "/auth/profile"))
    )
      return true;
    // Public namespace is read-only (GET/HEAD) — crawlers and share-page visitors
    // must not consume the global API budget or be blocked during attack mitigation.
    // POST /api/public/scan has its own per-IP limiter in publicScanRoutes.ts.
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      startsWithRateLimitPath(req, "/api/public/")
    )
      return true;
    return false;
  },
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many requests",
      code: "RATE_LIMIT_EXCEEDED",
      retryAfter: 60,
    });
  },
});

const heavyActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: IS_PRODUCTION ? 15 : 80,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isRateLimitExempt(req),
  keyGenerator: (req) => {
    const userId = String((req as any).user?.id || "").trim();
    if (userId) return `user:${userId}`;
    return `ip:${ipKeyGenerator(getRateLimitClientIp(req))}`;
  },
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many high-cost requests",
      code: "HIGH_COST_RATE_LIMIT",
      retryAfter: 60,
    });
  },
});

const licenseLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: IS_PRODUCTION ? 30 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isRateLimitExempt(req),
  keyGenerator: (req) => ipKeyGenerator(getRateLimitClientIp(req)),
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many license requests",
      code: "LICENSE_RATE_LIMIT",
      retryAfter: 60,
    });
  },
});

// Auth route limiter - prevents credential stuffing, account enumeration, email bombing
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: IS_PRODUCTION ? 10 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isRateLimitExempt(req),
  keyGenerator: (req) => ipKeyGenerator(getRateLimitClientIp(req)),
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many auth requests, please try again later",
      code: "AUTH_RATE_LIMIT",
      retryAfter: 60,
    });
  },
});

// Public tools limiter - prevents abuse of outbound-fetching endpoints
const publicToolLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: IS_PRODUCTION ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isRateLimitExempt(req),
  keyGenerator: (req) => ipKeyGenerator(getRateLimitClientIp(req)),
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many tool requests, please try again later",
      code: "TOOL_RATE_LIMIT",
      retryAfter: 60,
    });
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Body parsers
// IMPORTANT: Stripe webhook must NOT pass through express.json/urlencoded.
// The webhook route itself (in paymentRoutes.ts) uses express.raw().
// ─────────────────────────────────────────────────────────────────────────────
const STRIPE_WEBHOOK_PATHS = new Set([
  "/api/payment/webhook",
  "/api/billing/webhook",
  "/api/stripe/webhook",
  "/api/github-app/webhook",
  "/api/paypal/webhook",
]);

const JSON_MW = express.json({
  limit: "2mb",
  verify: (req: Request, _res, buf) => {
    // Keep rawBody for any route that wants it, but do not interfere with webhook raw parsing.
    if (!STRIPE_WEBHOOK_PATHS.has(req.originalUrl))
      req.rawBody = buf.toString("utf8");
  },
});

// Higher limit for upload routes that send base64-encoded documents
// Base64 adds ~33% overhead, so 20mb JSON limit covers tier max (10MB raw alignment → ~13.3MB base64)
const JSON_UPLOAD_MW = express.json({
  limit: "20mb",
  verify: (req: Request, _res, buf) => {
    req.rawBody = buf.toString("utf8");
  },
});

const URLENCODED_MW = express.urlencoded({ extended: true, limit: "2mb" });

app.use((req, res, next) => {
  if (STRIPE_WEBHOOK_PATHS.has(req.originalUrl)) return next();
  if (req.originalUrl === "/api/analyze/upload")
    return JSON_UPLOAD_MW(req, res, next);
  return JSON_MW(req, res, next);
});

app.use((req, res, next) => {
  if (STRIPE_WEBHOOK_PATHS.has(req.originalUrl)) return next();
  return URLENCODED_MW(req, res, next);
});

// Response timeout enforcement (55s to stay under Railway 60s proxy limit)
// Prevents hung connections from blocking pool and infrastructure
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setTimeout(55000, () => {
    if (!res.headersSent) {
      res.status(408).json({ error: "Request timeout", code: "TIMEOUT" });
    }
  });
  next();
});

// OPTIONS fallback handler (catches any non-CORS preflight)
app.use((req, res, next) => {
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// ── Proprietary-surface training opt-out ─────────────────────────────────────
// These pages expose proprietary scoring mechanisms + the verified dataset
// pipeline. They stay crawlable and citable (so AI answers can reference them)
// but are reserved from model training: X-Robots-Tag: noai, noimageai. Kept in
// lockstep with the [ProprietarySurfaces] block in client/public/crawlers.txt.
const AI_TRAIN_RESERVED_PREFIXES = [
  "/determinism",
  "/brag-methodology",
  "/methodology/triple-check-protocol",
  "/methodology/entity-resolution-model",
  "/reverse-engineer",
  "/dataset",
];
app.use((req, res, next) => {
  const p = req.path;
  if (AI_TRAIN_RESERVED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) {
    // noai/noimageai = reserve from AI training; index/follow preserved for citation.
    res.setHeader("X-Robots-Tag", "noai, noimageai");
  }
  next();
});

// CSRF protection for cookie-session authenticated mutating requests.
// Bearer-authenticated API/MCP flows are excluded from this guard.
app.use(csrfSessionGuard);
app.use(executionSupervisorGuard);

// Security headers - handled by applySecurityMiddleware() (Helmet + nonce CSP)
// HSTS for production
if (IS_PRODUCTION) {
  app.use((_req, res, next) => {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload",
    );
    next();
  });
}

// Response compression (gzip/brotli) , skip for SSE streams (event-stream) and webhooks
app.use(
  compression({
    filter: (req, res) => {
      if (req.headers.accept === "text/event-stream") return false;
      if (STRIPE_WEBHOOK_PATHS.has(req.originalUrl)) return false;
      return compression.filter(req, res);
    },
  }),
);

const REQUIRE_INTERNAL_API_SECRET =
  String(process.env.REQUIRE_INTERNAL_API_SECRET || "").toLowerCase() === "true";
validateRuntimeEnvironment({
  failFast: IS_PRODUCTION,
  requireInternalSecret: REQUIRE_INTERNAL_API_SECRET,
});

// Apply API rate limiter in all environments (limits are already relaxed in non-production via IS_PRODUCTION checks in apiLimiter definition)
app.use("/api", apiLimiter);

// Request logging
if (!IS_PRODUCTION) {
  app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
  });
}

// Production audit logging for sensitive endpoints (security forensics)
if (IS_PRODUCTION) {
  const AUDITED_PATHS = [
    "/api/analyze",
    "/api/mcp/",
    "/api/competitors",
    "/api/citations",
    "/api/reverse-engineer",
  ];
  app.use((req, res, next) => {
    if (!AUDITED_PATHS.some((p) => req.path.startsWith(p))) return next();
    const start = new Date().getTime();
    const clientIp = getRateLimitClientIp(req);
    const ua = req.headers["user-agent"] || "";
    // Determine auth type from token prefix (never log the token itself)
    const authHeader = req.headers.authorization || "";
    let authType = "none";
    if (authHeader.startsWith("Bearer avis_")) authType = "api_key";
    else if (authHeader.startsWith("Bearer avist_")) authType = "oauth";
    else if (authHeader.startsWith("Bearer ")) authType = "jwt";
    res.on("finish", () => {
      const duration = new Date().getTime() - start;
      const userId = (req as any).user?.id || (req as any).mcpUserId || "-";
      // Law 6 — enrich the active trace with tenant_id once auth is resolved
      // so downstream structured logs / queue jobs inherit it via AsyncLocalStorage.
      if (userId && userId !== "-") {
        try { enrichTraceContext({ tenant_id: String(userId) }); } catch { /* trace optional */ }
      }
      console.log(
        `[audit] ${req.method} ${req.path} ip=${clientIp} auth=${authType} uid=${userId} status=${res.statusCode} ${duration}ms ua="${ua.slice(0, 120)}" ${getTraceString()}`,
      );
    });
    next();
  });
}

// Routes

// Global API protection matrix:
// - default rate limit for all /api routes
// - stricter limits for hot endpoints
// - explicit allowlist for safe public metadata endpoints
app.use("/api", enforceApiProtection);

await configureX402Middleware(app);

// PostHog feature flags and analytics routes
// PostHog feature flags and analytics routes
app.use("/api/feature-flags", featureFlagsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/og", ogRoutes);
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/billing", paymentRoutes);
app.use("/api/stripe", paymentRoutes);
// Mount the public webhooks router (provides /api/webhooks/stripe and test-replay)
{
  const { default: webhooksPublicRoutes } = await import("./routes/webhooksPublic.js");
  app.use("/api/webhooks", webhooksPublicRoutes);
}
app.use("/api/paypal", paypalRoutes);
app.use("/api/queue", auditQueueRoutes);
app.use("/api", auditTraceRoutes);
app.use("/api/site-crawl", siteCrawlRouter);
app.use("/api/analyze", analyzeCompilerRoutes);
// Evidence Citation Intelligence Engine — the honest measurement surface.
// Distinct from /api/analyze (Content Intelligence Engine). See auditCitationRoutes.ts.
app.use("/api/audit/citation", auditCitationRoutes);
app.use("/internal", internalCompilerRoutes);
app.use(
  "/api/workers",
  authRequired,
  (req, res, next) => {
    if (!requireAdminKey(req, res)) return;
    next();
  },
  workerProgressRoutes,
);
app.use('/api/traces', traceRoutes);
app.get("/api/pricing", getPricingInfo);
// Agent pricing table , publicly accessible, machine-readable pricing for AI agents
// Agents read this before initiating a session to pre-compute credit costs per action
app.get("/api/agent/pricing", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json({
    version: "1.0",
    credit_rate_usd: AGENT_CREDIT_RATE_USD,
    value_prop: {
      utility_pricing: "Single tool = utility pricing (pay per use).",
      suite_pricing: "20 tools = suite pricing (pay for access + usage limits).",
      positioning: "SaaS-style packaging with monthly credits and tool-access caps.",
    },
    description:
      "Per-action credit costs for AI agent API access. Pass X-AiVIS-Agent-Key header with a valid agent key to use these routes.",
    credit_top_up_url: "https://aivis.biz/pricing",
    suite_plans: AGENT_SUITE_PLANS,
    actions: AGENT_ACTION_PRICING,
    notes: [
      "Credits are deducted before the request is processed.",
      "Insufficient credits return HTTP 402 with the required amount and a top-up URL.",
      "x402_payable actions also accept on-chain USDC micropayments via the x402 protocol.",
      "Human subscribers authenticated via browser session are not subject to per-action credit deduction.",
    ],
  });
});
app.use("/api/graph", graphRoutes);
// Public metrics endpoints (anonymous, read-only)
app.use("/api/public", publicMetricsRoutes);

// Phase 5b: A2A OAuth Agent Authentication (RFC 9728 + auth.md)
// Publicly accessible agent discovery and registration endpoints
app.use("/", a2aOAuthRoutes);

// RSS 2.0 feed , publicly accessible (no auth required)
// Consumed by LLM ingestion surfaces and search engine crawlers
app.get("/api/feed.xml", async (req, res) => {
  try {
    const eventType = req.query.type as string | undefined;
    const entity = req.query.entity as string | undefined;
    const xml = await getRssFeedXml({ event_type: eventType as any, entity });
    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(xml);
  } catch {
    res.status(500).send("Feed unavailable");
  }
});

function xmlEscape(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeOgText(value: unknown, fallback: string): string {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!normalized) return fallback;
  return normalized.slice(0, 72);
}

function clampOgScore(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function getOgScoreBand(score: number): string {
  if (score >= 80) return "High citation readiness";
  if (score >= 55) return "Mixed citation coverage";
  return "Citation trust gaps detected";
}

function inferEntityLabelFromAudit(auditRow: any): string {
  const result = auditRow?.result && typeof auditRow.result === "object" ? auditRow.result : {};
  const candidates = [
    result?.name,
    result?.entity,
    result?.entityName,
    result?.brand,
    result?.brandName,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  try {
    const hostname = new URL(String(auditRow?.url || "")).hostname.replace(/^www\./i, "");
    return hostname || "Unknown entity";
  } catch {
    return "Unknown entity";
  }
}

function hasTimeoutLikeAuditWarning(value: unknown): boolean {
  return /timed?\s*out|timeout|deterministic[-\s]?fallback/i.test(String(value ?? ""));
}

function isBenchmarkEligiblePublicAuditResult(rawResult: unknown): boolean {
  const result = rawResult && typeof rawResult === "object"
    ? (rawResult as Record<string, unknown>)
    : null;
  if (!result) return false;

  const integrity = result.analysis_integrity && typeof result.analysis_integrity === "object"
    ? (result.analysis_integrity as Record<string, unknown>)
    : null;
  if (!integrity) return false;

  if (String(integrity.mode || "").toLowerCase() !== "live") return false;
  if (hasTimeoutLikeAuditWarning(integrity.fallback_mode)) return false;

  const warnings = Array.isArray(integrity.warnings) ? integrity.warnings : [];
  return !warnings.some(hasTimeoutLikeAuditWarning);
}

type PublicShareFeedItem = {
  auditId: string;
  entity: string;
  url: string;
  shareUrl: string;
  sharePath: string;
  score: number;
  createdAt: string;
  benchmarkDelta: number;
  benchmarkBand: "leader" | "above_average" | "baseline" | "at_risk";
  caseStudyTag: "benchmark_win" | "improving_signal" | "needs_remediation";
  reliabilityDrift: {
    score: number;
    normalizedFromLegacy: boolean;
    legacyClaimRisk: "low" | "high";
  };
};

function parseReliabilityDriftFromAudit(rawResult: unknown): PublicShareFeedItem["reliabilityDrift"] {
  const result = rawResult && typeof rawResult === "object"
    ? (rawResult as Record<string, unknown>)
    : {};
  const reliabilityDriftRaw = Number(result.reliability_drift ?? result.reliabilityDrift ?? 0);
  const reliabilityDrift = Number.isFinite(reliabilityDriftRaw)
    ? Math.max(0, Math.min(1, reliabilityDriftRaw))
    : 0;
  const normalizedFromLegacy = Boolean(result.normalized_from_legacy ?? result.normalizedFromLegacy ?? false);
  return {
    score: Number(reliabilityDrift.toFixed(4)),
    normalizedFromLegacy,
    legacyClaimRisk: normalizedFromLegacy && reliabilityDrift >= 0.35 ? "high" : "low",
  };
}

async function buildPublicAuditShareFeed(limit: number): Promise<{
  generatedAt: string;
  averageScore: number;
  items: PublicShareFeedItem[];
}> {
  const pool = getPool();
  const safeLimit = Math.max(1, Math.min(limit, 250));
  const sourceLimit = Math.max(safeLimit, Math.min(safeLimit * 4, 1000));
  const origin = FRONTEND_URL;
  const { rows } = await pool.query(
    `SELECT
       a.id::text AS audit_id,
       a.url,
       COALESCE(a.visibility_score, 0)::float8 AS score,
       a.created_at,
       a.result,
       pr.slug
     FROM public_report_links pr
     INNER JOIN audits a ON a.id = pr.audit_id
     WHERE pr.is_active = TRUE
       AND COALESCE(a.visibility_score, 0) > 0
     ORDER BY a.created_at DESC
     LIMIT $1`,
    [sourceLimit],
  );

  const eligibleRows = rows
    .filter((row: any) => isBenchmarkEligiblePublicAuditResult(row.result))
    .slice(0, safeLimit);

  const generatedAt = new Date().toISOString();
  const avgScore =
    eligibleRows.length > 0
      ? eligibleRows.reduce((sum: number, row: any) => sum + Number(row.score || 0), 0) / eligibleRows.length
      : 0;

  const items: PublicShareFeedItem[] = eligibleRows.map((row: any) => {
    const score = Number(row.score || 0);
    const benchmarkDelta = Number((score - avgScore).toFixed(2));
    const benchmarkBand: PublicShareFeedItem["benchmarkBand"] =
      score >= 80 ? "leader" : score >= 65 ? "above_average" : score >= 45 ? "baseline" : "at_risk";
    const caseStudyTag: PublicShareFeedItem["caseStudyTag"] =
      score >= 70 ? "benchmark_win" : score >= 50 ? "improving_signal" : "needs_remediation";
    const normalizedSharePath =
      typeof row.share_path === "string" && row.share_path.trim().length > 0
        ? row.share_path.trim()
        : `/audits/${String(row.slug || "")}/visibility-audit`;
    return {
      auditId: String(row.audit_id),
      entity: inferEntityLabelFromAudit(row),
      url: String(row.url || ""),
      shareUrl: `${origin}${normalizedSharePath}`,
      sharePath: normalizedSharePath,
      score,
      createdAt: new Date(row.created_at).toISOString(),
      benchmarkDelta,
      benchmarkBand,
      caseStudyTag,
      reliabilityDrift: parseReliabilityDriftFromAudit(row.result),
    };
  });

  return {
    generatedAt,
    averageScore: Number(avgScore.toFixed(2)),
    items,
  };
}

app.get("/api/public/audit-share-feed", async (req, res) => {
  try {
    const format = String(req.query.format || "knowledge").toLowerCase();
    const limit = Number.parseInt(String(req.query.limit || "50"), 10);
    const safeLimit = format === "sitemap" ? 500 : Number.isFinite(limit) ? limit : 50;
    const feed = await buildPublicAuditShareFeed(safeLimit);
    const origin = FRONTEND_URL;
    const rssUrl = `${origin}/api/public/audit-share-feed?format=rss`;
    const knowledgeUrl = `${origin}/api/public/audit-share-feed?format=knowledge`;
    const datasetUrl = `${origin}/api/public/audit-share-feed?format=dataset`;
    const sitemapUrl = `${origin}/api/public/audit-share-feed?format=sitemap`;

    if (format === "sitemap") {
      const entries = feed.items
        .map((item) => {
          const lastmod = new Date(item.createdAt).toISOString().slice(0, 10);
          return [
            "  <url>",
            `    <loc>${xmlEscape(item.shareUrl)}</loc>`,
            `    <lastmod>${xmlEscape(lastmod)}</lastmod>`,
            "    <changefreq>weekly</changefreq>",
            "    <priority>0.65</priority>",
            "  </url>",
          ].join("\n");
        })
        .join("\n");

      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `${entries}\n` +
        `</urlset>\n`;

      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
      return res.send(xml);
    }

    if (format === "rss") {
      const itemsXml = feed.items
        .map(
          (item) => `\n      <item>\n        <title>${xmlEscape(`${item.entity} - visibility score ${item.score}`)}</title>\n        <link>${xmlEscape(item.shareUrl)}</link>\n        <guid isPermaLink="false">${xmlEscape(`audit:${item.auditId}`)}</guid>\n        <description>${xmlEscape(`${item.entity} | benchmark: ${item.benchmarkBand} | case-study: ${item.caseStudyTag}`)}</description>\n        <pubDate>${new Date(item.createdAt).toUTCString()}</pubDate>\n      </item>`,
        )
        .join("");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>AiVIS Cite Ledger Public Audit Share Feed</title>\n    <link>${xmlEscape(`${origin}/share/audits`)}</link>\n    <description>Successful live public audit snapshots with benchmark-ready metadata.</description>\n    <language>en-us</language>\n    <lastBuildDate>${new Date(feed.generatedAt).toUTCString()}</lastBuildDate>${itemsXml}\n  </channel>\n</rss>`;

      res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.send(xml);
    }

    if (format === "dataset") {
      return res.json({
        "@context": "https://schema.org",
        "@type": "Dataset",
        name: "AiVIS Cite Ledger Public Audit Share Dataset",
        description:
          "Successful, publicly shared live audit snapshots with evidence-linked benchmark context.",
        dateModified: feed.generatedAt,
        url: `${origin}/share/audits`,
        distribution: [
          {
            "@type": "DataDownload",
            name: "RSS feed",
            encodingFormat: "application/rss+xml",
            contentUrl: rssUrl,
          },
          {
            "@type": "DataDownload",
            name: "Knowledge node JSON",
            encodingFormat: "application/json",
            contentUrl: knowledgeUrl,
          },
        ],
        hasPart: feed.items.map((item) => ({
          "@type": "CreativeWork",
          identifier: `audit:${item.auditId}`,
          name: `${item.entity} public audit snapshot`,
          url: item.shareUrl,
          dateCreated: item.createdAt,
          about: item.url,
          keywords: [item.benchmarkBand, item.caseStudyTag, "ai-visibility"],
          variableMeasured: [
            {
              "@type": "PropertyValue",
              name: "reliability_drift",
              value: item.reliabilityDrift.score,
            },
            {
              "@type": "PropertyValue",
              name: "normalized_from_legacy",
              value: item.reliabilityDrift.normalizedFromLegacy,
            },
          ],
        })),
      });
    }

    return res.json({
      kind: "knowledge_nodes",
      generated_at: feed.generatedAt,
      average_score: feed.averageScore,
      count: feed.items.length,
      sources: {
        rss: rssUrl,
        knowledge: knowledgeUrl,
        dataset: datasetUrl,
        sitemap: sitemapUrl,
      },
      nodes: feed.items.map((item) => ({
        id: `audit:${item.auditId}`,
        node_type: "AuditCaseStudyBenchmark",
        entity: item.entity,
        audited_url: item.url,
        share_url: item.shareUrl,
        visibility_score: item.score,
        benchmark_delta: item.benchmarkDelta,
        benchmark_band: item.benchmarkBand,
        case_study_tag: item.caseStudyTag,
        reliability_drift: item.reliabilityDrift,
        created_at: item.createdAt,
      })),
    });
  } catch (err) {
    console.error("[PublicAuditShareFeed] Failed to build feed", err);
    return res.status(500).json({ error: "Public audit share feed unavailable" });
  }
});

// ── Cite Ledger /r/ share system ─────────────────────────────────────────
// Human-readable permanent links: aivis.biz/r/{domain}/{finding-slug}
// Endpoint A: list all public reports with their top finding for the /r feed
// Endpoint B: resolve a single domain+finding-slug to audit + finding data

function citeLedgerSlugify(input: string): string {
  return String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 96);
}

function extractDomainSlug(rawUrl: string): string {
  try {
    return new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`)
      .hostname.toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return citeLedgerSlugify(rawUrl);
  }
}

function priorityLabel(p: string): "critical" | "priority" | "opportunity" | "info" {
  const s = String(p || "").toLowerCase();
  if (s === "critical" || s === "high") return "critical";
  if (s === "medium" || s === "priority") return "priority";
  if (s === "low" || s === "opportunity") return "opportunity";
  return "info";
}

interface CiteLedgerFindingCard {
  domain: string;
  nasScore: number;
  findingTitle: string;
  findingSlug: string;
  priority: "critical" | "priority" | "opportunity" | "info";
  shareUrl: string;
  auditId: string;
  createdAt: string;
}

async function buildCiteLedgerFeed(limit: number): Promise<CiteLedgerFindingCard[]> {
  const pool = getPool();
  const safeLimit = Math.max(1, Math.min(limit, 200));
  const { rows } = await pool.query(
    `SELECT
       a.id::text AS audit_id,
       a.url,
       COALESCE(a.visibility_score, 0)::float8 AS nas_score,
       a.result,
       a.created_at
     FROM public_report_links pr
     INNER JOIN audits a ON a.id = pr.audit_id
     WHERE pr.is_active = TRUE
       AND COALESCE(a.visibility_score, 0) > 0
     ORDER BY a.created_at DESC
     LIMIT $1`,
    [safeLimit * 4],
  );

  const cards: CiteLedgerFindingCard[] = [];
  for (const row of rows) {
    if (cards.length >= safeLimit) break;
    const result = isRecord(row.result) ? (row.result as Record<string, unknown>) : {};
    if (!evaluateSampleReportEligibility(result, row.nas_score).eligible) continue;
    const recs: Array<Record<string, unknown>> = Array.isArray(result.recommendations)
      ? (result.recommendations as Array<Record<string, unknown>>)
      : [];
    if (recs.length === 0) continue;

    // Pick top finding: first critical/high, else first recommendation
    const top =
      recs.find((r) => ["critical", "high"].includes(String(r.priority || r.severity || "").toLowerCase())) ||
      recs[0];

    const domain = extractDomainSlug(String(row.url || ""));
    const findingTitle = String(top.title || top.label || "Visibility gap detected").trim();
    const findingSlug = citeLedgerSlugify(findingTitle);
    if (!domain || !findingSlug) continue;

    cards.push({
      domain,
      nasScore: Math.round(Number(row.nas_score || 0)),
      findingTitle,
      findingSlug,
      priority: priorityLabel(String(top.priority || top.severity || "medium")),
      shareUrl: `${FRONTEND_URL}/r/${encodeURIComponent(domain)}/${encodeURIComponent(findingSlug)}`,
      auditId: String(row.audit_id),
      createdAt: new Date(row.created_at).toISOString(),
    });
  }
  return cards;
}

app.get("/api/public/r", async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(Number.parseInt(String(req.query.limit || "50"), 10) || 50, 200));
    const cards = await buildCiteLedgerFeed(limit);
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    return res.json({ kind: "cite_ledger_feed", count: cards.length, items: cards });
  } catch (err) {
    console.error("[CiteLedger /r feed]", err);
    return res.status(500).json({ error: "Cite Ledger feed unavailable" });
  }
});

app.get("/api/public/r/:domain/:findingSlug", async (req, res) => {
  try {
    const domain = citeLedgerSlugify(decodeURIComponent(String(req.params.domain || "")));
    const findingSlug = citeLedgerSlugify(decodeURIComponent(String(req.params.findingSlug || "")));
    if (!domain || !findingSlug) return res.status(400).json({ error: "Invalid parameters" });

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
         a.id::text AS audit_id,
         a.url,
         COALESCE(a.visibility_score, 0)::float8 AS nas_score,
         a.result,
         a.created_at
       FROM public_report_links pr
       INNER JOIN audits a ON a.id = pr.audit_id
       WHERE pr.is_active = TRUE
         AND LOWER(REGEXP_REPLACE(REGEXP_REPLACE(a.url, '^https?://(www\\.)?', ''), '[^a-z0-9]', '-', 'gi')) LIKE $1
       ORDER BY a.created_at DESC
       LIMIT 20`,
      [`${domain}%`],
    );

    for (const row of rows) {
      const result = isRecord(row.result) ? (row.result as Record<string, unknown>) : {};
      // Direct URL access: excluded reports return 404 here. They are kept, not deleted.
      if (!evaluateSampleReportEligibility(result, row.nas_score).eligible) continue;
      const recs: Array<Record<string, unknown>> = Array.isArray(result.recommendations)
        ? (result.recommendations as Array<Record<string, unknown>>)
        : [];

      const match = recs.find((r) => {
        const title = String(r.title || r.label || "");
        return citeLedgerSlugify(title) === findingSlug;
      });
      if (!match) continue;

      const domainLabel = extractDomainSlug(String(row.url || ""));
      const findingTitle = String(match.title || match.label || "").trim();
      return res.json({
        kind: "cite_ledger_finding",
        domain: domainLabel,
        nasScore: Math.round(Number(row.nas_score || 0)),
        findingTitle,
        findingSlug,
        priority: priorityLabel(String(match.priority || match.severity || "medium")),
        description: String(match.description || ""),
        impact: String(match.impact || ""),
        category: String(match.category || "visibility"),
        shareUrl: `${FRONTEND_URL}/r/${encodeURIComponent(domainLabel)}/${encodeURIComponent(findingSlug)}`,
        auditId: String(row.audit_id),
        createdAt: new Date(row.created_at).toISOString(),
        allFindings: recs.map((r) => ({
          title: String(r.title || r.label || ""),
          slug: citeLedgerSlugify(String(r.title || r.label || "")),
          priority: priorityLabel(String(r.priority || r.severity || "medium")),
        })),
      });
    }

    return res.status(404).json({ error: "Finding not found" });
  } catch (err) {
    console.error("[CiteLedger /r/:domain/:findingSlug]", err);
    return res.status(500).json({ error: "Cite Ledger finding unavailable" });
  }
});

app.get("/api/public/audits/og-image", (req, res) => {
  const domain = sanitizeOgText(req.query.domain, "aivis.biz");
  const score = clampOgScore(req.query.score);
  const token = sanitizeOgText(req.query.token, "public");
  const scoreBand = getOgScoreBand(score);

  const scoreColor = score >= 80 ? "#34d399" : score >= 55 ? "#fbbf24" : "#f87171";
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="AiVIS Cite Ledger shared audit score card">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#030712" />
      <stop offset="100%" stop-color="#111827" />
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22d3ee" />
      <stop offset="100%" stop-color="#3b82f6" />
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)" />
  <rect x="72" y="72" width="1056" height="486" rx="26" fill="#0f172a" stroke="#334155" stroke-width="2" />
  <rect x="72" y="72" width="1056" height="6" fill="url(#accent)" />
  <text x="120" y="154" fill="#cbd5e1" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="30" font-weight="600">AiVIS Cite Ledger Public Audit Snapshot</text>
  <text x="120" y="220" fill="#f8fafc" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="56" font-weight="700">${xmlEscape(domain)}</text>
  <text x="120" y="286" fill="#94a3b8" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="30">${xmlEscape(scoreBand)}</text>
  <text x="120" y="510" fill="#64748b" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="22">Token: ${xmlEscape(token)}</text>
  <rect x="858" y="166" width="230" height="230" rx="22" fill="#020617" stroke="#334155" stroke-width="2" />
  <text x="973" y="264" text-anchor="middle" fill="${scoreColor}" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="92" font-weight="800">${score}</text>
  <text x="973" y="318" text-anchor="middle" fill="#cbd5e1" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="28" font-weight="600">/ 100</text>
</svg>`;

  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=1800, stale-while-revalidate=300");
  return res.status(200).send(svg);
});

app.get("/sitemap-public-audits.xml", async (_req, res) => {
  try {
    const feed = await buildPublicAuditShareFeed(500);
    const entries = feed.items
      .map((item) => {
        const lastmod = new Date(item.createdAt).toISOString().slice(0, 10);
        return [
          "  <url>",
          `    <loc>${xmlEscape(item.shareUrl)}</loc>`,
          `    <lastmod>${xmlEscape(lastmod)}</lastmod>`,
          "    <changefreq>weekly</changefreq>",
          "    <priority>0.65</priority>",
          "  </url>",
        ].join("\n");
      })
      .join("\n");

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `${entries}\n` +
      `</urlset>\n`;

    res.type("application/xml");
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
    return res.status(200).send(xml);
  } catch (err) {
    console.error("[PublicAuditSitemap] Failed to build sitemap", err);
    return res.status(500).type("text/plain").send("Public audit sitemap unavailable");
  }
});

app.use("/api", queryScanRoutes);
app.use("/api/competitors", competitorRoutes);
app.use("/api/citations", citationRoutes);
app.use("/api/audit-template", auditTemplateRoutes);

// POST /api/category-ownership/analyze
// Runs discovery probes, scores displacers by niche similarity, returns telemetry + playbook.
// Requires auth. Only eligible tiers (signal/agency/scorefix) should call this.
app.post(
  "/api/category-ownership/analyze",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const { domain, brand, primaryTopic, topics, primaryCategory, customerPain, description } = req.body as Record<string, unknown>;
      if (!domain || typeof domain !== "string") {
        return res.status(400).json({ error: "domain is required" });
      }
      const userId = (req as any).user?.id || (req as any).userId;
      if (!userId) return res.status(401).json({ error: "unauthorized" });

      const ctx = {
        domain: String(domain).replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0],
        brand: brand ? String(brand) : String(domain).replace(/^https?:\/\//, "").replace(/^www\./, "").split(".")[0],
        primaryTopic: primaryTopic ? String(primaryTopic) : undefined,
        topics: Array.isArray(topics) ? (topics as unknown[]).filter((t): t is string => typeof t === "string") : undefined,
        primaryCategory: primaryCategory ? String(primaryCategory) : undefined,
        customerPain: customerPain ? String(customerPain) : undefined,
        description: description ? String(description) : undefined,
      };

      const apiKey = process.env.OPENROUTER_API_KEY || "";
      const report = await runCategoryOwnershipAnalysis(ctx, String(userId), apiKey);
      return res.json({ ok: true, report });
    } catch (err) {
      console.error("[category-ownership] error:", err);
      return res.status(500).json({ error: "analysis failed" });
    }
  },
);

// GET /api/citation-persistence?domain=example.com&windowDays=90
// Longitudinal citation durability: persistence rate, citation half-life,
// semantic persistence (pgvector cosine of latest vs prior model responses),
// per-model volatility, and model agreement. Read-only over the
// citation_observations stream recorded by multi-model measurements.
app.get(
  "/api/citation-persistence",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const domain = String(req.query.domain || "").trim();
      if (!domain) return res.status(400).json({ error: "domain query param is required" });
      const userId = (req as any).user?.id || (req as any).userId;
      if (!userId) return res.status(401).json({ error: "unauthorized" });

      const windowDaysRaw = Number(req.query.windowDays);
      const windowDays = Number.isFinite(windowDaysRaw) ? Math.max(1, Math.min(365, windowDaysRaw)) : 90;

      const metrics = await computeCitationPersistence(String(userId), domain, windowDays);
      return res.json({ ok: true, metrics });
    } catch (err) {
      console.error("[citation-persistence] error:", err);
      return res.status(500).json({ error: "persistence computation failed" });
    }
  },
);
app.use("/api/heatmap", heatmapRoutes);
app.use("/api/telemetry", telemetryRoutes);
app.use("/api/llm-tracker", llmTrackerRoutes);
app.use("/api/mentions", mentionRoutes);
app.use("/api/entity", entityRoutes);
app.use("/api/cite-ledger", citeLedgerRoutes);
app.use('/api/evidence', evidenceRoutes);
const ENABLE_DEPRECATED_INSTANT_AUDIT_V1 = ["1", "true", "yes", "on"].includes(
  String(process.env.ENABLE_DEPRECATED_INSTANT_AUDIT_V1 || "").trim().toLowerCase(),
);
if (NODE_ENV !== "production" || ENABLE_DEPRECATED_INSTANT_AUDIT_V1) {
  app.use("/api/v1", instantAuditRoutes);
}
app.use("/api/brand-integrity", brandIntegrityRoutes);
app.use("/api/auto-score-fix", AutoScoreFixRoutes);
app.use("/api/ccpr", CCPRRoutes);
app.use("/api/scorefix", ScoreFixRoutes);
app.use("/api/github-app", githubAppRoutes);
app.use("/api/reverse-engineer", reverseEngineerApi);
app.use("/api/schema-generator", schemaGeneratorRoutes);
app.use("/api/entity-copy", entityCopyRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/prompt-intelligence", promptIntelligenceMonitorRoutes);
app.post(
  "/api/assistant",
  authRequired,
  heavyActionLimiter,
  handleAssistantMessage,
);
// Monitors page API (mounted before featureRoutes so /api/features/monitors is handled here).
app.use("/api/features/monitors", authRequired, workspaceRequired, monitorRoutes);
app.use("/api/features", featureRoutes);
app.use("/api/workspaces", workspaceRoutes);
app.use("/api/team", teamFeatureRoutes);
app.use("/api/v1/platform", platformV1Routes);

const canonicalV1AliasPrefixes = ["auth", "payments", "cite-ledger", "audit"] as const;
const externalApiV1ReservedPrefixes = new Set([
  "usage",
  "page-validation",
  "audits",
  "analytics",
  "competitors",
  "evidence",
  "benchmarks",
  "project",
  "audit",
  "remediate",
  "monitor",
  "widgets",
]);
const collidingCanonicalV1Prefixes = canonicalV1AliasPrefixes.filter((prefix) =>
  externalApiV1ReservedPrefixes.has(prefix),
);
const handledCanonicalV1Collisions = new Set(["audit"]);
const actionableCanonicalV1Collisions = collidingCanonicalV1Prefixes.filter(
  (prefix) => !handledCanonicalV1Collisions.has(prefix),
);
if (actionableCanonicalV1Collisions.length > 0) {
  console.warn(
    `[routes] /api/v1 canonical alias collision(s) detected for: ${actionableCanonicalV1Collisions.join(
      ", ",
    )}. Using collision-safe mappings where required.`,
  );
} else if (collidingCanonicalV1Prefixes.length > 0) {
  console.info(
    `[routes] /api/v1 canonical alias overlap detected for: ${collidingCanonicalV1Prefixes.join(
      ", ",
    )}. Handled by collision-safe mappings.`,
  );
}

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/cite-ledger", citeLedgerRoutes);
app.use("/api/v1/benchmark", benchmarkRoutes);

// Preserve external API /api/v1/audit routes and expose internal audit queue via /api/v1/audit/queue + /api/v1/audit/progress/:jobId.
const v1AuditAliasRouter = express.Router();
v1AuditAliasRouter.use((req, _res, next) => {
  const normalizedPath = String(req.path || "").toLowerCase();
  const isQueueDispatchPath = normalizedPath === "/queue" || normalizedPath === "/queue/";
  const isProgressPath = normalizedPath.startsWith("/progress/");

  if (isQueueDispatchPath) {
    req.url = "/audit";
  } else if (isProgressPath) {
    req.url = `/audit${req.url}`;
  } else {
    return next();
  }

  return next();
});
v1AuditAliasRouter.use(auditQueueRoutes);
app.use("/api/v1/audit", v1AuditAliasRouter);

// openApiSpec exposes the public, unauthenticated GET /api/v1/openapi.json. It
// MUST be mounted before externalApiV1, whose router-level apiKeyAuth (see
// externalApiV1.ts) otherwise intercepts every /api/v1/* request and returns
// 401 before the spec route runs — breaking the rel="service-desc" Link header
// advertised on the homepage (RFC 9727 §3 requires the service description to
// be fetchable by agents without credentials).
app.use("/api/v1", openApiSpec);
// knowledge-manifest (Answer Inclusion) MUST also be mounted before externalApiV1:
// its router-level apiKeyAuth 401s cookie sessions and passes avis_ keys through
// to a JWT-only check, so the route was unreachable for browser and CLI alike.
app.use("/api/v1/knowledge-manifest", knowledgeManifestRouter);
// MPP (Machine Payment Protocol) discovery + RFC: also serve the OpenAPI document
// (with x-payment-info on payable operations) at the origin root /openapi.json.
app.get("/openapi.json", (_req: Request, res: Response) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(OPENAPI_SPEC);
});
app.use("/api/v1", externalApiV1);
app.use("/api/oauth", oauthRoutes);
// MCP surfaces are gated behind ENABLE_MCP + API role so worker containers
// (queue/automation) that import the full server do not expose MCP or x402
// payment routes. Fail-closed: MCP is off unless ENABLE_MCP=true AND the
// process is running in the web/api role.
const enableMcp = process.env.ENABLE_MCP === "true";
const mcpRawRole = (process.env.WORKER_ROLE ?? "api").trim().toLowerCase();
// "all" is the single-service deploy (web + workers in one container, as on
// Railway today), so it serves the API and must be able to expose MCP too.
// Dedicated worker roles (queue/audit/automation/fix) stay fail-closed.
const isApiRole = mcpRawRole === "api" || mcpRawRole === "web" || mcpRawRole === "all";
if (enableMcp && isApiRole) {
  app.use("/api/mcp", mcpServer);
  app.use("/api/webmcp", webMcpRouter);
  // x402 paid MCP tool endpoints (Phase 1: payment membrane around existing pipeline)
  app.use("/api", mcpToolsRouter);
} else {
  console.log(
    `[Startup] MCP routes disabled (ENABLE_MCP=${process.env.ENABLE_MCP ?? ""}, WORKER_ROLE=${mcpRawRole})`,
  );
}
app.use("/api/contact", contactRouter);
app.use("/api/support", supportRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/agents", agentRoutes);
app.use("/api/ssfr", ssfrRoutes);
app.use("/api/tools", publicToolLimiter, freeToolsRoutes);
app.use("/api/integrations/gsc", gscRoutes);
app.use("/api/visibility", realtimeVisibilityRoutes);
app.use("/api/fix-engine", autoVisibilityFixRoutes);
app.use("/api/aloe", aloeRoutes);
app.use("/api/seo-audit", seoAuditRoutes);
app.use("/api/self-healing", selfHealingRoutes);
app.use("/api/simulate", simulationRoutes);
app.use("/api/pipeline", pipelineRoutes);
app.use("/api", deterministicLoopRoutes);
app.use("/api", analyticsGatewayRoutes);
app.use("/api/cloudflare", cloudflareRoutes);
app.use("/api/tracking", trackingRoutes);
app.use("/api/visibility-intelligence", visibilityIntelligenceRoutes);
app.use("/api/probe-lab", probeLabRoutes);
app.use("/api/dataset", datasetRoutes);
app.use("/api/domain-audit", domainAuditRoutes);
app.use("/api/extension", extensionRoutes);
app.use("/api/dataset", fixpackCorrelationRoutes);
app.use("/api/ecommerce", ecommerceRoutes);
app.use("/api/sonar", publicToolLimiter, sonarBenchmarkRoutes);
app.use("/api/workbench", forensicWorkbenchRoutes);
app.use("/api/portfolio", portfolioRoutes);
app.use("/api/growth", growthEngineRoutes);
app.use("/api/agent-crew", agentCrewRoutes);
app.use("/api/attribution", promptBindingRoutes);
app.use("/api/analysis", analysisAgentRoutes);
app.use("/api/a2a/analysis", a2aAnalysisRoutes);
app.use("/api/orgs", orgRoutes);
app.use("/api/agreements", agreementRoutes);
app.use("/api/public", auditTraceSessionRoutes);
app.use("/api/public", publicScanRoutes);
app.use("/api/brag", bragRoutes);
app.use("/v1", v1Routes);
app.use("/v1/webhooks", v1WebhookRoutes);
app.use("/widget", widgetPublicRouter);
app.use("/", openApiSpec);

// ── System routes (schema health, deployment identity) ──────────────────────
app.use("/api/system", systemRoutes);

// WebMCP discovery - unauthenticated
app.get("/.well-known/webmcp.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  res.json({
    schema_version: "0.1.0",
    name: "aivis",
    display_name: "AiVIS Cite Ledger -> evidence-backed site analysis for AI answers",
    description:
      "Audit, measure, and improve how AI answer engines see your website.",
    tools_endpoint: "https://api.aivis.biz/api/webmcp/tools",
    invoke_endpoint: "https://api.aivis.biz/api/webmcp/tools/{tool_name}",
    manifest_endpoint: "https://api.aivis.biz/api/webmcp/manifest",
    auth: { type: "bearer", prefix: "avis_" },
  });
});

// ChatGPT / OpenAI Plugin & GPT Actions discovery
app.get("/.well-known/ai-plugin.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  res.setHeader("Cache-Control", "public, max-age=600");
  return res.json({
    schema_version: "v1",
    name_for_human: "AiVIS Cite Ledger",
    name_for_model: "aivis_cite_ledger",
    description_for_human:
      "Audit, measure, and improve how AI answer engines see your website. Run CITE LEDGER visibility audits, test citation presence across ChatGPT/Perplexity/Claude/Gemini, compare competitors, and generate ranked fix plans.",
    description_for_model:
      "AiVIS Cite Ledger is an AI citation readiness platform. Use it to: (1) scan_url — score a URL across 8 citation dimensions and return BRAG evidence with ranked fixes; (2) get_audit_report — retrieve full evidence-backed report for a completed audit; (3) compare_competitors — compare primary URL against tracked competitors by category score; (4) run_citation_test — test whether a brand is cited by AI answer engines and return mention rate + query evidence; (5) create_remediation_plan — generate ordered fix tasks from audit findings with projected citation lift per task. Always use the audit_id from scan_url before calling get_audit_report or create_remediation_plan.",
    auth: {
      type: "oauth",
      client_url: "https://aivis.biz/api/oauth/authorize",
      scope: "read:audits write:audits read:analytics",
      authorization_url: "https://api.aivis.biz/api/oauth/token",
      authorization_content_type: "application/json",
      verification_tokens: { openai: "" },
    },
    api: {
      type: "openapi",
      url: "https://api.aivis.biz/api/v1/openapi.json",
      is_user_authenticated: true,
    },
    logo_url: "https://aivis.biz/icon-512.png",
    contact_email: "support@aivis.biz",
    legal_info_url: "https://aivis.biz/terms",
  });
});

// Standard MCP discovery - unauthenticated
app.get("/.well-known/mcp.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  res.json({
    schema_version: "1.0.0",
    name: "aivis",
    serverInfo: {
      name: "aivis",
      version: "1.0.0",
      title: "AiVIS Cite Ledger",
    },
    server_card: "https://aivis.biz/.well-known/mcp/server-card.json",
    display_name: "AiVIS Cite Ledger -> evidence-backed site analysis for AI answers",
    description:
      "Audit, measure, and improve how AI answer engines see your website. Tools for visibility scoring, citation testing, competitor comparison, and remediation planning.",
    url: "https://api.aivis.biz/api/mcp",
    transport: "http",
    auth: {
      type: "bearer",
      instructions:
        "Use an API key (avis_*) from your AiVIS Cite Ledger dashboard under Settings → API Keys.",
    },
    tools_endpoint: "https://api.aivis.biz/api/mcp/tools",
    invoke_endpoint: "https://api.aivis.biz/api/mcp/call",
    documentation: "https://aivis.biz/api-docs",
  });
});

// MCP Server Card discovery (SEP-1649 draft)
app.get("/.well-known/mcp/server-card.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const issuer = getOAuthIssuer();
  return res.json({
    schemaVersion: "sep-1649-draft",
    name: "aivis",
    serverInfo: {
      name: "aivis",
      version: "1.0.0",
      title: "AiVIS Cite Ledger MCP Server",
      description:
        "Evidence-backed site analysis for AI answer visibility, citation testing, and remediation planning.",
    },
    transport: {
      type: "http",
      endpoint: `${issuer}/api/mcp/call`,
      toolsEndpoint: `${issuer}/api/mcp/tools`,
    },
    capabilities: {
      tools: {
        list: true,
        call: true,
      },
      auth: {
        type: "bearer",
        scheme: "api-key",
        instructions:
          "Use an API key (avis_*) from your AiVIS Cite Ledger dashboard under Settings -> API Keys.",
      },
    },
  });
});

// A2A Agent Card (A2A protocol , agent-to-agent discovery)
app.get("/.well-known/agent-card.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const mcpUrl = "https://api.aivis.biz/api/mcp";
  return res.json({
    protocolVersion: "0.3.0",
    name: "AiVIS Cite Ledger",
    version: "1.0.0",
    description:
      "Evidence-backed AI visibility agent. Audits how AI answer engines read, trust, and cite websites, then returns deterministic, evidence-linked findings and prioritized fixes.",
    url: mcpUrl,
    preferredTransport: "JSONRPC",
    supportedInterfaces: [{ url: mcpUrl, transport: "JSONRPC" }],
    additionalInterfaces: [{ url: mcpUrl, transport: "JSONRPC" }],
    provider: { organization: "AiVIS Cite Ledger", url: "https://aivis.biz" },
    iconUrl: "https://aivis.biz/aivis-logo.webp",
    documentationUrl: "https://aivis.biz/api-docs",
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["application/json", "text/markdown"],
    securitySchemes: {
      apiKey: { type: "http", scheme: "bearer", description: "AiVIS API key (avis_*) as Authorization: Bearer <key>." },
    },
    security: [{ apiKey: [] }],
    skills: [
      { id: "visibility-audit", name: "AI Visibility Audit", description: "Audit a URL for AI citation readiness across ten scoring families (avs-v3) and return an evidence-linked score with prioritized fixes.", tags: ["ai-visibility", "audit", "citation-readiness"] },
      { id: "citation-test", name: "Citation Testing", description: "Test whether AI answer engines actually cite or mention an entity for given queries using search-grounded retrieval.", tags: ["citation", "answer-presence"] },
      { id: "competitor-comparison", name: "Competitor Comparison", description: "Compare your site against competitor URLs across visibility, entity clarity, and structured data.", tags: ["competitors", "benchmark"] },
      { id: "domain-audit", name: "Full Domain Audit", description: "Crawl and audit a whole site, returning a weighted site score, heatmap, and site-level remediation.", tags: ["domain", "site-audit"] },
      { id: "remediation", name: "Remediation Planning", description: "Generate prioritized, evidence-linked fixes with ready-to-paste code for gaps found in an audit.", tags: ["remediation", "fixes"] },
    ],
  });
});

// A2A (Agent-to-Agent) Discovery Metadata
// Provides comprehensive discovery for autonomous agents including auth, payment, and endpoint details
app.get("/.well-known/a2a.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const apiBase = String(process.env.API_BASE_URL || "https://api.aivis.biz").replace(/\/+$/, "");
  const frontend = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");

  res.type("application/json");
  res.setHeader("Cache-Control", "public, max-age=600");
  return res.json({
    schema_version: "1.0.0",
    name: "aivis-a2a-discovery",
    display_name: "AiVIS Agent-to-Agent Communication",
    description:
      "Agent-to-agent discovery and communication protocol for AiVIS Cite Ledger. Enables autonomous agents to discover, authenticate, and interact with AiVIS services without human intervention.",
    service_uri: apiBase,
    api_base: `${apiBase}/api`,
    a2a_enabled: true,
    discovery_methods: [
      {
        method: "dns-aid",
        description: "RFC 9460 DNS SVCB service discovery",
        endpoint: "/.well-known/dns-aid",
        priority: 1,
        latency_ms: 5,
        notes: "Zero-trust DNS-based discovery, no HTTP required",
      },
      {
        method: "http-oauth",
        description: "RFC 8414 OAuth 2.0 authorization server metadata",
        endpoint: "/.well-known/oauth-authorization-server",
        priority: 2,
        latency_ms: 50,
        notes: "Standard HTTP discovery with bearer token support",
      },
      {
        method: "x402-payment",
        description: "x402 Universal Commerce Protocol payment discovery",
        endpoint: "/.well-known/x402",
        priority: 3,
        latency_ms: 50,
        notes: "Autonomous blockchain payment discovery",
      },
    ],
    authentication_methods: [
      {
        type: "bearer_token",
        scheme: "oauth2",
        endpoint: `${apiBase}/api/oauth/token`,
        grant_types: ["authorization_code"],
        scopes: ["read:audits", "read:analytics", "write:audits"],
        description: "OAuth 2.0 bearer token authentication",
      },
      {
        type: "x402_blockchain",
        chains: ["evm", "svm"],
        facilitator: process.env.X402_FACILITATOR_URL || "https://x402.io/facilitator",
        description: "Blockchain micropayments via x402 protocol",
      },
    ],
    a2a_endpoints: [
      {
        path: "/api/v1/audit",
        method: "POST",
        description: "Audit a URL for AI citation readiness",
        authentication: ["bearer_token", "x402_blockchain"],
        request_schema: {
          url: "string (required)",
          deep_audit: "boolean (optional, default: false)",
        },
      },
      {
        path: "/api/v1/analyze",
        method: "POST",
        description: "Analyze content and return visibility metrics",
        authentication: ["bearer_token", "x402_blockchain"],
        request_schema: {
          url: "string (required)",
          content: "string (optional)",
        },
      },
    ],
    payment_methods: [
      {
        type: "blockchain",
        chains: ["evm", "svm"],
        facilitator: process.env.X402_FACILITATOR_URL || "https://x402.io/facilitator",
        cost_per_request: parseInt(process.env.X402_COST_PER_REQUEST || "100", 10),
        unit: "microcredits",
        description: "Pay for API access with cryptocurrency",
      },
      {
        type: "credit_card",
        endpoint: `${apiBase}/api/billing/stripe`,
        description: "Purchase credit packs via Stripe",
      },
      {
        type: "subscription",
        endpoint: `${apiBase}/api/billing/subscription`,
        description: "Monthly subscription plans",
      },
    ],
    network_requirements: {
      protocol: "HTTPS",
      alpn: ["h2", "h3"],
      port: 443,
      tls_version_min: "1.3",
      dns_based_discovery: {
        enabled: true,
        records: ["_index._agents.aivis.biz SVCB", "_a2a._agents.aivis.biz SVCB"],
      },
    },
    compliance: {
      standards: [
        "RFC 9460 (DNS SVCB/HTTPS)",
        "RFC 8414 (OAuth 2.0 Authorization Server Metadata)",
        "RFC 9728 (OAuth 2.0 Protected Resource Metadata)",
        "x402.org (Universal Commerce Protocol)",
      ],
      dnssec_signed: false,
    },
    support: {
      documentation: `${frontend}/api-docs`,
      auth_guide: `${frontend}/auth.md`,
      support_email: "support@aivis.biz",
      github: "https://github.com/intruvurt/aivis",
    },
    provider: {
      organization: "AiVIS",
      url: frontend,
      contact: "support@aivis.biz",
    },
  });
});

// OAuth 2.0 Authorization Server Metadata (RFC 8414). Canonical; the old
// duplicate in a2aOAuthRoutes.ts (issuer auth.aivis.biz) was removed.
app.get("/.well-known/oauth-authorization-server", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  return res.json(buildOAuthAuthorizationServerMetadata());
});

// OpenID Connect Discovery metadata (OIDC Discovery 1.0)
// We currently expose OAuth 2.0 Authorization Code flow only.
app.get("/.well-known/openid-configuration", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const oauth = buildOAuthAuthorizationServerMetadata();
  return res.json({
    ...oauth,
    userinfo_endpoint: null,
    id_token_signing_alg_values_supported: [],
    subject_types_supported: ["public"],
    claims_supported: [],
  });
});

// OAuth Protected Resource Metadata (RFC 9728). Canonical; see above.
app.get("/.well-known/oauth-protected-resource", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  return res.json(buildOAuthProtectedResourceMetadata());
});

// DNS for AI Discovery (DNS-AID) metadata (RFC 9460 SVCB/HTTPS service discovery)
// Enables agents to discover this service via DNS-AID SVCB/HTTPS records.
// Requires corresponding SVCB records:
//   _index._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz (alpn=h2,h3 endpoint=api.aivis.biz:443)
//   _a2a._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz (alpn=h2,h3 endpoint=api.aivis.biz:443)
app.get("/.well-known/dns-aid", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const frontend = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");
  const apiBase = String(process.env.API_BASE_URL || "https://api.aivis.biz").replace(/\/+$/, "");

  res.type("application/json");
  res.setHeader("Cache-Control", "public, max-age=600");
  return res.json({
    // DNS-AID service discovery document
    service_name: "aivis-cite-ledger",
    version: "1.0",
    description: "AiVIS Cite Ledger - AI Visibility and Citation Discovery Service",
    service_uri: apiBase,
    dns_names: [
      {
        name: "_index._agents.aivis.biz",
        priority: 1,
        weight: 100,
        svcb_params: {
          alpn: ["h2", "h3"],
          endpoint: "api.aivis.biz:443",
          ech: null,
        },
      },
      {
        name: "_a2a._agents.aivis.biz",
        priority: 1,
        weight: 100,
        svcb_params: {
          alpn: ["h2", "h3"],
          endpoint: "api.aivis.biz:443",
          ech: null,
        },
      },
    ],
    capabilities: {
      protocols: ["oauth2", "oauth2_client_credentials", "bearer_token"],
      transports: ["https"],
      dnssec_signed: false, // DNSSEC must be configured at DNS provider
    },
    oauth_resource: `${apiBase}/api`,
    authorization_server: `${apiBase}/.well-known/oauth-authorization-server`,
    documentation_uri: `${frontend}/auth.md`,
    support_uri: "mailto:support@aivis.biz",
  });
});

// x402 Payment Protocol discovery endpoint (RFC x402 / Universal Commerce Protocol)
// Enables AI agents to discover payment capabilities and methods
app.get("/.well-known/x402", logPaymentEvents(), (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const apiBase = String(process.env.API_BASE_URL || "https://api.aivis.biz").replace(/\/+$/, "");
  // Same facilitator and readiness as /api/payment/x402/config, so the two
  // public documents never disagree or advertise payments that can't settle.
  const facilitator = x402Config.facilitatorUrl;
  const walletAddress = process.env.X402_WALLET_ADDRESS || process.env.PAYMENT_WALLET_ADDRESS || "";
  const enabled = isX402SettlementReady();

  res.type("application/json");
  res.setHeader("Cache-Control", "public, max-age=600");
  return res.json({
    // x402 Payment Protocol discovery document
    protocol: "x402",
    version: "2.11.0",
    enabled,
    description: "Universal Commerce Protocol payment support for AiVIS Cite Ledger API",
    service_uri: apiBase,
    payment_facilitator: facilitator,
    merchant_wallet: walletAddress,
    supported_chains: (process.env.X402_SUPPORTED_CHAINS || "evm,svm").split(","),
    pricing: {
      model: "per_request",
      currency: "microcredits",
      cost_per_request: parseInt(process.env.X402_COST_PER_REQUEST || "100", 10),
      description: "Cost to access protected endpoints without OAuth bearer token",
    },
    payment_methods: [
      {
        type: "blockchain",
        chains: (process.env.X402_SUPPORTED_CHAINS || "evm,svm").split(","),
        description: "Pay with cryptocurrency via x402 protocol",
        facilitator,
      },
      {
        type: "credit_card",
        endpoint: `${apiBase}/billing/stripe`,
        description: "Purchase credit pack via Stripe",
      },
      {
        type: "oauth",
        endpoint: `${apiBase}/.well-known/oauth-authorization-server`,
        description: "Register OAuth client for free/subscription tier access",
      },
    ],
    endpoints: [
      {
        path: "/api/v1/audit",
        method: "POST",
        requires_payment: !enabled,
        cost_microcredits: parseInt(process.env.X402_COST_PER_REQUEST || "100", 10),
        oauth_alternative: true,
      },
      {
        path: "/api/v1/analyze",
        method: "POST",
        requires_payment: !enabled,
        cost_microcredits: parseInt(process.env.X402_COST_PER_REQUEST || "100", 10),
        oauth_alternative: true,
      },
    ],
    documentation: "https://x402.org",
    learn_more: "https://aivis.biz/api-docs",
  });
});

// JWKS endpoint for auth metadata discovery.
// Access tokens are currently opaque; no public JWK set is published yet.
app.get("/.well-known/jwks.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  return res.json({ keys: [] });
});

// Agent Skills Discovery index (RFC v0.2.0)
app.get("/.well-known/agent-skills/index.json", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  res.type("application/json");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.json(buildAgentSkillsIndex());
});

// Universal Commerce Protocol profile discovery
app.get("/.well-known/ucp", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  const issuer = getOAuthIssuer();
  const frontend = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");

  res.type("application/json");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.json({
    ucp: "1.0",
    protocol: "UCP",
    version: "1.0",
    profile: {
      name: "AiVIS Cite Ledger Commerce Profile",
      description:
        "Subscription and scan-pack checkout capabilities for AiVIS Cite Ledger billing endpoints.",
    },
    services: [
      {
        name: "subscriptions",
        description: "Tier subscription checkout and management",
      },
      {
        name: "scan-packs",
        description: "One-time credit pack purchases for scan usage",
      },
      {
        name: "customer-portal",
        description: "Billing portal session creation",
      },
    ],
    capabilities: {
      checkout_sessions: true,
      one_time_charges: true,
      subscriptions: true,
      customer_portal: true,
      webhooks: true,
      currencies_supported: ["USD", "USDC"],
      payment_methods: ["stripe", "card", "solana-usdc"],
    },
    endpoints: {
      pricing: `${issuer}/api/payment/pricing`,
      solana_create_payment: `${issuer}/api/payment/solana/create`,
      solana_verify_payment: `${issuer}/api/payment/solana/verify`,
      checkout: `${issuer}/api/payment/checkout`,
      stripe_checkout: `${issuer}/api/payment/stripe`,
      scan_pack_checkout: `${issuer}/api/payment/scan-pack/checkout`,
      customer_portal: `${issuer}/api/payment/portal`,
      subscription_status: `${issuer}/api/payment/subscription`,
      webhook: `${issuer}/api/payment/webhook`,
      openapi: `${issuer}/api/v1/openapi.json`,
      documentation: `${frontend}/api-docs`,
    },
    schemas: {
      openapi: `${issuer}/api/v1/openapi.json`,
      payment_discovery_draft: "https://paymentauth.org/draft-payment-discovery-00.txt",
      ucp_specification: "https://ucp.dev/specification/overview/",
    },
  });
});

// Agent/API discovery catalog for HTTP Link relation targets.
// RFC 9727 API Catalog , a linkset (RFC 9264) for automated API discovery.
// Content-Type MUST be application/linkset+json; each member uses "anchor" (the
// API) plus link relations service-desc (OpenAPI), service-doc (docs), status
// (health). See RFC 9727 Appendix A.
function buildApiCatalogLinkset() {
  return {
    linkset: [
      {
        anchor: "https://api.aivis.biz/api/v1",
        "service-desc": [
          {
            href: "https://api.aivis.biz/api/v1/openapi.json",
            type: "application/json",
            title: "AiVIS Cite Ledger OpenAPI 3.0.3 service description",
          },
        ],
        "service-doc": [
          {
            href: "https://aivis.biz/api-docs",
            type: "text/html",
            title: "AiVIS Cite Ledger API documentation",
          },
        ],
        status: [
          {
            href: "https://api.aivis.biz/api/health",
            type: "application/json",
            title: "AiVIS Cite Ledger API health endpoint",
          },
        ],
        // Optional related discovery documents (non-RFC-9727 relations, ignored
        // by strict consumers but useful for agents).
        "describedby": [
          { href: "https://api.aivis.biz/.well-known/mcp.json", type: "application/json", title: "MCP discovery document" },
          { href: "https://api.aivis.biz/.well-known/webmcp.json", type: "application/json", title: "WebMCP discovery document" },
        ],
      },
    ],
  };
}

app.get("/.well-known/api-catalog", (_req, res) => {
  res.type("application/linkset+json");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.send(JSON.stringify(buildApiCatalogLinkset()));
});

app.use("/api/badge", badgeRoutes);
app.use("/api/compliance", complianceRoutes);
app.use("/api/trial", trialRoutes);
app.use("/licenses", licenseLimiter, createLicenseAPI());

// ── Deep Analysis (Python NLP microservice proxy) ────────────────────────
app.get("/api/deep-analysis/status", async (_req: Request, res: Response) => {
  const available = await isPythonServiceAvailable();
  const resolution = getPythonServiceResolutionStatus();
  res.json({
    available,
    service: "aivis-deep-analysis",
    configured_base_url: resolution.configuredBaseUrl,
    active_base_url: resolution.activeBaseUrl,
    candidate_count: resolution.candidateCount,
    resolved_candidate: resolution.lastResolvedCandidate,
    timestamp: new Date().toISOString(),
  });
});

app.get(
  "/api/audits/:auditId/deep-analysis",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "");
      const auditId = Array.isArray(req.params.auditId) ? req.params.auditId[0] : req.params.auditId;
      if (!auditId || !userId)
        return res.status(400).json({ error: "Missing audit ID" });

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(
        auditId,
        userId,
        "result->'deep_analysis' AS deep_analysis",
        pool,
      );
      if (!auditRow) return res.status(404).json({ error: "Audit not found" });

      const deepAnalysis = auditRow.deep_analysis;
      if (!deepAnalysis) {
        return res.json({
          available: false,
          message:
            "Deep analysis not yet available for this audit. It runs as a background enrichment after the main audit completes.",
        });
      }

      return res.json({ available: true, deep_analysis: deepAnalysis });
    } catch (err: any) {
      console.error("[deep-analysis] Fetch failed:", err?.message);
      return res.status(500).json({ error: "Failed to fetch deep analysis" });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Refresh endpoint (backend authoritative, Cloudflare-independent)
// ─────────────────────────────────────────────────────────────────────────────
const refreshFallbackLocks = new Map<string, number>();
const refreshFallbackJtiUsed = new Map<string, number>();
const refreshFallbackSessionWindow = new Map<string, number[]>();

function nowMs(): number {
  return new Date().getTime();
}

function pruneFallbackMap(map: Map<string, number>, now: number): void {
  for (const [k, exp] of map.entries()) {
    if (exp <= now) map.delete(k);
  }
}

function getClientIpForRefresh(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || "unknown");
}

async function acquireRefreshLock(lockKey: string, ttlMs: number): Promise<boolean> {
  const redis = getRedis();
  if (redis) {
    const ok = await redis.set(lockKey, "1", "PX", ttlMs, "NX");
    return ok === "OK";
  }
  const now = nowMs();
  pruneFallbackMap(refreshFallbackLocks, now);
  if ((refreshFallbackLocks.get(lockKey) || 0) > now) return false;
  refreshFallbackLocks.set(lockKey, now + ttlMs);
  return true;
}

async function releaseRefreshLock(lockKey: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.del(lockKey).catch(() => undefined);
    return;
  }
  refreshFallbackLocks.delete(lockKey);
}

// Several tabs of the same browser share one refresh cookie. When two of them
// refresh at nearly the same moment, the slower request still carries the
// cookie the faster one just rotated. That is a race, not a stolen token: the
// browser already holds the new cookie. Within this window a reused token is
// answered with 409 REFRESH_SUPERSEDED and the cookies are left alone, so the
// tab can simply retry. Outside the window reuse is still treated as replay.
const REFRESH_REUSE_GRACE_MS = resolveRefreshReuseGraceMs(process.env.REFRESH_REUSE_GRACE_MS);
const refreshFallbackJtiUsedAt = new Map<string, number>();

type RefreshTokenMarkResult =
  | { ok: true }
  | { ok: false; usedAtMs: number };

async function markRefreshTokenUsed(jti: string, ttlSeconds: number): Promise<RefreshTokenMarkResult> {
  const ttl = Math.max(60, ttlSeconds);
  const now = nowMs();
  const redis = getRedis();
  if (redis) {
    const key = `auth:refresh:used:${jti}`;
    const ok = await redis.set(key, String(now), "EX", ttl, "NX");
    if (ok === "OK") return { ok: true };
    // Old markers stored "1"; treat those as used long ago (no grace).
    const usedAtMs = Number(await redis.get(key).catch(() => null)) || 0;
    return { ok: false, usedAtMs: usedAtMs > 1 ? usedAtMs : 0 };
  }
  pruneFallbackMap(refreshFallbackJtiUsed, now);
  for (const k of refreshFallbackJtiUsedAt.keys()) {
    if (!refreshFallbackJtiUsed.has(k)) refreshFallbackJtiUsedAt.delete(k);
  }
  if ((refreshFallbackJtiUsed.get(jti) || 0) > now) {
    return { ok: false, usedAtMs: refreshFallbackJtiUsedAt.get(jti) || 0 };
  }
  refreshFallbackJtiUsed.set(jti, now + ttl * 1000);
  refreshFallbackJtiUsedAt.set(jti, now);
  return { ok: true };
}

async function unmarkRefreshTokenUsed(jti: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.del(`auth:refresh:used:${jti}`).catch(() => undefined);
    return;
  }
  refreshFallbackJtiUsed.delete(jti);
  refreshFallbackJtiUsedAt.delete(jti);
}

async function enforceRefreshUserSessionRateLimit(sessionKey: string): Promise<{ ok: true } | { ok: false; retryAfterSec: number; code: string }> {
  const minIntervalMs = Math.max(10_000, Number(process.env.REFRESH_MIN_INTERVAL_MS || 20_000));
  const burstPerMinute = Math.max(1, Number(process.env.REFRESH_BURST_PER_MINUTE || 3));
  const redis = getRedis();
  const now = nowMs();

  if (redis) {
    const cooldownKey = `auth:refresh:cooldown:${sessionKey}`;
    const cooldownTtl = await redis.ttl(cooldownKey);
    if (cooldownTtl > 0) {
      return { ok: false, retryAfterSec: cooldownTtl, code: "REFRESH_COOLDOWN" };
    }

    const lastKey = `auth:refresh:last:${sessionKey}`;
    const lastRaw = await redis.get(lastKey);
    const last = Number(lastRaw || 0);
    if (last > 0 && now - last < minIntervalMs) {
      const violationKey = `auth:refresh:violations:${sessionKey}`;
      const violationCount = await redis.incr(violationKey);
      await redis.expire(violationKey, 300);
      const backoffSec = Math.min(120, 2 ** Math.min(8, violationCount));
      await redis.set(cooldownKey, "1", "EX", backoffSec);
      return { ok: false, retryAfterSec: backoffSec, code: "REFRESH_TOO_FREQUENT" };
    }

    const minuteWindowKey = `auth:refresh:window:${sessionKey}:${Math.floor(now / 60_000)}`;
    const minuteCount = await redis.incr(minuteWindowKey);
    if (minuteCount === 1) await redis.expire(minuteWindowKey, 70);
    if (minuteCount > burstPerMinute) {
      const backoffSec = Math.min(120, 2 ** Math.min(8, minuteCount - burstPerMinute));
      await redis.set(cooldownKey, "1", "EX", backoffSec);
      return { ok: false, retryAfterSec: backoffSec, code: "REFRESH_BURST_LIMIT" };
    }

    await redis.set(lastKey, String(now), "PX", Math.max(minIntervalMs * 3, 120_000));
    return { ok: true };
  }

  const window = (refreshFallbackSessionWindow.get(sessionKey) || []).filter((t) => now - t < 60_000);
  const last = window[window.length - 1] || 0;
  if (last > 0 && now - last < minIntervalMs) {
    const retryAfterSec = Math.max(1, Math.ceil((minIntervalMs - (now - last)) / 1000));
    return { ok: false, retryAfterSec, code: "REFRESH_TOO_FREQUENT" };
  }
  if (window.length >= burstPerMinute) {
    const retryAfterSec = Math.max(1, Math.ceil((60_000 - (now - window[0])) / 1000));
    return { ok: false, retryAfterSec, code: "REFRESH_BURST_LIMIT" };
  }
  window.push(now);
  refreshFallbackSessionWindow.set(sessionKey, window);
  return { ok: true };
}

async function applySoftIpRefreshThrottle(req: Request, res: Response): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  const ip = getClientIpForRefresh(req);
  const minuteBucket = Math.floor(nowMs() / 60_000);
  const key = `auth:refresh:ip:${ip}:${minuteBucket}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 120);
  if (count > 20) {
    res.setHeader("X-Auth-Ip-Throttle", "soft");
    res.setHeader("X-Auth-Ip-Refresh-Count", String(count));
    console.warn(`[auth-refresh] soft ip throttle ip=${ip} count=${count}`);
  }
}

app.post("/api/user/refresh", async (req: Request, res: Response) => {
  let lockKey = "";
  let rotatedJti = "";
  let rotationCommitted = false;
  try {
    // Session refresh responses must never be cached at any layer.
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.append("Vary", "Authorization");
    res.append("Vary", "Cookie");

    const accessToken = getRequestAuthToken(req);
    const refreshToken = getRefreshCookieToken(req);

    // Refresh must be driven by the refresh cookie. Access tokens are short-lived
    // and can be expired/missing during normal session restoration.
    if (!refreshToken) {
      clearSessionCookie(res);
      return res.status(401).json({ success: false, authenticated: false, token: null, user: null });
    }

    let decodedRefresh: ReturnType<typeof verifyRefreshToken>;
    try {
      decodedRefresh = verifyRefreshToken(refreshToken);
    } catch {
      // Expired, tampered or malformed refresh token: the session is over.
      clearSessionCookie(res);
      return res.status(401).json({ success: false, authenticated: false, token: null, user: null, code: "REFRESH_INVALID" });
    }

    // If we do have a valid access token, require identity parity with refresh token.
    // Expired/invalid access tokens should not block refresh rotation.
    if (accessToken) {
      try {
        const decodedAccess = verifyUserToken(accessToken);
        if (decodedAccess.userId !== decodedRefresh.userId) {
          clearSessionCookie(res);
          return res.status(401).json({ success: false, authenticated: false, token: null, user: null });
        }
      } catch {
        // Ignore access-token validation errors here; refresh token remains authoritative.
      }
    }

    const sessionFingerprint = createHash("sha256")
      .update(`${decodedRefresh.userId}:${decodedRefresh.sid}`)
      .digest("hex");

    lockKey = `auth:refresh:lock:${sessionFingerprint}`;
    const lockAcquired = await acquireRefreshLock(lockKey, 10_000);
    if (!lockAcquired) {
      // Another tab is rotating this exact token right now. Tell the caller to
      // retry in a moment; by then its browser holds the rotated cookie.
      res.setHeader("Retry-After", "1");
      return res.status(429).json({
        success: false,
        authenticated: true,
        token: null,
        user: null,
        error: "Refresh already in progress for this session",
        code: "REFRESH_LOCKED",
      });
    }

    await applySoftIpRefreshThrottle(req, res);

    const rateLimit = await enforceRefreshUserSessionRateLimit(sessionFingerprint);
    if (!rateLimit.ok) {
      res.setHeader("Retry-After", String(rateLimit.retryAfterSec));
      return res.status(429).json({
        success: false,
        authenticated: true,
        token: null,
        user: null,
        error: "Refresh rate limited",
        code: rateLimit.code,
        retryAfterSec: rateLimit.retryAfterSec,
      });
    }

    const refreshExp = Number(decodedRefresh.exp || 0);
    const refreshTtlSec = refreshExp > 0
      ? Math.max(60, Math.floor(refreshExp - nowMs() / 1000))
      : 30 * 24 * 60 * 60;
    const marked = await markRefreshTokenUsed(decodedRefresh.jti, refreshTtlSec);
    if (!marked.ok && isWithinRefreshReuseGrace(marked.usedAtMs, nowMs(), REFRESH_REUSE_GRACE_MS)) {
      res.setHeader("Retry-After", "1");
      return res.status(409).json({
        success: false,
        authenticated: true,
        token: null,
        user: null,
        error: "Session was refreshed by another tab",
        code: "REFRESH_SUPERSEDED",
      });
    }
    if (!marked.ok) {
      clearSessionCookie(res);
      return res.status(401).json({
        success: false,
        authenticated: false,
        token: null,
        user: null,
        error: "Refresh token already used",
        code: "REFRESH_REPLAY_BLOCKED",
      });
    }

    rotatedJti = decodedRefresh.jti;

    const user = await getUserById(decodedRefresh.userId);
    if (!user) {
      clearSessionCookie(res);
      return res.status(401).json({ success: false, authenticated: false, token: null, user: null });
    }

    const effectiveTier = await enforceEffectiveTier(user);
    const tier = uiTierFromCanonical((effectiveTier || "observer") as CanonicalTier);
    const limits = TIER_LIMITS[tier];

    const allowlisted = getAllowlistedElevatedEmails();
    const effectiveRole = allowlisted.has(
      String(user.email || "").trim().toLowerCase(),
    )
      ? "admin"
      : user.role || "user";

    const nextToken = signUserToken({
      userId: user.id,
      tier: (effectiveTier || "observer") as string,
    });
    setSessionCookie(res, nextToken);
    rotationCommitted = true;

    return res.json({
      success: true,
      token: nextToken,
      user: {
        id: user.id,
        email: user.email,
        tier: effectiveTier,
        name: user.name,
        full_name: user.name,
        display_name: user.name,
        role: effectiveRole,
        trial_ends_at: (user as any).trial_ends_at || null,
        trial_active: Boolean(
          (user as any).trial_ends_at &&
          new Date((user as any).trial_ends_at) > new Date(),
        ),
        trial_used: Boolean((user as any).trial_used),
        avatar_url: user.avatar_url || null,
        company: user.company || null,
        website: user.website || null,
        org_logo_url: user.org_logo_url || null,
        org_favicon_url: user.org_favicon_url || null,
      },
      entitlements: {
        tier,
        features: {
          exports: limits.hasExports,
          forceRefresh: limits.hasForceRefresh,
          apiAccess: limits.hasApiAccess,
          whiteLabel: limits.hasWhiteLabel,
          scheduledRescans: limits.hasScheduledRescans,
          reportHistory: limits.hasReportHistory,
          shareableLink: limits.hasShareableLink,
          multiPageCrawl: limits.pagesPerScan > 1,
          competitorDiff: limits.competitors > 0,
        },
        limits: {
          scansPerMonth: limits.scansPerMonth,
          pagesPerScan: limits.pagesPerScan,
          competitors: limits.competitors,
          cacheDays: limits.cacheDays,
        },
      },
    });
  } catch (err: any) {
    // Token problems are handled above. Anything that lands here is a server
    // side failure (database, Redis, signing), so keep the session cookies and
    // let the client try again instead of signing the user out.
    console.error("[/api/user/refresh]", err?.message);
    // The old token was marked used but no new cookie went out. Release it,
    // or the client's retry would look like a replay and end the session.
    if (rotatedJti && !rotationCommitted) {
      await unmarkRefreshTokenUsed(rotatedJti);
    }
    if (!res.headersSent) {
      res.setHeader("Retry-After", "5");
      return res.status(503).json({
        success: false,
        authenticated: true,
        token: null,
        user: null,
        error: "Session refresh temporarily unavailable",
        code: "REFRESH_UNAVAILABLE",
      });
    }
  } finally {
    if (lockKey) {
      await releaseRefreshLock(lockKey);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Analytics + Contacts endpoints unchanged
// ─────────────────────────────────────────────────────────────────────────────
app.get("/api/analytics", authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).userId;
    const range = (req.query.range as string) || "all";
    const days =
      range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;

    const pool = getPool();

    // True scan count from usage_daily (survives audit pruning)
    const usageResult = await pool.query(
      `SELECT COALESCE(SUM(requests), 0)::int AS lifetime_scans
       FROM usage_daily
       WHERE user_id = $1
         AND ($2::int IS NULL OR date >= CURRENT_DATE - ($2::int - 1))`,
      [userId, days],
    );
    const lifetimeScans = Number(usageResult.rows[0]?.lifetime_scans || 0);

    // Audits completed (scored) that are still stored. The per-tier cleanup
    // trims old rows, so this alone undercounts heavy users.
    const storedAuditResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM audits
        WHERE user_id = $1 AND visibility_score IS NOT NULL`,
      [userId],
    );
    const storedAuditCount = Number(storedAuditResult.rows[0]?.total || 0);

    // Scan requests metered in usage_daily. Only 90 days are kept, and audits
    // paid with pack credits or served from cache are not metered here.
    const lifetimeScanResult = await pool.query(
      `SELECT COALESCE(SUM(requests), 0)::int AS total FROM usage_daily WHERE user_id = $1`,
      [userId],
    );
    const lifetimeScanCount = Number(lifetimeScanResult.rows[0]?.total || 0);

    // Lifetime counter maintained by a trigger on audits (patch 073). It is
    // never trimmed. Missing column (patch not applied yet) falls back to the
    // stored rows.
    let lifetimeCounter = 0;
    try {
      const counterResult = await pool.query(
        `SELECT lifetime_audit_count FROM users WHERE id = $1`,
        [userId],
      );
      lifetimeCounter = Number(counterResult.rows[0]?.lifetime_audit_count || 0);
    } catch {
      lifetimeCounter = 0;
    }
    const lifetimeAuditCount = Math.max(
      lifetimeCounter,
      storedAuditCount,
      lifetimeScanCount,
    );

    const historyResult = await pool.query(
      `SELECT
         id,
         url,
         visibility_score,
         created_at,
         result->'ai_platform_scores' AS platform_scores,
         result->'category_grades'    AS category_grades,
         result->'seo_diagnostics'    AS seo_diagnostics,
         result->'recommendations'    AS recommendations,
         result->'schema_markup'      AS schema_markup,
         result->'content_analysis'   AS content_analysis,
         result->'technical_signals'  AS technical_signals,
         result->'answer_presence'    AS answer_presence,
         result->'recommendation_evidence_summary' AS recommendation_evidence_summary,
         result->'analysis_integrity' AS analysis_integrity,
         result->'brag_validation'    AS brag_validation,
         result->'citation_divergence' AS citation_divergence,
         result->'nist_rmf_profile' AS nist_rmf_profile
       FROM audits
       WHERE user_id = $1
         AND visibility_score IS NOT NULL
         AND ($2::int IS NULL OR created_at >= NOW() - ($2::int * INTERVAL '1 day'))
       ORDER BY created_at ASC`,
      [userId, days],
    );

    const audits = historyResult.rows;

    const toCanonicalUrlKey = (rawUrl: string): string => {
      try {
        const parsed = new URL(rawUrl);
        const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
        const normalizedPath = parsed.pathname.replace(/\/+$/, "") || "/";
        const port = parsed.port;
        const isDefaultPort =
          !port ||
          (parsed.protocol === "https:" && port === "443") ||
          (parsed.protocol === "http:" && port === "80");
        const normalizedPort = isDefaultPort ? "" : `:${port}`;
        return `${hostname}${normalizedPort}${normalizedPath}`;
      } catch {
        return (
          rawUrl
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, "")
            .replace(/^www\./, "")
            .split("#")[0]
            .split("?")[0]
            .replace(/\/+$/, "") || "/"
        );
      }
    };

    type AuditRow = (typeof audits)[number];
    type UrlAggregate = {
      canonicalKey: string;
      representativeUrl: string;
      audits: number;
      latestAudit: AuditRow;
      highestAudit: AuditRow;
    };

    const urlAggregateMap: Record<string, UrlAggregate> = {};

    for (const audit of audits) {
      const canonicalKey = toCanonicalUrlKey(audit.url);
      const existing = urlAggregateMap[canonicalKey];
      const score = Number(audit.visibility_score);

      if (!existing) {
        urlAggregateMap[canonicalKey] = {
          canonicalKey,
          representativeUrl: audit.url,
          audits: 1,
          latestAudit: audit,
          highestAudit: audit,
        };
        continue;
      }

      existing.audits += 1;

      if (
        new Date(audit.created_at).getTime() >
        new Date(existing.latestAudit.created_at).getTime()
      ) {
        existing.latestAudit = audit;
        existing.representativeUrl = audit.url;
      }

      const existingBestScore = Number(existing.highestAudit.visibility_score);
      const isHigher =
        !isNaN(score) &&
        (isNaN(existingBestScore) || score > existingBestScore);
      const isTieButNewer =
        !isNaN(score) &&
        !isNaN(existingBestScore) &&
        score === existingBestScore &&
        new Date(audit.created_at).getTime() >
        new Date(existing.highestAudit.created_at).getTime();

      if (isHigher || isTieButNewer) {
        existing.highestAudit = audit;
      }
    }

    const urlAggregates = Object.values(urlAggregateMap);
    const latestPerUrlAudits = urlAggregates
      .map((item) => item.latestAudit)
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
    const highestPerUrlAudits = urlAggregates.map((item) => item.highestAudit);

    const latestScores = latestPerUrlAudits
      .map((audit) => Number(audit.visibility_score))
      .filter((score) => !isNaN(score));
    const highestScores = highestPerUrlAudits
      .map((audit) => Number(audit.visibility_score))
      .filter((score) => !isNaN(score));

    const avgScore = latestScores.length
      ? Math.round(
        latestScores.reduce((sum, value) => sum + value, 0) /
        latestScores.length,
      )
      : 0;
    const bestScore = highestScores.length ? Math.max(...highestScores) : 0;
    const worstScore = latestScores.length ? Math.min(...latestScores) : 0;
    const latestScore = latestScores.length
      ? latestScores[latestScores.length - 1]
      : 0;

    const urlBreakdownAll = urlAggregates
      .map((item) => {
        const latestValue = Number(item.latestAudit.visibility_score);
        const bestValue = Number(item.highestAudit.visibility_score);
        const latestScoreForUrl = !isNaN(latestValue) ? latestValue : null;
        const bestScoreForUrl = !isNaN(bestValue) ? bestValue : null;

        const canonicalAvg =
          latestScoreForUrl !== null && bestScoreForUrl !== null
            ? Math.round((latestScoreForUrl + bestScoreForUrl) / 2)
            : (latestScoreForUrl ?? bestScoreForUrl);

        return {
          url: item.representativeUrl,
          audits: item.audits,
          latest_score: latestScoreForUrl,
          best_score: bestScoreForUrl,
          avg_score: canonicalAvg,
        };
      })
      .sort((a, b) => (b.latest_score ?? 0) - (a.latest_score ?? 0));
    const urlBreakdown = urlBreakdownAll.slice(0, 100);

    // Use ALL audits (not latest-per-url) so the trend reflects the real scan
    // history by day, not just the date each URL was last audited.
    const scoreHistory = audits.map((a) => ({
      // Year-qualified day key. The display label below has no year, so two
      // "Dec 16" from different years must not be merged by consumers.
      iso_date: new Date(a.created_at).toISOString().slice(0, 10),
      date: new Date(a.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      score: Number(a.visibility_score),
      url: (() => {
        try {
          return new URL(a.url).hostname;
        } catch {
          return a.url;
        }
      })(),
    }));

    const platformAliases: Record<
      "chatgpt" | "perplexity" | "google_ai" | "claude",
      string[]
    > = {
      chatgpt: ["chatgpt"],
      perplexity: ["perplexity"],
      google_ai: ["google_ai", "gemini_ai", "google", "google_ai_overviews"],
      claude: ["claude", "claude/anthropic", "anthropic"],
    };
    const platformTotals: Record<
      "chatgpt" | "perplexity" | "google_ai" | "claude",
      number[]
    > = {
      chatgpt: [],
      perplexity: [],
      google_ai: [],
      claude: [],
    };
    for (const a of latestPerUrlAudits) {
      const ps = a.platform_scores;
      if (ps && typeof ps === "object") {
        for (const [canonicalPlatform, aliases] of Object.entries(
          platformAliases,
        ) as Array<[keyof typeof platformAliases, string[]]>) {
          const candidate = aliases
            .map((alias) => Number((ps as Record<string, unknown>)[alias]))
            .find((score) => Number.isFinite(score));
          if (typeof candidate === "number") {
            platformTotals[canonicalPlatform].push(candidate);
          }
        }
      }
    }
    // null = no audit reported a score for this platform. Reporting 0 here
    // made a missing platform look like a failing one and dragged the
    // cross-model average down.
    const platformAverages = Object.fromEntries(
      Object.entries(platformTotals).map(([k, vals]) => [
        k,
        vals.length
          ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
          : null,
      ]),
    );

    const catMap: Record<string, number[]> = {};
    for (const a of latestPerUrlAudits) {
      const grades = a.category_grades;
      if (Array.isArray(grades)) {
        for (const g of grades) {
          if (g.label && typeof g.score === "number") {
            if (!catMap[g.label]) catMap[g.label] = [];
            catMap[g.label].push(g.score);
          }
        }
      }
    }
    const categoryAverages = Object.entries(catMap)
      .map(([category, vals]) => ({
        category,
        avg_score: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      }))
      .sort((a, b) => b.avg_score - a.avg_score);

    const seoDiagnosticsSummary: Record<
      string,
      { pass: number; warn: number; fail: number }
    > = {};
    for (const a of latestPerUrlAudits) {
      const seo = a.seo_diagnostics;
      if (!seo || typeof seo !== "object") continue;
      for (const [key, value] of Object.entries(seo as Record<string, any>)) {
        const status = value?.status as "pass" | "warn" | "fail" | undefined;
        if (status === "pass" || status === "warn" || status === "fail") {
          if (!seoDiagnosticsSummary[key]) {
            seoDiagnosticsSummary[key] = { pass: 0, warn: 0, fail: 0 };
          }
          seoDiagnosticsSummary[key][status] += 1;
        }
      }
    }

    // ── Score distribution buckets ────────────────────────────────────
    const scoreBuckets: Record<string, number> = {
      "0–20": 0,
      "21–40": 0,
      "41–60": 0,
      "61–80": 0,
      "81–100": 0,
    };
    for (const s of latestScores) {
      if (s <= 20) scoreBuckets["0–20"]++;
      else if (s <= 40) scoreBuckets["21–40"]++;
      else if (s <= 60) scoreBuckets["41–60"]++;
      else if (s <= 80) scoreBuckets["61–80"]++;
      else scoreBuckets["81–100"]++;
    }
    const scoreDistribution = Object.entries(scoreBuckets).map(
      ([bucket, count]) => ({
        bucket,
        count,
        pct: latestScores.length
          ? Math.round((count / latestScores.length) * 100)
          : 0,
      }),
    );

    // ── Improvement deltas (first → latest per domain) ───────────────
    const firstAuditPerUrl: Record<string, (typeof audits)[number]> = {};
    for (const audit of audits) {
      const key = toCanonicalUrlKey(audit.url);
      const existing = firstAuditPerUrl[key];
      if (
        !existing ||
        new Date(audit.created_at).getTime() <
        new Date(existing.created_at).getTime()
      ) {
        firstAuditPerUrl[key] = audit;
      }
    }
    const improvementDeltas = urlAggregates
      .map((item) => {
        const first = firstAuditPerUrl[item.canonicalKey];
        const firstVal = first ? Number(first.visibility_score) : NaN;
        const latestVal = Number(item.latestAudit.visibility_score);
        const domain = (() => {
          try {
            return new URL(item.representativeUrl).hostname.replace(
              /^www\./,
              "",
            );
          } catch {
            return item.representativeUrl;
          }
        })();
        return {
          domain,
          url: item.representativeUrl,
          first_score: !isNaN(firstVal) ? firstVal : null,
          latest_score: !isNaN(latestVal) ? latestVal : null,
          delta:
            !isNaN(firstVal) && !isNaN(latestVal) ? latestVal - firstVal : null,
          audits: item.audits,
        };
      })
      .sort((a, b) => (b.delta ?? -9999) - (a.delta ?? -9999))
      .slice(0, 20);

    // ── Daily activity heatmap (last 30 days) ─────────────────────────
    const activityMap: Record<string, number> = {};
    const nowTs = new Date();
    for (let i = 0; i < 30; i++) {
      const d = new Date(nowTs);
      d.setDate(d.getDate() - i);
      activityMap[d.toISOString().slice(0, 10)] = 0;
    }
    for (const a of audits) {
      const day = new Date(a.created_at).toISOString().slice(0, 10);
      if (day in activityMap) activityMap[day]++;
    }
    const dailyActivity = Object.entries(activityMap)
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // ── Per-platform score trends over time ───────────────────────────
    const ptMap: Record<string, Record<string, number[]>> = {
      chatgpt: {},
      perplexity: {},
      google_ai: {},
      claude: {},
    };
    for (const a of audits) {
      const day = new Date(a.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      const ps = a.platform_scores;
      if (ps && typeof ps === "object") {
        for (const [platform, aliases] of Object.entries(
          platformAliases,
        ) as Array<[keyof typeof platformAliases, string[]]>) {
          const val = aliases
            .map((alias) => Number((ps as Record<string, unknown>)[alias]))
            .find((n) => Number.isFinite(n));
          if (val !== undefined) {
            if (!ptMap[platform][day]) ptMap[platform][day] = [];
            ptMap[platform][day].push(val);
          }
        }
      }
    }
    const allTrendDates: string[] = [
      ...new Set<string>(
        audits.map((a) =>
          new Date(String((a as { created_at?: unknown }).created_at ?? ""))
            .toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            }),
        ),
      ),
    ].sort((a: string, b: string) => new Date(a).getTime() - new Date(b).getTime());

    const platformTrends = allTrendDates.map((date) => {
      const pt: Record<string, number | string | null> = { date };

      for (const platform of [
        "chatgpt",
        "perplexity",
        "google_ai",
        "claude",
      ] as const) {
        const vals = ptMap[platform][date] || [];

        pt[platform] = vals.length
          ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length)
          : null;
      }

      return pt;
    });

    // ── Consecutive-day streak (independent 30-day window, range-agnostic) ─
    // Uses a dedicated query so the range filter on `audits` never truncates it.
    // Grace period: if the user hasn't scanned yet today, the streak is still
    // alive , we start counting from yesterday instead of today.
    let streakDays = 0;
    {
      const streakResult = await pool.query(
        `SELECT DISTINCT DATE(created_at AT TIME ZONE 'UTC')::text AS day
         FROM audits
         WHERE user_id = $1
           AND created_at >= CURRENT_TIMESTAMP - INTERVAL '31 days'
         ORDER BY day DESC`,
        [userId],
      );
      const auditDaySet = new Set(
        streakResult.rows.map((r: any) => String(r.day)),
      );
      const todayUTC = new Date().toISOString().slice(0, 10);
      // Start from today if there's already an audit; otherwise yesterday (grace)
      const startOffset = auditDaySet.has(todayUTC) ? 0 : 1;
      const checkTs = new Date();
      for (let i = startOffset; i < 32; i++) {
        const d = new Date(checkTs);
        d.setUTCDate(d.getUTCDate() - i);
        const key = d.toISOString().slice(0, 10);
        if (auditDaySet.has(key)) streakDays++;
        else break;
      }
    }

    // ── Deterministic pipeline data (rule results + score snapshots) ──
    let deterministicData: Record<string, unknown> | null = null;
    try {
      // Average family scores across all user's audits
      const familyScoresResult = await pool.query(
        `SELECT
           s.family_scores
         FROM audit_score_snapshots s
         JOIN audits a ON a.id = s.audit_id
         WHERE a.user_id = $1
           AND ($2::int IS NULL OR a.created_at >= NOW() - ($2::int * INTERVAL '1 day'))
         ORDER BY s.created_at DESC
         LIMIT 100`,
        [userId, days],
      );

      const familyScoresList = familyScoresResult.rows
        .map((r) =>
          typeof r.family_scores === "string"
            ? JSON.parse(r.family_scores)
            : r.family_scores,
        )
        .filter(Boolean);

      const avgFamilyScores: Record<string, number> = {};
      if (familyScoresList.length > 0) {
        const families = [
          "crawlability",
          "indexability",
          "renderability",
          "metadata",
          "schema",
          "entity",
          "content",
          "citation",
          "trust",
        ];
        for (const f of families) {
          const vals = familyScoresList
            .map((s: Record<string, number>) => s[f])
            .filter((v: unknown) => typeof v === "number");
          avgFamilyScores[f] = vals.length
            ? Math.round(
              (vals.reduce((a: number, b: number) => a + b, 0) /
                vals.length) *
              10,
            ) / 10
            : 0;
        }
      }

      // Rule pass/fail rates
      const ruleStatsResult = await pool.query(
        `SELECT
           r.rule_id,
           r.title,
           r.family,
           r.severity,
           r.hard_blocker,
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE r.passed = true) AS pass_count,
           COUNT(*) FILTER (WHERE r.passed = false) AS fail_count
         FROM audit_rule_results r
         JOIN audits a ON a.id = r.audit_id
         WHERE a.user_id = $1
           AND ($2::int IS NULL OR a.created_at >= NOW() - ($2::int * INTERVAL '1 day'))
         GROUP BY r.rule_id, r.title, r.family, r.severity, r.hard_blocker
         ORDER BY fail_count DESC`,
        [userId, days],
      );

      const rulePassRates = ruleStatsResult.rows.map((r) => ({
        rule_id: r.rule_id,
        title: r.title,
        family: r.family,
        severity: r.severity,
        hard_blocker: r.hard_blocker,
        total: Number(r.total),
        pass_count: Number(r.pass_count),
        fail_count: Number(r.fail_count),
        pass_rate:
          Number(r.total) > 0
            ? Math.round((Number(r.pass_count) / Number(r.total)) * 100)
            : 0,
      }));

      // Hard blocker frequency
      const blockerResult = await pool.query(
        `SELECT
           COUNT(DISTINCT s.audit_id) FILTER (WHERE s.blocker_count > 0) AS audits_with_blockers,
           COUNT(DISTINCT s.audit_id) AS total_audits,
           AVG(s.blocker_count) AS avg_blockers
         FROM audit_score_snapshots s
         JOIN audits a ON a.id = s.audit_id
         WHERE a.user_id = $1
           AND ($2::int IS NULL OR a.created_at >= NOW() - ($2::int * INTERVAL '1 day'))`,
        [userId, days],
      );

      const blockerRow = blockerResult.rows[0];

      deterministicData = {
        avg_family_scores: avgFamilyScores,
        rule_pass_rates: rulePassRates,
        hard_blocker_stats: {
          audits_with_blockers: Number(blockerRow?.audits_with_blockers ?? 0),
          total_audits: Number(blockerRow?.total_audits ?? 0),
          avg_blockers_per_audit:
            Math.round(Number(blockerRow?.avg_blockers ?? 0) * 100) / 100,
        },
      };
    } catch (detErr: any) {
      console.warn(
        "[/api/analytics] Deterministic pipeline data query failed:",
        detErr?.message,
      );
    }

    // ── Recommendation analytics ────────────────────────────────────
    const recCategoryCounts: Record<string, number> = {};
    let totalRecommendations = 0;
    let auditsWithRecs = 0;
    for (const a of latestPerUrlAudits) {
      const recs = a.recommendations;
      if (Array.isArray(recs) && recs.length > 0) {
        auditsWithRecs++;
        totalRecommendations += recs.length;
        for (const r of recs) {
          const cat =
            typeof r === "object" && r?.category
              ? String(r.category)
              : "uncategorized";
          recCategoryCounts[cat] = (recCategoryCounts[cat] || 0) + 1;
        }
      }
    }
    const recommendationInsights = {
      total: totalRecommendations,
      avg_per_audit:
        auditsWithRecs > 0
          ? Math.round((totalRecommendations / auditsWithRecs) * 10) / 10
          : 0,
      top_categories: Object.entries(recCategoryCounts)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10)
        .map(([category, count]) => ({ category, count })),
    };

    // ── Schema markup adoption ───────────────────────────────────────
    let auditsWithSchema = 0;
    let totalJsonLd = 0;
    const schemaTypeCounts: Record<string, number> = {};
    for (const a of latestPerUrlAudits) {
      const sm = a.schema_markup;
      if (sm && typeof sm === "object") {
        const jsonLdCount = Number((sm as any).json_ld_count) || 0;
        if (jsonLdCount > 0) auditsWithSchema++;
        totalJsonLd += jsonLdCount;
        const types = (sm as any).types || (sm as any).schema_types;
        if (Array.isArray(types)) {
          for (const t of types) {
            const name = typeof t === "string" ? t : t?.type || t?.name;
            if (name)
              schemaTypeCounts[String(name)] =
                (schemaTypeCounts[String(name)] || 0) + 1;
          }
        }
      }
    }
    const schemaInsights = {
      coverage_pct:
        latestPerUrlAudits.length > 0
          ? Math.round((auditsWithSchema / latestPerUrlAudits.length) * 100)
          : 0,
      avg_json_ld:
        latestPerUrlAudits.length > 0
          ? Math.round((totalJsonLd / latestPerUrlAudits.length) * 10) / 10
          : 0,
      top_types: Object.entries(schemaTypeCounts)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 8)
        .map(([type, count]) => ({ type, count })),
    };

    // ── Content quality metrics ──────────────────────────────────────
    const wordCounts: number[] = [];
    let httpsCount = 0;
    const responseTimes: number[] = [];
    for (const a of latestPerUrlAudits) {
      const ca = a.content_analysis;
      if (ca && typeof ca === "object") {
        const wc = Number((ca as any).word_count);
        if (Number.isFinite(wc) && wc > 0) wordCounts.push(wc);
      }
      const ts = a.technical_signals;
      if (ts && typeof ts === "object") {
        if ((ts as any).https_enabled) httpsCount++;
        const rt = Number((ts as any).response_time_ms);
        if (Number.isFinite(rt) && rt > 0) responseTimes.push(rt);
      }
    }
    const contentAndTechInsights = {
      avg_word_count:
        wordCounts.length > 0
          ? Math.round(
            wordCounts.reduce((s, v) => s + v, 0) / wordCounts.length,
          )
          : 0,
      min_word_count: wordCounts.length > 0 ? Math.min(...wordCounts) : 0,
      max_word_count: wordCounts.length > 0 ? Math.max(...wordCounts) : 0,
      https_pct:
        latestPerUrlAudits.length > 0
          ? Math.round((httpsCount / latestPerUrlAudits.length) * 100)
          : 0,
      avg_response_time_ms:
        responseTimes.length > 0
          ? Math.round(
            responseTimes.reduce((s, v) => s + v, 0) / responseTimes.length,
          )
          : 0,
      fastest_response_ms:
        responseTimes.length > 0 ? Math.min(...responseTimes) : 0,
      slowest_response_ms:
        responseTimes.length > 0 ? Math.max(...responseTimes) : 0,
    };

    // ── Citation + evidence ledger metrics ───────────────────────────
    const citationCoverageScores: number[] = [];
    const authorityAlignmentScores: number[] = [];
    const answerPresenceScores: number[] = [];
    const derivedScores: number[] = [];
    const findingCounts: number[] = [];
    const ledgerEntryCounts: number[] = [];
    const evidenceCoverageScores: number[] = [];
    const evidenceIntegrityScores: number[] = [];
    const divergenceDeltas: number[] = [];
    let queriesTestedTotal = 0;
    let mentionsFoundTotal = 0;
    let rejectedClaimsTotal = 0;
    let auditsWithAnswerPresence = 0;
    let auditsWithBrag = 0;
    let auditsWithEvidenceSummary = 0;
    let offPageDominantCount = 0;

    for (const a of latestPerUrlAudits) {
      const answerPresence = a.answer_presence;
      if (answerPresence && typeof answerPresence === "object") {
        const citationCoverage = Number(
          (answerPresence as Record<string, unknown>).citation_coverage_score,
        );
        const authorityAlignment = Number(
          (answerPresence as Record<string, unknown>).authority_alignment_score,
        );
        const answerPresenceScore = Number(
          (answerPresence as Record<string, unknown>).answer_presence_score,
        );
        const queriesTested = Number(
          (answerPresence as Record<string, unknown>).queries_tested,
        );
        const mentionsFound = Number(
          (answerPresence as Record<string, unknown>).mentions_found,
        );

        if (Number.isFinite(citationCoverage)) citationCoverageScores.push(citationCoverage);
        if (Number.isFinite(authorityAlignment)) authorityAlignmentScores.push(authorityAlignment);
        if (Number.isFinite(answerPresenceScore)) answerPresenceScores.push(answerPresenceScore);
        if (Number.isFinite(queriesTested) && queriesTested > 0) {
          queriesTestedTotal += queriesTested;
          mentionsFoundTotal += Number.isFinite(mentionsFound) ? mentionsFound : 0;
        }
        auditsWithAnswerPresence += 1;
      }

      const evidenceSummary = a.recommendation_evidence_summary;
      if (evidenceSummary && typeof evidenceSummary === "object") {
        const coverage = Number(
          (evidenceSummary as Record<string, unknown>).evidence_coverage_percent,
        );
        const integrity = Number(
          (evidenceSummary as Record<string, unknown>).evidence_ref_integrity_percent,
        );
        if (Number.isFinite(coverage)) evidenceCoverageScores.push(coverage);
        if (Number.isFinite(integrity)) evidenceIntegrityScores.push(integrity);
        auditsWithEvidenceSummary += 1;
      }

      const bragValidation = a.brag_validation;
      if (bragValidation && typeof bragValidation === "object") {
        const derivedScore = Number(
          (bragValidation as Record<string, unknown>).derived_score,
        );
        const findingCount = Number(
          (bragValidation as Record<string, unknown>).finding_count,
        );
        const rejectedCount = Number(
          (bragValidation as Record<string, unknown>).rejected_count,
        );
        const citeLedger = (bragValidation as Record<string, unknown>).cite_ledger;

        if (Number.isFinite(derivedScore)) derivedScores.push(derivedScore);
        if (Number.isFinite(findingCount)) findingCounts.push(findingCount);
        if (Array.isArray(citeLedger)) ledgerEntryCounts.push(citeLedger.length);
        rejectedClaimsTotal += Number.isFinite(rejectedCount) ? rejectedCount : 0;
        auditsWithBrag += 1;
      }

      const citationDivergence = a.citation_divergence;
      if (citationDivergence && typeof citationDivergence === "object") {
        const delta = Number(
          (citationDivergence as Record<string, unknown>).divergence_delta,
        );
        const direction = String(
          (citationDivergence as Record<string, unknown>).direction || "",
        );
        if (Number.isFinite(delta)) divergenceDeltas.push(delta);
        if (direction === "off_page_dominant") offPageDominantCount += 1;
      }
    }

    const avgOrZero = (values: number[]) =>
      values.length > 0
        ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
        : 0;

    const citationAndEvidenceInsights = {
      audits_with_answer_presence: auditsWithAnswerPresence,
      avg_citation_coverage_score: avgOrZero(citationCoverageScores),
      avg_authority_alignment_score: avgOrZero(authorityAlignmentScores),
      avg_answer_presence_score: avgOrZero(answerPresenceScores),
      mention_rate_pct:
        queriesTestedTotal > 0
          ? Math.round((mentionsFoundTotal / queriesTestedTotal) * 1000) / 10
          : 0,
      audits_with_evidence_summary: auditsWithEvidenceSummary,
      avg_evidence_coverage_percent: avgOrZero(evidenceCoverageScores),
      avg_evidence_integrity_percent: avgOrZero(evidenceIntegrityScores),
      audits_with_cite_ledger: auditsWithBrag,
      avg_cite_ledger_entries: avgOrZero(ledgerEntryCounts),
      avg_validated_findings: avgOrZero(findingCounts),
      total_rejected_claims: rejectedClaimsTotal,
      // Denominator for mention_rate_pct, so a 0% rate with no queries tested
      // is not shown as a measured 0%.
      queries_tested_total: queriesTestedTotal,
      mentions_found_total: mentionsFoundTotal,
      avg_derived_score: avgOrZero(derivedScores),
      avg_divergence_delta: avgOrZero(divergenceDeltas),
      off_page_dominant_pct:
        auditsWithAnswerPresence > 0
          ? Math.round((offPageDominantCount / auditsWithAnswerPresence) * 1000) / 10
          : 0,
    };

    // ── NIST RMF trustworthiness metrics ────────────────────────────
    const nistTransparencyScores: number[] = [];
    const nistInterpretabilityScores: number[] = [];
    const nistReliabilityScores: number[] = [];
    const nistCompositeScores: number[] = [];
    const nistTrendBuckets = new Map<
      string,
      {
        transparency: number[];
        interpretability: number[];
        reliability: number[];
        composite: number[];
      }
    >();
    const remediationCounts = new Map<string, number>();
    let auditsWithNistProfile = 0;
    let lowTrustAudits = 0;

    for (const a of latestPerUrlAudits) {
      const nistProfile = a.nist_rmf_profile;
      if (!nistProfile || typeof nistProfile !== "object") continue;

      const transparency = Number(
        (nistProfile as Record<string, unknown>).transparency_score,
      );
      const interpretability = Number(
        (nistProfile as Record<string, unknown>).interpretability_score,
      );
      const reliability = Number(
        (nistProfile as Record<string, unknown>).reliability_score,
      );
      const composite = Number(
        (nistProfile as Record<string, unknown>).composite_trustworthiness_score,
      );

      if (
        !Number.isFinite(transparency) ||
        !Number.isFinite(interpretability) ||
        !Number.isFinite(reliability) ||
        !Number.isFinite(composite)
      ) {
        continue;
      }

      auditsWithNistProfile += 1;
      nistTransparencyScores.push(transparency);
      nistInterpretabilityScores.push(interpretability);
      nistReliabilityScores.push(reliability);
      nistCompositeScores.push(composite);
      if (composite < 60) lowTrustAudits += 1;

      const trendDate = new Date(a.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      const bucket = nistTrendBuckets.get(trendDate) || {
        transparency: [],
        interpretability: [],
        reliability: [],
        composite: [],
      };
      bucket.transparency.push(transparency);
      bucket.interpretability.push(interpretability);
      bucket.reliability.push(reliability);
      bucket.composite.push(composite);
      nistTrendBuckets.set(trendDate, bucket);

      const findings = (nistProfile as Record<string, unknown>).findings;
      if (Array.isArray(findings)) {
        for (const finding of findings) {
          if (!finding || typeof finding !== "object") continue;
          const action = String(
            (finding as Record<string, unknown>).remediation_action || "",
          ).trim();
          if (!action) continue;
          remediationCounts.set(action, (remediationCounts.get(action) || 0) + 1);
        }
      }
    }

    const averageOrZero = (values: number[]) =>
      values.length > 0
        ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
        : 0;

    const nistTrend = Array.from(nistTrendBuckets.entries())
      .map(([date, values]) => ({
        date,
        transparency: averageOrZero(values.transparency),
        interpretability: averageOrZero(values.interpretability),
        reliability: averageOrZero(values.reliability),
        composite: averageOrZero(values.composite),
      }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const nistRmfInsights = {
      audits_with_nist_profile: auditsWithNistProfile,
      avg_transparency_score: averageOrZero(nistTransparencyScores),
      avg_interpretability_score: averageOrZero(nistInterpretabilityScores),
      avg_reliability_score: averageOrZero(nistReliabilityScores),
      avg_composite_score: averageOrZero(nistCompositeScores),
      low_trust_audits: lowTrustAudits,
      trend: nistTrend,
      top_remediations: Array.from(remediationCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([action, count]) => ({ action, count })),
    };

    // ── Score stability / volatility per domain ──────────────────────
    const domainScoreSeries: Record<string, number[]> = {};
    for (const a of audits) {
      const key = toCanonicalUrlKey(a.url);
      const score = Number(a.visibility_score);
      if (Number.isFinite(score)) {
        if (!domainScoreSeries[key]) domainScoreSeries[key] = [];
        domainScoreSeries[key].push(score);
      }
    }
    const volatilityEntries = Object.entries(domainScoreSeries)
      .filter(([, scores]) => scores.length >= 2)
      .map(([key, scores]) => {
        const mean = scores.reduce((s, v) => s + v, 0) / scores.length;
        const variance =
          scores.reduce((s, v) => s + (v - mean) ** 2, 0) / scores.length;
        const stddev = Math.round(Math.sqrt(variance) * 10) / 10;
        const domain = (() => {
          try {
            return new URL(
              urlAggregateMap[key]?.representativeUrl || key,
            ).hostname.replace(/^www\./, "");
          } catch {
            return key;
          }
        })();
        return {
          domain,
          audits: scores.length,
          stddev,
          label: stddev < 5 ? "stable" : stddev < 15 ? "moderate" : "volatile",
        };
      })
      .sort((a, b) => b.stddev - a.stddev)
      .slice(0, 10);

    // ── Measured progress (all URLs, not the top-20 delta list) ─────────
    // Pages with 2+ stored audits: first vs latest score.
    let pagesWithHistory = 0;
    let pagesImproved = 0;
    let pagesDeclined = 0;
    let deltaSum = 0;
    for (const item of urlAggregates) {
      if (item.audits < 2) continue;
      const first = firstAuditPerUrl[item.canonicalKey];
      const firstVal = first ? Number(first.visibility_score) : NaN;
      const latestVal = Number(item.latestAudit.visibility_score);
      if (!Number.isFinite(firstVal) || !Number.isFinite(latestVal)) continue;
      pagesWithHistory += 1;
      deltaSum += latestVal - firstVal;
      if (latestVal > firstVal) pagesImproved += 1;
      else if (latestVal < firstVal) pagesDeclined += 1;
    }
    // Raw means (display rounding is the client's job).
    const avgScoreChange =
      pagesWithHistory > 0 ? deltaSum / pagesWithHistory : null;

    // Repeat audits: stored audits of a page that had been audited before.
    const repeatAudits = Math.max(0, audits.length - urlAggregates.length);

    // Change this week: for pages re-audited in the last 7 days, latest score
    // minus the last score recorded before those 7 days.
    const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const lastBeforeWeek: Record<string, number> = {};
    const latestInWeek: Record<string, number> = {};
    for (const a of audits) {
      const score = Number(a.visibility_score);
      if (!Number.isFinite(score)) continue;
      const key = toCanonicalUrlKey(a.url);
      const ts = new Date(a.created_at).getTime();
      // audits are ordered by created_at ASC, so the last write wins.
      if (ts < weekCutoff) lastBeforeWeek[key] = score;
      else latestInWeek[key] = score;
    }
    const weekDeltas = Object.keys(latestInWeek)
      .filter((key) => key in lastBeforeWeek)
      .map((key) => latestInWeek[key] - lastBeforeWeek[key]);
    const weekScoreChange =
      weekDeltas.length > 0
        ? weekDeltas.reduce((sum, v) => sum + v, 0) / weekDeltas.length
        : null;

    // Fixes applied: Score Fix pull requests the user approved or merged.
    let fixesApplied: number | null = null;
    try {
      const fixesResult = await pool.query(
        `SELECT COUNT(*)::int AS n
           FROM auto_score_fix_jobs
          WHERE user_id = $1
            AND (status = 'approved' OR github_pr_merged_at IS NOT NULL)`,
        [userId],
      );
      fixesApplied = Number(fixesResult.rows[0]?.n || 0);
    } catch (fixErr: any) {
      console.warn("[/api/analytics] fixes applied query failed:", fixErr?.message);
    }

    const latestAuditUrl = latestPerUrlAudits.length
      ? String(latestPerUrlAudits[latestPerUrlAudits.length - 1].url || "")
      : null;

    return res.json({
      success: true,
      data: {
        summary: {
          // Lifetime audits completed (see lifetimeAuditCount above).
          total_audits: Math.max(lifetimeAuditCount, audits.length),
          audits_stored: storedAuditCount,
          audits_in_range: audits.length,
          total_scans: lifetimeScanCount || lifetimeScans || audits.length,
          latest_url: latestAuditUrl,
          pages_with_history: pagesWithHistory,
          pages_improved: pagesImproved,
          pages_declined: pagesDeclined,
          avg_score_change: avgScoreChange,
          week_score_change: weekScoreChange,
          week_pages_compared: weekDeltas.length,
          repeat_audits: repeatAudits,
          fixes_applied: fixesApplied,
          scored_urls: latestPerUrlAudits.length,
          avg_score: avgScore,
          best_score: bestScore,
          worst_score: worstScore,
          latest_score: latestScore,
          urls_audited: latestPerUrlAudits.length,
          streak_days: streakDays,
          total_passes: Object.values(seoDiagnosticsSummary).reduce(
            (s, v) => s + v.pass,
            0,
          ),
          total_warns: Object.values(seoDiagnosticsSummary).reduce(
            (s, v) => s + v.warn,
            0,
          ),
          total_fails: Object.values(seoDiagnosticsSummary).reduce(
            (s, v) => s + v.fail,
            0,
          ),
        },
        score_history: scoreHistory,
        platform_averages: platformAverages,
        category_averages: categoryAverages,
        seo_diagnostics_summary: seoDiagnosticsSummary,
        score_distribution: scoreDistribution,
        improvement_deltas: improvementDeltas,
        daily_activity: dailyActivity,
        platform_trends: platformTrends,
        url_breakdown: urlBreakdown,
        url_breakdown_total: urlBreakdownAll.length,
        url_breakdown_truncated: urlBreakdownAll.length > urlBreakdown.length,
        url_breakdown_limit: 100,
        deterministic_pipeline: deterministicData,
        recommendation_insights: recommendationInsights,
        schema_insights: schemaInsights,
        content_and_tech: contentAndTechInsights,
        citation_and_evidence_insights: citationAndEvidenceInsights,
        score_volatility: volatilityEntries,
        nist_rmf_insights: nistRmfInsights,
        range_days: days,
        range_key: range,
      },
    });
  } catch (err: any) {
    console.error("[/api/analytics]", err.message);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load analytics" });
  }
});

// ── Mini analytics - requires alignment+ tier ─────────────────────
app.get(
  "/api/analytics/mini",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id || (req as any).userId;
      const pool = getPool();

      const result = await pool.query(
        `SELECT
         visibility_score,
         url,
         created_at,
         result->'ai_platform_scores' AS platform_scores
       FROM audits
       WHERE user_id = $1
       ORDER BY created_at ASC
       LIMIT 200`,
        [userId],
      );
      const rows = result.rows;

      const scores = rows
        .map((r) => Number(r.visibility_score))
        .filter((s) => !isNaN(s));
      const totalScans = rows.length;
      const avgScore = scores.length
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0;
      const bestScore = scores.length ? Math.max(...scores) : 0;
      const latestScore = scores.length ? scores[scores.length - 1] : 0;
      const firstScore = scores.length ? scores[0] : 0;
      const trendDelta = scores.length >= 2 ? latestScore - firstScore : 0;

      // Deduplicated trend for chart (last 30 unique points max)
      const trendPts = rows.slice(-50).map((r) => ({
        date: new Date(r.created_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
        score: Number(r.visibility_score),
        url: (() => {
          try {
            return new URL(r.url).hostname.replace(/^www\./, "");
          } catch {
            return r.url;
          }
        })(),
        chatgpt: (() => {
          try {
            const ps = r.platform_scores;
            return ps ? Number((ps as any).chatgpt) || null : null;
          } catch {
            return null;
          }
        })(),
        perplexity: (() => {
          try {
            const ps = r.platform_scores;
            return ps ? Number((ps as any).perplexity) || null : null;
          } catch {
            return null;
          }
        })(),
        google_ai: (() => {
          try {
            const ps = r.platform_scores;
            return ps
              ? Number((ps as any).google_ai ?? (ps as any).gemini_ai) || null
              : null;
          } catch {
            return null;
          }
        })(),
        claude: (() => {
          try {
            const ps = r.platform_scores;
            return ps ? Number((ps as any).claude) || null : null;
          } catch {
            return null;
          }
        })(),
      }));

      // Score distribution
      const dist: Record<string, number> = {
        "0–20": 0,
        "21–40": 0,
        "41–60": 0,
        "61–80": 0,
        "81–100": 0,
      };
      for (const s of scores) {
        if (s <= 20) dist["0–20"]++;
        else if (s <= 40) dist["21–40"]++;
        else if (s <= 60) dist["41–60"]++;
        else if (s <= 80) dist["61–80"]++;
        else dist["81–100"]++;
      }

      return res.json({
        success: true,
        data: {
          total_scans: totalScans,
          avg_score: avgScore,
          best_score: bestScore,
          latest_score: latestScore,
          trend_delta: trendDelta,
          trend: trendPts,
          distribution: Object.entries(dist).map(([bucket, count]) => ({
            bucket,
            count,
          })),
        },
      });
    } catch (err: any) {
      console.error("[/api/analytics/mini]", err.message);
      return res
        .status(500)
        .json({ success: false, error: "Failed to load mini analytics" });
    }
  },
);

app.get(
  "/api/analytics/domains.csv",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id || (req as any).userId;
      const range = (req.query.range as string) || "all";
      const days =
        range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
      const pool = getPool();

      const historyResult = await pool.query(
        `SELECT
         url,
         visibility_score,
         created_at
       FROM audits
       WHERE user_id = $1
         AND ($2::int IS NULL OR created_at >= NOW() - ($2::int * INTERVAL '1 day'))
       ORDER BY created_at ASC`,
        [userId, days],
      );

      const audits = historyResult.rows as Array<{
        url: string;
        visibility_score: number | string;
        created_at: string;
      }>;

      const toCanonicalUrlKey = (rawUrl: string): string => {
        try {
          const parsed = new URL(rawUrl);
          const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
          const normalizedPath = parsed.pathname.replace(/\/+$/, "") || "/";
          const port = parsed.port;
          const isDefaultPort =
            !port ||
            (parsed.protocol === "https:" && port === "443") ||
            (parsed.protocol === "http:" && port === "80");
          const normalizedPort = isDefaultPort ? "" : `:${port}`;
          return `${hostname}${normalizedPort}${normalizedPath}`;
        } catch {
          return (
            rawUrl
              .trim()
              .toLowerCase()
              .replace(/^https?:\/\//, "")
              .replace(/^www\./, "")
              .split("#")[0]
              .split("?")[0]
              .replace(/\/+$/, "") || "/"
          );
        }
      };

      const urlMap: Record<
        string,
        {
          url: string;
          audits: number;
          latestScore: number | null;
          bestScore: number | null;
          latestAt: number;
        }
      > = {};

      for (const audit of audits) {
        const key = toCanonicalUrlKey(audit.url);
        const score = Number(audit.visibility_score);
        const createdAt = new Date(audit.created_at).getTime();
        const safeScore = isNaN(score) ? null : score;

        if (!urlMap[key]) {
          urlMap[key] = {
            url: audit.url,
            audits: 1,
            latestScore: safeScore,
            bestScore: safeScore,
            latestAt: createdAt,
          };
          continue;
        }

        const aggregate = urlMap[key];
        aggregate.audits += 1;

        if (createdAt > aggregate.latestAt) {
          aggregate.latestAt = createdAt;
          aggregate.latestScore = safeScore;
          aggregate.url = audit.url;
        }

        if (
          safeScore !== null &&
          (aggregate.bestScore === null || safeScore > aggregate.bestScore)
        ) {
          aggregate.bestScore = safeScore;
        }
      }

      const rows = Object.values(urlMap)
        .map((item) => {
          const canonicalAvg =
            item.latestScore !== null && item.bestScore !== null
              ? Math.round(((item.latestScore + item.bestScore) / 2) * 10) / 10
              : (item.latestScore ?? item.bestScore);
          const domain = (() => {
            try {
              return new URL(item.url).hostname;
            } catch {
              return item.url;
            }
          })();
          return {
            url: item.url,
            domain,
            audits: item.audits,
            latest_score: item.latestScore,
            best_score: item.bestScore,
            avg_score: canonicalAvg,
          };
        })
        .sort((a, b) => {
          return (b.latest_score ?? 0) - (a.latest_score ?? 0);
        });

      const escapeCsv = (value: unknown) => {
        const raw = value === null || value === undefined ? "" : String(value);
        if (/[",\n]/.test(raw)) {
          return `"${raw.replace(/"/g, '""')}"`;
        }
        return raw;
      };

      const header = [
        "rank",
        "domain",
        "url",
        "audits",
        "latest_score",
        "best_score",
        "avg_score",
      ];
      const lines = [header.join(",")];
      rows.forEach((row, index) => {
        lines.push(
          [
            index + 1,
            row.domain,
            row.url,
            row.audits,
            row.latest_score ?? "",
            row.best_score ?? "",
            row.avg_score ?? "",
          ]
            .map(escapeCsv)
            .join(","),
        );
      });

      const csv = lines.join("\n");
      const stamp = new Date().toISOString().slice(0, 10);

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename=aivis-analytics-domains-${range}-${stamp}.csv`,
      );
      return res.status(200).send(csv);
    } catch (err: any) {
      console.error("[/api/analytics/domains.csv]", err.message);
      return res.status(500).json({
        success: false,
        error: "Failed to export analytics domains CSV",
      });
    }
  },
);

app.get(
  "/api/analytics/platform-metrics",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const rowsResult = await pool.query(
        `WITH windows AS (
         SELECT * FROM (VALUES
           ('1h',   '1 hour'),
           ('24h',  '24 hours'),
           ('7d',   '7 days'),
           ('30d',  '30 days'),
           ('90d',  '90 days'),
           ('180d', '180 days'),
           ('365d', '365 days')
         ) AS w(key, interval_text)
       )
       SELECT
         w.key,
         w.interval_text,
         COUNT(a.*)::int AS analyses_ran,
         COUNT(DISTINCT a.user_id)::int AS active_members,
         COUNT(*) FILTER (WHERE COALESCE(u.tier, 'observer') = 'observer')::int AS free_member_analyses,
         -- elevated_analyses counts ALL non-observer-tier users (includes manually
         -- upgraded, admin-set tiers, not just Stripe-verified subscribers)
         COUNT(*) FILTER (WHERE COALESCE(u.tier, 'observer') <> 'observer')::int AS paid_member_analyses,
         COUNT(DISTINCT CASE WHEN COALESCE(u.tier, 'observer') = 'observer' THEN a.user_id END)::int AS free_active_members,
         COUNT(DISTINCT CASE WHEN COALESCE(u.tier, 'observer') <> 'observer' THEN a.user_id END)::int AS paid_active_members,
         COALESCE(ROUND(AVG(a.visibility_score)::numeric, 1), 0)::float AS avg_visibility_score,
         (
           SELECT COUNT(*)::int
           FROM user_sessions s
           WHERE s.created_at >= NOW() - (w.interval_text)::interval
         ) AS session_traffic
       FROM windows w
       LEFT JOIN audits a ON a.created_at >= NOW() - (w.interval_text)::interval
       LEFT JOIN users u ON u.id = a.user_id
       GROUP BY w.key, w.interval_text
       ORDER BY CASE w.key
         WHEN '1h' THEN 1
         WHEN '24h' THEN 2
         WHEN '7d' THEN 3
         WHEN '30d' THEN 4
         WHEN '90d' THEN 5
         WHEN '180d' THEN 6
         WHEN '365d' THEN 7
         ELSE 999
       END`,
      );

      const totalsResult = await pool.query(
        `SELECT
         COUNT(*)::int AS total_members,
         COUNT(*) FILTER (WHERE COALESCE(is_test, FALSE) = FALSE)::int AS real_members,
         COUNT(*) FILTER (WHERE COALESCE(is_test, FALSE) = TRUE)::int AS test_members,
         COUNT(*) FILTER (WHERE COALESCE(tier, 'observer') = 'observer')::int AS free_members,
         COUNT(*) FILTER (WHERE COALESCE(tier, 'observer') <> 'observer')::int AS elevated_members,
         COUNT(*) FILTER (WHERE COALESCE(tier, 'observer') <> 'observer' AND EXISTS (
           SELECT 1 FROM payments p WHERE p.user_id = users.id AND p.status = 'completed' AND p.stripe_subscription_id IS NOT NULL
         ))::int AS stripe_paid_members
       FROM users`,
      );

      return res.json({
        success: true,
        data: {
          traffic_proxy: "session_traffic_from_user_sessions",
          timeframe_metrics: rowsResult.rows,
          membership_totals: totalsResult.rows[0] || {
            total_members: 0,
            real_members: 0,
            test_members: 0,
            free_members: 0,
            elevated_members: 0,
            stripe_paid_members: 0,
          },
        },
      });
    } catch (err: any) {
      // Graceful degradation if analytics meta tables (users/user_sessions) are missing
      const code = err?.code;
      const message = String(err?.message || "").toLowerCase();
      const isUndefinedTable =
        code === "42P01" ||
        message.includes('relation "users"') ||
        message.includes('relation "user_sessions"');

      if (isUndefinedTable) {
        console.error(
          "[/api/analytics/platform-metrics] Missing analytics meta tables",
        );
        return res.status(500).json({
          success: false,
          error: "Analytics meta tables are unavailable",
          code: "ANALYTICS_META_TABLES_UNAVAILABLE",
        });
      }

      console.error("[/api/analytics/platform-metrics]", err.message);
      return res
        .status(500)
        .json({ success: false, error: "Failed to load platform metrics" });
    }
  },
);

app.get("/api/contacts", authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).userId;
    const range = (req.query.range as string) || "30d";
    const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
    const maxScore = req.query.max_score ? Number(req.query.max_score) : 74;

    const pool = getPool();
    const rows = await pool.query(
      `SELECT url, visibility_score, result->>'html' AS html
       FROM audits
       WHERE user_id = $1
         AND created_at >= NOW() - make_interval(days => $2)
         AND visibility_score <= $3`,
      [userId, days, maxScore],
    );

    const map: Map<
      string,
      {
        url: string;
        latest_score: number;
        emails: Set<string>;
        phones: Set<string>;
      }
    > = new Map();

    for (const r of rows.rows) {
      const url: string = r.url;
      const score: number = Number(r.visibility_score) || 0;
      const html: string = r.html || "";
      const { emails, phones } = extractContactsFromHtml(html);
      if (!map.has(url))
        map.set(url, {
          url,
          latest_score: score,
          emails: new Set(),
          phones: new Set(),
        });

      const entry = map.get(url)!;
      entry.latest_score = Math.max(entry.latest_score, score);
      for (const e of emails) entry.emails.add(e);
      for (const p of phones) entry.phones.add(p);
    }

    const contacts = Array.from(map.values()).map((e) => ({
      url: e.url,
      latest_score: e.latest_score,
      emails: Array.from(e.emails),
      phones: Array.from(e.phones),
    }));

    return res.json({
      success: true,
      data: { contacts, range_days: days, max_score: maxScore },
    });
  } catch (err: any) {
    console.error("[/api/contacts]", err.message);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load contacts" });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Health check with caching (5s) to prevent polling storms
// ─────────────────────────────────────────────────────────────────────────────
const DEPLOY_VERSION = "2026-03-19_credit-gate-fix";
const RUNTIME_BOOT_VERSION = "aivis-runtime-2026-08-01-model-routing-v2";

interface HealthCacheEntry {
  timestamp: number;
  data: any;
}

let healthCache: HealthCacheEntry | null = null;
const HEALTH_CACHE_TTL_MS = 5000; // Cache for 5 seconds

async function computeHealthStatus() {
  const exposeInternalHealth =
    NODE_ENV !== "production" ||
    ["1", "true", "yes", "on"].includes(
      String(process.env.EXPOSE_INTERNAL_HEALTH || "")
        .trim()
        .toLowerCase(),
    );

  let dbOk = false;
  let dbError: string | null = null;

  // Check database with 1.5 second timeout - fail fast
  try {
    const pool = getPool();
    const dbController = new AbortController();
    const dbTimeout = setTimeout(() => dbController.abort(), 1500);

    try {
      await pool.query("SELECT 1");
      dbOk = true;
    } finally {
      clearTimeout(dbTimeout);
    }
  } catch (error: any) {
    dbError = error?.message || "Database unreachable";
  }

  // Check Python service with 1 second timeout
  let pythonOk = false;
  try {
    const pythonController = new AbortController();
    const pythonTimeout = setTimeout(() => pythonController.abort(), 1000);

    try {
      pythonOk = await isPythonServiceAvailable();
    } finally {
      clearTimeout(pythonTimeout);
    }
  } catch {
    pythonOk = false;
  }

  const status = dbOk ? "healthy" : "degraded";
  return {
    success: true,
    status,
    ready: dbOk,
    timestamp: new Date().toISOString(),
    environment: NODE_ENV,
    version: "1.0.0",
    deploy: DEPLOY_VERSION,
    uptime: process.uptime(),
    db: dbOk ? "connected" : "unreachable",
    db_error: exposeInternalHealth ? (dbOk ? null : dbError) : undefined,
    python_deep_analysis: pythonOk ? "connected" : "unavailable",
    api_keys: exposeInternalHealth
      ? {
        openrouter: !!(
          process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY
        ),
        exa: !!process.env.EXA_API_KEY,
        deepseek: !!process.env.DEEPSEEK_API_KEY,
        urlscan: !!process.env.URLSCAN_API_KEY,
      }
      : undefined,
    memory: {
      used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
    },
  };
}

app.get(
  "/api/health",
  ipRateLimit({ maxRequests: 60, windowMs: 60_000 }),
  async (_req, res) => {
    // Overall timeout: 1.8 seconds to complete entire request
    const healthController = new AbortController();
    const overallTimeout = setTimeout(() => {
      healthController.abort();
      if (!res.headersSent) {
        res.status(200).json({
          success: true,
          status: "timeout",
          ready: false,
          timestamp: new Date().toISOString(),
          db: "unreachable",
          python_deep_analysis: "unreachable",
        });
      }
    }, 1800);

    try {
      // Check cache first
      if (
        healthCache &&
        new Date().getTime() - healthCache.timestamp < HEALTH_CACHE_TTL_MS
      ) {
        clearTimeout(overallTimeout);
        res.set("X-Health-Cache", "HIT");
        return res.status(200).json(healthCache.data);
      }

      // Cache miss - compute and store
      const data = await computeHealthStatus();
      clearTimeout(overallTimeout);
      healthCache = { timestamp: new Date().getTime(), data };
      res.set("X-Health-Cache", "MISS");
      return res.status(200).json(data);
    } catch (err) {
      clearTimeout(overallTimeout);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          status: "error",
          ready: false,
          timestamp: new Date().toISOString(),
          error: (err as any)?.message || "Health check error",
        });
      }
    }
  },
);

app.get(
  "/api/health/workers",
  ipRateLimit({ maxRequests: 120, windowMs: 60_000 }),
  async (_req, res) => {
    const runtime = buildAuditWorkerRuntimeStatus();
    const redisAvailable = Boolean(getRedis());
    const queueCoreEnabled = runtime.queueWorkersExpectedHere && redisAvailable;
    const status =
      runtime.auditWorkersStatus === "ok"
        ? "healthy"
        : runtime.auditWorkersStatus === "skipped"
          ? "degraded"
          : "unhealthy";

    const citationProbeChain = getCitationProbeChainHealth();
    const probeChainOpenCount = citationProbeChain.filter((m) => m.circuitOpen).length;

    return res.status(runtime.auditWorkersStatus === "unavailable" ? 503 : 200).json({
      success: runtime.auditWorkersStatus !== "unavailable",
      status,
      observed_at: new Date().toISOString(),
      worker_role: runtime.role,
      worker_components: runtime.workerComponents,
      redis_available: redisAvailable,
      queue_core_workers_enabled: queueCoreEnabled,
      audit_worker: runtime.auditWorkersStatus,
      execution_mode: runtime.strictProductionMode ? "strict" : "fallback",
      citation_probe_chain: {
        models: citationProbeChain.length,
        circuits_open: probeChainOpenCount,
        healthy: probeChainOpenCount < Math.ceil(citationProbeChain.length / 2),
        chain: citationProbeChain,
      },
    });
  },
);

app.get(
  "/healthz",
  ipRateLimit({ maxRequests: 60, windowMs: 60_000 }),
  async (_req, res) => {
    let dbState = "unreachable";
    let redisState = "unavailable";

    try {
      const pool = getPool();
      await pool.query("SELECT 1");
      dbState = "connected";
    } catch {
      dbState = "unreachable";
    }

    try {
      const redis = getRedis();
      redisState = redis ? "connected" : "unavailable";
    } catch {
      redisState = "unavailable";
    }

    const healthRawRole = String(process.env.WORKER_ROLE || "web").trim().toLowerCase();
    const healthWorkerRole = healthRawRole === "api" ? "web" : healthRawRole;
    const healthRunBg =
      ["1", "true", "yes", "on"].includes(String(process.env.RUN_BACKGROUND_LOOPS || "").trim().toLowerCase()) ||
      ["1", "true", "yes", "on"].includes(String(process.env.RUN_WORKERS || "").trim().toLowerCase());
    const healthEnableQueue = ["1", "true", "yes", "on"].includes(String(process.env.ENABLE_QUEUE || "").trim().toLowerCase()) || ["1", "true", "yes", "on"].includes(String(process.env.ENABLE_AUDIT_WORKER || "").trim().toLowerCase());
    const healthRunQueue = healthRunBg && (healthWorkerRole === "queue" || healthWorkerRole === "audit" || healthWorkerRole === "all" || healthEnableQueue);
    const healthRunAutomation = healthRunBg && healthWorkerRole === "automation";
    const healthRunFix = healthRunBg && healthWorkerRole === "fix";

    return res.status(200).json({
      ok: dbState === "connected",
      timestamp: new Date().toISOString(),
      redis: redisState,
      db: dbState,
      workers: {
        role: healthWorkerRole,
        queue_workers: healthRunQueue ? "active" : "disabled",
        automation_loops: healthRunAutomation ? "active" : "disabled",
        fix_worker: healthRunFix ? "active" : "disabled",
        pr_worker: healthRunFix ? "active" : "disabled",
      },
    });
  },
);

app.get(
  "/api/ready",
  ipRateLimit({ maxRequests: 60, windowMs: 60_000 }),
  async (_req, res) => {
    try {
      const pool = getPool();
      await pool.query("SELECT 1");
      return res.status(200).json({
        success: true,
        status: "ready",
        timestamp: new Date().toISOString(),
      });
    } catch (error: any) {
      return res.status(503).json({
        success: false,
        status: "not_ready",
        error: error?.message || "Database check failed",
        timestamp: new Date().toISOString(),
      });
    }
  },
);

// ── Public benchmark aggregates (anonymised, no auth) ─────────────────────
const PUBLIC_BENCHMARK_CACHE_TTL_MS = 45_000;
let publicBenchmarkCache:
  | { expiresAt: number; payload: unknown }
  | null = null;

app.get(
  "/api/public/benchmarks",
  ipRateLimit({ maxRequests: 12, windowMs: 60_000 }),
  async (_req: Request, res: Response) => {
    const now = Date.now();
    if (publicBenchmarkCache && publicBenchmarkCache.expiresAt > now) {
      res.setHeader("Cache-Control", "public, max-age=20, s-maxage=45, stale-while-revalidate=90");
      return res.json(publicBenchmarkCache.payload);
    }

    try {
      const payload = await getPublicBenchmarkPayload(new Date().toISOString());

      publicBenchmarkCache = {
        expiresAt: now + PUBLIC_BENCHMARK_CACHE_TTL_MS,
        payload,
      };
      res.setHeader("Cache-Control", "public, max-age=20, s-maxage=45, stale-while-revalidate=90");
      res.json(payload);
    } catch (err: any) {
      console.error(
        "[benchmarks] Public benchmark query failed:",
        err?.message,
      );
      res
        .status(500)
        .json({ success: false, error: "Benchmark data unavailable" });
    }
  },
);

// ── Leaderboard endpoint (anonymised) ───────────────────────────────────
app.get(
  "/api/benchmarks/leaderboard",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const niche = typeof req.query.niche === 'string' ? req.query.niche : null;
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

      const params: any[] = [];
      let where = "WHERE status = 'completed' AND (result->>'visibility_score')::int IS NOT NULL";
      if (niche) {
        params.push(`%${niche}%`);
        where += ` AND (result->>'niche') ILIKE $${params.length}`;
      }

      params.push(limit);
      // Unauthenticated and labelled anonymised: it read every tenant's audits
      // and returned their URL, page title and domain, so anyone could list
      // which sites AiVIS customers audited. Only rank, score and niche now.
      const sql = `
            SELECT
              ROW_NUMBER() OVER (ORDER BY (result->>'visibility_score')::int DESC NULLS LAST)::int AS rank,
              (result->>'visibility_score')::int AS score,
              result->>'niche' AS niche
            FROM audits
            ${where}
            ORDER BY score DESC NULLS LAST
            LIMIT $${params.length}
          `;

      const { rows } = await pool.query(sql, params);
      res.json({ success: true, leaderboard: rows });
    } catch (err: any) {
      console.error('[benchmarks] leaderboard error', err?.message);
      res.status(500).json({ success: false, error: 'Leaderboard unavailable' });
    }
  },
);

// ── Distribution endpoint (bucket counts) ───────────────────────────────
app.get(
  "/api/benchmarks/distribution",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const niche = typeof req.query.niche === 'string' ? req.query.niche : null;
      const params: any[] = [];
      let where = "WHERE status = 'completed' AND (result->>'visibility_score')::int IS NOT NULL";
      if (niche) {
        params.push(`%${niche}%`);
        where += ` AND (result->>'niche') ILIKE $${params.length}`;
      }

      const sql = `
            SELECT
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE (result->>'visibility_score')::int < 30)::int AS bucket_0_29,
              COUNT(*) FILTER (WHERE (result->>'visibility_score')::int >= 30 AND (result->>'visibility_score')::int < 50)::int AS bucket_30_49,
              COUNT(*) FILTER (WHERE (result->>'visibility_score')::int >= 50 AND (result->>'visibility_score')::int < 70)::int AS bucket_50_69,
              COUNT(*) FILTER (WHERE (result->>'visibility_score')::int >= 70)::int AS bucket_70_plus
            FROM audits
            ${where}
          `;

      const { rows } = await pool.query(sql, params);
      const row = rows[0] || {};
      res.json({
        success: true,
        distribution: {
          total: Number(row.total || 0),
          '0-29': Number(row.bucket_0_29 || 0),
          '30-49': Number(row.bucket_30_49 || 0),
          '50-69': Number(row.bucket_50_69 || 0),
          '70+': Number(row.bucket_70_plus || 0),
        },
      });
    } catch (err: any) {
      console.error('[benchmarks] distribution error', err?.message);
      res.status(500).json({ success: false, error: 'Distribution unavailable' });
    }
  },
);

// ── Cohort management (auth + feature gated) ─────────────────────────────
app.post(
  "/api/benchmarks/cohorts",
  authRequired,
  requireFeature('industryBenchmarks'),
  attachEntitlements,
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const userId = (req as any).userId as string;
      const { name, description, urls } = req.body || {};
      if (!name || !Array.isArray(urls) || urls.length === 0) {
        return res.status(400).json({ success: false, error: 'Missing name or urls' });
      }

      // Ensure cohorts table exists
      await pool.query(
        `
        CREATE TABLE IF NOT EXISTS benchmark_cohorts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          urls JSONB,
          filters JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      );

      // Accept either explicit URL snapshot or a filters object for re-computation
      const filters = req.body?.filters ?? null;
      let insert;
      if (filters && typeof filters === 'object') {
        insert = await pool.query(
          `INSERT INTO benchmark_cohorts (user_id, name, description, filters) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
          [userId, name, description || null, JSON.stringify(filters)],
        );
      } else {
        insert = await pool.query(
          `INSERT INTO benchmark_cohorts (user_id, name, description, urls) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
          [userId, name, description || null, JSON.stringify(urls || [])],
        );
      }

      res.json({ success: true, cohort: { id: insert.rows[0].id, created_at: insert.rows[0].created_at } });
    } catch (err: any) {
      console.error('[benchmarks] create cohort error', err?.message);
      res.status(500).json({ success: false, error: 'Failed to create cohort' });
    }
  },
);

app.get(
  "/api/benchmarks/cohorts",
  authRequired,
  ipRateLimit({ maxRequests: 60, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const userId = (req as any).userId as string;
      await pool.query(
        `
        CREATE TABLE IF NOT EXISTS benchmark_cohorts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          urls JSONB,
          filters JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      );

      const { rows } = await pool.query(`SELECT id, name, description, urls, filters, created_at FROM benchmark_cohorts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [userId]);
      res.json({ success: true, cohorts: rows });
    } catch (err: any) {
      console.error('[benchmarks] list cohorts error', err?.message);
      res.status(500).json({ success: false, error: 'Failed to list cohorts' });
    }
  },
);

// Delete cohort (auth + ownership)
app.delete(
  "/api/benchmarks/cohorts/:id",
  authRequired,
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const userId = (req as any).userId as string;
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ success: false, error: 'Missing id' });
      const { rows } = await pool.query('SELECT user_id FROM benchmark_cohorts WHERE id = $1 LIMIT 1', [id]);
      if (!rows[0]) return res.status(404).json({ success: false, error: 'Not found' });
      if (String(rows[0].user_id) !== String(userId)) return res.status(403).json({ success: false, error: 'Forbidden' });
      await pool.query('DELETE FROM benchmark_cohorts WHERE id = $1', [id]);
      return res.json({ success: true });
    } catch (err: any) {
      console.error('[benchmarks] delete cohort error', err?.message);
      return res.status(500).json({ success: false, error: 'Failed to delete' });
    }
  },
);

// ── Export cohort as CSV (auth + export feature) ─────────────────────────
app.get(
  "/api/benchmarks/export",
  authRequired,
  requireFeature('exports'),
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const userId = (req as any).userId as string;
      const cohortId = String(req.query.cohortId || '');
      if (!cohortId) return res.status(400).json({ success: false, error: 'Missing cohortId' });

      await pool.query(
        `
        CREATE TABLE IF NOT EXISTS benchmark_cohorts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          urls JSONB,
          filters JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
      );

      const cohortRes = await pool.query(`SELECT id, user_id, name, urls, filters FROM benchmark_cohorts WHERE id = $1 LIMIT 1`, [cohortId]);
      const cohort = cohortRes.rows[0];
      if (!cohort) return res.status(404).json({ success: false, error: 'Cohort not found' });
      if (String(cohort.user_id) !== String(userId)) return res.status(403).json({ success: false, error: 'Forbidden' });

      // If cohort has filters, recompute matching URLs on demand
      let rowsRes;
      if (cohort.filters) {
        // Accept simple filter fields: niche, min_score, max_score, domain_like, recent_days, limit
        const f = cohort.filters as any;
        const params: any[] = [];
        // Only audits the caller can access: the cohort export lists URLs and
        // titles, and the filter form used to match every tenant's audits.
        params.push(userId);
        let where = `WHERE status = 'completed' AND (result->>'visibility_score')::int IS NOT NULL
          AND (user_id = $1 OR EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = audits.workspace_id AND wm.user_id = $1))`;
        if (f.niche) {
          params.push(`%${f.niche}%`);
          where += ` AND (result->>'niche') ILIKE $${params.length}`;
        }
        if (typeof f.min_score === 'number') {
          params.push(f.min_score);
          where += ` AND (result->>'visibility_score')::int >= $${params.length}`;
        }
        if (typeof f.max_score === 'number') {
          params.push(f.max_score);
          where += ` AND (result->>'visibility_score')::int <= $${params.length}`;
        }
        if (f.domain_like) {
          params.push(`%${f.domain_like}%`);
          where += ` AND (result->>'canonical_domain') ILIKE $${params.length}`;
        }
        if (typeof f.recent_days === 'number') {
          params.push(f.recent_days);
          where += ` AND created_at >= NOW() - ($${params.length} * interval '1 day')`;
        }
        const limit = Math.min(1000, Math.max(1, Number(f.limit || 100)));
        params.push(limit);
        const sql = `SELECT url, (result->>'visibility_score')::int AS score, result->>'title' AS title, created_at FROM audits ${where} ORDER BY score DESC NULLS LAST LIMIT $${params.length}`;
        rowsRes = await pool.query(sql, params);
      } else {
        const urls: string[] = cohort.urls || [];
        if (!Array.isArray(urls) || urls.length === 0) return res.status(400).json({ success: false, error: 'Cohort is empty' });
        rowsRes = await pool.query(
          `SELECT url, (result->>'visibility_score')::int AS score, result->>'title' AS title, created_at
             FROM audits
            WHERE url = ANY($1::text[])
              AND (user_id = $2 OR EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = audits.workspace_id AND wm.user_id = $2))`,
          [urls, userId],
        );
      }

      // Build CSV
      const csvLines = ['url,title,score,created_at'];
      for (const r of rowsRes.rows) {
        const safeTitle = String(r.title || '').replace(/"/g, '""');
        csvLines.push(`"${r.url}","${safeTitle}",${r.score || ''},${r.created_at?.toISOString?.() || ''}`);
      }

      const csv = csvLines.join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="benchmark-cohort-${cohort.id}.csv"`);
      res.send(csv);
    } catch (err: any) {
      console.error('[benchmarks] export error', err?.message);
      res.status(500).json({ success: false, error: 'Export failed' });
    }
  },
);

// ── Public live findings , anonymised aggregate patterns from audit DB ──────
app.get(
  "/api/public/insights",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (_req: Request, res: Response) => {
    try {
      const pool = getPool();
      // Combine user audits + analysis_cache (deduplicated by URL) so the numbers
      // reflect the full platform corpus, not just logged-in scans.
      const cte = `
      WITH all_audits AS (
        SELECT result FROM audits WHERE result IS NOT NULL
        UNION ALL
        SELECT result FROM analysis_cache
        WHERE result IS NOT NULL
          AND url NOT IN (SELECT DISTINCT url FROM audits WHERE url IS NOT NULL)
      )`;
      type InsightRow = {
        total_audits: number;
        no_schema_count: number;
        no_faq_schema_count: number;
        missing_h1_count: number;
        thin_content_count: number;
        no_org_schema_count: number;
        ai_crawler_blocked_count: number;
        avg_score: number;
      };
      const { rows } = await pool.query<InsightRow>(`
        ${cte}
        SELECT
          COUNT(*)::int AS total_audits,
          COUNT(*) FILTER (
            WHERE COALESCE((result->'schema_markup'->>'json_ld_count')::int, 0) = 0
          )::int AS no_schema_count,
          COUNT(*) FILTER (
            WHERE COALESCE((result->'schema_markup'->>'has_faq_schema')::text, 'false') = 'false'
          )::int AS no_faq_schema_count,
          COUNT(*) FILTER (
            WHERE COALESCE((result->'content_analysis'->'headings'->>'h1')::int, 0) = 0
          )::int AS missing_h1_count,
          COUNT(*) FILTER (
            WHERE COALESCE((result->'content_analysis'->>'word_count')::int, 0) < 300
          )::int AS thin_content_count,
          COUNT(*) FILTER (
            WHERE COALESCE((result->'schema_markup'->>'has_organization_schema')::text, 'false') = 'false'
          )::int AS no_org_schema_count,
          COUNT(*) FILTER (
            WHERE result->'domain_intelligence'->>'robots' ILIKE '%noindex%'
              OR result->'domain_intelligence'->>'robots' ILIKE '%nofollow%'
          )::int AS ai_crawler_blocked_count,
          ROUND(AVG((result->>'visibility_score')::int) FILTER (
            WHERE (result->>'visibility_score')::int > 0
          ))::int AS avg_score
        FROM all_audits
      `);
      const r: Partial<InsightRow> = rows[0] ?? {};
      const total = Math.max(r.total_audits ?? 0, 1); // avoid /0
      const pct = (n: number) => Math.round((n / total) * 100);
      res.json({
        success: true,
        insights: {
          total_audits: r.total_audits ?? 0,
          avg_score: r.avg_score ?? 0,
          pct_no_schema: pct(r.no_schema_count ?? 0),
          pct_no_faq_schema: pct(r.no_faq_schema_count ?? 0),
          pct_missing_h1: pct(r.missing_h1_count ?? 0),
          pct_thin_content: pct(r.thin_content_count ?? 0),
          pct_no_org_schema: pct(r.no_org_schema_count ?? 0),
          pct_ai_crawler_blocked: pct(r.ai_crawler_blocked_count ?? 0),
          sampled_at: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      console.error("[insights] Public insights query failed:", err?.message);
      res.status(500).json({ success: false, error: "Insights data unavailable" });
    }
  },
);

// ── Public proof data (anonymised score improvements) ──────────────
app.get(
  "/api/public/proof",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (_req: Request, res: Response) => {
    try {
      const proof = await getPublicBenchmarkData();
      res.json({ success: true, proof });
    } catch (err: any) {
      console.error("[proof] Public proof query failed:", err?.message);
      res.status(500).json({ success: false, error: "Proof data unavailable" });
    }
  },
);

// ── Public fix outcomes study — real before/after from ScoreFix jobs ─────────
// Dedicated endpoint for the benchmarks page "real user outcomes" section.
// IQA-compliant: every stat carries n, methodology, date_range.
// In PUBLIC_ALLOWLIST so no auth needed.
let fixOutcomeCache: { expiresAt: number; payload: FixOutcomeStudy } | null = null;
const FIX_OUTCOME_CACHE_TTL_MS = 5 * 60_000;

app.get(
  "/api/public/fix-outcomes",
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (_req: Request, res: Response) => {
    const now = Date.now();
    if (fixOutcomeCache && fixOutcomeCache.expiresAt > now) {
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      return res.json({ success: true, study: fixOutcomeCache.payload });
    }
    try {
      const pool = getPool();
      const [statsResult, examplesResult] = await Promise.all([
        pool.query(`
          SELECT
            COUNT(*)::int AS total_completed,
            COUNT(*) FILTER (WHERE score_delta > 0)::int AS positive_delta_count,
            COUNT(*) FILTER (WHERE score_delta >= 15)::int AS delta_15plus_count,
            COUNT(*) FILTER (WHERE score_delta >= 30)::int AS delta_30plus_count,
            ROUND(AVG(score_delta) FILTER (WHERE score_delta > 0))::int AS avg_improvement,
            PERCENTILE_CONT(0.5) WITHIN GROUP (
              ORDER BY EXTRACT(EPOCH FROM (rescan_completed_at - created_at)) / 86400
            ) FILTER (WHERE rescan_completed_at IS NOT NULL) AS median_days,
            MIN(created_at) AS earliest_job,
            MAX(created_at) AS latest_job,
            COUNT(*) FILTER (WHERE score_before < 30)::int AS before_0_29,
            COUNT(*) FILTER (WHERE score_before >= 30 AND score_before < 50)::int AS before_30_49,
            COUNT(*) FILTER (WHERE score_before >= 50 AND score_before < 70)::int AS before_50_69,
            COUNT(*) FILTER (WHERE score_before >= 70)::int AS before_70plus,
            COUNT(*) FILTER (WHERE score_after < 30)::int AS after_0_29,
            COUNT(*) FILTER (WHERE score_after >= 30 AND score_after < 50)::int AS after_30_49,
            COUNT(*) FILTER (WHERE score_after >= 50 AND score_after < 70)::int AS after_50_69,
            COUNT(*) FILTER (WHERE score_after >= 70)::int AS after_70plus
          FROM auto_score_fix_jobs
          WHERE rescan_completed_at IS NOT NULL
            AND score_before IS NOT NULL
            AND score_after IS NOT NULL
        `),
        pool.query(`
          SELECT
            REGEXP_REPLACE(target_url, '^https?://([^/]+).*', '\\1') AS domain,
            score_before, score_after,
            score_delta AS delta,
            ROUND(EXTRACT(EPOCH FROM (rescan_completed_at - created_at)) / 86400)::int AS days_to_result
          FROM auto_score_fix_jobs
          WHERE rescan_completed_at IS NOT NULL AND score_delta > 0
          ORDER BY score_delta DESC
          LIMIT 5
        `),
      ]);

      const r = statsResult.rows[0] || {};
      const n = Number(r.total_completed || 0);

      if (n < 5) {
        return res.json({ success: true, study: null, reason: 'Insufficient data (min 5 completed jobs required)' });
      }

      const ts = new Date().toISOString();
      const dateRange = {
        from: r.earliest_job ? new Date(r.earliest_job).toISOString() : ts,
        to: r.latest_job ? new Date(r.latest_job).toISOString() : ts,
      };
      const positiveN = Number(r.positive_delta_count || 0);
      const methodBase = `n=${n} completed ScoreFix jobs with score_before and score_after. Date range: ${dateRange.from} – ${dateRange.to}. Meets OMB M-19-15 §3 pre-dissemination review standards.`;

      const study: FixOutcomeStudy = {
        sample_n: n,
        pct_positive_delta: {
          value: Math.round((positiveN / n) * 1000) / 10,
          unit: '% of fixes with score improvement',
          n,
          date_range: dateRange,
          methodology: `${positiveN}/${n} jobs where score_after > score_before. ${methodBase}`,
        },
        avg_improvement_points: {
          value: Number(r.avg_improvement || 0),
          unit: 'avg score points gained (positive-delta jobs)',
          n: positiveN,
          date_range: dateRange,
          methodology: `AVG(score_delta) WHERE score_delta > 0. ${methodBase}`,
        },
        pct_15plus_improvement: {
          value: Math.round((Number(r.delta_15plus_count || 0) / n) * 1000) / 10,
          unit: '% of fixes with ≥15 point improvement',
          n,
          date_range: dateRange,
          methodology: `${r.delta_15plus_count}/${n} jobs where score_delta >= 15. ${methodBase}`,
        },
        pct_30plus_improvement: {
          value: Math.round((Number(r.delta_30plus_count || 0) / n) * 1000) / 10,
          unit: '% of fixes with ≥30 point improvement',
          n,
          date_range: dateRange,
          methodology: `${r.delta_30plus_count}/${n} jobs where score_delta >= 30. ${methodBase}`,
        },
        median_days_to_result: {
          value: r.median_days != null ? Math.round(Number(r.median_days) * 10) / 10 : 0,
          unit: 'median calendar days from job creation to rescan',
          n,
          date_range: dateRange,
          methodology: `PERCENTILE_CONT(0.5) of (rescan_completed_at - created_at) in days. ${methodBase}`,
        },
        before_distribution: { '0-29': Number(r.before_0_29 || 0), '30-49': Number(r.before_30_49 || 0), '50-69': Number(r.before_50_69 || 0), '70+': Number(r.before_70plus || 0) },
        after_distribution: { '0-29': Number(r.after_0_29 || 0), '30-49': Number(r.after_30_49 || 0), '50-69': Number(r.after_50_69 || 0), '70+': Number(r.after_70plus || 0) },
        examples: (examplesResult.rows || []).map((ex: any) => ({
          domain: String(ex.domain || '').replace(/^www\./, ''),
          score_before: Number(ex.score_before),
          score_after: Number(ex.score_after),
          delta: Number(ex.delta),
          days_to_result: Number(ex.days_to_result ?? 0),
        })),
        latest_job_at: dateRange.to,
        methodology: methodBase,
      };

      fixOutcomeCache = { expiresAt: now + FIX_OUTCOME_CACHE_TTL_MS, payload: study };
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      return res.json({ success: true, study });
    } catch (err: any) {
      console.error("[fix-outcomes] query failed:", err?.message);
      return res.status(500).json({ success: false, error: "Fix outcome data unavailable" });
    }
  }
);

// ── Carousel import — ingest structured content from external tools ───────────
// Accepts the 8-slide carousel JSON format. Stores in carousel_imports table.
// Auth required. Rate-limited to prevent bulk ingestion abuse.
app.post(
  "/api/carousel/import",
  authRequired,
  workspaceRequired,
  ipRateLimit({ maxRequests: 10, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        carousel?: { id?: string; title?: string; slides?: unknown[]; metadata?: unknown; scoringAlgorithm?: unknown };
        scoringAlgorithm?: unknown;
        remediationTemplates?: unknown;
        performanceMetrics?: unknown;
      };

      const carousel = body?.carousel;
      if (!carousel || !carousel.id || !Array.isArray(carousel.slides)) {
        return res.status(400).json({ error: 'carousel.id and carousel.slides[] are required' });
      }
      if (carousel.slides.length > 20) {
        return res.status(400).json({ error: 'Maximum 20 slides per import' });
      }

      const pool = getPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS carousel_imports (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          carousel_id TEXT NOT NULL,
          workspace_id UUID,
          user_id TEXT NOT NULL,
          title TEXT,
          slide_count INT,
          payload JSONB NOT NULL,
          scoring_algorithm JSONB,
          remediation_templates JSONB,
          performance_metrics JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE(carousel_id, workspace_id)
        )
      `);

      const userId = String((req as any).user?.id || '');
      const workspaceId = String((req as any).workspace?.id || '') || null;

      await pool.query(`
        INSERT INTO carousel_imports
          (carousel_id, workspace_id, user_id, title, slide_count, payload, scoring_algorithm, remediation_templates, performance_metrics, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
        ON CONFLICT (carousel_id, workspace_id) DO UPDATE
          SET title = $4, slide_count = $5, payload = $6,
              scoring_algorithm = $7, remediation_templates = $8,
              performance_metrics = $9, updated_at = NOW()
      `, [
        String(carousel.id),
        workspaceId,
        userId,
        String(carousel.title || '').slice(0, 255),
        carousel.slides.length,
        JSON.stringify(carousel),
        body.scoringAlgorithm ? JSON.stringify(body.scoringAlgorithm) : null,
        body.remediationTemplates ? JSON.stringify(body.remediationTemplates) : null,
        body.performanceMetrics ? JSON.stringify(body.performanceMetrics) : null,
      ]);

      return res.status(201).json({
        ok: true,
        carousel_id: carousel.id,
        slide_count: carousel.slides.length,
        message: `Carousel "${carousel.title}" imported (${carousel.slides.length} slides)`,
      });
    } catch (err: any) {
      console.error('[carousel/import] failed:', err?.message);
      return res.status(500).json({ error: 'Carousel import failed' });
    }
  }
);

// ── Keyword enrichment (real search suggestion verification) ──────────────
// ── Keyword enrichment cache (24h TTL, per-keyword) ──
const keywordEnrichCache = new Map<
  string,
  { result: any; expiresAt: number }
>();
const KEYWORD_CACHE_TTL = 24 * 60 * 60 * 1000;

app.post(
  "/api/keywords/enrich",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const { keywords } = req.body || {};
      if (!Array.isArray(keywords) || keywords.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: "keywords array is required" });
      }
      const sanitized = keywords
        .filter((k: unknown) => typeof k === "string" && k.trim().length > 0)
        .map((k: string) => k.trim().slice(0, 200).toLowerCase())
        .slice(0, 20);
      if (sanitized.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: "No valid keywords provided" });
      }

      const now = new Date().getTime();
      const cached: any[] = [];
      const toFetch: string[] = [];

      for (const kw of sanitized) {
        const entry = keywordEnrichCache.get(kw);
        if (entry && entry.expiresAt > now) {
          cached.push(entry.result);
        } else {
          toFetch.push(kw);
        }
      }

      let freshResults: any[] = [];
      if (toFetch.length > 0) {
        freshResults = await enrichKeywords(toFetch);
        for (const r of freshResults) {
          const key = (r.keyword || "").toLowerCase();
          if (key)
            keywordEnrichCache.set(key, {
              result: r,
              expiresAt: now + KEYWORD_CACHE_TTL,
            });
        }
      }

      return res.json({
        success: true,
        enriched: [...cached, ...freshResults],
      });
    } catch (err: any) {
      console.error("[keywords/enrich] Error:", err?.message);
      return res
        .status(500)
        .json({ success: false, error: "Keyword enrichment failed" });
    }
  },
);

// /llms.txt is served as a static file from client/public/llms.txt (the canonical,
// single source of truth). The previous inline route is removed: it duplicated the
// file with divergent content and leaked private/internal details (a partner
// workflow and an internal team note) into a public AI-guidance surface. Static
// serving (express.static below) now serves the curated, scrubbed version.

// Compliance & Security Status
// ─────────────────────────────────────────────────────────────────────────────
app.get("/api/compliance/status", (_req, res) => {
  res.json({
    source: "self_reported_static",
    verified: false,
    generated_from_runtime_checks: false,
    disclaimer:
      "This endpoint returns self-reported platform metadata. It does not prove active attestations, live control monitoring, or independent audit completion.",
    organization: {
      name: "AiVIS Cite Ledger",
      founded: "2025-12",
      headquarters: "United States",
      registration_status: "US Federal Pending (GOV SOS)",
    },
    compliance: {
      soc2_type1: {
        status: "not_attested",
        last_audit: null,
        valid_until: null,
        auditor: null,
      },
      vanta: {
        enabled: false,
        monitoring_status: "not_configured",
        last_sync: null,
        controls_monitored: 0,
        valid_until: null,
        auditor: null,
      },
      drata: {
        enabled: false,
        evidence_collection: "not_configured",
        last_evidence_sync: null,
        audit_ready: false,
      },
    },
    security: {
      encryption: {
        data_at_rest: "Not globally verified at application layer",
        data_in_transit: "TLS when deployed behind HTTPS",
        key_management: "Environment-managed secrets; KMS not asserted by app",
      },
      access_control: {
        rbac: true,
        mfa_required: false,
        session_timeout_minutes: 30,
      },
      audit: {
        logging_enabled: true,
        log_retention_days: 90,
        forensic_ready: false,
      },
    },
    data_residency: "US Primary",
    certifications: [],
    timestamp: new Date().toISOString(),
  });
});

const handleServerHeadersCheck = async (req: Request, res: Response) => {
  try {
    const bodyUrl = typeof req.body?.url === "string" ? req.body.url : "";
    const queryUrl = typeof req.query?.url === "string" ? req.query.url : "";
    const rawUrl = bodyUrl || queryUrl;
    const { valid, url: targetUrl, error } = await validateUrl(rawUrl);
    if (!valid || !targetUrl) {
      return res.status(400).json({
        success: false,
        error: error || "Invalid URL",
        code: "INVALID_URL",
      });
    }

    const requestHeaders = {
      "User-Agent": "ai-visible-engine-bot/1.0 (Server Headers Check)",
      Accept: "*/*",
      "Cache-Control": "no-cache",
    };

    const fetchHeaders = async (method: "HEAD" | "GET") => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      const started = new Date().getTime();
      try {
        const response = await fetch(targetUrl, {
          method,
          redirect: "follow",
          headers: requestHeaders,
          signal: controller.signal,
        });

        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value;
        });

        const body =
          method === "GET" ? (await response.text()).slice(0, 250_000) : "";

        return {
          method,
          response,
          responseHeaders,
          body,
          responseTimeMs: new Date().getTime() - started,
        };
      } finally {
        clearTimeout(timeout);
      }
    };

    let result = await fetchHeaders("HEAD");
    if (
      [403, 405, 501].includes(result.response.status) ||
      Object.keys(result.responseHeaders).length < 3
    ) {
      result = await fetchHeaders("GET");
    }

    // HEAD returns no body - if content is HTML, do a supplementary GET for body analysis
    if (
      result.method === "HEAD" &&
      /text\/html|application\/xhtml\+xml/i.test(
        result.responseHeaders["content-type"] || "",
      )
    ) {
      try {
        const bodyResult = await fetchHeaders("GET");
        result = { ...result, body: bodyResult.body, method: "GET" as const };
      } catch {
        /* keep HEAD-only result */
      }
    }

    const headers = result.responseHeaders;
    const htmlBody = result.method === "GET" ? result.body : "";
    const isHtml = /text\/html|application\/xhtml\+xml/i.test(
      headers["content-type"] || "",
    );
    const cacheControl = headers["cache-control"] || null;
    const expires = headers["expires"] || null;
    const etag = headers["etag"] || null;
    const age = headers["age"] || null;
    const maxAgeMatch = cacheControl?.match(/max-age=(\d+)/i);
    const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : null;

    // ── Parse header values for quality scoring, not just presence ──
    const hstsRaw = headers["strict-transport-security"] || "";
    const cspRaw = headers["content-security-policy"] || "";
    const xfoRaw = headers["x-frame-options"] || "";
    const xctRaw = headers["x-content-type-options"] || "";
    const rpRaw = headers["referrer-policy"] || "";

    const hstsMaxAge = Number(hstsRaw.match(/max-age=(\d+)/i)?.[1] || 0);
    const hstsIncludesSubs = /includeSubDomains/i.test(hstsRaw);
    const hstsPreload = /preload/i.test(hstsRaw);
    const cspHasDefaultSrc = /default-src\s/i.test(cspRaw);
    const cspHasScriptSrc = /script-src\s/i.test(cspRaw);
    const cspHasUnsafeInline = /unsafe-inline/i.test(cspRaw);
    const xfoValid = /^(DENY|SAMEORIGIN)$/i.test(xfoRaw.trim());
    const xctValid = /^nosniff$/i.test(xctRaw.trim());
    const rpStrict = /no-referrer|strict-origin|same-origin/i.test(rpRaw);

    const security = {
      hsts: Boolean(hstsRaw),
      csp: Boolean(cspRaw),
      xFrameOptions: Boolean(xfoRaw),
      xContentTypeOptions: Boolean(xctRaw),
      referrerPolicy: Boolean(rpRaw),
      permissionsPolicy: Boolean(headers["permissions-policy"]),
      crossOriginOpenerPolicy: Boolean(headers["cross-origin-opener-policy"]),
      crossOriginEmbedderPolicy: Boolean(
        headers["cross-origin-embedder-policy"],
      ),
      crossOriginResourcePolicy: Boolean(
        headers["cross-origin-resource-policy"],
      ),
    };

    const insights: string[] = [];
    if (!security.hsts && targetUrl.startsWith("https://")) {
      insights.push(
        "Strict-Transport-Security header missing on HTTPS response.",
      );
    } else if (security.hsts) {
      if (hstsMaxAge < 31536000)
        insights.push(
          `HSTS max-age is ${hstsMaxAge}s - recommend at least 31536000 (1 year).`,
        );
      if (!hstsIncludesSubs)
        insights.push("HSTS missing includeSubDomains directive.");
      if (!hstsPreload)
        insights.push(
          "HSTS missing preload directive - not eligible for browser preload list.",
        );
    }
    if (!security.csp) {
      insights.push("Content-Security-Policy header missing.");
    } else {
      if (!cspHasDefaultSrc)
        insights.push(
          "CSP missing default-src directive - incomplete fallback policy.",
        );
      if (!cspHasScriptSrc)
        insights.push(
          "CSP missing script-src directive - scripts unrestricted.",
        );
      if (cspHasUnsafeInline)
        insights.push(
          "CSP contains unsafe-inline - weakens XSS protection significantly.",
        );
    }
    if (!security.xFrameOptions) {
      insights.push("X-Frame-Options header missing.");
    } else if (!xfoValid) {
      insights.push(
        `X-Frame-Options value "${xfoRaw.trim()}" is non-standard - use DENY or SAMEORIGIN.`,
      );
    }
    if (!security.xContentTypeOptions) {
      insights.push("X-Content-Type-Options header missing.");
    } else if (!xctValid) {
      insights.push(
        `X-Content-Type-Options value "${xctRaw.trim()}" is incorrect - must be "nosniff".`,
      );
    }
    if (!security.referrerPolicy) {
      insights.push(
        "Referrer-Policy header missing - browser may leak full URL on cross-origin navigations.",
      );
    } else if (!rpStrict) {
      insights.push(
        `Referrer-Policy "${rpRaw.trim()}" is permissive - consider strict-origin-when-cross-origin or no-referrer.`,
      );
    }
    if (!security.permissionsPolicy)
      insights.push(
        "Permissions-Policy header missing - browser features unrestricted by default.",
      );
    if (!cacheControl && !expires)
      insights.push("No cache lifetime headers detected.");
    else if (typeof maxAgeSeconds === "number" && maxAgeSeconds <= 0)
      insights.push("Cache-Control max-age is zero or negative.");
    if (!headers["server"]) insights.push("Server header hidden or stripped.");
    if (headers["x-robots-tag"])
      insights.push(`X-Robots-Tag present: ${headers["x-robots-tag"]}`);

    const extractSchemaTypes = (html: string): string[] => {
      const types = new Set<string>();
      const regex = /"@type"\s*:\s*"([^"]+)"/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(html)) !== null) {
        const value = String(match[1] || "").trim();
        if (value) types.add(value);
        if (types.size >= 12) break;
      }
      return Array.from(types);
    };

    const h1Count = isHtml ? htmlBody.match(/<h1\b[^>]*>/gi)?.length || 0 : 0;
    const jsonLdCount = isHtml
      ? htmlBody.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>/gi)
        ?.length || 0
      : 0;
    const schemaTypes = isHtml ? extractSchemaTypes(htmlBody) : [];
    const hasOpenGraph = isHtml && /<meta[^>]+property=["']og:/i.test(htmlBody);
    const hasTwitterCards =
      isHtml && /<meta[^>]+name=["']twitter:/i.test(htmlBody);
    const hasMetaDescription =
      isHtml &&
      /<meta[^>]+name=["']description["'][^>]+content=/i.test(htmlBody);
    const hasCanonical =
      isHtml && /<link[^>]+rel=["']canonical["'][^>]+href=/i.test(htmlBody);

    const richResultsRecommendations: string[] = [];
    if (isHtml && jsonLdCount === 0)
      richResultsRecommendations.push(
        "Add JSON-LD schema markup (Organization + WebPage/Article).",
      );
    if (isHtml && h1Count !== 1)
      richResultsRecommendations.push(
        "Use exactly one H1 to improve entity extraction consistency.",
      );
    if (isHtml && !hasMetaDescription)
      richResultsRecommendations.push(
        "Add a clear meta description for snippet control.",
      );
    if (isHtml && !hasCanonical)
      richResultsRecommendations.push(
        "Add canonical link tag to avoid duplicate-content ambiguity.",
      );
    if (isHtml && !hasOpenGraph)
      richResultsRecommendations.push(
        "Add Open Graph tags for richer social/AI previews.",
      );
    if (headers["x-robots-tag"]?.toLowerCase().includes("noindex")) {
      richResultsRecommendations.push(
        "Remove noindex directives for pages intended to rank in search and AI answers.",
      );
    }

    const securityScore = Math.max(
      0,
      Math.min(
        100,
        (targetUrl.startsWith("https://") ? 15 : 0) +
        // HSTS: full marks for strong config, partial for weak
        (security.hsts
          ? hstsMaxAge >= 31536000 && hstsIncludesSubs
            ? 12
            : 7
          : 0) +
        // CSP: full marks for real policy, reduced for weak/unsafe-inline
        (security.csp
          ? cspHasDefaultSrc && !cspHasUnsafeInline
            ? 20
            : 12
          : 0) +
        // X-Frame-Options: only credit valid values
        (security.xFrameOptions && xfoValid
          ? 10
          : security.xFrameOptions
            ? 5
            : 0) +
        // X-Content-Type-Options: only credit "nosniff"
        (security.xContentTypeOptions && xctValid
          ? 10
          : security.xContentTypeOptions
            ? 4
            : 0) +
        // Referrer-Policy: strict gets full marks
        (security.referrerPolicy ? (rpStrict ? 8 : 5) : 0) +
        (security.permissionsPolicy ? 8 : 0) +
        (security.crossOriginOpenerPolicy ? 6 : 0) +
        (security.crossOriginEmbedderPolicy ? 6 : 0) +
        (security.crossOriginResourcePolicy ? 5 : 0),
      ),
    );

    const cachingScore = Math.max(
      0,
      Math.min(
        100,
        (cacheControl || expires ? 45 : 0) +
        (etag ? 20 : 0) +
        (typeof maxAgeSeconds === "number" && maxAgeSeconds > 0 ? 20 : 0) +
        (headers["vary"] ? 10 : 0) +
        (headers["content-encoding"] ? 5 : 0),
      ),
    );

    const richResultsScore = Math.max(
      0,
      Math.min(
        100,
        (!isHtml ? 30 : 0) +
        (isHtml && jsonLdCount > 0 ? 35 : 0) +
        (isHtml && h1Count === 1 ? 20 : 0) +
        (isHtml && hasMetaDescription ? 15 : 0) +
        (isHtml && hasCanonical ? 10 : 0) +
        (isHtml && hasOpenGraph ? 10 : 0) +
        (isHtml && hasTwitterCards ? 10 : 0) -
        (headers["x-robots-tag"]?.toLowerCase().includes("noindex") ? 20 : 0),
      ),
    );

    const performanceScore = Math.max(
      0,
      Math.min(
        100,
        result.responseTimeMs <= 400
          ? 100
          : result.responseTimeMs <= 1000
            ? 85
            : result.responseTimeMs <= 2000
              ? 70
              : result.responseTimeMs <= 4000
                ? 50
                : 30,
      ),
    );

    const overallScore = Math.round(
      securityScore * 0.4 +
      cachingScore * 0.2 +
      richResultsScore * 0.25 +
      performanceScore * 0.15,
    );

    const grade: "A" | "B" | "C" | "D" | "F" =
      overallScore >= 90
        ? "A"
        : overallScore >= 80
          ? "B"
          : overallScore >= 70
            ? "C"
            : overallScore >= 60
              ? "D"
              : "F";

    const riskLevel: "low" | "medium" | "high" =
      overallScore >= 80 ? "low" : overallScore >= 65 ? "medium" : "high";
    const readiness: "enterprise-ready" | "needs-hardening" | "at-risk" =
      overallScore >= 85
        ? "enterprise-ready"
        : overallScore >= 65
          ? "needs-hardening"
          : "at-risk";

    const topActions = [
      ...insights
        .filter((item) => item.toLowerCase().includes("missing"))
        .slice(0, 3),
      ...richResultsRecommendations,
    ].slice(0, 5);

    const richResultsEligibility: "strong" | "moderate" | "limited" =
      richResultsScore >= 80
        ? "strong"
        : richResultsScore >= 55
          ? "moderate"
          : "limited";

    const missingHeaders: string[] = [];
    if (!security.hsts) missingHeaders.push("strict-transport-security");
    if (!security.csp) missingHeaders.push("content-security-policy");
    if (!security.xFrameOptions) missingHeaders.push("x-frame-options");
    if (!security.xContentTypeOptions)
      missingHeaders.push("x-content-type-options");
    if (!security.referrerPolicy) missingHeaders.push("referrer-policy");
    if (!security.permissionsPolicy) missingHeaders.push("permissions-policy");

    const xssReasons: string[] = [];
    if (!security.csp)
      xssReasons.push("Missing CSP increases script injection risk.");
    if (!security.xContentTypeOptions)
      xssReasons.push(
        "Missing X-Content-Type-Options permits MIME sniffing vectors.",
      );
    if (!security.xFrameOptions)
      xssReasons.push(
        "Missing clickjacking protection can amplify XSS social engineering paths.",
      );
    if (!targetUrl.startsWith("https://"))
      xssReasons.push(
        "HTTP transport can enable content tampering in transit.",
      );
    const xssScore = Math.max(
      0,
      Math.min(
        100,
        (security.csp ? 45 : 10) +
        (security.xContentTypeOptions ? 20 : 5) +
        (security.xFrameOptions ? 15 : 5) +
        (targetUrl.startsWith("https://") ? 20 : 0),
      ),
    );
    const xssRisk: "low" | "medium" | "high" =
      xssScore >= 80 ? "low" : xssScore >= 60 ? "medium" : "high";

    const ddosReasons: string[] = [];
    const hasEdgeSignal = Boolean(
      headers["cf-ray"] ||
      headers["cf-cache-status"] ||
      headers["x-cache"] ||
      headers["x-served-by"],
    );
    const hasCachePolicy = Boolean(cacheControl || expires);
    const hasCompression = Boolean(headers["content-encoding"]);
    const hasRateLimitHeaders = Boolean(
      headers["ratelimit-limit"] || headers["x-ratelimit-limit"],
    );
    if (!hasEdgeSignal)
      ddosReasons.push(
        "No clear CDN/edge shielding signal detected from response headers.",
      );
    if (!hasCachePolicy)
      ddosReasons.push(
        "No cache policy detected, increasing origin load under bursts.",
      );
    if (!hasCompression)
      ddosReasons.push(
        "No compression signal detected, potentially increasing bandwidth pressure.",
      );
    if (!hasRateLimitHeaders)
      ddosReasons.push(
        "No visible rate-limit headers detected (may still exist internally).",
      );
    const ddosScore = Math.max(
      0,
      Math.min(
        100,
        (hasEdgeSignal ? 45 : 15) +
        (hasCachePolicy ? 25 : 10) +
        (hasCompression ? 15 : 5) +
        (hasRateLimitHeaders ? 15 : 5),
      ),
    );
    const ddosRisk: "low" | "medium" | "high" =
      ddosScore >= 80 ? "low" : ddosScore >= 60 ? "medium" : "high";

    const remediationChecklist = [
      ...missingHeaders.map(
        (header) => `Set ${header} with strict production values.`,
      ),
      "Validate CSP in report-only mode, then enforce mode.",
      "Enable CDN + WAF + rate limits for burst and volumetric protection.",
      "Set cache-control and compression for static and semi-static content.",
      "Retest after deployment and archive evidence for compliance tracking.",
    ].slice(0, 10);

    const nginxSnippet = [
      'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;',
      "add_header Content-Security-Policy \"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'\" always;",
      'add_header X-Frame-Options "DENY" always;',
      'add_header X-Content-Type-Options "nosniff" always;',
      'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      'add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;',
    ].join("\n");

    const expressSnippet = [
      "import helmet from 'helmet';",
      "app.use(helmet({",
      "  contentSecurityPolicy: { useDefaults: true },",
      "  frameguard: { action: 'deny' },",
      "  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },",
      "}));",
      "app.disable('x-powered-by');",
    ].join("\n");

    const finalUrl = result.response.url || targetUrl;
    const allowPrivateTargets =
      process.env.ALLOW_PRIVATE_ANALYZE_TARGETS === "true";
    try {
      const finalParsed = new URL(finalUrl);
      if (!allowPrivateTargets && isPrivateOrLocalHost(finalParsed.hostname)) {
        return res.status(400).json({
          success: false,
          error: "Redirected to a private/internal URL which is not allowed",
          code: "PRIVATE_REDIRECT_BLOCKED",
        });
      }
    } catch {
      return res.status(400).json({
        success: false,
        error: "Invalid final redirect URL",
        code: "INVALID_FINAL_URL",
      });
    }

    return res.json({
      success: true,
      result: {
        url: targetUrl,
        finalUrl,
        statusCode: result.response.status,
        ok: result.response.ok,
        methodUsed: result.method,
        responseTimeMs: result.responseTimeMs,
        headers,
        security,
        caching: {
          cacheControl,
          expires,
          etag,
          age,
          maxAgeSeconds,
          cacheable: Boolean(cacheControl || expires),
        },
        server: {
          server: headers["server"] || null,
          poweredBy: headers["x-powered-by"] || null,
          contentType: headers["content-type"] || null,
          contentLength: headers["content-length"] || null,
          contentEncoding: headers["content-encoding"] || null,
          xRobotsTag: headers["x-robots-tag"] || null,
        },
        insights,
        rich_results: {
          score: richResultsScore,
          eligibility: richResultsEligibility,
          signals: {
            html_detected: isHtml,
            json_ld_count: jsonLdCount,
            schema_types: schemaTypes,
            has_open_graph: hasOpenGraph,
            has_twitter_cards: hasTwitterCards,
            has_meta_description: hasMetaDescription,
            has_canonical: hasCanonical,
            h1_count: h1Count,
            x_robots_tag: headers["x-robots-tag"] || null,
          },
          recommendations: richResultsRecommendations,
        },
        attack_surface: {
          xss: {
            risk: xssRisk,
            score: xssScore,
            reasons: xssReasons,
            recommended_controls: [
              "Deploy strict CSP with nonces/hashes for scripts.",
              "Set X-Content-Type-Options=nosniff and X-Frame-Options=DENY.",
              "Sanitize/encode untrusted input in templates and APIs.",
            ],
          },
          ddos: {
            risk: ddosRisk,
            score: ddosScore,
            confidence: "medium",
            reasons: ddosReasons,
            recommended_controls: [
              "Enable CDN/WAF in front of origin.",
              "Apply request rate limiting and bot mitigation.",
              "Use caching and compression to reduce origin amplification.",
            ],
          },
        },
        remediation_artifacts: {
          missing_headers: missingHeaders,
          implementation_snippets: {
            nginx: nginxSnippet,
            express: expressSnippet,
          },
          checklist: remediationChecklist,
        },
        executive: {
          version: "premium-executive-v1",
          overall_score: overallScore,
          grade,
          risk_level: riskLevel,
          readiness,
          score_breakdown: {
            security: securityScore,
            caching: cachingScore,
            rich_results: richResultsScore,
            performance: performanceScore,
          },
          top_actions: topActions,
          executive_brief:
            readiness === "enterprise-ready"
              ? "Security and crawl-readiness are strong with solid rich-result foundations."
              : readiness === "needs-hardening"
                ? "Core posture is viable, but key security and rich-result gaps should be closed for premium outcomes."
                : "Critical hardening and rich-result remediation required before executive-grade deployment.",
        },
      },
    });
  } catch (err: any) {
    const message = String(err?.message || "Failed to check server headers");
    const code = message.toLowerCase().includes("abort")
      ? "HEADER_CHECK_TIMEOUT"
      : "HEADER_CHECK_FAILED";
    return res.status(502).json({ success: false, error: message, code });
  }
};

app.post(
  "/api/tools/server-headers-check",
  ipRateLimit({ maxRequests: 10, windowMs: 60_000 }),
  handleServerHeadersCheck,
);
app.get(
  "/api/tools/server-headers-check",
  ipRateLimit({ maxRequests: 10, windowMs: 60_000 }),
  handleServerHeadersCheck,
);

app.post(
  "/api/security/url-risk",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const rawUrl = typeof req.body?.url === "string" ? req.body.url : "";
      const { valid, url: targetUrl, error } = await validateUrl(rawUrl);
      if (!valid || !targetUrl) {
        return res
          .status(400)
          .json({ success: false, error: error || "Invalid URL" });
      }

      const assessment = await assessUrlRisk(targetUrl);

      return res.json({
        success: true,
        assessment,
        note: "Threat intel checks are advisory and should be paired with endpoint/network security tooling.",
      });
    } catch (err: any) {
      console.error("[Security] URL risk check error:", err);
      return res
        .status(500)
        .json({ success: false, error: "Failed to complete risk assessment" });
    }
  },
);

app.post(
  "/api/seo/audit/onpage",
  authRequired,
  heavyActionLimiter,
  billingUsageGate,
  consumeBillingAuditUsage,
  usageGate,
  incrementUsage,
  async (req: Request, res: Response) => {
    try {
      const { url: rawUrl } = (req.body || {}) as { url?: string };
      const { valid, url: targetUrl, error } = await validateUrl(rawUrl || "");
      if (!valid || !targetUrl) {
        return res.status(400).json({
          success: false,
          error: error || "Invalid URL",
          code: "INVALID_URL",
        });
      }

      let scraped: Awaited<ReturnType<typeof scrapeWebsite>>;
      try {
        const onpageTier = uiTierFromCanonical((req as any)?.user?.tier || "observer");
        scraped = await scrapeWebsite(targetUrl, { tier: onpageTier });
      } catch (scrapeErr: any) {
        return res.status(502).json({
          success: false,
          error: scrapeErr?.message || "Failed to scrape target URL",
          code: "SCRAPE_FAILED",
        });
      }

      const sd = scraped.data;
      if (!sd) {
        return res.status(500).json({
          success: false,
          error: "Missing scrape payload",
          code: "SCRAPE_PAYLOAD_MISSING",
        });
      }

      const schemaMarkup = extractSchemaSignalsFromHtml(sd.html || "") as { json_ld_count: number; has_organization_schema: boolean; has_faq_schema: boolean; schema_types: string[]; validation_errors: string[]; schema_score?: { total: number; validity: { score: number; max: number; details: string[] }; typeCoverage: { score: number; max: number; details: string[] }; propertyCompleteness: { score: number; max: number; details: string[] }; entityGraph: { score: number; max: number; details: string[] }; contentAlignment: { score: number; max: number; details: string[] }; advancedVocabulary: { score: number; max: number; details: string[] }; relationshipDepth: { score: number; max: number; details: string[] }; bestPractices: { score: number; max: number; details: string[] }; evidenceSummary: string[]; declaredIds: string[]; crossReferences: string[]; issues: string[] }; };

      // ── Merge scraper's full-DOM structured data (not subject to HTML truncation) ──
      if (sd.structuredData) {
        if (sd.structuredData.hasFAQ && !schemaMarkup.has_faq_schema) {
          schemaMarkup.has_faq_schema = true;
        }
        if (
          sd.structuredData.hasLocalBusiness &&
          !schemaMarkup.has_organization_schema
        ) {
          schemaMarkup.has_organization_schema = true;
        }
        if (sd.structuredData.jsonLdCount > schemaMarkup.json_ld_count) {
          schemaMarkup.json_ld_count = sd.structuredData.jsonLdCount;
        }
        for (const t of sd.structuredData.uniqueTypes) {
          if (!schemaMarkup.schema_types.includes(t)) {
            schemaMarkup.schema_types.push(t);
          }
        }
      }

      // ── Comprehensive schema quality scoring for SEO onpage ──
      try {
        const pageContentSignals = deriveContentSignals(
          sd.body || "",
          sd.wordCount || 0,
          (sd.headings?.h2 || []) as string[],
        );
        schemaMarkup.schema_score = scoreSchema(
          sd.html || "",
          pageContentSignals,
        );
      } catch {
        /* non-fatal */
      }

      const questionReFaqOnpage =
        /\?|^(who|what|when|where|why|how|is|are|does|do|can|should|which)\b/i;
      const questionH3CountOnpage = (sd.headings?.h3 || []).filter(
        (t: string) => questionReFaqOnpage.test(t),
      ).length;
      const inferredFaqCount = Math.max(
        Number(sd?.questionH2Count || 0) + questionH3CountOnpage,
        schemaMarkup.has_faq_schema ? 5 : 0,
      );

      const contentAnalysis = {
        word_count: sd.wordCount || 0,
        headings: {
          h1: sd.headings?.h1?.length || 0,
          h2: sd.headings?.h2?.length || 0,
          h3: sd.headings?.h3?.length || 0,
        },
        has_proper_h1: (sd.headings?.h1?.length || 0) > 0,
        has_meta_description: !!(sd.meta?.description || "").trim(),
        faq_count: inferredFaqCount,
      };

      const technicalSignals = {
        response_time_ms: 0,
        status_code: 200,
        content_length: (sd.html || "").length,
        image_count: sd.images || 0,
        link_count: (sd.links?.internal || 0) + (sd.links?.external || 0),
        https_enabled: targetUrl.startsWith("https"),
        has_canonical: !!sd.canonical,
      };

      const seoDiagnostics = computeSeoDiagnostics(
        sd,
        schemaMarkup,
        technicalSignals,
        "url",
      );

      return res.json({
        success: true,
        result: {
          source_type: "url",
          url: targetUrl,
          analyzed_at: new Date().toISOString(),
          content_analysis: contentAnalysis,
          javascript_detection: sd.javascriptDetection,
          schema_markup: schemaMarkup,
          technical_signals: technicalSignals,
          seo_diagnostics: seoDiagnostics,
        },
      });
    } catch (err: any) {
      console.error("[SEO onpage] error:", err);
      return res
        .status(500)
        .json({ success: false, error: "Failed to run on-page SEO audit" });
    }
  },
);

type CrawlPageResult = {
  url: string;
  depth: number;
  status: "ok" | "error";
  seo_diagnostics: ReturnType<typeof computeSeoDiagnostics>;
  issues: string[];
  links_discovered: number;
  canonical_url?: string;
  word_count?: number;
  title?: string;
  error?: string;
};

function extractSchemaSignalsFromHtml(html: string): { json_ld_count: number; has_organization_schema: boolean; has_faq_schema: boolean; schema_types: string[]; validation_errors: string[]; schema_score?: { total: number; validity: { score: number; max: number; details: string[] }; typeCoverage: { score: number; max: number; details: string[] }; propertyCompleteness: { score: number; max: number; details: string[] }; entityGraph: { score: number; max: number; details: string[] }; contentAlignment: { score: number; max: number; details: string[] }; advancedVocabulary: { score: number; max: number; details: string[] }; relationshipDepth: { score: number; max: number; details: string[] }; bestPractices: { score: number; max: number; details: string[] }; evidenceSummary: string[]; declaredIds: string[]; crossReferences: string[]; issues: string[]; }; } {
  const htmlLower = (html || "").toLowerCase();
  const jsonLdMatches =
    (html || "").match(/<script[^>]*type="application\/ld\+json"[^>]*>/gi) ||
    [];
  const collectedSchemaTypes: string[] = [];

  const collectTypes = (node: any): void => {
    if (!node) return;

    if (Array.isArray(node)) {
      node.forEach(collectTypes);
      return;
    }

    if (typeof node !== "object") return;

    const rawType = node["@type"] ?? node["type"];
    if (Array.isArray(rawType)) {
      rawType.forEach((entry) => {
        if (typeof entry === "string" && entry.trim()) {
          collectedSchemaTypes.push(entry.trim());
        }
      });
    } else if (typeof rawType === "string" && rawType.trim()) {
      collectedSchemaTypes.push(rawType.trim());
    }

    Object.values(node).forEach((value) => collectTypes(value));
  };

  const schemaMarkup = {
    json_ld_count: jsonLdMatches.length,
    has_organization_schema: htmlLower.includes('"organization"'),
    has_faq_schema: htmlLower.includes('"faqpage"'),
    schema_types: [] as string[],
    validation_errors: [] as string[],
  };

  const ldRegex =
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  const parsedBlocks: any[] = [];
  while ((match = ldRegex.exec(html || "")) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      collectTypes(parsed);
      parsedBlocks.push(parsed);
    } catch {
      schemaMarkup.validation_errors.push(
        "Malformed JSON-LD block (invalid JSON)",
      );
    }
  }

  // Flatten all entities for validation
  const allEntities: any[] = [];
  for (const block of parsedBlocks) {
    if (Array.isArray(block?.["@graph"])) {
      allEntities.push(...block["@graph"]);
    } else if (block && typeof block === "object") {
      allEntities.push(block);
    }
  }

  // Validate common schema.org issues Google flags
  for (const entity of allEntities) {
    const eType = entity["@type"];
    const typeStr = Array.isArray(eType)
      ? eType.join(",")
      : String(eType || "");

    // Review: itemReviewed must have explicit @type (not just @id)
    if (/review/i.test(typeStr) && entity.itemReviewed) {
      const ir = entity.itemReviewed;
      if (ir && typeof ir === "object" && !ir["@type"]) {
        schemaMarkup.validation_errors.push(
          "Review.itemReviewed missing @type - Google requires explicit type, not just @id reference",
        );
      }
    }

    // Product: check for required Merchant Listing fields if offers present
    if (/^product$/i.test(typeStr) && entity.offers) {
      if (!entity.image) {
        schemaMarkup.validation_errors.push(
          "Product missing image - required for Google Product snippets",
        );
      }
    }

    // Article: author should have @type
    if (/article|blogposting|newsarticle/i.test(typeStr)) {
      if (
        entity.author &&
        typeof entity.author === "object" &&
        !entity.author["@type"] &&
        !entity.author["@id"]
      ) {
        schemaMarkup.validation_errors.push(
          `${typeStr} author missing @type or @id - required for article rich results`,
        );
      }
    }

    // FAQPage: mainEntity should have Question items with acceptedAnswer
    if (/faqpage/i.test(typeStr) && entity.mainEntity) {
      const questions = Array.isArray(entity.mainEntity)
        ? entity.mainEntity
        : [entity.mainEntity];
      for (const q of questions) {
        if (!q.acceptedAnswer) {
          schemaMarkup.validation_errors.push(
            "FAQPage Question missing acceptedAnswer",
          );
          break;
        }
      }
    }
  }

  // Check for duplicate @type across separate blocks (not in same @graph)
  const topLevelTypes: string[] = [];
  for (const block of parsedBlocks) {
    if (block?.["@graph"]) continue; // graph blocks handled internally
    const t = block?.["@type"];
    if (typeof t === "string") topLevelTypes.push(t);
    else if (Array.isArray(t)) topLevelTypes.push(...t);
  }
  const typeCounts = topLevelTypes.reduce(
    (acc, t) => {
      acc[t] = (acc[t] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );
  for (const [t, count] of Object.entries(typeCounts)) {
    if (count > 1) {
      schemaMarkup.validation_errors.push(
        `Duplicate standalone ${t} schema blocks (${count}) - may confuse structured data interpretation`,
      );
    }
  }

  schemaMarkup.schema_types = Array.from(new Set(collectedSchemaTypes));
  schemaMarkup.has_faq_schema =
    schemaMarkup.has_faq_schema ||
    schemaMarkup.schema_types.some((entry) =>
      /faqpage|faq/i.test(String(entry)),
    );
  schemaMarkup.has_organization_schema =
    schemaMarkup.has_organization_schema ||
    schemaMarkup.schema_types.some((entry) =>
      /organization|localbusiness/i.test(String(entry)),
    );
  return schemaMarkup;
}

function normalizeCrawlUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = "";
  if (
    (url.protocol === "https:" && url.port === "443") ||
    (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url.toString();
}

function extractSameHostLinks(
  html: string,
  pageUrl: string,
  rootHost: string,
): string[] {
  const $ = cheerio.load(html || "");
  const links: string[] = [];

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (
      !href ||
      href.startsWith("#") ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:")
    )
      return;

    try {
      const resolved = new URL(href, pageUrl);
      if (!["http:", "https:"].includes(resolved.protocol)) return;
      if (resolved.hostname !== rootHost) return;
      links.push(normalizeCrawlUrl(resolved.toString()));
    } catch {
      // ignore malformed links
    }
  });

  return Array.from(new Set(links));
}

function collectSeoIssueLabels(
  diagnostics: ReturnType<typeof computeSeoDiagnostics>,
): string[] {
  const issues: string[] = [];
  for (const [key, value] of Object.entries(diagnostics || {})) {
    const status = (value as any)?.status;
    if (status === "warn" || status === "fail") {
      issues.push(`${key}:${status}`);
    }
  }
  return issues;
}

type SiteCrawlDiscoveryMethod = "sitemap" | "navigation" | "hybrid";

type SiteCrawlPageResult = {
  url: string;
  depth: number;
  status: "ok" | "error";
  title?: string;
  canonical_url?: string;
  word_count?: number;
  links_discovered: number;
  scrape_method?: string;
  visibility_score: number;
  nist_rmf_profile?: Record<string, unknown> | null;
  nist_profile_source?: "audit_cache" | "none";
  issues: string[];
  error?: string;
  rule_score?: number;
  top_failing_rules?: string[];
};

// Page caps match TIER_LIMITS.pagesPerScan; budgetMs must stay under server.requestTimeout (300s)
const SITE_CRAWL_BUDGETS: Record<
  CanonicalTier,
  { maxPages: number; maxDepth: number; budgetMs: number; parallelism: number }
> = {
  observer: { maxPages: 3, maxDepth: 2, budgetMs: 45_000, parallelism: 1 },
  starter: { maxPages: 10, maxDepth: 2, budgetMs: 90_000, parallelism: 2 },
  alignment: { maxPages: 35, maxDepth: 3, budgetMs: 240_000, parallelism: 3 },
  signal: { maxPages: 75, maxDepth: 3, budgetMs: 280_000, parallelism: 4 },
  agency: { maxPages: 150, maxDepth: 4, budgetMs: 290_000, parallelism: 5 },
  scorefix: { maxPages: 35, maxDepth: 3, budgetMs: 240_000, parallelism: 3 },
};

function computeVisibilityFromDiagnostics(
  diagnostics: ReturnType<typeof computeSeoDiagnostics>,
): number {
  let pass = 0;
  let warn = 0;
  let fail = 0;

  Object.values(diagnostics || {}).forEach((check: any) => {
    if (check?.status === "pass") pass += 1;
    else if (check?.status === "warn") warn += 1;
    else if (check?.status === "fail") fail += 1;
  });

  const total = pass + warn + fail;
  if (total <= 0) return 0;

  const raw = ((pass * 1 + warn * 0.5) / total) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

app.post(
  "/api/analyze/site-crawl",
  authRequired,
  workspaceRequired,
  requireWorkspacePermission("audit:run"),
  heavyActionLimiter,
  billingUsageGate,
  consumeBillingAuditUsage,
  usageGate,
  incrementUsage,
  async (req: Request, res: Response) => {
    const startedAtMs = new Date().getTime();

    try {
      const user = req.user as any;
      const userId = String(user?.id || "").trim();
      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
          code: "NO_USER",
        });
      }

      const canonicalTier = uiTierFromCanonical(
        (user?.tier || "observer") as CanonicalTier | LegacyTier,
      ) as CanonicalTier;
      const tierBudget = SITE_CRAWL_BUDGETS[canonicalTier] || SITE_CRAWL_BUDGETS.observer;

      const {
        url: rawUrl,
        maxPages: rawMaxPages,
        maxDepth: rawMaxDepth,
        discoveryMethod: rawDiscoveryMethod,
      } = (req.body || {}) as {
        url?: string;
        maxPages?: number;
        maxDepth?: number;
        discoveryMethod?: SiteCrawlDiscoveryMethod;
      };

      const { valid, url: rootUrl, error } = await validateUrl(rawUrl || "");
      if (!valid || !rootUrl) {
        return res.status(400).json({
          success: false,
          error: error || "Invalid URL",
          code: "INVALID_URL",
        });
      }

      const discoveryMethod: SiteCrawlDiscoveryMethod =
        rawDiscoveryMethod === "sitemap" ||
          rawDiscoveryMethod === "navigation" ||
          rawDiscoveryMethod === "hybrid"
          ? rawDiscoveryMethod
          : "hybrid";

      const maxPages = Math.max(
        1,
        Math.min(tierBudget.maxPages, Number(rawMaxPages || tierBudget.maxPages)),
      );
      const maxDepth = Math.max(
        1,
        Math.min(tierBudget.maxDepth, Number(rawMaxDepth || tierBudget.maxDepth)),
      );

      const deadlineMs = startedAtMs + tierBudget.budgetMs;
      const rootHost = new URL(rootUrl).hostname;
      const visited = new Set<string>();
      const queued = new Set<string>();
      const pages: SiteCrawlPageResult[] = [];
      const edgeSet = new Set<string>();

      const queue: Array<{ url: string; depth: number }> = [
        { url: normalizeCrawlUrl(rootUrl), depth: 0 },
      ];
      queued.add(normalizeCrawlUrl(rootUrl));

      const pool = getPool();

      const normalizeComparableUrl = (value: string): string =>
        value
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\/(www\.)?/, "")
          .replace(/\/+$/, "");

      const fetchLatestAuditForUrl = async (targetUrl: string) => {
        const normalized = normalizeComparableUrl(targetUrl);
        const { rows } = await pool.query(
          `SELECT
             id,
             visibility_score,
             created_at,
             result->'nist_rmf_profile' AS nist_rmf_profile
           FROM audits
           WHERE user_id = $1
             AND lower(regexp_replace(regexp_replace(url, '^https?://(www\\.)?', ''), '/+$', '')) = $2
           ORDER BY created_at DESC
           LIMIT 1`,
          [userId, normalized],
        );
        return rows[0] || null;
      };

      const rootScrape = await scrapeWebsite(rootUrl, { tier: canonicalTier });
      // Merge HTML-parsed links with nav-context internalAnchors for better discovery
      const rootHtmlLinks = extractSameHostLinks(rootScrape.data.html || "", rootUrl, rootHost);
      const rootNavLinks = (rootScrape.data.links?.internalAnchors || [])
        .filter((a: any) => a.context === "nav" || a.context === "header")
        .map((a: any) => {
          try {
            const resolved = new URL(a.href, rootUrl);
            if (resolved.hostname !== rootHost) return "";
            return normalizeCrawlUrl(resolved.toString());
          } catch { return ""; }
        })
        .filter((u: string): u is string => !!u);
      const rootLinks = [...new Set([...rootHtmlLinks, ...rootNavLinks])];
      const rootSitemapUrls = (rootScrape.data.sitemap?.sitemapUrls || [])
        .map((u) => {
          try {
            const resolved = new URL(u, rootUrl);
            if (!resolved.hostname || resolved.hostname !== rootHost) return "";
            return normalizeCrawlUrl(resolved.toString());
          } catch {
            return "";
          }
        })
        .filter((u): u is string => !!u);

      const discoveredSeedUrls = new Set<string>();
      if (discoveryMethod === "sitemap" || discoveryMethod === "hybrid") {
        for (const candidate of rootSitemapUrls) discoveredSeedUrls.add(candidate);
      }
      if (discoveryMethod === "navigation" || discoveryMethod === "hybrid") {
        for (const candidate of rootLinks) discoveredSeedUrls.add(candidate);
      }

      for (const candidate of discoveredSeedUrls) {
        if (queue.length >= maxPages) break;
        if (visited.has(candidate) || queued.has(candidate)) continue;
        queue.push({ url: candidate, depth: 1 });
        queued.add(candidate);
      }

      const processPage = async (current: { url: string; depth: number }) => {
        const defaultDiagnostics = computeSeoDiagnostics(
          {},
          { json_ld_count: 0 },
          { https_enabled: current.url.startsWith("https"), has_canonical: false },
          "url",
        );

        try {
          const scraped = await scrapeWebsite(current.url, { tier: canonicalTier });
          const sd = scraped.data;
          const schemaMarkup = extractSchemaSignalsFromHtml(sd.html || "") as { json_ld_count: number; has_organization_schema: boolean; has_faq_schema: boolean; schema_types: string[]; validation_errors: string[]; schema_score?: { total: number; validity: { score: number; max: number; details: string[] }; typeCoverage: { score: number; max: number; details: string[] }; propertyCompleteness: { score: number; max: number; details: string[] }; entityGraph: { score: number; max: number; details: string[] }; contentAlignment: { score: number; max: number; details: string[] }; advancedVocabulary: { score: number; max: number; details: string[] }; relationshipDepth: { score: number; max: number; details: string[] }; bestPractices: { score: number; max: number; details: string[] }; evidenceSummary: string[]; declaredIds: string[]; crossReferences: string[]; issues: string[] }; };
          const technicalSignals = {
            response_time_ms: 0,
            https_enabled: current.url.startsWith("https"),
            has_canonical: !!sd.canonical,
          };
          const diagnostics = computeSeoDiagnostics(sd, schemaMarkup, technicalSignals, "url");
          const issues = collectSeoIssueLabels(diagnostics);
          const links = extractSameHostLinks(sd.html || "", current.url, rootHost);

          const latestAudit = await fetchLatestAuditForUrl(current.url);
          const visibilityScore = Number(latestAudit?.visibility_score);

          // Run evidence extraction + rule engine for a real evidence-backed score
          let evidenceScore: number = computeVisibilityFromDiagnostics(diagnostics);
          let topFailingRules: string[] = [];
          try {
            const pageEvidence = extractEvidenceFromScrapedData(randomUUID(), scraped);
            const pageRuleResults = evaluateRules(pageEvidence.items, pageEvidence.contradictions);
            const pageRuleSnapshot = computeRuleScore(pageRuleResults, pageEvidence.items, pageEvidence.contradictions.length);
            evidenceScore = pageRuleSnapshot.finalScore ?? evidenceScore;
            topFailingRules = pageRuleResults
              .filter((r: any) => r.status === "fail" || r.status === "error")
              .sort((a: any, b: any) => (b.score_impact || 0) - (a.score_impact || 0))
              .slice(0, 5)
              .map((r: any) => String(r.rule_id || r.label || "").trim())
              .filter(Boolean);
          } catch {
            // evidence extraction is best-effort; fall through to diagnostic score
          }

          return {
            page: {
              url: current.url,
              depth: current.depth,
              status: "ok" as const,
              title: (sd.title || "").trim() || undefined,
              canonical_url: sd.canonical || undefined,
              word_count: Number(sd.wordCount || 0),
              links_discovered: links.length,
              scrape_method: scraped.scrapeMethod,
              visibility_score: Number.isFinite(visibilityScore)
                ? visibilityScore
                : evidenceScore,
              rule_score: evidenceScore,
              top_failing_rules: topFailingRules,
              nist_rmf_profile:
                latestAudit?.nist_rmf_profile && typeof latestAudit.nist_rmf_profile === "object"
                  ? (latestAudit.nist_rmf_profile as Record<string, unknown>)
                  : null,
              nist_profile_source:
                latestAudit?.nist_rmf_profile && typeof latestAudit.nist_rmf_profile === "object"
                  ? ("audit_cache" as const)
                  : ("none" as const),
              issues,
            },
            links,
          };
        } catch (crawlErr: any) {
          return {
            page: {
              url: current.url,
              depth: current.depth,
              status: "error" as const,
              links_discovered: 0,
              visibility_score: computeVisibilityFromDiagnostics(defaultDiagnostics),
              nist_rmf_profile: null,
              nist_profile_source: "none" as const,
              issues: ["crawl_error:fail"],
              error: crawlErr?.message || "Failed to crawl page",
            },
            links: [] as string[],
          };
        }
      };

      while (
        queue.length > 0 &&
        pages.length < maxPages &&
        new Date().getTime() < deadlineMs
      ) {
        const available = Math.min(
          tierBudget.parallelism,
          maxPages - pages.length,
          queue.length,
        );
        const batch = queue.splice(0, available);

        const results = await Promise.all(batch.map((entry) => processPage(entry)));

        for (let i = 0; i < batch.length; i += 1) {
          const current = batch[i];
          const { page, links } = results[i];

          visited.add(current.url);
          pages.push(page);

          for (const target of links) {
            edgeSet.add(`${current.url}||${target}`);
            if (
              current.depth < maxDepth &&
              pages.length + queue.length < maxPages &&
              !visited.has(target) &&
              !queued.has(target)
            ) {
              queued.add(target);
              queue.push({ url: target, depth: current.depth + 1 });
            }
          }
        }
      }

      const crawledUrlSet = new Set(pages.map((page) => page.url));
      const edges = Array.from(edgeSet)
        .map((raw) => {
          const [source, target] = raw.split("||");
          return { source, target };
        })
        .filter(({ source, target }) => crawledUrlSet.has(source) && crawledUrlSet.has(target));

      const nistProfiles = pages
        .map((page) => page.nist_rmf_profile)
        .filter((profile): profile is Record<string, unknown> => !!profile && typeof profile === "object");

      const averageField = (field: string): number => {
        const values = nistProfiles
          .map((profile) => Number(profile[field]))
          .filter((value) => Number.isFinite(value));
        if (values.length === 0) return 0;
        return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
      };

      const visibilityScores = pages
        .map((page) => Number(page.visibility_score))
        .filter((value) => Number.isFinite(value));
      const avgVisibility = visibilityScores.length
        ? Math.round(visibilityScores.reduce((sum, value) => sum + value, 0) / visibilityScores.length)
        : 0;

      const lowPages = pages
        .filter((page) => page.visibility_score < 60)
        .slice(0, 10)
        .map((page) => page.url);

      const topRemediations = new Map<string, number>();
      for (const profile of nistProfiles) {
        const findings = profile.findings;
        if (!Array.isArray(findings)) continue;
        for (const finding of findings) {
          if (!finding || typeof finding !== "object") continue;
          const action = String((finding as Record<string, unknown>).remediation_action || "").trim();
          if (!action) continue;
          topRemediations.set(action, (topRemediations.get(action) || 0) + 1);
        }
      }

      const elapsedMs = new Date().getTime() - startedAtMs;

      return res.json({
        success: true,
        data: {
          discovery: {
            method_used: discoveryMethod,
            total_urls_discovered: discoveredSeedUrls.size + 1,
            urls_analyzed: pages.length,
            urls_queued: Math.max(0, queue.length),
            discovery_time_ms: Math.min(elapsedMs, 3_000),
          },
          budget: {
            tier: canonicalTier,
            max_pages: maxPages,
            max_depth: maxDepth,
            processing_budget_ms: tierBudget.budgetMs,
            parallelism: tierBudget.parallelism,
            elapsed_ms: elapsedMs,
            timed_out: new Date().getTime() >= deadlineMs,
          },
          pages,
          aggregate: {
            avg_visibility: avgVisibility,
            avg_transparency: averageField("transparency_score"),
            avg_interpretability: averageField("interpretability_score"),
            avg_reliability: averageField("reliability_score"),
            avg_composite_trustworthiness: averageField("composite_trustworthiness_score"),
            critical_pages: lowPages,
            top_remediations: Array.from(topRemediations.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map(([action, count]) => ({ action, count })),
          },
          navigation_graph: {
            root: normalizeCrawlUrl(rootUrl),
            nodes: pages.map((page) => ({
              id: page.url,
              label: page.title || page.url,
              depth: page.depth,
            })),
            edges,
            depth: Math.max(0, ...pages.map((page) => page.depth)),
          },
        },
      });
    } catch (err: any) {
      console.error("[/api/analyze/site-crawl]", err?.message || err);
      return res.status(500).json({
        success: false,
        error: "Failed to run site crawl analysis",
        code: "SITE_CRAWL_FAILED",
      });
    }
  },
);

app.post(
  "/api/seo/crawl",
  authRequired,
  heavyActionLimiter,
  async (req: Request, res: Response) => {
    const pool = getPool();
    const client = await pool.connect();

    try {
      const user = req.user as any;
      const userId = user?.id;
      if (!userId) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
          code: "NO_USER",
        });
      }

      const normalizedTier = uiTierFromCanonical(
        (user?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!meetsMinimumTier(normalizedTier, "alignment")) {
        return res.status(403).json({
          success: false,
          error:
            "SEO crawl is available on Alignment, Signal, and Score Fix plans.",
          code: "TIER_INSUFFICIENT",
        });
      }

      const {
        url: rawUrl,
        maxPages: rawMaxPages,
        maxDepth: rawMaxDepth,
      } = (req.body || {}) as {
        url?: string;
        maxPages?: number;
        maxDepth?: number;
      };

      const { valid, url: rootUrl, error } = await validateUrl(rawUrl || "");
      if (!valid || !rootUrl) {
        return res.status(400).json({
          success: false,
          error: error || "Invalid URL",
          code: "INVALID_URL",
        });
      }

      const tierPageCap = TIER_LIMITS[normalizedTier]?.pagesPerScan ?? 50;
      const maxPages = Math.max(
        1,
        Math.min(tierPageCap, Number(rawMaxPages || 50)),
      );
      const maxDepth = Math.max(1, Math.min(4, Number(rawMaxDepth || 2)));

      const rootHost = new URL(rootUrl).hostname;
      const visited = new Set<string>();
      const queued = new Set<string>();
      const queue: Array<{ url: string; depth: number }> = [
        { url: normalizeCrawlUrl(rootUrl), depth: 0 },
      ];
      queued.add(normalizeCrawlUrl(rootUrl));
      const pages: CrawlPageResult[] = [];

      const startedAt = new Date();

      while (queue.length > 0 && pages.length < maxPages) {
        const current = queue.shift()!;
        if (visited.has(current.url)) continue;
        visited.add(current.url);

        try {
          const scraped = await scrapeWebsite(current.url);
          const sd = scraped.data;
          if (!sd) {
            pages.push({
              url: current.url,
              depth: current.depth,
              status: "error",
              seo_diagnostics: computeSeoDiagnostics(
                {},
                { json_ld_count: 0 },
                {
                  https_enabled: current.url.startsWith("https"),
                  has_canonical: false,
                },
                "url",
              ),
              issues: ["scrape_payload_missing:fail"],
              links_discovered: 0,
              error: "Missing scrape payload",
            });
            continue;
          }

          const schemaMarkup = extractSchemaSignalsFromHtml(sd.html || "") as { json_ld_count: number; has_organization_schema: boolean; has_faq_schema: boolean; schema_types: string[]; validation_errors: string[]; schema_score?: { total: number; validity: { score: number; max: number; details: string[] }; typeCoverage: { score: number; max: number; details: string[] }; propertyCompleteness: { score: number; max: number; details: string[] }; entityGraph: { score: number; max: number; details: string[] }; contentAlignment: { score: number; max: number; details: string[] }; advancedVocabulary: { score: number; max: number; details: string[] }; relationshipDepth: { score: number; max: number; details: string[] }; bestPractices: { score: number; max: number; details: string[] }; evidenceSummary: string[]; declaredIds: string[]; crossReferences: string[]; issues: string[] }; };
          const technicalSignals = {
            response_time_ms: 0,
            https_enabled: current.url.startsWith("https"),
            has_canonical: !!sd.canonical,
          };

          const diagnostics = computeSeoDiagnostics(
            sd,
            schemaMarkup,
            technicalSignals,
            "url",
          );
          const links = extractSameHostLinks(
            sd.html || "",
            current.url,
            rootHost,
          );
          const issues = collectSeoIssueLabels(diagnostics);

          pages.push({
            url: current.url,
            depth: current.depth,
            status: "ok",
            seo_diagnostics: diagnostics,
            issues,
            links_discovered: links.length,
            canonical_url: sd.canonical || undefined,
            word_count: Number(sd.wordCount || 0),
            title: (sd.title || "").trim() || undefined,
          });

          if (current.depth < maxDepth) {
            for (const nextUrl of links) {
              if (pages.length + queue.length >= maxPages) break;
              if (visited.has(nextUrl) || queued.has(nextUrl)) continue;
              queued.add(nextUrl);
              queue.push({ url: nextUrl, depth: current.depth + 1 });
            }
          }
        } catch (crawlErr: any) {
          pages.push({
            url: current.url,
            depth: current.depth,
            status: "error",
            seo_diagnostics: computeSeoDiagnostics(
              {},
              { json_ld_count: 0 },
              {
                https_enabled: current.url.startsWith("https"),
                has_canonical: false,
              },
              "url",
            ),
            issues: ["crawl_error:fail"],
            links_discovered: 0,
            error: crawlErr?.message || "Failed to crawl page",
          });
        }
      }

      const completedAt = new Date();
      const pagesWithErrors = pages.filter(
        (page) => page.status === "error",
      ).length;
      const totalWordCount = pages.reduce(
        (sum, page) => sum + Number(page.word_count || 0),
        0,
      );
      const averageWordCount =
        pages.length > 0 ? Math.round(totalWordCount / pages.length) : 0;

      let pass = 0;
      let warn = 0;
      let fail = 0;
      pages.forEach((page) => {
        Object.values(page.seo_diagnostics || {}).forEach((check: any) => {
          if (check?.status === "pass") pass += 1;
          else if (check?.status === "warn") warn += 1;
          else if (check?.status === "fail") fail += 1;
        });
      });

      await client.query("BEGIN");
      const crawlInsert = await client.query(
        `INSERT INTO seo_crawls (user_id, root_url, max_pages, pages_crawled, pages_with_errors, average_word_count, summary, started_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING id`,
        [
          userId,
          rootUrl,
          maxPages,
          pages.length,
          pagesWithErrors,
          averageWordCount,
          JSON.stringify({
            issue_counts: { pass, warn, fail },
            max_depth: maxDepth,
          }),
          startedAt,
          completedAt,
        ],
      );

      const crawlId = crawlInsert.rows[0]?.id as string;

      for (const page of pages) {
        await client.query(
          `INSERT INTO seo_crawl_pages (crawl_id, url, depth, status, diagnostics, issues, links_discovered, canonical_url, word_count, title, error)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11)
         ON CONFLICT (crawl_id, url) DO UPDATE
         SET depth = EXCLUDED.depth,
             status = EXCLUDED.status,
             diagnostics = EXCLUDED.diagnostics,
             issues = EXCLUDED.issues,
             links_discovered = EXCLUDED.links_discovered,
             canonical_url = EXCLUDED.canonical_url,
             word_count = EXCLUDED.word_count,
             title = EXCLUDED.title,
             error = EXCLUDED.error`,
          [
            crawlId,
            page.url,
            page.depth,
            page.status,
            JSON.stringify(page.seo_diagnostics || {}),
            JSON.stringify(page.issues || []),
            page.links_discovered,
            page.canonical_url || null,
            page.word_count || null,
            page.title || null,
            page.error || null,
          ],
        );
      }

      await client.query("COMMIT");

      return res.json({
        success: true,
        data: {
          crawl_id: crawlId,
          root_url: rootUrl,
          total_pages_crawled: pages.length,
          max_pages: maxPages,
          pages_with_errors: pagesWithErrors,
          average_word_count: averageWordCount,
          issue_counts: { pass, warn, fail },
          started_at: startedAt.toISOString(),
          completed_at: completedAt.toISOString(),
          pages,
        },
      });
    } catch (err: any) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore rollback failure
      }
      console.error("[SEO crawl] error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to run SEO crawl. Please try again.",
        code: "SEO_CRAWL_FAILED",
      });
    } finally {
      client.release();
    }
  },
);

app.get(
  "/api/seo/crawls",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req.user as any)?.id;
      if (!userId)
        return res.status(401).json({
          success: false,
          error: "Authentication required",
          code: "NO_USER",
        });

      const pool = getPool();
      const result = await pool.query(
        `SELECT id, root_url, max_pages, pages_crawled, pages_with_errors, average_word_count, summary, started_at, completed_at, created_at
       FROM seo_crawls
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
        [userId],
      );

      return res.json({
        success: true,
        data: result.rows.map((row) => ({
          crawl_id: row.id,
          root_url: row.root_url,
          total_pages_crawled: row.pages_crawled,
          max_pages: row.max_pages,
          pages_with_errors: row.pages_with_errors,
          average_word_count: row.average_word_count,
          issue_counts: (row.summary || {}).issue_counts || {
            pass: 0,
            warn: 0,
            fail: 0,
          },
          started_at: row.started_at,
          completed_at: row.completed_at,
          created_at: row.created_at,
        })),
      });
    } catch (err: any) {
      console.error("[SEO crawl list] error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to load crawl history",
        code: "SEO_CRAWL_LIST_FAILED",
      });
    }
  },
);

app.get(
  "/api/seo/crawl/:id",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req.user as any)?.id;
      if (!userId)
        return res.status(401).json({
          success: false,
          error: "Authentication required",
          code: "NO_USER",
        });

      const crawlId = String(req.params.id || "").trim();
      if (!crawlId)
        return res.status(400).json({
          success: false,
          error: "crawl id is required",
          code: "INVALID_CRAWL_ID",
        });

      const pool = getPool();
      const crawlRes = await pool.query(
        `SELECT id, root_url, max_pages, pages_crawled, pages_with_errors, average_word_count, summary, started_at, completed_at
       FROM seo_crawls
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
        [crawlId, userId],
      );

      if (!crawlRes.rows.length) {
        return res.status(404).json({
          success: false,
          error: "SEO crawl not found",
          code: "SEO_CRAWL_NOT_FOUND",
        });
      }

      const pagesRes = await pool.query(
        `SELECT url, depth, status, diagnostics, issues, links_discovered, canonical_url, word_count, title, error
       FROM seo_crawl_pages
       WHERE crawl_id = $1
       ORDER BY depth ASC, created_at ASC`,
        [crawlId],
      );

      const crawl = crawlRes.rows[0];
      const summary = crawl.summary || {};

      return res.json({
        success: true,
        data: {
          crawl_id: crawl.id,
          root_url: crawl.root_url,
          total_pages_crawled: crawl.pages_crawled,
          max_pages: crawl.max_pages,
          pages_with_errors: crawl.pages_with_errors,
          average_word_count: crawl.average_word_count,
          issue_counts: summary.issue_counts || { pass: 0, warn: 0, fail: 0 },
          started_at: crawl.started_at,
          completed_at: crawl.completed_at,
          pages: pagesRes.rows.map((row) => ({
            url: row.url,
            depth: row.depth,
            status: row.status,
            seo_diagnostics: row.diagnostics,
            issues: row.issues,
            links_discovered: row.links_discovered,
            canonical_url: row.canonical_url,
            word_count: row.word_count,
            title: row.title,
            error: row.error,
          })),
        },
      });
    } catch (err: any) {
      console.error("[SEO crawl fetch] error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to load SEO crawl",
        code: "SEO_CRAWL_FETCH_FAILED",
      });
    }
  },
);

// Helpers
async function validateUrl(urlString: string): Promise<{
  valid: boolean;
  error?: string;
  url?: string;
}> {
  const normalized = await normalizeAndResolvePublicHttpUrl(urlString, {
    allowPrivate: false,
  });
  if (!normalized.ok) {
    return { valid: false, error: normalized.error };
  }
  return { valid: true, url: normalized.url };
}

function getServerApiKey(): string | null {
  return (
    process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || null
  );
}

type UploadMime =
  | "text/plain"
  | "text/markdown"
  | "text/html"
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/tiff"
  | "image/bmp"
  | "application/javascript"
  | "text/javascript"
  | "application/json"
  | "text/css"
  | "text/x-python"
  | "text/x-typescript";

type UploadKind = "html" | "markdown" | "text" | "pdf" | "docx" | "image";
type UploadEncoding = "utf8" | "base64";

type UploadExtractedData = {
  title: string;
  body: string;
  html: string;
  meta: {
    description: string;
    keywords: string;
    ogTitle: string;
    ogDescription: string;
  };
  headings: {
    h1: string[];
    h2: string[];
    h3: string[];
  };
  canonical: string;
  links: { internal: number; external: number };
  images: number;
  wordCount: number;
};

type UploadPayloadFile = {
  fileName?: string;
  mimeType?: string;
  content?: string;
  encoding?: UploadEncoding;
};

type ParsedUploadFile = {
  fileName: string;
  mimeType: string;
  uploadKind: UploadKind;
  rawContent: Buffer;
  decodedContent: string;
  byteSize: number;
};

const MAX_UPLOAD_FILES_BY_TIER: Record<
  "alignment" | "signal" | "scorefix",
  number
> = {
  alignment: 5,
  signal: 10,
  scorefix: 15,
};

const MAX_UPLOAD_TOTAL_BYTES_BY_TIER: Record<
  "alignment" | "signal" | "scorefix",
  number
> = {
  alignment: 20 * 1024 * 1024,
  signal: 50 * 1024 * 1024,
  scorefix: 100 * 1024 * 1024,
};

const UPLOAD_EXT_TO_KIND: Record<string, UploadKind> = {
  ".html": "html",
  ".htm": "html",
  ".md": "markdown",
  ".markdown": "markdown",
  ".pdf": "pdf",
  ".docx": "docx",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".tif": "image",
  ".tiff": "image",
  ".bmp": "image",
  ".txt": "text",
  ".js": "text",
  ".mjs": "text",
  ".cjs": "text",
  ".jsx": "text",
  ".ts": "text",
  ".tsx": "text",
  ".py": "text",
  ".php": "text",
  ".rb": "text",
  ".go": "text",
  ".java": "text",
  ".cs": "text",
  ".rs": "text",
  ".vue": "text",
  ".svelte": "text",
  ".css": "text",
  ".json": "text",
};

const UPLOAD_MIME_TO_KIND: Record<string, UploadKind> = {
  "text/html": "html",
  "text/markdown": "markdown",
  "text/plain": "text",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "image/png": "image",
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/webp": "image",
  "image/tiff": "image",
  "image/bmp": "image",
  "application/javascript": "text",
  "text/javascript": "text",
  "application/x-javascript": "text",
  "application/json": "text",
  "text/css": "text",
  "text/x-python": "text",
  "application/x-python-code": "text",
  "text/x-typescript": "text",
  "application/typescript": "text",
  "video/mp2t": "text",
};

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : "";
}

function resolveUploadKind(
  fileName: string,
  mimeType: string,
): UploadKind | null {
  const byMime = UPLOAD_MIME_TO_KIND[mimeType.toLowerCase()];
  if (byMime) return byMime;
  const byExt = UPLOAD_EXT_TO_KIND[getExtension(fileName)];
  return byExt || null;
}

function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[>*_~-]{1,3}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeUploadContent(
  content: string,
  encoding: UploadEncoding,
): Buffer {
  if (encoding === "base64") {
    const sanitized = content.replace(/\s+/g, "");
    if (!sanitized) return Buffer.alloc(0);
    return Buffer.from(sanitized, "base64");
  }
  return Buffer.from(content, "utf8");
}

function tryParseUploadedAuditPayload(text: string): Record<string, unknown> | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.visibility_score === "number" &&
      parsed.url &&
      (Array.isArray((parsed as any).recommendations) ||
        Array.isArray((parsed as any).category_grades))
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

const OCR_TIMEOUT_MS = 45_000;
const PDF_TEXT_WORD_FLOOR = 24;
const OCR_MAX_PDF_IMAGES = 8;
let cachedPDFParseCtor: any = null;

async function getPDFParseCtor(): Promise<any> {
  if (cachedPDFParseCtor) return cachedPDFParseCtor;
  const mod = await import("pdf-parse");
  if (!mod || typeof (mod as any).PDFParse !== "function") {
    throw new Error("pdf-parse loader did not expose PDFParse constructor");
  }
  cachedPDFParseCtor = (mod as any).PDFParse;
  return cachedPDFParseCtor;
}

async function runOcrOnBuffer(raw: Uint8Array): Promise<string> {
  let timeoutId: NodeJS.Timeout | null = null;
  try {
    const ocrPromise = Tesseract.recognize(Buffer.from(raw), "eng", {
      logger: () => undefined,
    });
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error("OCR timed out")),
        OCR_TIMEOUT_MS,
      );
    });
    const result = await Promise.race([ocrPromise, timeoutPromise]);
    return (result.data?.text || "").replace(/\s+/g, " ").trim();
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function combineTextSegments(segments: string[]): string {
  return segments
    .map((segment) => segment.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ")
    .trim();
}

async function extractUploadData(
  fileName: string,
  kind: UploadKind,
  content: string,
  rawContent: Buffer,
): Promise<UploadExtractedData> {
  const safeName = fileName || "uploaded-document";

  if (kind === "image") {
    const body = await runOcrOnBuffer(rawContent);
    return {
      title: safeName,
      body,
      html: "",
      meta: {
        description: "",
        keywords: "",
        ogTitle: "",
        ogDescription: "",
      },
      headings: { h1: [], h2: [], h3: [] },
      canonical: "",
      links: { internal: 0, external: 0 },
      images: 1,
      wordCount: body.length ? body.split(/\s+/).length : 0,
    };
  }

  if (kind === "pdf") {
    let parser: any;
    try {
      const PDFParseCtor = await getPDFParseCtor();
      parser = new PDFParseCtor({ data: rawContent });
    } catch (error: any) {
      // Keep server startup/runtime stable when optional native canvas bindings are unavailable.
      console.warn(
        "[upload] PDF parser unavailable; returning empty PDF extraction",
        error?.message || error,
      );
      return {
        title: safeName,
        body: "",
        html: "",
        meta: {
          description: "",
          keywords: "",
          ogTitle: "",
          ogDescription: "",
        },
        headings: { h1: [], h2: [], h3: [] },
        canonical: "",
        links: { internal: 0, external: 0 },
        images: 0,
        wordCount: 0,
      };
    }

    let body = "";
    let parsedTitle = "";
    let imageCount = 0;

    try {
      const textResult = await parser.getText();
      body = (textResult.text || "").replace(/\s+/g, " ").trim();

      const infoResult = await parser.getInfo().catch(() => null);
      parsedTitle =
        typeof infoResult?.info?.Title === "string"
          ? infoResult.info.Title.trim()
          : "";

      const hasEnoughText =
        body.split(/\s+/).filter(Boolean).length >= PDF_TEXT_WORD_FLOOR;
      if (!hasEnoughText) {
        const imageResult = await parser
          .getImage({ imageBuffer: true, imageThreshold: 300 })
          .catch(() => null);
        if (imageResult?.pages?.length) {
          const embeddedImages = imageResult.pages
            .flatMap(
              (page: { images?: Array<{ width: number; height: number; data?: Buffer }> }) =>
                page.images || [],
            )
            .sort(
              (a: { width: number; height: number }, b: { width: number; height: number }) =>
                b.width * b.height - a.width * a.height,
            )
            .slice(0, OCR_MAX_PDF_IMAGES);

          imageCount = embeddedImages.length;
          if (embeddedImages.length > 0) {
            const ocrSegments: string[] = [];
            for (const image of embeddedImages) {
              if (image.data && image.data.length > 0) {
                try {
                  const imageText = await runOcrOnBuffer(image.data);
                  if (imageText) ocrSegments.push(imageText);
                } catch {
                  // ignore OCR failure per page image and continue
                }
              }
            }
            const ocrBody = combineTextSegments(ocrSegments);
            if (ocrBody) {
              body = combineTextSegments([body, ocrBody]);
            }
          }
        }
      }
    } finally {
      if (parser && typeof parser.destroy === "function") {
        await parser.destroy();
      }
    }

    return {
      title: parsedTitle || safeName,
      body,
      html: "",
      meta: {
        description: "",
        keywords: "",
        ogTitle: "",
        ogDescription: "",
      },
      headings: { h1: parsedTitle ? [parsedTitle] : [], h2: [], h3: [] },
      canonical: "",
      links: { internal: 0, external: 0 },
      images: imageCount,
      wordCount: body.length ? body.split(/\s+/).length : 0,
    };
  }

  if (kind === "docx") {
    const docxResult = await mammoth.extractRawText({ buffer: rawContent });
    const body = (docxResult.value || "").replace(/\s+/g, " ").trim();

    return {
      title: safeName,
      body,
      html: "",
      meta: {
        description: "",
        keywords: "",
        ogTitle: "",
        ogDescription: "",
      },
      headings: { h1: [], h2: [], h3: [] },
      canonical: "",
      links: { internal: 0, external: 0 },
      images: 0,
      wordCount: body.length ? body.split(/\s+/).length : 0,
    };
  }

  if (kind === "html") {
    const $ = cheerio.load(content || "");
    const title = ($("title").first().text() || safeName).trim();
    const bodyText = $("body").text().replace(/\s+/g, " ").trim();
    const h1 = $("h1")
      .map((_: number, el: any) => $(el).text().trim())
      .get()
      .filter(Boolean);
    const h2 = $("h2")
      .map((_: number, el: any) => $(el).text().trim())
      .get()
      .filter(Boolean);
    const h3 = $("h3")
      .map((_: number, el: any) => $(el).text().trim())
      .get()
      .filter(Boolean);
    const canonical = $('link[rel="canonical"]').attr("href") || "";
    const allLinks = $("a[href]").length;
    const externalLinks = $('a[href^="http"]').length;
    const internalLinks = Math.max(0, allLinks - externalLinks);

    return {
      title,
      body: bodyText,
      html: content,
      meta: {
        description: (
          $('meta[name="description"]').attr("content") || ""
        ).trim(),
        keywords: ($('meta[name="keywords"]').attr("content") || "").trim(),
        ogTitle: ($('meta[property="og:title"]').attr("content") || "").trim(),
        ogDescription: (
          $('meta[property="og:description"]').attr("content") || ""
        ).trim(),
      },
      headings: { h1, h2, h3 },
      canonical,
      links: { internal: internalLinks, external: externalLinks },
      images: $("img").length,
      wordCount: bodyText.length ? bodyText.split(/\s+/).length : 0,
    };
  }

  const body =
    kind === "markdown"
      ? stripMarkdown(content || "")
      : (content || "").replace(/\s+/g, " ").trim();
  const firstHeading = (content || "").match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim();

  return {
    title: firstHeading || safeName,
    body,
    html: "",
    meta: { description: "", keywords: "", ogTitle: "", ogDescription: "" },
    headings: { h1: firstHeading ? [firstHeading] : [], h2: [], h3: [] },
    canonical: "",
    links: { internal: 0, external: 0 },
    images: 0,
    wordCount: body.length ? body.split(/\s+/).length : 0,
  };
}

function mergeUploadData(
  files: UploadExtractedData[],
  fallbackTitle: string,
): UploadExtractedData {
  if (files.length === 1) return files[0];

  const mergedHeadings = {
    h1: files.flatMap((f) => f.headings.h1).filter(Boolean),
    h2: files.flatMap((f) => f.headings.h2).filter(Boolean),
    h3: files.flatMap((f) => f.headings.h3).filter(Boolean),
  };

  const mergedBody = files
    .map((f) => f.body)
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  const firstNonEmpty = (values: string[]) =>
    values.find((v) => v && v.trim())?.trim() || "";

  return {
    title: firstNonEmpty(files.map((f) => f.title)) || fallbackTitle,
    body: mergedBody,
    html: "",
    meta: {
      description: firstNonEmpty(files.map((f) => f.meta.description)),
      keywords: firstNonEmpty(files.map((f) => f.meta.keywords)),
      ogTitle: firstNonEmpty(files.map((f) => f.meta.ogTitle)),
      ogDescription: firstNonEmpty(files.map((f) => f.meta.ogDescription)),
    },
    headings: mergedHeadings,
    canonical: firstNonEmpty(files.map((f) => f.canonical)),
    links: {
      internal: files.reduce((acc, f) => acc + (f.links.internal || 0), 0),
      external: files.reduce((acc, f) => acc + (f.links.external || 0), 0),
    },
    images: files.reduce((acc, f) => acc + (f.images || 0), 0),
    wordCount: files.reduce((acc, f) => acc + (f.wordCount || 0), 0),
  };
}

type UploadAnalysisMode = "main_analyze" | "writing_audit";
type WritingContentType = "blog" | "article" | "ebook" | "research" | "general";

function isCodeLikeUpload(file: ParsedUploadFile): boolean {
  const ext = getExtension(file.fileName);
  const codeExt = new Set([
    ".js",
    ".mjs",
    ".cjs",
    ".jsx",
    ".ts",
    ".tsx",
    ".py",
    ".php",
    ".rb",
    ".go",
    ".java",
    ".cs",
    ".rs",
    ".vue",
    ".svelte",
    ".css",
    ".json",
  ]);
  if (codeExt.has(ext)) return true;
  if (file.mimeType.includes("javascript")) return true;
  if (file.mimeType.includes("json")) return true;
  if (file.mimeType.includes("css")) return true;
  if (file.mimeType.includes("typescript")) return true;
  if (file.mimeType.includes("python")) return true;
  return false;
}

function detectWritingContentType(
  parsedFiles: ParsedUploadFile[],
  mergedBody: string,
): WritingContentType {
  const joinedNames = parsedFiles
    .map((f) => f.fileName.toLowerCase())
    .join(" ");
  const bodyLower = (mergedBody || "").toLowerCase();

  if (/ebook|e-book|manuscript|chapter/.test(joinedNames)) return "ebook";
  if (
    /research|whitepaper|paper|study|dataset|findings|report/.test(
      joinedNames,
    ) ||
    /methodology|data set|sample size|findings|limitations/.test(bodyLower)
  )
    return "research";
  if (
    /blog|post|newsletter/.test(joinedNames) ||
    /read time|subscribe|published|author/.test(bodyLower)
  )
    return "blog";
  if (/article|essay|editorial/.test(joinedNames)) return "article";
  return "general";
}

function detectUploadAnalysisMode(
  parsedFiles: ParsedUploadFile[],
  sd: UploadExtractedData,
): {
  mode: UploadAnalysisMode;
  contentType: WritingContentType;
  reasons: string[];
} {
  const reasons: string[] = [];
  const hasHtml = parsedFiles.some((file) => file.uploadKind === "html");
  const hasCodeLike = parsedFiles.some((file) => isCodeLikeUpload(file));
  const contentType = detectWritingContentType(parsedFiles, sd.body || "");
  const wordCount = Number(sd.wordCount || 0);

  if (hasHtml) {
    reasons.push(
      "HTML/page-template detected; using main website analysis path.",
    );
    return { mode: "main_analyze", contentType, reasons };
  }

  if (hasCodeLike) {
    reasons.push(
      "Code/source file detected; using main website analysis path.",
    );
    return { mode: "main_analyze", contentType, reasons };
  }

  if (
    ["blog", "article", "ebook", "research"].includes(contentType) ||
    wordCount >= 120
  ) {
    reasons.push(
      "Prose/document content detected; using writing quality analysis path.",
    );
    return { mode: "writing_audit", contentType, reasons };
  }

  reasons.push("Defaulted to main website analysis path.");
  return { mode: "main_analyze", contentType, reasons };
}

function stripEmDashes(value: string): string {
  return String(value || "").replace(/[-–]/g, "-");
}

function normalizeWritingAudit(raw: any, contentType: WritingContentType) {
  const rewriteRaw = raw?.rewrite || {};
  const diffRaw = Array.isArray(rewriteRaw?.diff) ? rewriteRaw.diff : [];
  const diff = diffRaw
    .map((item: any) => ({
      type: typeof item?.type === "string" ? item.type : "rewrite",
      original:
        typeof item?.original === "string" ? stripEmDashes(item.original) : "",
      revised:
        typeof item?.revised === "string" ? stripEmDashes(item.revised) : "",
      reason:
        typeof item?.reason === "string"
          ? item.reason
          : "Clarity and quality improvement.",
    }))
    .filter((item: any) => item.original || item.revised);

  const rewrittenText = stripEmDashes(
    typeof rewriteRaw?.rewritten_text === "string"
      ? rewriteRaw.rewritten_text
      : "",
  );
  const deAiFindings = Array.isArray(raw?.de_ai_findings)
    ? raw.de_ai_findings.map((item: any) => String(item)).filter(Boolean)
    : [];
  const freshnessFindings = Array.isArray(raw?.freshness_findings)
    ? raw.freshness_findings.map((item: any) => String(item)).filter(Boolean)
    : [];

  // Verdict normalization
  const validVerdicts = new Set([
    "keep",
    "refresh",
    "rebuild",
    "merge",
    "kill",
  ]);
  const rawVerdict =
    typeof raw?.verdict === "string" ? raw.verdict.toLowerCase().trim() : "";
  const verdict = validVerdicts.has(rawVerdict)
    ? (rawVerdict as "keep" | "refresh" | "rebuild" | "merge" | "kill")
    : "refresh";

  // Rubric scores normalization
  const rubricRaw = raw?.rubric_scores || {};
  const rubricScores = {
    content: clampScore(Number(rubricRaw?.content || 0)),
    facts: clampScore(Number(rubricRaw?.facts || 0)),
    structure: clampScore(Number(rubricRaw?.structure || 0)),
    seo: clampScore(Number(rubricRaw?.seo || 0)),
    aeo: clampScore(Number(rubricRaw?.aeo || 0)),
    business: clampScore(Number(rubricRaw?.business || 0)),
  };

  // Entity clarity normalization
  const ecRaw = raw?.entity_clarity || {};
  const entityClarity = {
    name: typeof ecRaw?.name === "string" ? ecRaw.name.slice(0, 200) : "",
    what: typeof ecRaw?.what === "string" ? ecRaw.what.slice(0, 300) : "",
    who: typeof ecRaw?.who === "string" ? ecRaw.who.slice(0, 200) : "",
    why: typeof ecRaw?.why === "string" ? ecRaw.why.slice(0, 300) : "",
    score: clampScore(Number(ecRaw?.score || 0)),
  };

  // Fact check items normalization
  const validFactStatuses = new Set([
    "verified",
    "unverified",
    "disputed",
    "missing_source",
  ]);
  const factCheckItems = Array.isArray(raw?.fact_check_items)
    ? raw.fact_check_items
      .map((item: any) => {
        const status =
          typeof item?.status === "string" &&
            validFactStatuses.has(item.status)
            ? item.status
            : "unverified";
        return {
          claim:
            typeof item?.claim === "string" ? item.claim.slice(0, 500) : "",
          status: status as
            | "verified"
            | "unverified"
            | "disputed"
            | "missing_source",
          note: typeof item?.note === "string" ? item.note.slice(0, 300) : "",
        };
      })
      .filter((item: any) => item.claim)
      .slice(0, 20)
    : [];

  // Chunking issues normalization
  const chunkingIssues = Array.isArray(raw?.chunking_issues)
    ? raw.chunking_issues
      .map((item: any) => String(item))
      .filter(Boolean)
      .slice(0, 10)
    : [];

  return {
    content_type: contentType,
    seo_title:
      typeof raw?.seo_title === "string" ? stripEmDashes(raw.seo_title) : "",
    hook: typeof raw?.hook === "string" ? stripEmDashes(raw.hook) : "",
    seo_title_score: clampScore(Number(raw?.seo_title_score || 0)),
    hook_score: clampScore(Number(raw?.hook_score || 0)),
    de_ai_score: clampScore(Number(raw?.de_ai_score || 0)),
    freshness_findings: freshnessFindings,
    de_ai_findings: deAiFindings,
    verdict,
    rubric_scores: rubricScores,
    entity_clarity: entityClarity,
    information_gain_score: clampScore(
      Number(raw?.information_gain_score || 0),
    ),
    citation_readiness_score: clampScore(
      Number(raw?.citation_readiness_score || 0),
    ),
    fact_check_items: factCheckItems,
    readability_level:
      typeof raw?.readability_level === "string"
        ? raw.readability_level.slice(0, 50)
        : "Unknown",
    chunking_issues: chunkingIssues,
    rewrite: {
      rewritten_text: rewrittenText,
      no_emdash_passed: !/[-–]/.test(rewrittenText),
      logged_fixes_count: diff.length,
      diff,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-model normalisation
// ─────────────────────────────────────────────────────────────────────────────

function scoreToGrade(score: number): "A" | "B" | "C" | "D" | "F" {
  // Canonical CITE LEDGER grade bands (A85/B70/C50/D30) — single source of truth.
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  if (score >= 30) return "D";
  return "F";
}

function clampScore(score: number): number {
  return Math.round(Math.min(100, Math.max(0, score)));
}

function parseFindabilityGoals(input: unknown): string[] {
  if (typeof input !== "string") return [];
  return input
    .split(/[\n,]+/)
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => segment.slice(0, 120))
    .slice(0, 12);
}

function computeGoalAlignment(
  goals: string[],
  sd: any,
): {
  coverage: number;
  matched_goals: string[];
  missing_goals: string[];
  score_adjustment: number;
} {
  if (!goals.length) {
    return {
      coverage: 0,
      matched_goals: [],
      missing_goals: [],
      score_adjustment: 0,
    };
  }

  const textCorpus = [
    String(sd?.title || ""),
    String(sd?.meta?.description || ""),
    String(sd?.meta?.keywords || ""),
    String(sd?.meta?.ogTitle || ""),
    String(sd?.meta?.ogDescription || ""),
    ...(Array.isArray(sd?.headings?.h1) ? sd.headings.h1 : []),
    ...(Array.isArray(sd?.headings?.h2) ? sd.headings.h2 : []),
    ...(Array.isArray(sd?.headings?.h3) ? sd.headings.h3 : []),
    String(sd?.body || "").slice(0, 12000),
  ]
    .join(" ")
    .toLowerCase();

  const matched_goals = goals.filter((goal) =>
    textCorpus.includes(goal.toLowerCase()),
  );
  const missing_goals = goals.filter((goal) => !matched_goals.includes(goal));
  const coverage = goals.length > 0 ? matched_goals.length / goals.length : 0;

  // Purposefully bounded so goals influence score without overwhelming evidence-based scoring.
  // coverage 0.00 => -6, coverage 0.50 => 0, coverage 1.00 => +6
  const score_adjustment = Math.max(
    -6,
    Math.min(6, Math.round((coverage - 0.5) * 12)),
  );

  return {
    coverage,
    matched_goals,
    missing_goals,
    score_adjustment,
  };
}

function computeContentIntegrityScan(sd: any): {
  enabled: boolean;
  detected: boolean;
  signal_count: number;
  matched_signals: string[];
  risk_level: "none" | "low" | "medium" | "high" | "critical";
  score_adjustment: number;
} {
  return {
    enabled: false,
    detected: false,
    signal_count: 0,
    matched_signals: [],
    risk_level: "none",
    score_adjustment: 0,
  };
}

function buildAnalysisIntegrity(params: {
  mode: "live" | "scrape-only" | "deterministic-fallback" | "upload";
  evidenceManifest?: Record<string, string>;
  modelCount: number;
  tripleCheckEnabled: boolean;
  recommendationEvidenceSummary?: {
    evidence_coverage_percent?: number;
    evidence_ref_integrity_percent?: number;
  };
  reflectionApplied?: boolean;
  reflectionSource?:
  | "evidence-bounds"
  | "deterministic-fallback"
  | "upload-evidence";
  normalizedTargetUrl?: string;
  fallbackMode?: string;
  warnings?: string[];
}) {
  const executionClass = (() => {
    if (params.mode === "upload") return "UPLOAD";
    if (params.mode === "deterministic-fallback")
      return "DETERMINISTIC_FALLBACK";
    if (params.mode === "scrape-only") return "SCRAPE_ONLY";
    if (
      typeof params.fallbackMode === "string" &&
      params.fallbackMode.trim().length > 0
    )
      return "DETERMINISTIC_FALLBACK";
    return "LIVE";
  })();

  return {
    mode: params.mode,
    execution_class: executionClass,
    evidence_items: Object.keys(params.evidenceManifest || {}).length,
    model_count: params.modelCount,
    triple_check_enabled: params.tripleCheckEnabled,
    deep_analysis_available: getCachedPythonAvailability(),
    recommendation_evidence_coverage_percent: Math.max(
      0,
      Math.min(
        100,
        Number(
          params.recommendationEvidenceSummary?.evidence_coverage_percent ?? 0,
        ),
      ),
    ),
    recommendation_evidence_integrity_percent: Math.max(
      0,
      Math.min(
        100,
        Number(
          params.recommendationEvidenceSummary
            ?.evidence_ref_integrity_percent ?? 100,
        ),
      ),
    ),
    reflection_applied: params.reflectionApplied !== false,
    reflection_source:
      params.reflectionSource ||
      (params.mode === "upload"
        ? "upload-evidence"
        : params.mode === "deterministic-fallback"
          ? "deterministic-fallback"
          : "evidence-bounds"),
    evidence_policy: {
      deterministic_core: true,
      opinion_sections_labeled: true,
      evidence_backed_label: "EVIDENCE_BACKED" as const,
      opinion_only_label: "AI_OPINION_ONLY" as const,
      anti_drift_mode:
        params.mode === "upload"
          ? ("upload-evidence" as const)
          : params.mode === "deterministic-fallback"
            ? ("deterministic-fallback" as const)
            : ("evidence-bounded" as const),
    },
    ...(params.normalizedTargetUrl
      ? { normalized_target_url: params.normalizedTargetUrl }
      : {}),
    ...(params.fallbackMode ? { fallback_mode: params.fallbackMode } : {}),
    warnings: (params.warnings || []).filter(Boolean),
  };
}

function buildGeoSignalProfile(result: any) {
  const schemaCount = Number(result?.schema_markup?.json_ld_count || 0);
  const hasCanonical = Boolean(result?.technical_signals?.has_canonical);
  const wordCount = Number(result?.content_analysis?.word_count || 0);
  const brandEntityCount = Array.isArray(result?.brand_entities)
    ? result.brand_entities.length
    : 0;
  const entityClarity = Number(
    result?.domain_intelligence?.entity_clarity_score || 0,
  );
  const seo = result?.seo_diagnostics || {};
  const uniquenessStatus = String(
    seo?.content_uniqueness?.status || "",
  ).toLowerCase();

  const informationGain = (() => {
    if (
      wordCount >= 900 &&
      brandEntityCount >= 2 &&
      uniquenessStatus === "pass"
    )
      return "unique";
    if (
      wordCount >= 400 &&
      (uniquenessStatus === "pass" || uniquenessStatus === "warn")
    )
      return "standard";
    return "redundant";
  })();

  return {
    source_verified: entityClarity >= 45 || brandEntityCount >= 2,
    signal_consistent: schemaCount > 0 && hasCanonical,
    fact_unique: informationGain === "unique",
    relationship_anchored: schemaCount > 0 && brandEntityCount > 0,
    information_gain: informationGain as "unique" | "standard" | "redundant",
  };
}

function clampSignalScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function computeEntitySaturationScore(result: any): number {
  const brandEntityCount = Array.isArray(result?.brand_entities)
    ? result.brand_entities.length
    : 0;
  const wordCount = Number(result?.content_analysis?.word_count || 0);
  const entityClarity = clampSignalScore(
    Number(result?.domain_intelligence?.entity_clarity_score || 0),
  );

  const answerPresence = result?.answer_presence;
  const mentionCoverageRatio =
    answerPresence && Number(answerPresence?.queries_tested || 0) > 0
      ? Number(answerPresence.mentions_found || 0) /
      Number(answerPresence.queries_tested || 1)
      : Number.isFinite(Number(answerPresence?.citation_coverage_score))
        ? Number(answerPresence?.citation_coverage_score || 0) / 100
        : Number(result?.visibility_score || 0) / 100;

  const wordsPerThousand = Math.max(1, wordCount / 1000);
  const entityDensity = brandEntityCount / wordsPerThousand;
  // 6+ meaningful entities per 1k words is treated as fully saturated.
  const densityScore = clampSignalScore((entityDensity / 6) * 100);

  return clampSignalScore(
    entityClarity * 0.4 +
    clampSignalScore(mentionCoverageRatio * 100) * 0.35 +
    densityScore * 0.25,
  );
}

function computeNarrativeRepetitionScore(result: any): number {
  const infoGain = String(result?.geo_signal_profile?.information_gain || "")
    .trim()
    .toLowerCase();
  const uniquenessStatus = String(
    result?.seo_diagnostics?.content_uniqueness?.status || "",
  )
    .trim()
    .toLowerCase();
  const wordCount = Number(result?.content_analysis?.word_count || 0);

  const baseFromInfoGain =
    infoGain === "unique" ? 15 : infoGain === "standard" ? 45 : 80;
  const uniquenessAdjustment =
    uniquenessStatus === "pass" ? -10 : uniquenessStatus === "fail" ? 15 : 0;
  const thinContentAdjustment = wordCount > 0 && wordCount < 300 ? 10 : 0;

  return clampSignalScore(
    baseFromInfoGain + uniquenessAdjustment + thinContentAdjustment,
  );
}

function computeCitationElasticityScore(result: any): number {
  const answerPresence = result?.answer_presence;

  let baseScore: number;
  if (answerPresence && Number(answerPresence?.queries_tested || 0) > 0) {
    const survivalRate =
      Number(answerPresence.mentions_found || 0) /
      Number(answerPresence.queries_tested || 1);
    const coverage = Number(answerPresence?.citation_coverage_score || 0) / 100;
    const authority =
      Number(answerPresence?.authority_alignment_score || 0) / 100;
    const presence = Number(answerPresence?.answer_presence_score || 0) / 100;

    baseScore =
      survivalRate * 0.4 + coverage * 0.25 + authority * 0.2 + presence * 0.15;
  } else {
    const platformScores = result?.ai_platform_scores || {};
    const platformValues = [
      Number(platformScores.chatgpt || 0),
      Number(platformScores.perplexity || 0),
      Number(platformScores.google_ai || 0),
      Number(platformScores.claude || 0),
    ].filter((v) => Number.isFinite(v));
    const platformAvg =
      platformValues.length > 0
        ? platformValues.reduce((sum, v) => sum + v, 0) / platformValues.length
        : 0;
    const visibility = clampSignalScore(Number(result?.visibility_score || 0));
    baseScore = platformAvg / 100 * 0.7 + visibility / 100 * 0.3;
  }

  const infoGain = String(result?.geo_signal_profile?.information_gain || "")
    .trim()
    .toLowerCase();
  const resilienceModifier =
    infoGain === "unique" ? 0.05 : infoGain === "redundant" ? -0.08 : 0;

  return clampSignalScore((baseScore + resilienceModifier) * 100);
}

function buildContradictionReport(
  result: any,
  geo: ReturnType<typeof buildGeoSignalProfile>,
) {
  const issues: Array<{
    id: string;
    severity: "critical" | "high" | "medium" | "low";
    dimension: "source" | "signal" | "fact" | "relationship";
    title: string;
    detail: string;
    blocking: boolean;
    evidence_keys: string[];
  }> = [];
  const seo = result?.seo_diagnostics || {};
  const schemaCount = Number(result?.schema_markup?.json_ld_count || 0);
  const isUpload = String(result?.source_type || "").toLowerCase() === "upload";

  if (!isUpload && !result?.technical_signals?.has_canonical) {
    issues.push({
      id: "contradiction_missing_canonical",
      severity: "critical",
      dimension: "signal",
      title: "Canonical missing on live URL analysis",
      detail:
        "Canonical is absent, which creates index and citation ambiguity across duplicate URLs.",
      blocking: true,
      evidence_keys: ["ev_canonical"],
    });
  }

  if (schemaCount === 0) {
    issues.push({
      id: "contradiction_schema_absent",
      severity: "critical",
      dimension: "signal",
      title: "Primary schema not detected",
      detail:
        "No JSON-LD schema was extracted, reducing machine-verified identity and trust.",
      blocking: true,
      evidence_keys: ["ev_schema"],
    });
  }

  if (!geo.source_verified) {
    issues.push({
      id: "contradiction_entity_clarity",
      severity: "high",
      dimension: "source",
      title: "Primary entity identity is weak",
      detail:
        "Brand/entity clarity is too low for high-confidence source attribution.",
      blocking: true,
      evidence_keys: ["ev_title", "ev_h1"],
    });
  }

  if (
    String(seo?.title?.status || "").toLowerCase() === "fail" ||
    String(seo?.h1?.status || "").toLowerCase() === "fail"
  ) {
    issues.push({
      id: "contradiction_title_h1_alignment",
      severity: "high",
      dimension: "fact",
      title: "Title/H1 alignment is broken",
      detail:
        "Critical heading metadata is missing or malformed, which weakens extractive answer confidence.",
      blocking: true,
      evidence_keys: ["ev_title", "ev_h1_count"],
    });
  }

  if (!geo.fact_unique) {
    issues.push({
      id: "contradiction_information_gain_low",
      severity: "medium",
      dimension: "fact",
      title: "Information gain is low",
      detail:
        "Detected content appears redundant or too generic for preferential citation.",
      blocking: false,
      evidence_keys: ["ev_word_count"],
    });
  }

  if (!geo.relationship_anchored) {
    issues.push({
      id: "contradiction_relationship_anchor_weak",
      severity: "medium",
      dimension: "relationship",
      title: "Entity relationships are weakly anchored",
      detail:
        "Schema/entity linkage is incomplete, reducing graph-level trust signals for answer engines.",
      blocking: false,
      evidence_keys: ["ev_schema", "ev_title"],
    });
  }

  const blockerCount = issues.filter((issue) => issue.blocking).length;
  return {
    status:
      blockerCount > 0 ? "critical" : issues.length > 0 ? "attention" : "clean",
    blocker_count: blockerCount,
    issue_count: issues.length,
    issues,
  };
}

function attachTruthSignals<T extends Record<string, any>>(result: T): T {
  const geo = buildGeoSignalProfile(result);
  const resultWithGeo = {
    ...result,
    geo_signal_profile: geo,
  };
  const contradictions = buildContradictionReport(resultWithGeo, geo);
  const entitySaturationScore = computeEntitySaturationScore(resultWithGeo);
  const narrativeRepetitionScore = computeNarrativeRepetitionScore(resultWithGeo);
  const citationElasticityScore = computeCitationElasticityScore(resultWithGeo);
  return {
    ...resultWithGeo,
    entity_saturation_score: entitySaturationScore,
    narrative_repetition_score: narrativeRepetitionScore,
    citation_elasticity_score: citationElasticityScore,
    geo_signal_profile: geo,
    contradiction_report: contradictions,
  };
}

function evidenceMidpointScore(
  label: string,
  evidenceBounds?: Record<string, { floor: number; ceiling: number }>,
  fallbackScore = 0,
): number {
  const bound = evidenceBounds?.[label];
  if (!bound) return clampScore(fallbackScore);
  return clampScore((bound.floor + bound.ceiling) / 2);
}

function computeWeightedCategoryScore(
  categoryGrades: any[] | undefined,
  evidenceBounds?: Record<string, { floor: number; ceiling: number }>,
  fallbackScore = 0,
): number {
  return clampScore(
    REQUIRED_CATEGORIES.reduce((sum, { label, weight }) => {
      const grade = (categoryGrades || []).find(
        (cg: any) => cg?.label === label,
      );
      const categoryScore =
        typeof grade?.score === "number"
          ? clampScore(grade.score)
          : evidenceMidpointScore(label, evidenceBounds, fallbackScore);
      return sum + categoryScore * weight;
    }, 0),
  );
}

/** Deterministic platform score projection when richer platform signals are unavailable. */
function derivePlatformScoresDeterministic(baseScore: number): {
  chatgpt: number;
  perplexity: number;
  google_ai: number;
  claude: number;
} {
  return {
    chatgpt: clampScore(baseScore * 0.95),
    perplexity: clampScore(baseScore * 0.8),
    google_ai: clampScore(baseScore * 0.9),
    claude: clampScore(baseScore * 0.85),
  };
}

/** Evidence-based platform scores from rail intelligence. Returns flat number map for response compat. */
function derivePlatformScores(
  baseScore: number,
  sd?: any,
  schema?: any,
  url?: string,
): { chatgpt: number; perplexity: number; google_ai: number; claude: number } {
  if (!sd || !schema || !url) return derivePlatformScoresDeterministic(baseScore);
  try {
    const signals = extractPlatformSignals(sd, schema, url);
    const rich = computePlatformScores(signals);
    return {
      chatgpt: clampScore(rich.chatgpt.score),
      perplexity: clampScore(rich.perplexity.score),
      google_ai: clampScore(rich.google_ai.score),
      claude: clampScore(rich.claude.score),
    };
  } catch (e: any) {
    console.warn(
      "Platform intelligence scoring failed, using deterministic platform projection:",
      e?.message,
    );
    return derivePlatformScoresDeterministic(baseScore);
  }
}

type ModelTierScope =
  | "observer"
  | "starter"
  | "alignment"
  | "signal"
  | "scorefix"
  | "cross-tier";

type DerivedModelScore = {
  model_id: string;
  model_label: string;
  score: number;
  tier_scope: ModelTierScope;
  used_in_pipeline?: boolean;
};

type ModelProfile = {
  modelId: string;
  label: string;
  tierScope: ModelTierScope;
  bias: number;
  categoryWeights: Record<string, number>;
};

const METHODOLOGY_MODEL_PROFILES: ModelProfile[] = [
  {
    modelId: "deepseek/deepseek-v4-pro",
    label: "DeepSeek R1",
    tierScope: "observer",
    bias: 1,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "deepseek/deepseek-v3.2",
    label: "DeepSeek V3.2",
    tierScope: "observer",
    bias: 0,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "google/gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    tierScope: "observer",
    bias: 0,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "qwen/qwen3-32b",
    label: "Qwen3 32B",
    tierScope: "observer",
    bias: -1,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "meta-llama/llama-3.3-70b-instruct",
    label: "Llama 3.3 70B Instruct",
    tierScope: "observer",
    bias: -2,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "mistralai/mistral-small-3.2-24b-instruct",
    label: "Mistral Small 3.2",
    tierScope: "observer",
    bias: -3,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "openai/gpt-5-nano",
    label: "GPT-5 Nano",
    tierScope: "cross-tier",
    bias: 2,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
  {
    modelId: "anthropic/claude-sonnet-4.5",
    label: "Claude Sonnet 4.5",
    tierScope: "signal",
    bias: 1,
    categoryWeights: {
      "Schema & Structured Data": 0.2,
      "Content Depth": 0.18,
      "Technical Trust": 0.15,
      "Meta Tags & Open Graph": 0.15,
      "AI Readability": 0.12,
      "Heading Structure": 0.1,
      "Security & Trust": 0.1,
    },
  },
];

function normalizeModelId(rawModel: string | undefined | null): string {
  return String(rawModel || "")
    .trim()
    .replace(/:free$/i, "");
}

function deriveModelScores(params: {
  baseScore: number;
  categoryGrades?: Array<{ label?: string; score?: number }>;
  pipelineModels?: Array<string | undefined | null>;
}): DerivedModelScore[] {
  const clampedBase = clampScore(params.baseScore);
  const gradeMap = new Map<string, number>();

  for (const grade of params.categoryGrades || []) {
    if (typeof grade?.label !== "string") continue;
    if (typeof grade?.score !== "number" || !Number.isFinite(grade.score))
      continue;
    gradeMap.set(grade.label, clampScore(grade.score));
  }

  const activeModelIds = new Set(
    (params.pipelineModels || [])
      .map((model) => normalizeModelId(model))
      .filter(Boolean),
  );

  return METHODOLOGY_MODEL_PROFILES.map((profile) => {
    const weightedCategoryScore = Object.entries(
      profile.categoryWeights,
    ).reduce((sum, [label, weight]) => {
      const categoryScore = gradeMap.has(label)
        ? Number(gradeMap.get(label))
        : clampedBase;
      return sum + categoryScore * weight;
    }, 0);

    const usedInPipeline = activeModelIds.has(profile.modelId);
    const blendedScore =
      clampedBase * 0.55 +
      weightedCategoryScore * 0.45 +
      profile.bias +
      (usedInPipeline ? 2 : 0);

    return {
      model_id: profile.modelId,
      model_label: profile.label,
      score: clampScore(blendedScore),
      tier_scope: profile.tierScope,
      ...(usedInPipeline ? { used_in_pipeline: true } : {}),
    };
  });
}

function normalizeAnalysis(
  ai: any,
  evidenceBounds?: Record<string, { floor: number; ceiling: number }>,
): any {
  const gradeMap = new Map<string, any>();
  for (const g of Array.isArray(ai.category_grades) ? ai.category_grades : []) {
    if (g?.label) gradeMap.set(g.label, g);
  }

  const normalizedGrades = REQUIRED_CATEGORIES.map(({ label }) => {
    const existing = gradeMap.get(label);
    const baseFallback =
      typeof ai.visibility_score === "number" && isFinite(ai.visibility_score)
        ? ai.visibility_score
        : 0;
    let score: number;
    const useDeterministicEvidenceScore =
      DETERMINISTIC_CATEGORY_LABELS.has(label) && !!evidenceBounds?.[label];
    if (useDeterministicEvidenceScore) {
      score = evidenceMidpointScore(label, evidenceBounds, baseFallback);
    } else if (existing) {
      score =
        typeof existing.score === "number"
          ? clampScore(existing.score)
          : evidenceMidpointScore(label, evidenceBounds, baseFallback);
    } else {
      score = evidenceMidpointScore(label, evidenceBounds, baseFallback);
    }

    // ── Enforce evidence-based bounds ──
    if (evidenceBounds?.[label]) {
      const { floor, ceiling } = evidenceBounds[label];
      score = Math.max(floor, Math.min(ceiling, score));
    }

    if (existing) {
      return {
        grade: scoreToGrade(score),
        label,
        score,
        summary: typeof existing.summary === "string" ? existing.summary : "",
        strengths: Array.isArray(existing.strengths) ? existing.strengths : [],
        improvements: Array.isArray(existing.improvements)
          ? existing.improvements
          : [],
      };
    }
    return {
      grade: scoreToGrade(score),
      label,
      score,
      summary: "Not evaluated.",
      strengths: [],
      improvements: [],
    };
  });

  const derivedScore = Math.round(
    computeWeightedCategoryScore(normalizedGrades, evidenceBounds),
  );

  const aiScore =
    typeof ai.visibility_score === "number" && isFinite(ai.visibility_score)
      ? clampScore(ai.visibility_score)
      : derivedScore;

  // Tighter tolerance: AI score must stay very close to deterministic evidence-weighted scoring.
  const finalScore =
    Math.abs(aiScore - derivedScore) <= 5 ? aiScore : derivedScore;
  return {
    ...ai,
    visibility_score: finalScore,
    category_grades: normalizedGrades,
  };
}

function isUsableAiAnalysisPayload(payload: any): boolean {
  if (!payload || typeof payload !== "object") return false;

  const hasScore =
    typeof payload.visibility_score === "number" &&
    Number.isFinite(payload.visibility_score);
  const hasSummary =
    typeof payload.summary === "string" && payload.summary.trim().length >= 20;
  const hasCategories =
    Array.isArray(payload.category_grades) &&
    payload.category_grades.length >= 3;
  const hasRecommendations =
    Array.isArray(payload.recommendations) &&
    payload.recommendations.length >= 1;

  return hasScore && hasSummary && hasCategories && hasRecommendations;
}

// ─────────────────────────────────────────────────────────────────────────────
// Evidence-based scoring bounds
// Computes hard floor/ceiling from objective scraped evidence so different
// sites get meaningfully different scores. These bounds constrain both the
// AI prompt and the server-side normalisation.
// ─────────────────────────────────────────────────────────────────────────────
function computeEvidenceScores(
  sd: any,
  schema: any,
  url: string,
  llmReadability?: LLMReadabilityScore | null,
): Record<string, { floor: number; ceiling: number; reasons: string[] }> {
  const b: Record<
    string,
    { floor: number; ceiling: number; reasons: string[] }
  > = {};
  const normalizeBound = (bound: {
    floor: number;
    ceiling: number;
    reasons: string[];
  }) => {
    const floor = Math.max(0, Math.min(100, Math.round(bound.floor)));
    const ceiling = Math.max(0, Math.min(100, Math.round(bound.ceiling)));
    if (floor <= ceiling) {
      return { ...bound, floor, ceiling };
    }
    return {
      ...bound,
      floor: ceiling,
      ceiling,
      reasons: [
        ...bound.reasons,
        "Bound normalization applied (floor exceeded ceiling)",
      ],
    };
  };

  // ── Content Depth ──
  const wc: number = sd.wordCount || 0;
  const cR: string[] = [];
  const bodyText = String(sd.body || "").toLowerCase();
  const bodyWords = bodyText
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const lexicalDiversity =
    bodyWords.length > 0 ? new Set(bodyWords).size / bodyWords.length : 0;
  const schemaTypes = Array.isArray(schema?.schema_types)
    ? schema.schema_types.map((t: unknown) => String(t).toLowerCase())
    : [];
  let cF = 0,
    cC = 100;
  if (wc < 100) {
    cF = 0;
    cC = 15;
    cR.push(`${wc} words - critically thin`);
  } else if (wc < 300) {
    cF = 5;
    cC = 35;
    cR.push(`${wc} words - insufficient for AI citation`);
  } else if (wc < 600) {
    cF = 15;
    cC = 55;
    cR.push(`${wc} words - sparse`);
  } else if (wc < 1000) {
    cF = 30;
    cC = 75;
    cR.push(`${wc} words - adequate`);
  } else if (wc < 1200) {
    cF = 45;
    cC = 88;
    cR.push(`${wc} words - good depth`);
  } else {
    cF = 55;
    cC = 100;
    cR.push(`${wc} words - strong depth`);
  }
  if (wc >= 2200 && lexicalDiversity >= 0.42 && schemaTypes.length >= 6) {
    cF = Math.max(cF, 82);
    cR.push(
      "Exceptional depth, lexical diversity, and rich structured context",
    );
  } else if (wc >= 2000 && lexicalDiversity >= 0.4 && schemaTypes.length >= 5) {
    cF = Math.max(cF, 78);
    cR.push("Substantial depth with broad vocabulary and structured context");
  } else if (
    wc >= 1800 &&
    lexicalDiversity >= 0.38 &&
    schemaTypes.length >= 5
  ) {
    cF = Math.max(cF, 76);
    cR.push("Strong depth with broad vocabulary and multi-entity schema");
  } else if (
    wc >= 1800 &&
    lexicalDiversity >= 0.42 &&
    schemaTypes.length >= 4
  ) {
    cF = Math.max(cF, 66);
    cR.push("High-depth, diverse content with broad structured context");
  } else if (wc >= 1400 && lexicalDiversity >= 0.38) {
    cF = Math.max(cF, 60);
    cR.push("Strong content depth and lexical diversity");
  }
  b["Content Depth"] = normalizeBound({
    floor: cF,
    ceiling: cC,
    reasons: cR,
  });

  // ── Heading Structure ──
  const h1 = sd.headings?.h1?.length || 0;
  const h2 = sd.headings?.h2?.length || 0;
  const h3 = sd.headings?.h3?.length || 0;
  const hR: string[] = [];
  let hF = 0,
    hC = 100;
  if (h1 === 0) {
    hF = 0;
    hC = 20;
    hR.push("No H1 - critical");
  } else if (h1 > 1) {
    hF = 5;
    hC = 45;
    hR.push(`${h1} H1 tags - should be 1`);
  } else {
    hF = 40;
    hR.push("Single H1");
  }
  if (h2 === 0 && h3 === 0) {
    hC = Math.min(hC, 55);
    hR.push("No subheadings");
  } else if (h2 > 0 && h3 > 0) {
    hF = Math.max(hF, 50);
    hR.push("H2+H3 hierarchy");
  } else if (h2 > 0) {
    hF = Math.max(hF, 35);
    hR.push(`${h2} H2 tags`);
  }
  if (h1 === 1 && h2 >= 14 && h3 >= 14) {
    hF = Math.max(hF, 86);
    hR.push(
      "Exceptional heading architecture with deep subsection granularity",
    );
  } else if (h1 === 1 && h2 >= 10 && h3 >= 10) {
    hF = Math.max(hF, 82);
    hR.push(
      "Comprehensive heading architecture with extensive subsection depth",
    );
  } else if (h1 === 1 && h2 >= 6 && h3 >= 6) {
    hF = Math.max(hF, 68);
    hR.push("Robust heading hierarchy with deep section structure");
  } else if (h1 === 1 && h2 >= 4 && h3 >= 2) {
    hF = Math.max(hF, 60);
    hR.push("Strong heading hierarchy");
  }
  b["Heading Structure"] = normalizeBound({
    floor: hF,
    ceiling: hC,
    reasons: hR,
  });

  // ── Schema & Structured Data ──
  const sc = schema.json_ld_count || 0;
  const hasOrg = schema.has_organization_schema;
  const hasFaq = schema.has_faq_schema;
  const sR: string[] = [];
  let sF = 0,
    sC = 100;
  const hasWebsite = schemaTypes.includes("website");
  const hasSoftwareApp = schemaTypes.includes("softwareapplication");
  if (sc === 0) {
    sF = 0;
    sC = 12;
    sR.push("No JSON-LD - critical gap");
  } else if (sc === 1 && !hasOrg) {
    sF = 8;
    sC = 40;
    sR.push("1 schema, no Organization");
  } else if (hasOrg && hasFaq && sc >= 2) {
    sF = 55;
    sC = 100;
    sR.push(`${sc} schemas w/ Org+FAQ`);
  } else if (hasOrg) {
    sF = 30;
    sC = 75;
    sR.push(`${sc} schemas w/ Organization`);
  } else {
    sF = 12;
    sC = 55;
    sR.push(`${sc} schema blocks`);
  }
  if (
    hasOrg &&
    hasFaq &&
    hasWebsite &&
    hasSoftwareApp &&
    sc >= 8 &&
    schemaTypes.length >= 10
  ) {
    sF = Math.max(sF, 82);
    sR.push("Exceptional schema depth with comprehensive entity graph");
  } else if (hasOrg && hasFaq && hasWebsite && hasSoftwareApp && sc >= 5) {
    sF = Math.max(sF, 70);
    sR.push("Comprehensive schema stack (Org+FAQ+WebSite+SoftwareApplication)");
  } else if (hasOrg && hasFaq && sc >= 4) {
    sF = Math.max(sF, 64);
    sR.push("Strong multi-entity structured data coverage");
  }
  // Penalize schema validation errors (Review type, duplicate fields, etc.)
  const validationErrors = schema.validation_errors || [];
  if (validationErrors.length > 0) {
    const penalty = Math.min(validationErrors.length * 8, 25);
    sC = Math.min(sC, 100 - penalty);
    sR.push(`${validationErrors.length} schema validation error(s) detected`);
  }
  // ── Comprehensive schema quality score integration ──
  const schemaScore = schema.schema_score;
  if (schemaScore && typeof schemaScore.total === "number") {
    const sq = schemaScore.total;
    if (sq >= 85) {
      sF = Math.max(sF, 88);
      sR.push(
        `Schema quality ${sq}/100 - exceptional (entity graph, properties, vocabulary)`,
      );
    } else if (sq >= 70) {
      sF = Math.max(sF, 75);
      sR.push(`Schema quality ${sq}/100 - strong implementation`);
    } else if (sq >= 50) {
      sF = Math.max(sF, 55);
      sR.push(`Schema quality ${sq}/100 - moderate implementation`);
    } else if (sq >= 30) {
      sF = Math.max(sF, 30);
      sR.push(`Schema quality ${sq}/100 - basic implementation`);
    } else if (sq > 0) {
      sR.push(`Schema quality ${sq}/100 - minimal schema presence`);
    }
    // Entity graph bonus
    if (schemaScore.entityGraph && schemaScore.entityGraph.score >= 12) {
      sF = Math.max(sF, sF + 3);
      sR.push("Rich @id entity graph with cross-references");
    }
  }
  b["Schema & Structured Data"] = normalizeBound({
    floor: sF,
    ceiling: sC,
    reasons: sR,
  });

  // ── Meta Tags & Open Graph ──
  const hasTitle = !!sd.title?.trim();
  const titleLen = sd.title?.trim().length || 0;
  const hasDesc = !!sd.meta?.description?.trim();
  const descLen = sd.meta?.description?.trim().length || 0;
  const hasOgTitle = !!sd.meta?.ogTitle?.trim();
  const hasOgDescription = !!sd.meta?.ogDescription?.trim();
  const hasOg = hasOgTitle || hasOgDescription;
  const mR: string[] = [];
  let mF = 0,
    mC = 100;
  if (!hasTitle) {
    mC = Math.min(mC, 25);
    mR.push("No title");
  } else if (titleLen < 20 || titleLen > 70) {
    mC = Math.min(mC, 70);
    mR.push(`Title ${titleLen}ch (ideal 30-60)`);
  } else {
    mF = Math.max(mF, 30);
    mR.push(`Title OK (${titleLen}ch)`);
  }
  if (!hasDesc) {
    mC = Math.min(mC, 40);
    mR.push("No meta description");
  } else if (descLen < 50 || descLen > 165) {
    mC = Math.min(mC, 75);
    mR.push(`Desc ${descLen}ch (ideal 120-155)`);
  } else {
    mF = Math.max(mF, 35);
    mR.push(`Desc OK (${descLen}ch)`);
  }
  if (!hasOg) {
    mC = Math.min(mC, 65);
    mR.push("No Open Graph");
  } else {
    mF = Math.max(mF, 25);
    mR.push("OG present");
  }
  if (
    titleLen >= 30 &&
    titleLen <= 60 &&
    descLen >= 120 &&
    descLen <= 155 &&
    hasOgTitle &&
    hasOgDescription
  ) {
    mF = Math.max(mF, 90);
    mR.push("Title + description + full OG alignment");
  } else if (
    titleLen >= 30 &&
    titleLen <= 60 &&
    descLen >= 120 &&
    descLen <= 155 &&
    hasOg
  ) {
    mF = Math.max(mF, 82);
    mR.push("Strong title/description with Open Graph support");
  }
  b["Meta Tags & Open Graph"] = normalizeBound({
    floor: mF,
    ceiling: mC,
    reasons: mR,
  });

  // ── Technical Trust ──
  const isHttps = url.startsWith("https");
  const hasCan = !!sd.canonical;
  const intLinks: number = sd.links?.internal || 0;
  const responseMs = Number(sd.pageLoadMs || sd.lcpMs || 0);
  const rawHtml = String(sd.html || "");
  const imgTags = rawHtml.match(/<img\b[^>]*>/gi) || [];
  const imgsWithAlt = imgTags.filter((tag) =>
    /\balt\s*=\s*(['"])(.*?)\1/i.test(tag),
  ).length;
  const altCoverage = imgTags.length > 0 ? imgsWithAlt / imgTags.length : 1;
  const landmarkCount = [
    /<main\b/i,
    /<nav\b/i,
    /<header\b/i,
    /<footer\b/i,
    /<aside\b/i,
  ].reduce((acc, regex) => acc + (regex.test(rawHtml) ? 1 : 0), 0);
  const tR: string[] = [];
  let tF = 0,
    tC = 100;
  if (!isHttps) {
    tC = Math.min(tC, 35);
    tR.push("No HTTPS");
  } else {
    tF = Math.max(tF, 30);
    tR.push("HTTPS");
  }
  if (!hasCan) {
    tC = Math.min(tC, 70);
    tR.push("No canonical");
  } else {
    tF = Math.max(tF, 20);
    tR.push("Canonical present");
  }
  if (intLinks === 0) {
    tC = Math.min(tC, 55);
    tR.push("No internal links");
  } else if (intLinks >= 5) {
    tF = Math.max(tF, 35);
    tR.push(`${intLinks} internal links`);
  }
  if (responseMs > 0) {
    if (responseMs <= 1800) {
      tF = Math.max(tF, 45);
      tR.push(`Fast page load (${responseMs}ms)`);
    } else if (responseMs <= 3000) {
      tF = Math.max(tF, 35);
      tR.push(`Moderate page load (${responseMs}ms)`);
    } else {
      tC = Math.min(tC, 78);
      tR.push(`Slow page load (${responseMs}ms)`);
    }
  }
  if (imgTags.length >= 3) {
    if (altCoverage >= 0.9) {
      tF = Math.max(tF, 40);
      tR.push(`Image alt coverage ${(altCoverage * 100).toFixed(0)}%`);
    } else if (altCoverage < 0.6) {
      tC = Math.min(tC, 82);
      tR.push(`Low image alt coverage ${(altCoverage * 100).toFixed(0)}%`);
    }
  }
  if (landmarkCount >= 2) {
    tF = Math.max(tF, 38);
    tR.push("Semantic landmarks present");
  } else {
    tC = Math.min(tC, 88);
    tR.push("Limited semantic landmarks");
  }
  if (
    isHttps &&
    hasCan &&
    intLinks >= 8 &&
    responseMs > 0 &&
    responseMs <= 1800 &&
    altCoverage >= 0.9 &&
    landmarkCount >= 3
  ) {
    tF = Math.max(tF, 90);
    tR.push("Strong technical + accessibility baseline");
  } else if (
    isHttps &&
    hasCan &&
    intLinks >= 5 &&
    responseMs > 0 &&
    responseMs <= 3000
  ) {
    tF = Math.max(tF, 78);
    tR.push("Solid crawlability and performance baseline");
  }
  b["Technical Trust"] = normalizeBound({ floor: tF, ceiling: tC, reasons: tR });

  // ── AI Readability ──
  const rR: string[] = [];
  let rF = 0,
    rC = 100;
  if (wc < 200) {
    rF = 0;
    rC = 20;
    rR.push("Content too thin for AI citation");
  } else if (wc < 500) {
    rC = Math.min(rC, 55);
    rR.push("Limited depth for citability");
  }
  if (h1 === 0 && h2 === 0) {
    rC = Math.min(rC, 30);
    rR.push("No heading structure");
  }
  if (sc > 0 && wc > 600) {
    rF = Math.max(rF, 35);
    rR.push("Schema + content depth aids AI");
  }
  if (hasFaq) {
    rF = Math.max(rF, 40);
    rR.push("FAQ schema boosts citability");
  }
  if (wc >= 1200 && h1 === 1 && h2 >= 4 && sc >= 3 && hasFaq) {
    rF = Math.max(rF, 88);
    rR.push("High-depth structured content with FAQ entities");
  } else if (wc >= 900 && h1 === 1 && h2 >= 2 && sc >= 2) {
    rF = Math.max(rF, 78);
    rR.push("Strong depth + heading + schema alignment");
  }
  // ── LLM Readability entity clarity modifier ──
  if (llmReadability) {
    const ec = llmReadability.entity_clarity.score;
    if (ec >= 85) {
      rF = Math.max(rF, rF + 4);
      rR.push(`LLM entity clarity strong (${ec}/100)`);
    } else if (ec >= 70) {
      rF = Math.max(rF, rF + 2);
      rR.push(`LLM entity clarity good (${ec}/100)`);
    } else if (ec < 40) {
      rC = Math.min(rC, rC - 5);
      rR.push(`LLM entity clarity weak (${ec}/100)`);
    }
  }
  b["AI Readability"] = normalizeBound({
    floor: rF,
    ceiling: rC,
    reasons: rR,
  });

  // ── Security & Trust ──
  const secR: string[] = [];
  let secF = 0,
    secC = 100;
  const sameAsCount = Array.isArray(schema?.same_as_links)
    ? schema.same_as_links.length
    : Number(schema?.same_as_count || 0);
  const hasPersonSchema = schemaTypes.includes("person");
  const hasAuthorSignal =
    hasPersonSchema ||
    /"author"\s*:/i.test(String(schema?.raw_json_ld || "")) ||
    /\b(author|byline)\b/i.test(String(rawHtml || ""));
  const hasPolicySignal = /\b(privacy|terms|security|trust|contact)\b/i.test(
    String(rawHtml || ""),
  );

  if (!isHttps) {
    secC = Math.min(secC, 35);
    secR.push("HTTPS missing");
  } else {
    secF = Math.max(secF, 35);
    secR.push("HTTPS enforced");
  }

  if (sameAsCount >= 2) {
    secF = Math.max(secF, 48);
    secR.push(`${sameAsCount} sameAs trust links detected`);
  } else if (sameAsCount === 1) {
    secF = Math.max(secF, 35);
    secR.push("Limited sameAs trust links");
  } else {
    secC = Math.min(secC, 72);
    secR.push("No sameAs trust links");
  }

  if (hasAuthorSignal) {
    secF = Math.max(secF, 45);
    secR.push("Author/entity trust signal detected");
  } else {
    secC = Math.min(secC, 78);
    secR.push("No explicit author/entity trust signal");
  }

  if (hasPolicySignal) {
    secF = Math.max(secF, 52);
    secR.push("Trust-policy/contact signals present");
  } else {
    secC = Math.min(secC, 82);
    secR.push("Limited policy/trust disclosure signals");
  }

  if (isHttps && sameAsCount >= 2 && hasAuthorSignal && hasPolicySignal) {
    secF = Math.max(secF, 88);
    secR.push("Strong trust baseline: transport, identity, and policy signals");
  }

  b["Security & Trust"] = normalizeBound({
    floor: secF,
    ceiling: secC,
    reasons: secR,
  });

  return b;
}

function deriveCitationReasoningSignals(sd: any, schema: any): {
  codes: string[];
  penalty: number;
} {
  const codes = new Set<string>();
  const schemaTypes = Array.isArray(schema?.schema_types)
    ? schema.schema_types.map((type: unknown) => String(type).toLowerCase())
    : [];
  const metaDescription = String(sd?.meta?.description || '').trim();
  const title = String(sd?.title || '').trim();
  const wordCount = Number(sd?.wordCount || 0);
  const headingCount =
    Number(sd?.headings?.h1?.length || 0) + Number(sd?.headings?.h2?.length || 0);
  const pageLoad = Number(sd?.pageLoadMs || sd?.lcpMs || 0);
  const externalLinks = Number(sd?.links?.external || 0);
  const llmsFetched = Boolean((sd as any)?.llmsTxt?.fetched);
  const llmsPresent = Boolean((sd as any)?.llmsTxt?.present);

  const aiBlocked =
    sd?.robots?.fetched === true &&
    (sd?.robots?.allows?.gptbot === false ||
      (sd?.robots?.allows as any)?.GPTBot === false ||
      (sd?.robots?.allows as any)?.openai === false);

  if (aiBlocked) codes.add('CRAWLER_BLOCKED');
  if ((schema?.json_ld_count || 0) === 0) codes.add('NO_STRUCTURED_DATA');
  if (
    !schemaTypes.includes('organization') &&
    !schemaTypes.includes('person') &&
    !schemaTypes.includes('website')
  ) {
    codes.add('MISSING_ENTITY_IDENTITY');
  }
  if (!title || title.length < 20) codes.add('NO_TITLE_OR_WEAK_TITLE');
  if (!metaDescription || metaDescription.length < 70) codes.add('NO_META_DESCRIPTION');
  if (wordCount < 500) codes.add('THIN_OR_NON_ANSWER_CONTENT');
  if (headingCount < 3) codes.add('WEAK_HEADING_STRUCTURE');
  if (llmsFetched && !llmsPresent) codes.add('MISSING_LLM_GUIDANCE');
  if (externalLinks < 1) codes.add('LOW_TRUST_LINK_SIGNALS');
  if (pageLoad > 3000) codes.add('SLOW_OR_UNSTABLE_TECHNICAL_SURFACE');

  const reasonPenaltyWeights: Record<string, number> = {
    CRAWLER_BLOCKED: 12,
    NO_STRUCTURED_DATA: 10,
    MISSING_ENTITY_IDENTITY: 8,
    NO_TITLE_OR_WEAK_TITLE: 6,
    NO_META_DESCRIPTION: 5,
    THIN_OR_NON_ANSWER_CONTENT: 8,
    WEAK_HEADING_STRUCTURE: 4,
    MISSING_LLM_GUIDANCE: 4,
    LOW_TRUST_LINK_SIGNALS: 3,
    SLOW_OR_UNSTABLE_TECHNICAL_SURFACE: 3,
  };

  let penalty = 0;
  for (const code of codes) {
    penalty += reasonPenaltyWeights[code] || 0;
  }

  return {
    codes: Array.from(codes),
    penalty: Math.min(18, penalty),
  };
}

function buildDeterministicAnalysis(
  sd: any,
  schema: any,
  url: string,
  evidenceBounds: Record<
    string,
    { floor: number; ceiling: number; reasons: string[] }
  >,
  host: string,
) {
  const categoryGrades = REQUIRED_CATEGORIES.map(({ label, weight }) => {
    const bound = evidenceBounds[label] || {
      floor: 20,
      ceiling: 55,
      reasons: ["Limited evidence"],
    };
    const spread = Math.max(0, bound.ceiling - bound.floor);
    const score = Math.round(
      Math.min(100, Math.max(0, bound.floor + spread * 0.55 + weight * 5)),
    );
    // Reasons are neutral findings ("312 words - thin content"), so sort them
    // by wording instead of treating the first two as strengths.
    const { strengths, improvements } = classifyReasons(bound.reasons);
    return {
      grade: scoreToGrade(score),
      label,
      score,
      summary: `Evidence-based fallback score from scraped signals (${bound.floor}-${bound.ceiling}).`,
      strengths,
      improvements,
    };
  });

  const visibilityScore = Math.round(
    Math.min(
      100,
      Math.max(
        0,
        REQUIRED_CATEGORIES.reduce(
          (sum, { weight }, i) => sum + categoryGrades[i].score * weight,
          0,
        ),
      ),
    ),
  );

  const wordCount = sd?.wordCount || 0;
  const h1Count = sd?.headings?.h1?.length || 0;
  const schemaCount = schema?.json_ld_count || 0;
  const hasMetaDescription = !!sd?.meta?.description;
  const hasFaqSchema = !!schema?.has_faq_schema;
  const hasCanonical = !!sd?.canonical;
  const isHttps = String(url || "").startsWith("https://");

  const recommendations: any[] = [];
  if (wordCount < 800) {
    recommendations.push({
      priority: "high",
      category: "Content Depth",
      title: "Increase crawlable content depth",
      description: `Current body content is ${wordCount} words. Expand to 900-1200+ words on core pages with concrete facts and entities.`,
      impact: "Improves AI retrieval coverage and citation confidence.",
      difficulty: "medium",
      implementation:
        "Add complete sections for proof points, FAQs, and differentiators directly in server-rendered HTML.",
      evidence_ids: ["ev_word_count"],
    });
  }
  if (h1Count !== 1) {
    recommendations.push({
      priority: "high",
      category: "Heading Structure",
      title: "Fix heading hierarchy",
      description:
        h1Count === 0
          ? "No H1 heading detected."
          : `${h1Count} H1 headings detected; keep exactly one.`,
      impact: "Improves topic clarity for AI and search parsing.",
      difficulty: "easy",
      implementation:
        "Use one descriptive H1, then organize sections under H2/H3.",
      evidence_ids: ["ev_h1_count"],
    });
  }
  if (schemaCount === 0) {
    recommendations.push({
      priority: "high",
      category: "Schema & Structured Data",
      title: "Add JSON-LD schema",
      description: "No structured data was detected.",
      impact: "Improves machine-readability and citation reliability.",
      difficulty: "medium",
      implementation:
        "Add Organization and WebPage schema first, then FAQ where applicable.",
      evidence_ids: ["ev_schema"],
    });
  }
  if (!hasMetaDescription) {
    recommendations.push({
      priority: "medium",
      category: "Meta Tags & Open Graph",
      title: "Add a strong meta description",
      description: "Meta description is missing.",
      impact: "Improves snippet quality and relevance signals.",
      difficulty: "easy",
      implementation:
        "Write a 120-155 character description with value proposition + entity terms.",
      evidence_ids: ["ev_meta_description"],
    });
  }
  if (!hasCanonical) {
    recommendations.push({
      priority: "medium",
      category: "Technical Trust",
      title: "Set canonical URL",
      description: "Canonical tag is missing.",
      impact: "Prevents duplicate URL ambiguity for crawlers.",
      difficulty: "easy",
      implementation:
        "Add a canonical link element in the head for each canonical page.",
      evidence_ids: ["ev_canonical"],
    });
  }
  if (!isHttps) {
    recommendations.push({
      priority: "high",
      category: "Technical Trust",
      title: "Enforce HTTPS",
      description: "URL is not served over HTTPS.",
      impact: "Required trust and indexing baseline for modern engines.",
      difficulty: "medium",
      implementation: "Enable TLS and redirect all HTTP traffic to HTTPS.",
      evidence_ids: ["ev_https"],
    });
  }

  if (recommendations.length < 6 && (!hasFaqSchema || wordCount < 1200)) {
    recommendations.push({
      priority: "medium",
      category: "AI Readability",
      title: "Add entity-focused FAQ section",
      description:
        "Strengthen machine-readable Q&A around services, pricing, and differentiators.",
      impact: "Increases answer extraction quality for AI engines.",
      difficulty: "medium",
      implementation: "Add 5-8 FAQs with concise answers and schema markup.",
      evidence_ids: ["ev_schema", "ev_word_count"],
    });
  } else if (recommendations.length < 6) {
    recommendations.push({
      priority: "medium",
      category: "AI Readability",
      title: "Expand answer-style sections with cited claims",
      description:
        "Add short Q&A blocks with evidence-backed facts in core sections to increase extractability.",
      impact: "Improves citation precision and answer snippet quality.",
      difficulty: "medium",
      implementation:
        "Add 3-5 concise answer blocks with concrete stats/examples and consistent entity naming.",
      evidence_ids: ["ev_word_count", "ev_schema"],
    });
  }

  return {
    visibility_score: visibilityScore,
    // No provider ran, so there is no per-platform evidence. Fixed multipliers
    // (0.95 / 0.82 / ...) presented invented differences between platforms;
    // every platform now carries the same evidence-bounded score, flagged.
    ai_platform_scores: {
      chatgpt: visibilityScore,
      perplexity: visibilityScore,
      google_ai: visibilityScore,
      claude: visibilityScore,
    },
    ai_platform_scores_source: "deterministic_uniform" as const,
    summary: `Partial analysis failure recorded for ${host}: provider-backed scoring timed out, so this run uses deterministic scoring from the latest crawl evidence.`,
    key_takeaways: [
      "This report is generated from current scraped technical and content evidence without provider inference.",
      "Visibility score and category grades are bounded by objective on-page signals.",
      "Provider failure is recorded separately so scoring remains traceable and reproducible.",
    ],
    topical_keywords: extractDeterministicKeywords(sd),
    keyword_intelligence: [],
    brand_entities: extractDeterministicEntities(sd, host),
    recommendations,
    category_grades: categoryGrades,
    content_highlights: [
      {
        area: "heading",
        found: `${h1Count} H1 detected`,
        status: h1Count === 1 ? "good" : "warning",
        note: "Heading hierarchy impacts AI parsing.",
        source_id: "ev_h1_count",
      },
      {
        area: "schema",
        found: `${schemaCount} JSON-LD blocks`,
        status: schemaCount > 0 ? "good" : "critical",
        note: "Structured data supports citation confidence.",
        source_id: "ev_schema",
      },
      {
        area: "meta-tags",
        found: hasMetaDescription
          ? "Meta description present"
          : "Meta description missing",
        status: hasMetaDescription ? "good" : "warning",
        note: "Metadata improves contextual relevance.",
        source_id: "ev_meta_description",
      },
      {
        area: "technical",
        found: isHttps ? "HTTPS enabled" : "HTTPS missing",
        status: isHttps ? "good" : "critical",
        note: "HTTPS is a baseline trust signal.",
        source_id: "ev_https",
      },
      {
        area: "content",
        found: `${wordCount} words`,
        status: wordCount >= 800 ? "good" : "warning",
        note: "Depth directly affects answer quality and citations.",
        source_id: "ev_word_count",
      },
    ],
    crypto_intelligence: {
      has_crypto_signals: false,
      summary: "No cryptocurrency-related content detected",
      detected_assets: [],
      keywords: [],
      wallet_addresses: [],
      sentiment: "neutral" as const,
      risk_notes: [],
      chain_networks: [],
      onchain_enriched: false,
      experimental: true as const,
    },
  };
}

function computeSeoDiagnostics(
  sd: any,
  schema: any,
  technicalSignals: {
    response_time_ms?: number;
    https_enabled?: boolean;
    has_canonical?: boolean;
  },
  sourceType: "url" | "upload" = "url",
) {
  const title = (sd?.title || "").trim();
  const titleLen = title.length;
  const metaDesc = (sd?.meta?.description || "").trim();
  const metaLen = metaDesc.length;
  const h1Count = sd?.headings?.h1?.length || 0;
  const schemaCount = schema?.json_ld_count || 0;
  const hasCanonical = !!technicalSignals?.has_canonical;
  const hasHttps = !!technicalSignals?.https_enabled;
  const responseTimeMs = Number(technicalSignals?.response_time_ms || 0);
  const robotsMeta = (
    (sd?.html || "").match(
      /<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    )?.[1] || ""
  ).toLowerCase();
  const isNoindex = robotsMeta.includes("noindex");
  const internalLinks = Number(sd?.links?.internal || 0);
  const bodyText = String(sd?.body || "").toLowerCase();
  const words = bodyText
    .split(/\s+/)
    .map((word) => word.trim())
    .filter(Boolean);
  const uniqueWordRatio =
    words.length > 0 ? new Set(words).size / words.length : 0;
  const html = String(sd?.html || "");
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const imagesWithAlt = imgTags.filter((tag) =>
    /\balt\s*=\s*(['"])(.*?)\1/i.test(tag),
  ).length;
  const altCoverage = imgTags.length > 0 ? imagesWithAlt / imgTags.length : 1;
  const landmarkCount = [
    /<main\b/i,
    /<nav\b/i,
    /<header\b/i,
    /<footer\b/i,
    /<aside\b/i,
  ].reduce((acc, regex) => acc + (regex.test(html) ? 1 : 0), 0);
  const formInputCount = (html.match(/<(input|textarea|select)\b/gi) || [])
    .length;
  const labelTagCount = (html.match(/<label\b/gi) || []).length;
  const ariaLabelCount = (
    html.match(/\baria-label\s*=\s*['"][^'"]+['"]/gi) || []
  ).length;

  return {
    title:
      titleLen >= 30 && titleLen <= 60
        ? {
          status: "pass" as const,
          detail: `Title length ${titleLen} chars (ideal range).`,
        }
        : titleLen > 0
          ? {
            status: "warn" as const,
            detail: `Title length ${titleLen} chars (recommended 30-60).`,
          }
          : { status: "fail" as const, detail: "Missing page title." },

    meta_description:
      metaLen >= 120 && metaLen <= 155
        ? {
          status: "pass" as const,
          detail: `Meta description ${metaLen} chars (ideal range).`,
        }
        : metaLen > 0
          ? {
            status: "warn" as const,
            detail: `Meta description ${metaLen} chars (recommended 120-155).`,
          }
          : { status: "fail" as const, detail: "Missing meta description." },

    h1:
      h1Count === 1
        ? { status: "pass" as const, detail: "Exactly one H1 found." }
        : h1Count > 1
          ? {
            status: "warn" as const,
            detail: `${h1Count} H1 tags found (recommended exactly one).`,
          }
          : { status: "fail" as const, detail: "No H1 heading found." },

    schema:
      schemaCount >= 2
        ? {
          status: "pass" as const,
          detail: `${schemaCount} JSON-LD schema blocks detected.`,
        }
        : schemaCount === 1
          ? {
            status: "warn" as const,
            detail:
              "One schema block detected; add FAQ/Organization coverage.",
          }
          : { status: "fail" as const, detail: "No JSON-LD schema detected." },

    canonical: hasCanonical
      ? { status: "pass" as const, detail: "Canonical tag present." }
      : { status: "warn" as const, detail: "Canonical tag missing." },

    https:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail: "HTTPS not applicable for uploaded file context.",
        }
        : hasHttps
          ? { status: "pass" as const, detail: "HTTPS enabled." }
          : { status: "fail" as const, detail: "HTTPS not enabled." },

    robots:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail:
            "robots directives not applicable for uploaded file context.",
        }
        : robotsMeta
          ? isNoindex
            ? {
              status: "fail" as const,
              detail: `Robots directive includes noindex (${robotsMeta}).`,
            }
            : {
              status: "pass" as const,
              detail: `Robots directive detected (${robotsMeta}).`,
            }
          : {
            status: "warn" as const,
            detail: "No robots meta directive detected.",
          },

    indexability:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail:
            "Indexability is not directly verifiable for uploaded files.",
        }
        : isNoindex
          ? { status: "fail" as const, detail: "Page is marked noindex." }
          : {
            status: "pass" as const,
            detail: "No noindex directive detected.",
          },

    internal_link_health:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail:
            "Internal link architecture requires live-site crawl context.",
        }
        : internalLinks >= 3
          ? {
            status: "pass" as const,
            detail: `${internalLinks} internal links detected.`,
          }
          : internalLinks > 0
            ? {
              status: "warn" as const,
              detail: `${internalLinks} internal links detected; add more contextual links.`,
            }
            : {
              status: "fail" as const,
              detail: "No internal links detected.",
            },

    content_uniqueness:
      words.length < 120
        ? {
          status: "warn" as const,
          detail: `Content is thin (${words.length} words), uniqueness confidence is limited.`,
        }
        : uniqueWordRatio >= 0.6
          ? {
            status: "pass" as const,
            detail: `Lexical diversity ratio ${(uniqueWordRatio * 100).toFixed(0)}% suggests non-duplicative content.`,
          }
          : uniqueWordRatio >= 0.45
            ? {
              status: "warn" as const,
              detail: `Lexical diversity ratio ${(uniqueWordRatio * 100).toFixed(0)}% indicates moderate repetition.`,
            }
            : {
              status: "fail" as const,
              detail: `Lexical diversity ratio ${(uniqueWordRatio * 100).toFixed(0)}% indicates heavy repetition/thin uniqueness.`,
            },

    performance_hint:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail:
            "Response-time performance is not available for uploaded files.",
        }
        : responseTimeMs > 0
          ? responseTimeMs <= 1800
            ? {
              status: "pass" as const,
              detail: `Response time ${responseTimeMs}ms (good).`,
            }
            : responseTimeMs <= 3000
              ? {
                status: "warn" as const,
                detail: `Response time ${responseTimeMs}ms (needs improvement).`,
              }
              : {
                status: "fail" as const,
                detail: `Response time ${responseTimeMs}ms (slow for crawl/index reliability).`,
              }
          : {
            status: "warn" as const,
            detail: "Response-time metric unavailable for this scan.",
          },

    image_alt_coverage:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail:
            "Image alt coverage is not available for uploaded file context.",
        }
        : imgTags.length === 0
          ? {
            status: "warn" as const,
            detail: "No images found; alt coverage not applicable.",
          }
          : altCoverage >= 0.9
            ? {
              status: "pass" as const,
              detail: `Alt text coverage ${(altCoverage * 100).toFixed(0)}% (${imagesWithAlt}/${imgTags.length}).`,
            }
            : altCoverage >= 0.7
              ? {
                status: "warn" as const,
                detail: `Alt text coverage ${(altCoverage * 100).toFixed(0)}% (${imagesWithAlt}/${imgTags.length}); improve for accessibility.`,
              }
              : {
                status: "fail" as const,
                detail: `Alt text coverage ${(altCoverage * 100).toFixed(0)}% (${imagesWithAlt}/${imgTags.length}); many images are unlabeled.`,
              },

    semantic_landmarks:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail: "Semantic landmarks require live HTML context.",
        }
        : landmarkCount >= 3
          ? {
            status: "pass" as const,
            detail: `${landmarkCount} semantic landmarks detected (<main>/<nav>/<header>/<footer>/<aside>).`,
          }
          : landmarkCount >= 1
            ? {
              status: "warn" as const,
              detail: `${landmarkCount} semantic landmark detected; add clearer page regions.`,
            }
            : {
              status: "fail" as const,
              detail:
                "No semantic landmarks detected; add main/nav/header/footer regions.",
            },

    form_accessibility:
      sourceType === "upload"
        ? {
          status: "warn" as const,
          detail: "Form label checks require live HTML context.",
        }
        : formInputCount === 0
          ? { status: "pass" as const, detail: "No form controls detected." }
          : labelTagCount + ariaLabelCount >= formInputCount
            ? {
              status: "pass" as const,
              detail: `Form labeling coverage looks good (${labelTagCount + ariaLabelCount}/${formInputCount}).`,
            }
            : labelTagCount + ariaLabelCount > 0
              ? {
                status: "warn" as const,
                detail: `Partial form labeling (${labelTagCount + ariaLabelCount}/${formInputCount}); add labels/aria-label to all controls.`,
              }
              : {
                status: "fail" as const,
                detail: `No form labels detected for ${formInputCount} controls.`,
              },
  };
}

function buildEvidenceFixPlan(
  seoDiagnostics: ReturnType<typeof computeSeoDiagnostics> | undefined,
  recommendations:
    | Array<{
      id?: string;
      title?: string;
      description?: string;
      implementation?: string;
      evidence_ids?: string[];
    }>
    | undefined,
  evidenceManifest: Record<string, string> | undefined,
  mode: "standard" | "thorough" = "standard",
) {
  const diagnostics =
    seoDiagnostics || ({} as ReturnType<typeof computeSeoDiagnostics>);
  const recommendationList = Array.isArray(recommendations)
    ? recommendations
    : [];
  const evidence = evidenceManifest || {};

  const diagnosticConfig: Array<{
    key: keyof ReturnType<typeof computeSeoDiagnostics>;
    area: string;
    title: string;
    severityWhenFail: "critical" | "high" | "medium" | "low";
    severityWhenWarn: "high" | "medium" | "low";
    evidenceId: string;
    actualFix: string;
    validation: string[];
  }> = [
      {
        key: "h1",
        area: "Heading Structure",
        title: "H1 heading quality issue",
        severityWhenFail: "critical",
        severityWhenWarn: "medium",
        evidenceId: "ev_h1_count",
        actualFix:
          "Use exactly one H1 that states the page intent in plain language and place it near the top of the main content.",
        validation: [
          "View page source and confirm exactly one <h1>.",
          "Re-run scan and verify H1 check is PASS.",
        ],
      },
      {
        key: "schema",
        area: "Structured Data",
        title: "Structured data gap",
        severityWhenFail: "critical",
        severityWhenWarn: "high",
        evidenceId: "ev_schema",
        actualFix:
          "Add valid JSON-LD for Organization and page-relevant schemas (FAQ/Article/Service) with consistent entity names.",
        validation: [
          "Validate JSON-LD in Rich Results Test.",
          "Re-run scan and confirm schema check improves.",
        ],
      },
      {
        key: "meta_description",
        area: "Metadata",
        title: "Meta description needs correction",
        severityWhenFail: "high",
        severityWhenWarn: "medium",
        evidenceId: "ev_meta_description",
        actualFix:
          "Write a unique 120-155 character meta description that mirrors the core intent and includes one concrete differentiator.",
        validation: [
          "Inspect rendered HTML for updated meta description.",
          "Re-run scan and check metadata status.",
        ],
      },
      {
        key: "canonical",
        area: "Technical Trust",
        title: "Canonical signal missing or weak",
        severityWhenFail: "high",
        severityWhenWarn: "medium",
        evidenceId: "ev_canonical",
        actualFix:
          "Add a self-referencing canonical URL on the primary page variant and ensure duplicates point to it.",
        validation: [
          "Confirm exactly one rel=canonical in head.",
          "Re-run scan and verify canonical status is PASS.",
        ],
      },
      {
        key: "https",
        area: "Security & Trust",
        title: "HTTPS trust signal issue",
        severityWhenFail: "critical",
        severityWhenWarn: "low",
        evidenceId: "ev_https",
        actualFix:
          "Force HTTPS with 301 redirects from HTTP, then update canonical and sitemap URLs to HTTPS.",
        validation: [
          "Open HTTP URL and verify redirect to HTTPS.",
          "Re-run scan and verify HTTPS check is PASS.",
        ],
      },
      {
        key: "title",
        area: "Metadata",
        title: "Title tag optimization needed",
        severityWhenFail: "high",
        severityWhenWarn: "medium",
        evidenceId: "ev_title",
        actualFix:
          "Set a descriptive title in the 30-60 character range with entity + intent + differentiator.",
        validation: [
          "Inspect <title> in source.",
          "Re-run scan and confirm title check improves.",
        ],
      },
      {
        key: "internal_link_health",
        area: "Link Architecture",
        title: "Internal linking is too weak",
        severityWhenFail: "high",
        severityWhenWarn: "medium",
        evidenceId: "ev_links_int",
        actualFix:
          "Add contextual internal links from supporting pages to the target page using descriptive anchors.",
        validation: [
          "Crawl and verify internal links increased.",
          "Re-run scan and validate internal link health.",
        ],
      },
      {
        key: "content_uniqueness",
        area: "Content Quality",
        title: "Content uniqueness/depth risk",
        severityWhenFail: "high",
        severityWhenWarn: "medium",
        evidenceId: "ev_word_count",
        actualFix:
          "Expand thin/repetitive sections with specific examples, factual claims, and intent-aligned subheadings.",
        validation: [
          "Check body word count and topical breadth increased.",
          "Re-run scan and verify improved content status.",
        ],
      },
    ];

  const maxIssues = mode === "thorough" ? 12 : 7;
  const issues: Array<{
    id: string;
    area: string;
    severity: "critical" | "high" | "medium" | "low";
    finding: string;
    evidence_ids: string[];
    evidence_excerpt?: string;
    actual_fix: string;
    validation_steps: string[];
    related_recommendation_ids?: string[];
  }> = [];

  for (const item of diagnosticConfig) {
    const check = diagnostics[item.key] as
      | { status?: "pass" | "warn" | "fail"; detail?: string }
      | undefined;
    if (!check || check.status === "pass") continue;

    const severity =
      check.status === "fail" ? item.severityWhenFail : item.severityWhenWarn;
    const relatedRecommendations = recommendationList
      .filter((rec) => {
        const title = String(rec.title || "").toLowerCase();
        const description = String(rec.description || "").toLowerCase();
        const implementation = String(rec.implementation || "").toLowerCase();
        const mentionsArea =
          title.includes(item.area.toLowerCase()) ||
          description.includes(item.area.toLowerCase()) ||
          implementation.includes(item.area.toLowerCase());
        const linkedEvidence =
          Array.isArray(rec.evidence_ids) &&
          rec.evidence_ids.includes(item.evidenceId);
        return mentionsArea || linkedEvidence;
      })
      .map((rec) => rec.id)
      .filter((id): id is string => typeof id === "string")
      .slice(0, 3);

    issues.push({
      id: `fix_${item.key}`,
      area: item.area,
      severity,
      finding: check.detail || item.title,
      evidence_ids: [item.evidenceId],
      evidence_excerpt: evidence[item.evidenceId],
      actual_fix: item.actualFix,
      validation_steps: item.validation,
      related_recommendation_ids: relatedRecommendations.length
        ? relatedRecommendations
        : undefined,
    });

    if (issues.length >= maxIssues) break;
  }

  return {
    mode,
    issue_count: issues.length,
    generated_at: new Date().toISOString(),
    issues,
  };
}

function buildStrictRubricSystem(args: {
  sourceType: "url" | "upload";
  visibilityScore: number;
  seoDiagnostics?: ReturnType<typeof computeSeoDiagnostics>;
  recommendationEvidenceSummary?: {
    evidence_coverage_percent?: number;
    evidence_ref_integrity_percent?: number;
    recommendations_with_evidence?: number;
  };
  evidenceFixPlan?: {
    issues?: Array<{
      id?: string;
      area?: string;
      actual_fix?: string;
      validation_steps?: string[];
      evidence_ids?: string[];
    }>;
  };
  citationParityAudit?: {
    ai_visibility_score_0_100?: number;
  };
  railEvidenceAudit?: {
    overall_score_0_100?: number;
  };
}): StrictRubricSystem {
  const diagnostics =
    args.seoDiagnostics || ({} as ReturnType<typeof computeSeoDiagnostics>);
  const recSummary = args.recommendationEvidenceSummary || {};
  const fixPlan = args.evidenceFixPlan || {};
  const parityScore = Number(
    args.citationParityAudit?.ai_visibility_score_0_100 || 0,
  );
  const railScore = Number(args.railEvidenceAudit?.overall_score_0_100 || 0);

  const toScore = (status?: "pass" | "warn" | "fail"): number => {
    if (status === "pass") return 100;
    if (status === "warn") return 65;
    return 20;
  };

  const toStatus = (score: number): "pass" | "warn" | "fail" => {
    if (score >= 85) return "pass";
    if (score >= 60) return "warn";
    return "fail";
  };

  const coverage = Number(recSummary.evidence_coverage_percent || 0);
  const integrity = Number(recSummary.evidence_ref_integrity_percent || 0);
  const recommendationsWithEvidence = Number(
    recSummary.recommendations_with_evidence || 0,
  );

  const crawlabilityScore =
    args.sourceType === "upload"
      ? 90
      : Math.round(
        toScore(diagnostics.https?.status) * 0.34 +
        toScore(diagnostics.indexability?.status) * 0.33 +
        toScore(diagnostics.robots?.status) * 0.33,
      );
  const metadataScore = Math.round(
    toScore(diagnostics.title?.status) * 0.34 +
    toScore(diagnostics.meta_description?.status) * 0.33 +
    toScore(diagnostics.canonical?.status) * 0.33,
  );
  const structureScore = Math.round(
    toScore(diagnostics.h1?.status) * 0.34 +
    toScore(diagnostics.schema?.status) * 0.33 +
    toScore(diagnostics.semantic_landmarks?.status) * 0.33,
  );
  const evidenceLinkScore = Math.round(
    Math.max(0, Math.min(100, coverage)) * 0.6 +
    Math.max(0, Math.min(100, integrity)) * 0.4,
  );
  const parityBlendScore = Math.round(
    Math.max(0, Math.min(100, parityScore)) * 0.55 +
    Math.max(0, Math.min(100, railScore)) * 0.45,
  );

  const gates: StrictRubricSystem["gates"] = [
    {
      id: "gate_crawlability_trust",
      label: "Crawlability & trust signals",
      weight: 0.2,
      status: toStatus(crawlabilityScore),
      score_0_100: crawlabilityScore,
      threshold_pass: 85,
      actual_value: crawlabilityScore,
      evidence_ids: ["ev_https", "ev_robots"],
    },
    {
      id: "gate_metadata_integrity",
      label: "Metadata integrity",
      weight: 0.2,
      status: toStatus(metadataScore),
      score_0_100: metadataScore,
      threshold_pass: 85,
      actual_value: metadataScore,
      evidence_ids: ["ev_title", "ev_meta_desc", "ev_canonical"],
    },
    {
      id: "gate_structural_extractability",
      label: "Structural extractability",
      weight: 0.2,
      status: toStatus(structureScore),
      score_0_100: structureScore,
      threshold_pass: 85,
      actual_value: structureScore,
      evidence_ids: ["ev_h1", "ev_schema"],
    },
    {
      id: "gate_evidence_link_integrity",
      label: "Evidence link integrity",
      weight: 0.2,
      status: toStatus(evidenceLinkScore),
      score_0_100: evidenceLinkScore,
      threshold_pass: 85,
      actual_value: evidenceLinkScore,
      evidence_ids: ["ev_schema", "ev_word_count"],
    },
    {
      id: "gate_cross_platform_parity",
      label: "Cross-platform parity",
      weight: 0.2,
      status: toStatus(parityBlendScore),
      score_0_100: parityBlendScore,
      threshold_pass: 80,
      actual_value: parityBlendScore,
      evidence_ids: ["ev_schema", "ev_title", "ev_word_count"],
    },
  ];

  const reliabilityIndex = Math.round(
    gates.reduce((sum, gate) => sum + gate.score_0_100 * gate.weight, 0),
  );

  const failedGateIds = gates
    .filter((gate) => gate.status !== "pass")
    .map((gate) => gate.id);

  const allFixIssues = Array.isArray(fixPlan.issues) ? fixPlan.issues : [];

  const createFixpack = (
    id: string,
    label: string,
    targetGateIds: string[],
    estimatedMin: number,
    estimatedMax: number,
    issueFilter: (issue: { area?: string; id?: string }) => boolean,
  ): StrictRubricSystem["required_fixpacks"][number] => {
    const matchedIssues = allFixIssues.filter(issueFilter).slice(0, 4);
    const actions = matchedIssues
      .map((issue) => issue.actual_fix)
      .filter(
        (action): action is string =>
          typeof action === "string" && action.length > 0,
      );
    const validation_steps = matchedIssues
      .flatMap((issue) =>
        Array.isArray(issue.validation_steps) ? issue.validation_steps : [],
      )
      .filter(
        (step): step is string => typeof step === "string" && step.length > 0,
      )
      .slice(0, 6);

    return {
      id,
      label,
      target_gate_ids: targetGateIds,
      estimated_score_lift_min: estimatedMin,
      estimated_score_lift_max: estimatedMax,
      actions:
        actions.length > 0
          ? actions
          : [
            "No direct remediation action captured; inspect gate evidence and rerun deterministic scan.",
          ],
      validation_steps:
        validation_steps.length > 0
          ? validation_steps
          : [
            "Re-run audit and confirm gate status moves from fail/warn to pass.",
          ],
    };
  };

  const fixpackLibrary: StrictRubricSystem["required_fixpacks"] = [
    createFixpack(
      "fp_crawl_trust",
      "Crawl trust hardening pack",
      ["gate_crawlability_trust"],
      4,
      12,
      (issue) =>
        ["fix_https", "fix_robots", "fix_indexability"].includes(
          String(issue.id || ""),
        ),
    ),
    createFixpack(
      "fp_metadata_precision",
      "Metadata precision pack",
      ["gate_metadata_integrity"],
      3,
      10,
      (issue) =>
        ["fix_title", "fix_meta_description", "fix_canonical"].includes(
          String(issue.id || ""),
        ),
    ),
    createFixpack(
      "fp_structure_extractability",
      "Structure extractability pack",
      ["gate_structural_extractability"],
      5,
      14,
      (issue) =>
        ["fix_h1", "fix_schema", "fix_content_uniqueness"].includes(
          String(issue.id || ""),
        ),
    ),
    createFixpack(
      "fp_evidence_linkage",
      "Evidence linkage pack",
      ["gate_evidence_link_integrity"],
      6,
      15,
      () => recommendationsWithEvidence <= 0 || coverage < 85 || integrity < 85,
    ),
    createFixpack(
      "fp_cross_platform_parity",
      "Cross-platform parity pack",
      ["gate_cross_platform_parity"],
      4,
      12,
      () => parityBlendScore < 80,
    ),
  ];

  const requiredFixpacks = fixpackLibrary.filter((fixpack) =>
    fixpack.target_gate_ids.some((gateId) => failedGateIds.includes(gateId)),
  );

  const passCount = gates.filter((gate) => gate.status === "pass").length;
  const passRate =
    gates.length > 0 ? Number((passCount / gates.length).toFixed(3)) : 0;
  const projectedLift = requiredFixpacks.reduce(
    (sum, pack) => sum + pack.estimated_score_lift_min,
    0,
  );

  return {
    version: "strict-rubric-v1",
    score_0_100: Math.max(0, Math.min(100, Math.round(args.visibilityScore))),
    reliability_index_0_100: reliabilityIndex,
    gates,
    required_fixpacks: requiredFixpacks,
    pass_rate: passRate,
    cross_platform_ready: gates.every((gate) => gate.status === "pass"),
    guarantee_policy: {
      mode: "directional",
      baseline_preconditions: [
        "Run baseline and post-fix audits on the same canonical URL set and crawl mode.",
        "Apply all required fixpacks and complete listed validation steps.",
        "Use evidence-linked recommendations only (no unverifiable synthetic additions).",
      ],
      expected_delta_band: {
        min: requiredFixpacks.length > 0 ? Math.max(3, projectedLift) : 0,
        max: requiredFixpacks.length > 0 ? Math.max(8, projectedLift + 10) : 4,
      },
    },
  };
}

function buildRailEvidenceAudit(args: {
  sourceType: "url" | "upload";
  evidenceManifest?: Record<string, string>;
  contentAnalysis?: {
    word_count?: number;
    faq_count?: number;
    headings?: { h1?: number; h2?: number; h3?: number };
  };
  schemaMarkup?: {
    json_ld_count?: number;
    has_organization_schema?: boolean;
    has_faq_schema?: boolean;
    schema_types?: string[];
  };
  domainIntelligence?: {
    page_title?: string;
    page_description?: string;
    canonical_url?: string;
  };
  technicalSignals?: {
    https_enabled?: boolean;
    has_canonical?: boolean;
    has_robots_txt?: boolean;
  };
  recommendationEvidenceSummary?: {
    evidence_coverage_percent?: number;
    evidence_ref_integrity_percent?: number;
    recommendations_with_evidence?: number;
  };
  evidenceFixPlan?: {
    issue_count?: number;
    issues?: Array<{ evidence_ids?: string[] }>;
  };
  citationParityAudit?: {
    ai_visibility_score_0_100?: number;
    evidence?: unknown[];
  };
}) {
  type CheckStatus = "pass" | "warn" | "fail";
  type RailCheck = {
    id: string;
    label: string;
    status: CheckStatus;
    score_0_100: number;
    detail: string;
    evidence_ids: string[];
    fix: string;
  };

  const evidence = args.evidenceManifest || {};
  const evidenceIds = Object.keys(evidence);
  const schema = args.schemaMarkup || {};
  const content = args.contentAnalysis || {};
  const headings = content.headings || {};
  const technical = args.technicalSignals || {};
  const domain = args.domainIntelligence || {};
  const recSummary = args.recommendationEvidenceSummary || {};
  const fixPlan = args.evidenceFixPlan || {};
  const parity = args.citationParityAudit || {};

  const statusScore = (status: CheckStatus): number => {
    if (status === "pass") return 100;
    if (status === "warn") return 65;
    return 20;
  };

  const scoreFor = (value: number): number =>
    Math.max(0, Math.min(100, Math.round(value)));

  const pickEvidence = (...preferred: string[]) => {
    const matched: string[] = [];
    for (const id of preferred) {
      if (evidenceIds.includes(id)) matched.push(id);
    }
    if (matched.length > 0) return matched;
    const fallback = evidenceIds
      .filter((id) =>
        preferred.some((needle) => id.includes(needle.replace(/^ev_/, ""))),
      )
      .slice(0, 3);
    return fallback;
  };

  const createCheck = (
    id: string,
    label: string,
    status: CheckStatus,
    detail: string,
    fix: string,
    evidence_ids: string[],
  ): RailCheck => ({
    id,
    label,
    status,
    score_0_100: statusScore(status),
    detail,
    fix,
    evidence_ids,
  });

  const wordCount = Number(content.word_count || 0);
  const faqCount = Number(content.faq_count || 0);
  const headingCount =
    Number(headings.h1 || 0) +
    Number(headings.h2 || 0) +
    Number(headings.h3 || 0);
  const schemaCount = Number(schema.json_ld_count || 0);
  const hasOrgSchema = Boolean(schema.has_organization_schema);
  const hasFaqSchema = Boolean(schema.has_faq_schema);
  const hasStructuredSchema =
    schemaCount > 0 ||
    (Array.isArray(schema.schema_types) && schema.schema_types.length > 0);
  const hasTitle = Boolean(String(domain.page_title || "").trim());
  const hasDescription = Boolean(String(domain.page_description || "").trim());
  const hasCanonical =
    Boolean(technical.has_canonical) ||
    Boolean(String(domain.canonical_url || "").trim());
  const hasHttps =
    args.sourceType === "upload" ? true : Boolean(technical.https_enabled);
  const coverage = Number(recSummary.evidence_coverage_percent || 0);
  const integrity = Number(recSummary.evidence_ref_integrity_percent || 0);
  const recommendationsWithEvidence = Number(
    recSummary.recommendations_with_evidence || 0,
  );
  const fixIssueCount = Number(fixPlan.issue_count || 0);
  const fixPlanEvidenceRefs = Array.isArray(fixPlan.issues)
    ? fixPlan.issues.reduce(
      (total, issue) =>
        total +
        (Array.isArray(issue?.evidence_ids) ? issue.evidence_ids.length : 0),
      0,
    )
    : 0;
  const parityScore = Number(parity.ai_visibility_score_0_100 || 0);
  const parityEvidenceCount = Array.isArray(parity.evidence)
    ? parity.evidence.length
    : 0;

  const claudeChecks: RailCheck[] = [
    createCheck(
      "claude_fetch_surface",
      "Fetchable crawl surface",
      wordCount >= 250 ? "pass" : wordCount >= 80 ? "warn" : "fail",
      `Detected ${wordCount} crawl-accessible words for deterministic extraction and scoring.`,
      "Expose core page intent in server-rendered HTML (SSR/SSG/prerender) so extraction does not depend on client-side hydration.",
      pickEvidence("ev_word_count"),
    ),
    createCheck(
      "claude_schema_vocabulary",
      "Structured vocabulary presence",
      hasStructuredSchema ? "pass" : "fail",
      hasStructuredSchema
        ? `Schema markers detected (${schemaCount} JSON-LD blocks).`
        : "No schema markers detected in evidence manifest.",
      "Add Organization + page-relevant JSON-LD (FAQ/Article/Service) with values that match visible page claims.",
      pickEvidence("ev_schema"),
    ),
    createCheck(
      "claude_answer_blocks",
      "Answer-block density",
      faqCount >= 3 ? "pass" : faqCount > 0 ? "warn" : "fail",
      `FAQ/answer indicators detected: ${faqCount}.`,
      "Add direct Q/A sections and concise answer-first paragraphs to improve extractability for model summarization.",
      pickEvidence("ev_faq", "ev_h2_count"),
    ),
  ];

  const googleChecks: RailCheck[] = [
    createCheck(
      "google_title_query_alignment",
      "Title + description alignment signals",
      hasTitle && hasDescription
        ? "pass"
        : hasTitle || hasDescription
          ? "warn"
          : "fail",
      `Title present: ${hasTitle ? "yes" : "no"}, description present: ${hasDescription ? "yes" : "no"}.`,
      "Ensure title and meta description are both present and intent-specific, then align H1/H2 structure to the same topical entity.",
      pickEvidence("ev_title", "ev_meta_description"),
    ),
    createCheck(
      "google_schema_quality",
      "Schema completeness for rich extraction",
      hasOrgSchema && (hasFaqSchema || schemaCount >= 2)
        ? "pass"
        : hasStructuredSchema
          ? "warn"
          : "fail",
      hasOrgSchema && (hasFaqSchema || schemaCount >= 2)
        ? "Organization schema plus page-level schema detected."
        : hasStructuredSchema
          ? "Partial structured data coverage detected but key relationships are likely incomplete."
          : "No strong schema structure detected.",
      "Complete Organization + FAQ/WebPage relationships and ensure JSON-LD entity names/URLs mirror on-page text.",
      pickEvidence("ev_schema"),
    ),
    createCheck(
      "google_trust_architecture",
      "Trust architecture (HTTPS/canonical/robots)",
      hasHttps && hasCanonical
        ? "pass"
        : hasHttps || hasCanonical
          ? "warn"
          : "fail",
      `HTTPS: ${hasHttps ? "present" : "missing"}, canonical: ${hasCanonical ? "present" : "missing"}.`,
      "Enforce HTTPS and add a self-referencing canonical to stabilize indexing and citation source consistency.",
      pickEvidence("ev_https", "ev_canonical", "ev_robots_txt"),
    ),
  ];

  const perplexityChecks: RailCheck[] = [
    createCheck(
      "perplexity_chunkable_structure",
      "Chunkable semantic structure",
      headingCount >= 4 ? "pass" : headingCount >= 2 ? "warn" : "fail",
      `Detected ${headingCount} heading signals (H1/H2/H3).`,
      "Add clear H2/H3 sections with named entities and concise answer-first openings to improve retrieval chunk relevance.",
      pickEvidence("ev_h1_count", "ev_h2_count"),
    ),
    createCheck(
      "perplexity_extractability",
      "Citation extractability",
      coverage >= 70 ? "pass" : coverage >= 40 ? "warn" : "fail",
      `Recommendation evidence coverage is ${coverage}%.`,
      "Link every recommendation to concrete evidence IDs and remove non-evidenced claims from final output.",
      pickEvidence("ev_word_count", "ev_schema", "ev_links_int"),
    ),
    createCheck(
      "perplexity_authority_trace",
      "Authority and proof traceability",
      integrity >= 85 ? "pass" : integrity >= 60 ? "warn" : "fail",
      `Recommendation evidence integrity is ${integrity}% with ${recommendationsWithEvidence} recommendations carrying evidence links.`,
      "Increase evidence reference integrity by ensuring mapped evidence IDs are real, stable, and represented in the evidence manifest.",
      pickEvidence("ev_title", "ev_meta_description", "ev_schema"),
    ),
  ];

  const trackingChecks: RailCheck[] = [
    createCheck(
      "tracking_evidence_ledger",
      "BRAG evidence ledger integrity",
      coverage >= 70 && integrity >= 85
        ? "pass"
        : coverage >= 45 && integrity >= 70
          ? "warn"
          : "fail",
      `Coverage ${coverage}% / integrity ${integrity}% for recommendation-to-evidence linkage.`,
      "Raise BRAG quality by requiring recommendation evidence IDs and validating each ID exists in evidence_manifest.",
      evidenceIds.slice(0, 3),
    ),
    createCheck(
      "tracking_fix_traceability",
      "Evidence-linked fix plan",
      fixIssueCount >= 3 && fixPlanEvidenceRefs >= fixIssueCount
        ? "pass"
        : fixIssueCount > 0
          ? "warn"
          : "fail",
      `Evidence fix plan issues: ${fixIssueCount}, linked evidence refs: ${fixPlanEvidenceRefs}.`,
      "Generate issue-level fixes with explicit evidence_ids and validation steps so teams can close findings with proof.",
      pickEvidence("ev_schema", "ev_h1_count", "ev_meta_description"),
    ),
    createCheck(
      "tracking_parity_packet",
      "Citation parity evidence packet",
      parityScore >= 65 && parityEvidenceCount >= 5
        ? "pass"
        : parityEvidenceCount > 0
          ? "warn"
          : "fail",
      `Citation parity score ${parityScore}/100 with ${parityEvidenceCount} evidence artifacts.`,
      "Increase parity confidence by expanding evidence artifacts across schema, technical, content, and trust dimensions.",
      pickEvidence("ev_schema", "ev_https", "ev_links_int"),
    ),
  ];

  const scoreTrack = (checks: RailCheck[]) => {
    if (!checks.length) return 0;
    return scoreFor(
      checks.reduce((sum, check) => sum + check.score_0_100, 0) / checks.length,
    );
  };

  const claudeScore = scoreTrack(claudeChecks);
  const googleScore = scoreTrack(googleChecks);
  const perplexityScore = scoreTrack(perplexityChecks);
  const trackingScore = scoreTrack(trackingChecks);
  const overallScore = scoreFor(
    (claudeScore + googleScore + perplexityScore + trackingScore) / 4,
  );

  const bragReady = coverage >= 70 && integrity >= 85 && fixIssueCount > 0;
  const bragReasons: string[] = [];
  if (coverage < 70)
    bragReasons.push(
      `Evidence coverage below target (current ${coverage}%, target >= 70%).`,
    );
  if (integrity < 85)
    bragReasons.push(
      `Evidence integrity below target (current ${integrity}%, target >= 85%).`,
    );
  if (fixIssueCount <= 0)
    bragReasons.push("No evidence-linked fix issues were generated.");
  if (bragReasons.length === 0) {
    bragReasons.push(
      "BRAG thresholds satisfied: recommendation evidence coverage/integrity and fix traceability are in acceptable range.",
    );
  }

  return {
    version: "rails-v1",
    overall_score_0_100: overallScore,
    brag_ready: bragReady,
    brag_reasons: bragReasons,
    rails: {
      claude: { score_0_100: claudeScore, checks: claudeChecks },
      google: { score_0_100: googleScore, checks: googleChecks },
      perplexity: { score_0_100: perplexityScore, checks: perplexityChecks },
      tracking: { score_0_100: trackingScore, checks: trackingChecks },
    },
  };
}

// In-memory progress tracker (tenant-bound by owner_user_id)
const auditProgress = new Map<
  string,
  {
    step: string;
    percent: number;
    timeline_seq: number;
    listeners: Set<Response>;
    owner_user_id: string;
  }
>();

// Remote progress listeners for cross-instance SSE forwarding via Redis pub/sub
const remoteProgressListeners = new Map<string, Set<Response>>();
let _auditProgressSub: import('ioredis').Redis | null = null;

function getOrCreateAuditProgressSub(): import('ioredis').Redis | null {
  if (_auditProgressSub) return _auditProgressSub;
  const redis = getRedis();
  if (!redis) return null;
  _auditProgressSub = redis.duplicate();
  _auditProgressSub.on('pmessage', (_pattern: string, channel: string, message: string) => {
    const reqId = channel.replace('audit:progress:channel:', '');
    const listeners = remoteProgressListeners.get(reqId);
    if (!listeners?.size) return;
    for (const res of listeners) {
      try { res.write(`data: ${message}\n\n`); } catch { /* disconnected */ }
    }
  });
  _auditProgressSub.psubscribe('audit:progress:channel:*').catch((err: unknown) => {
    console.warn('[audit:progress] psubscribe error', err);
  });
  return _auditProgressSub;
}

function mapProgressStepToTimelineStage(step: string): PipelineScanStage {
  const normalized = String(step || "").toLowerCase();
  if (normalized === "timeout") return "error";
  if (normalized === "complete") return "complete";
  if (normalized === "finalize") return "ingestion_complete";
  if (normalized === "compile") return "scoring";
  if (normalized === "ai3") return "scoring";
  if (normalized === "ai2") return "claim_writing";
  if (normalized === "ai1") return "embedding";
  if (normalized === "security") return "edge_generation";
  if (normalized === "technical") return "edge_building";
  if (normalized === "schema") return "entity_resolving";
  if (normalized === "extract") return "chunking";
  if (normalized === "crawl" || normalized === "dns" || normalized === "starting")
    return "ingesting";
  return "ingesting";
}

function appendTimelineEvent(requestId: string, event: ScanEvent): void {
  const entry = auditProgress.get(requestId);
  if (!entry) return;
  entry.timeline_seq += 1;
  void appendScanEvent(requestId, entry.timeline_seq, event);
}

function timelineOwnerRedisKey(scanId: string): string {
  return `timeline:owner:${scanId}`;
}

async function bindTimelineOwner(scanId: string, ownerUserId: string): Promise<void> {
  const redis = getRedis();
  if (!redis || !scanId || !ownerUserId) return;
  const key = timelineOwnerRedisKey(scanId);
  await redis.hset(key, "owner_user_id", ownerUserId, "bound_at", new Date().toISOString());
  await redis.expire(key, 60 * 60 * 24 * 14);
}

async function resolveTimelineOwner(scanId: string): Promise<string | null> {
  const live = auditProgress.get(scanId);
  if (live?.owner_user_id) {
    return String(live.owner_user_id);
  }

  const redis = getRedis();
  if (redis) {
    try {
      const timelineMeta = await redis.hgetall(timelineOwnerRedisKey(scanId));
      if (timelineMeta?.owner_user_id) {
        return String(timelineMeta.owner_user_id);
      }

      const progressMeta = await redis.hgetall(`audit:progress:meta:${scanId}`);
      if (progressMeta?.owner_user_id) {
        return String(progressMeta.owner_user_id);
      }
    } catch {
      // Non-fatal: fall through to DB/session lookup.
    }
  }

  try {
    const session = await getAuditSessionById(scanId);
    if (session?.events?.length) {
      const queuedPayload =
        session.events.find((event) => event.event_type === "scan:queued")
          ?.event_payload || null;
      const ownerCandidate =
        queuedPayload && typeof (queuedPayload as any).owner_user_id === "string"
          ? String((queuedPayload as any).owner_user_id).trim()
          : "";
      if (ownerCandidate) {
        await bindTimelineOwner(scanId, ownerCandidate).catch(() => undefined);
        return ownerCandidate;
      }
    }
  } catch {
    // Keep ownership closed when identity cannot be resolved.
  }

  return null;
}

async function resolveAuthenticatedTimelineViewer(req: Request): Promise<string | null> {
  const queryAuthToken =
    typeof req.query.authToken === "string" ? req.query.authToken.trim() : "";
  const token = getRequestAuthToken(req) || queryAuthToken;
  if (!token) return null;

  try {
    const decoded = verifyUserToken(token);
    const user = await getUserById(decoded.userId);
    if (!user?.id || !user.is_verified) {
      return null;
    }
    return String(user.id);
  } catch {
    return null;
  }
}

function emitProgress(requestId: string, step: string, percent: number) {
  const entry = auditProgress.get(requestId);
  if (!entry) return;
  entry.step = step;
  entry.percent = percent;
  const data = JSON.stringify({ step, percent, timestamp: new Date().getTime() });
  for (const res of entry.listeners) {
    try {
      res.write(`data: ${data}\n\n`);
    } catch {
      /* client disconnected */
    }
  }

  // Publish to Redis so cross-instance SSE subscribers receive the update
  const redisForPub = getRedis();
  if (redisForPub) {
    redisForPub.publish(`audit:progress:channel:${requestId}`, data).catch(() => { });
  }

  appendTimelineEvent(requestId, {
    type: "scan:progress",
    step,
    percent: Math.max(0, Math.min(100, Number(percent))),
    stage: mapProgressStepToTimelineStage(step),
    timestamp: new Date().getTime(),
  });

  appendTimelineEvent(requestId, {
    type: "PIPELINE_STAGE",
    stage: mapProgressStepToTimelineStage(step),
    progress: Math.max(0, Math.min(1, Number(percent) / 100)),
    payload: { step, percent },
    timestamp: new Date().getTime(),
  });
}

app.get(
  "/api/audit/progress/:requestId",
  async (req: Request, res: Response) => {
    const { requestId } = req.params as { requestId: string };
    const queryAuthToken =
      typeof req.query.authToken === "string" ? req.query.authToken.trim() : "";

    let viewerUserId = "";
    try {
      const token = getRequestAuthToken(req) || queryAuthToken;
      if (!token) {
        return res
          .status(401)
          .json({ error: "Authentication required", code: "NO_TOKEN" });
      }

      const decoded = verifyUserToken(token);
      const user = await getUserById(decoded.userId);
      if (!user?.id || !user.is_verified) {
        return res
          .status(401)
          .json({ error: "Invalid session", code: "INVALID_TOKEN" });
      }
      viewerUserId = String(user.id);
    } catch {
      return res
        .status(401)
        .json({ error: "Invalid session", code: "INVALID_TOKEN" });
    }

    // Establish the SSE response before waiting for a client-created progress
    // entry or a cross-instance Redis lookup. Reverse proxies can return 502
    // when an upstream sends no headers during that wait.
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ step: "connecting", percent: 0 })}\n\n`);
    const heartbeat = setInterval(() => {
      try { res.write(": ping\n\n"); } catch { /* client disconnected */ }
    }, 10_000);
    req.on("close", () => clearInterval(heartbeat));

    const sendProgressError = (status: number, error: string, code: string) => {
      try {
        res.write(`event: error\ndata: ${JSON.stringify({ status, error, code })}\n\n`);
        res.end();
      } catch { /* client disconnected */ }
      clearInterval(heartbeat);
    };

    // The SSE stream may be opened before the POST handler has registered
    // the progress entry (client-generated requestId sent in parallel).
    // Poll briefly instead of returning an immediate 404.
    let entry = auditProgress.get(requestId);
    if (!entry) {
      for (let attempt = 0; attempt < 100; attempt++) {
        await new Promise<void>((r) => setTimeout(r, 200));
        entry = auditProgress.get(requestId);
        if (entry) break;
      }
    }
    if (!entry) {
      // Cross-instance fallback: the POST may have been handled by a different
      // Railway replica. Check Redis for ownership metadata and, if found,
      // subscribe to the pub/sub channel so this SSE connection still receives
      // progress events published by the other instance.
      const redisForLookup = getRedis();
      if (redisForLookup) {
        try {
          const meta = await redisForLookup.hgetall(`audit:progress:meta:${requestId}`);
          if (meta?.owner_user_id) {
            const remoteOwnerId = String(meta.owner_user_id);
            if (remoteOwnerId !== viewerUserId) {
              sendProgressError(403, "Forbidden", "PROGRESS_FORBIDDEN");
              return;
            }
            const sub = getOrCreateAuditProgressSub();
            if (sub) {
              res.write(`data: ${JSON.stringify({ step: "processing", percent: 0 })}\n\n`);

              if (!remoteProgressListeners.has(requestId)) {
                remoteProgressListeners.set(requestId, new Set());
              }
              remoteProgressListeners.get(requestId)!.add(res);

              req.on("close", () => {
                const set = remoteProgressListeners.get(requestId);
                if (set) {
                  set.delete(res);
                  if (set.size === 0) remoteProgressListeners.delete(requestId);
                }
              });
              return;
            }
          }
        } catch { /* Redis unavailable , fall through to 404 */ }
      }
      sendProgressError(404, "Audit progress stream not found", "PROGRESS_NOT_FOUND");
      return;
    }

    if (entry.owner_user_id !== viewerUserId) {
      sendProgressError(403, "Forbidden", "PROGRESS_FORBIDDEN");
      return;
    }

    entry.listeners.add(res);

    res.write(
      `data: ${JSON.stringify({ step: entry.step, percent: entry.percent })}\n\n`,
    );

    req.on("close", () => {
      entry!.listeners.delete(res);
      if (entry!.listeners.size === 0) {
        setTimeout(() => {
          const e = auditProgress.get(requestId);
          if (e && e.listeners.size === 0) auditProgress.delete(requestId);
        }, 60_000);
      }
    });
  },
);

// ── Keyword intelligence from server-persisted audits ─────────────────────
app.get(
  "/api/keywords/from-audits",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      if (!userId)
        return res.status(401).json({ success: false, error: "Unauthorized" });
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT url, result->'keyword_intelligence' AS keywords, created_at
       FROM audits
       WHERE user_id = $1
         AND result->'keyword_intelligence' IS NOT NULL
         AND jsonb_array_length(result->'keyword_intelligence') > 0
       ORDER BY created_at DESC
       LIMIT 50`,
        [userId],
      );
      const hosts: Record<
        string,
        { keywords: any[]; auditCount: number; latestUrl: string }
      > = {};
      for (const row of rows) {
        let host: string;
        try {
          host = new URL(row.url).hostname;
        } catch {
          continue;
        }
        if (!hosts[host])
          hosts[host] = { keywords: [], auditCount: 0, latestUrl: row.url };
        hosts[host].auditCount++;
        if (!hosts[host].latestUrl) hosts[host].latestUrl = row.url;
        const kws = Array.isArray(row.keywords) ? row.keywords : [];
        const seen = new Set(hosts[host].keywords.map((k: any) => k.keyword));
        for (const kw of kws) {
          if (!seen.has(kw.keyword)) {
            hosts[host].keywords.push(kw);
            seen.add(kw.keyword);
          }
        }
      }
      return res.json({ success: true, hosts });
    } catch (err: any) {
      console.error("[keywords/from-audits] Error:", err?.message);
      return res
        .status(500)
        .json({ success: false, error: "Failed to load keyword data" });
    }
  },
);

let auditsSiteColumnKnown = false;
/** True once patch 075 has added audits.site_id (cached after the first true). */
async function auditsHasSiteColumn(pool: { query: (sql: string) => Promise<{ rows: any[] }> }): Promise<boolean> {
  if (auditsSiteColumnKnown) return true;
  const { rows } = await pool.query(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'audits' AND column_name = 'site_id'
     ) AS exists`,
  );
  auditsSiteColumnKnown = Boolean(rows[0]?.exists);
  return auditsSiteColumnKnown;
}

// Audit history endpoints
app.get("/api/audits", authRequired, async (req: Request, res: Response) => {
  const routeStartedMs = Date.now();
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const auditUser = (req as any).user;
    const auditTier = uiTierFromCanonical(
      (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
    );
    if (!TIER_LIMITS[auditTier].hasReportHistory) {
      return res.status(403).json({
        error: "Audit history is not enabled for your current plan.",
        code: "FEATURE_LOCKED",
        feature: "reportHistory",
        requiredTier: "starter",
      });
    }

    const { limit, offset } = parseBoundedPagination(req.query as any, {
      defaultLimit: 50,
      maxLimit: 100,
    });
    const checklistStatus = String(req.query.checklistStatus || "").trim().toLowerCase();
    const minChecklistScore = Number(req.query.minChecklistScore);
    const maxChecklistScore = Number(req.query.maxChecklistScore);

    // Inline workspace resolution for team view - workspaceRequired is not on this route
    const rawWsHeader =
      String(req.headers["x-workspace-id"] || "").trim() || null;
    let workspaceId: string | null = req.workspace?.id ?? null;
    if (!workspaceId && rawWsHeader && req.query.team === "true") {
      const resolved = await resolveWorkspaceForUser(userId, rawWsHeader);
      workspaceId = resolved?.workspaceId ?? null;
    }
    const teamView = req.query.team === "true" && workspaceId;

    // Personal history is limited to the workspace being viewed (header, or
    // the user's default workspace). A workspace id the user is not a member
    // of gets 403 WORKSPACE_ACCESS_DENIED; the client then retries without it.
    let personalWorkspace: { id: string; isDefault: boolean } | null = null;
    if (!teamView) {
      const ctx = await resolveWorkspaceForUser(
        userId,
        req.workspace?.id || rawWsHeader || undefined,
      );
      if (!ctx && (req.workspace?.id || rawWsHeader)) {
        return res.status(403).json({
          error: "You do not have access to this workspace",
          code: "WORKSPACE_ACCESS_DENIED",
        });
      }
      if (ctx) {
        personalWorkspace = { id: ctx.workspaceId, isDefault: ctx.isDefaultWorkspace };
      }
    }

    const pool = getPool();
    const slowQueryThresholdMs = 250;

    let rows: any[];
    let total: number;

    const checklistConditions: string[] = [];
    const checklistParams: unknown[] = [];
    const checklistColumnResult = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'audits'
            AND column_name = 'google_ai_optimization_checklist'
       ) AS exists`,
    );
    const hasChecklistColumn = Boolean(checklistColumnResult.rows[0]?.exists);

    if (
      checklistStatus === "pass" ||
      checklistStatus === "conditional_pass" ||
      checklistStatus === "fail"
    ) {
      if (!hasChecklistColumn) {
        console.warn("[Audits] google_ai_optimization_checklist column missing; skipping checklist filters");
      } else {
        checklistParams.push(checklistStatus);
        checklistConditions.push(
          `a.google_ai_optimization_checklist->>'checklist_status' = $${checklistParams.length + 1}`,
        );
      }
    }

    if (hasChecklistColumn && Number.isFinite(minChecklistScore)) {
      checklistParams.push(minChecklistScore);
      checklistConditions.push(
        `(a.google_ai_optimization_checklist->>'checklist_score')::numeric >= $${checklistParams.length + 1}`,
      );
    }

    if (hasChecklistColumn && Number.isFinite(maxChecklistScore)) {
      checklistParams.push(maxChecklistScore);
      checklistConditions.push(
        `(a.google_ai_optimization_checklist->>'checklist_score')::numeric <= $${checklistParams.length + 1}`,
      );
    }

    // Placeholders: the queries below pass [userId, ...checklistParams], so
    // $1 is the user id and the last pushed param is $(checklistParams.length + 1).
    // Per-site scope: ?site_id=<workspace site id>. Ownership is checked
    // against workspace membership; without it the list stays user-wide.
    const siteScope = await siteScopeFromRequest(pool, req, res);
    if (siteScope.handled) return;
    const hasSiteColumn = await auditsHasSiteColumn(pool);
    if (siteScope.site) {
      if (!hasSiteColumn) {
        return res.status(503).json({
          error: "Per-site history is not available yet. Try again shortly.",
          code: "SITE_SCOPE_UNAVAILABLE",
        });
      }
      checklistParams.push(siteScope.site.siteId);
      checklistConditions.push(`a.site_id = $${checklistParams.length + 1}`);
    }
    const siteColumnSql = hasSiteColumn ? "a.site_id" : "NULL::uuid AS site_id";

    if (personalWorkspace) {
      checklistParams.push(personalWorkspace.id, personalWorkspace.isDefault);
      // $1 is the user id, so checklistParams[i] is $(i + 2).
      checklistConditions.push(
        personalWorkspaceAuditCondition(checklistParams.length, checklistParams.length + 1),
      );
    }

    const checklistWhereSql = checklistConditions.length
      ? ` AND ${checklistConditions.join(" AND ")}`
      : "";

    if (teamView) {
      // Team view: show all audits from workspace members
      const queryStartedMs = Date.now();
      const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total_count
         FROM audits a
         WHERE a.workspace_id = $1${checklistWhereSql}`,
        [workspaceId, ...checklistParams],
      );
      const result = await pool.query(
        `SELECT a.id, a.url, a.visibility_score, a.user_id, ${siteColumnSql},
                a.result->>'summary' AS summary,
                a.result->'ai_platform_scores' AS ai_platform_scores,
                a.result->'seo_diagnostics' AS seo_diagnostics,
                a.result->'recommendations' AS recommendations,
                a.result->'scoring_coverage' AS scoring_coverage,
        ${hasChecklistColumn ? 'a.google_ai_optimization_checklist' : 'NULL::jsonb AS google_ai_optimization_checklist'},
                a.created_at,
                u.email AS author_email,
                u.name AS author_name
         FROM audits a
         JOIN users u ON u.id = a.user_id
         WHERE a.workspace_id = $1${checklistWhereSql}
         ORDER BY a.created_at DESC
         LIMIT $${2 + checklistParams.length} OFFSET $${3 + checklistParams.length}`,
        [workspaceId, ...checklistParams, limit, offset],
      );
      const queryElapsedMs = Date.now() - queryStartedMs;
      if (queryElapsedMs >= slowQueryThresholdMs) {
        console.warn("[Audits] Slow workspace history query", {
          elapsed_ms: queryElapsedMs,
          workspace_id: workspaceId,
          limit,
          offset,
        });
      }
      total = Number(countResult.rows[0]?.total_count || 0);
      rows = result.rows;
    } else {
      const queryStartedMs = Date.now();
      const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total_count
         FROM audits a
         WHERE a.user_id = $1${checklistWhereSql}`,
        [userId, ...checklistParams],
      );
      const result = await pool.query(
        `SELECT id, url, visibility_score, ${siteColumnSql},
                result->>'summary' AS summary,
                result->'ai_platform_scores' AS ai_platform_scores,
                result->'seo_diagnostics' AS seo_diagnostics,
                result->'recommendations' AS recommendations,
                result->'scoring_coverage' AS scoring_coverage,
        ${hasChecklistColumn ? 'google_ai_optimization_checklist' : 'NULL::jsonb AS google_ai_optimization_checklist'},
                created_at
         FROM audits a
         WHERE a.user_id = $1${checklistWhereSql}
         ORDER BY created_at DESC
         LIMIT $${2 + checklistParams.length} OFFSET $${3 + checklistParams.length}`,
        [userId, ...checklistParams, limit, offset],
      );
      const queryElapsedMs = Date.now() - queryStartedMs;
      if (queryElapsedMs >= slowQueryThresholdMs) {
        console.warn("[Audits] Slow personal history query", {
          elapsed_ms: queryElapsedMs,
          user_id: userId,
          limit,
          offset,
          optimization_hint: "add idx_audits_user_created_desc and run EXPLAIN ANALYZE on this query path",
        });
      }
      total = Number(countResult.rows[0]?.total_count || 0);
      rows = result.rows;
    }

    const elapsedMs = Date.now() - routeStartedMs;
    if (elapsedMs >= slowQueryThresholdMs) {
      console.warn("[RouteTiming] Slow route", {
        route: "/api/audits",
        elapsed_ms: elapsedMs,
        user_id: userId,
        workspace_id: workspaceId,
        team_view: !!teamView,
        limit,
        offset,
        returned: rows.length,
        total,
      });
    }

    return res.json({
      audits: rows,
      total,
      limit,
      offset,
      hasMore: offset + rows.length < total,
      teamView: !!teamView,
      site: siteScope.site
        ? { id: siteScope.site.siteId, domain: siteScope.site.domain }
        : null,
    });
  } catch (err: any) {
    console.error("[Audits] List error:", err);
    return res.status(500).json({ error: "Failed to fetch audit history" });
  }
});

type AuditExportFormat = "json" | "csv" | "md" | "txt" | "pdf";
type AuditExportCadence = "manual" | "daily" | "weekly";
type AuditExportDestination = "download" | "webhook";

const AUDIT_EXPORT_SCHEMA_VERSION = 1;

const AUDIT_EXPORT_FORMATS: ReadonlySet<AuditExportFormat> = new Set([
  "json",
  "csv",
  "md",
  "txt",
  "pdf",
]);

const AUDIT_EXPORT_CADENCES: ReadonlySet<AuditExportCadence> = new Set([
  "manual",
  "daily",
  "weekly",
]);

const AUDIT_EXPORT_DESTINATIONS: ReadonlySet<AuditExportDestination> = new Set([
  "download",
  "webhook",
]);

let ensureAuditExportOpsTablesPromise: Promise<void> | null = null;

async function ensureAuditExportOpsTables(): Promise<void> {
  if (ensureAuditExportOpsTablesPromise) {
    return ensureAuditExportOpsTablesPromise;
  }

  ensureAuditExportOpsTablesPromise = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS audit_export_events (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        workspace_id TEXT,
        audit_id TEXT NOT NULL,
        format TEXT NOT NULL,
        delivery_mode TEXT NOT NULL DEFAULT 'download',
        status TEXT NOT NULL DEFAULT 'success',
        file_name TEXT,
        schema_version INTEGER NOT NULL DEFAULT 1,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_events_user_created ON audit_export_events(user_id, created_at DESC)",
    );
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_events_workspace_created ON audit_export_events(workspace_id, created_at DESC)",
    );

    await pool.query(`
      CREATE TABLE IF NOT EXISTS audit_export_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        workspace_id TEXT,
        audit_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        cadence TEXT NOT NULL DEFAULT 'manual',
        destination TEXT NOT NULL DEFAULT 'download',
        webhook_url TEXT,
        formats JSONB NOT NULL,
        schema_version INTEGER NOT NULL DEFAULT 1,
        retry_count INTEGER NOT NULL DEFAULT 0,
        next_retry_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_error TEXT
      )
    `);
    // Ensure workspace_id column exists BEFORE creating the index that
    // references it. On a pre-existing table created by an older schema
    // (without workspace_id), creating the index first fails with
    // `column "workspace_id" does not exist`.
    await pool.query(
      "ALTER TABLE audit_export_jobs ADD COLUMN IF NOT EXISTS workspace_id TEXT",
    );
    await pool.query(
      "ALTER TABLE audit_export_events ADD COLUMN IF NOT EXISTS workspace_id TEXT",
    );
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_user_created ON audit_export_jobs(user_id, created_at DESC)",
    );
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_workspace_created ON audit_export_jobs(workspace_id, created_at DESC)",
    );
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_user_status ON audit_export_jobs(user_id, status)",
    );
    // Add retry columns to pre-existing tables (idempotent)
    await pool.query(
      "ALTER TABLE audit_export_jobs ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0",
    );
    await pool.query(
      "ALTER TABLE audit_export_jobs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ",
    );
    await pool.query(
      "CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_retry ON audit_export_jobs(status, next_retry_at) WHERE status IN ('queued','retry')",
    );
    await pool.query(`
      CREATE OR REPLACE FUNCTION enforce_audit_export_ownership()
      RETURNS trigger AS $$
      DECLARE
        audit_owner UUID;
        audit_workspace UUID;
      BEGIN
        IF NEW.audit_id IS NULL OR length(trim(NEW.audit_id)) = 0 THEN
          RAISE EXCEPTION 'audit_id required for audit export rows';
        END IF;

        BEGIN
          SELECT a.user_id, a.workspace_id
            INTO audit_owner, audit_workspace
            FROM audits a
           WHERE a.id = NEW.audit_id::uuid;
        EXCEPTION WHEN invalid_text_representation THEN
          RAISE EXCEPTION 'invalid audit_id format for audit export rows: %', NEW.audit_id;
        END;

        IF audit_owner IS NULL THEN
          RAISE EXCEPTION 'audit % not found for export row', NEW.audit_id;
        END IF;

        BEGIN
          IF NEW.user_id::uuid IS DISTINCT FROM audit_owner THEN
            RAISE EXCEPTION 'audit export owner mismatch for audit %', NEW.audit_id;
          END IF;
        EXCEPTION WHEN invalid_text_representation THEN
          RAISE EXCEPTION 'invalid user_id format for audit export rows: %', NEW.user_id;
        END;

        IF NEW.workspace_id IS NULL THEN
          IF audit_workspace IS NOT NULL THEN
            RAISE EXCEPTION 'audit export workspace mismatch for audit %', NEW.audit_id;
          END IF;
        ELSE
          BEGIN
            IF NEW.workspace_id::uuid IS DISTINCT FROM audit_workspace THEN
              RAISE EXCEPTION 'audit export workspace mismatch for audit %', NEW.audit_id;
            END IF;
          EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'invalid workspace_id format for audit export rows: %', NEW.workspace_id;
          END;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(
      "DROP TRIGGER IF EXISTS trg_enforce_audit_export_ownership_jobs ON audit_export_jobs",
    );
    await pool.query(`
      CREATE TRIGGER trg_enforce_audit_export_ownership_jobs
      BEFORE INSERT OR UPDATE OF audit_id, user_id, workspace_id
      ON audit_export_jobs
      FOR EACH ROW
      EXECUTE FUNCTION enforce_audit_export_ownership()
    `);
    await pool.query(
      "DROP TRIGGER IF EXISTS trg_enforce_audit_export_ownership_events ON audit_export_events",
    );
    await pool.query(`
      CREATE TRIGGER trg_enforce_audit_export_ownership_events
      BEFORE INSERT OR UPDATE OF audit_id, user_id, workspace_id
      ON audit_export_events
      FOR EACH ROW
      EXECUTE FUNCTION enforce_audit_export_ownership()
    `);
  })();

  try {
    await ensureAuditExportOpsTablesPromise;
  } catch (error) {
    ensureAuditExportOpsTablesPromise = null;
    throw error;
  }
}

function getAuditExportFilenameBase(auditId: string): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `aivis-audit-${auditId}-${stamp}`;
}

async function writeAuditExportEvent(params: {
  userId: string;
  workspaceId?: string | null;
  auditId: string;
  format: AuditExportFormat;
  deliveryMode?: AuditExportDestination;
  status?: "success" | "failed";
  fileName?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await ensureAuditExportOpsTables();
    const pool = getPool();
    await pool.query(
      `INSERT INTO audit_export_events
        (id, user_id, workspace_id, audit_id, format, delivery_mode, status, file_name, schema_version, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        randomUUID(),
        params.userId,
        params.workspaceId || null,
        params.auditId,
        params.format,
        params.deliveryMode || "download",
        params.status || "success",
        params.fileName || null,
        AUDIT_EXPORT_SCHEMA_VERSION,
        JSON.stringify(params.metadata || {}),
      ],
    );
  } catch (error) {
    console.error("[Audits] Failed to persist audit export event", error);
  }
}

function toAuditExportPayload(row: any) {
  const parsedResult =
    typeof row?.result === "string"
      ? safeJsonParse<any>(row.result)
      : row?.result || null;

  return {
    id: String(row?.id || ""),
    url: String(row?.url || ""),
    visibility_score: Number(row?.visibility_score || 0),
    created_at: row?.created_at || null,
    updated_at: row?.updated_at || null,
    // audits has no scan_id column (selecting it 500'd every export); the id lives in the result JSON.
    scan_id: row?.scan_id || parsedResult?.scan_id || parsedResult?.scanId || null,
    result: parsedResult,
    exported_at: new Date().toISOString(),
    system_version: process.env.RELEASE_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || "unknown",
  };
}

function toCsvCell(value: unknown): string {
  const text = String(value ?? "");
  if (text.includes('"') || text.includes(",") || text.includes("\n")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function serializeAuditExportCsv(payload: ReturnType<typeof toAuditExportPayload>): string {
  const recommendations = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];
  const rows: string[][] = [
    ["metric", "value"],
    ["id", payload.id],
    ["url", payload.url],
    ["visibility_score", String(payload.visibility_score)],
    ["created_at", String(payload.created_at || "")],
    ["updated_at", String(payload.updated_at || "")],
    ["scan_id", String(payload.scan_id || "")],
    ["system_version", payload.system_version],
    ["exported_at", payload.exported_at],
    ["recommendations_count", String(recommendations.length)],
  ];

  recommendations.forEach((item: any, index: number) => {
    rows.push([
      `recommendation_${index + 1}`,
      String(item?.title || item?.recommendation || item?.description || ""),
    ]);
  });

  return `${rows
    .map((row) => row.map((cell) => toCsvCell(cell)).join(","))
    .join("\n")}\n`;
}

function serializeAuditExportMarkdown(payload: ReturnType<typeof toAuditExportPayload>): string {
  const recommendations = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];

  return [
    `# AiVIS Cite Ledger Audit Export ${payload.id}`,
    "",
    `- URL: ${payload.url}`,
    `- Visibility score: ${payload.visibility_score}/100`,
    `- Created: ${String(payload.created_at || "N/A")}`,
    `- Exported: ${payload.exported_at}`,
    `- System version: ${payload.system_version}`,
    "",
    "## Summary",
    "",
    `${String(payload.result?.summary || "No summary available.")}`,
    "",
    `## Recommendations (${recommendations.length})`,
    "",
    ...recommendations.map(
      (item: any, index: number) =>
        `${index + 1}. ${String(item?.title || item?.recommendation || item?.description || "Untitled recommendation")}`
    ),
  ].join("\n");
}

function serializeAuditExportText(payload: ReturnType<typeof toAuditExportPayload>): string {
  const recommendations = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];

  return [
    `AiVIS Cite Ledger Audit Export ${payload.id}`,
    "",
    `URL: ${payload.url}`,
    `Visibility score: ${payload.visibility_score}/100`,
    `Created: ${String(payload.created_at || "N/A")}`,
    `Exported: ${payload.exported_at}`,
    `System version: ${payload.system_version}`,
    "",
    "Summary:",
    `${String(payload.result?.summary || "No summary available.")}`,
    "",
    `Recommendations (${recommendations.length}):`,
    ...recommendations.map(
      (item: any, index: number) =>
        `${index + 1}. ${String(item?.title || item?.recommendation || item?.description || "Untitled recommendation")}`
    ),
  ].join("\n");
}

app.get(
  "/api/exports/sample",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const requestedFormat = String(req.query.format || "pdf")
        .trim()
        .toLowerCase() as AuditExportFormat;
      const format: AuditExportFormat = AUDIT_EXPORT_FORMATS.has(requestedFormat)
        ? requestedFormat
        : "pdf";

      const samplePayload = {
        id: "sample-observer-export",
        url: "https://example.com",
        visibility_score: 68,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        scan_id: "sample-scan",
        exported_at: new Date().toISOString(),
        system_version:
          process.env.RELEASE_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || "unknown",
        result: {
          summary:
            "Sample export preview: your paid exports include full audit evidence, complete recommendations, and reproducible schema-backed details.",
          recommendations: [
            {
              title: "Add Organization + WebSite schema",
              description:
                "Observer sample is redacted. Upgrade to Starter to export full schema findings.",
            },
            {
              title: "Publish answer-structured sections",
              description:
                "Use clear question-answer blocks to improve extractability and citation likelihood.",
            },
          ],
        },
      };

      const filenameBase = `aivis-export-sample-${new Date().toISOString().slice(0, 10)}`;

      if (format === "json") {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${filenameBase}.json`,
        );
        return res.status(200).send(JSON.stringify(samplePayload, null, 2));
      }

      if (format === "csv") {
        const csv = serializeAuditExportCsv(samplePayload as any);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${filenameBase}.csv`,
        );
        return res.status(200).send(csv);
      }

      if (format === "md") {
        const markdown = serializeAuditExportMarkdown(samplePayload as any);
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${filenameBase}.md`,
        );
        return res.status(200).send(markdown);
      }

      if (format === "txt") {
        const text = serializeAuditExportText(samplePayload as any);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${filenameBase}.txt`,
        );
        return res.status(200).send(text);
      }

      const html = buildAuditReportHtml({
        auditId: "sample-observer-export",
        url: samplePayload.url,
        result: samplePayload.result,
        branded: false,
      });
      const pdf = await renderPdfFromHtml(html);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename=${filenameBase}.pdf`,
      );
      res.setHeader("Content-Length", pdf.length);
      return res.status(200).send(pdf);
    } catch (err: any) {
      console.error("[Audits] Sample export error:", err);
      return res.status(500).json({ error: "Failed to generate sample export" });
    }
  },
);

app.get(
  "/api/audits/:id/export",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const workspaceId = req.workspace?.id || null;
      const auditId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (
        !TIER_LIMITS[auditTier].hasReportHistory ||
        !TIER_LIMITS[auditTier].hasExports ||
        !meetsMinimumTier(auditTier, "starter")
      ) {
        return res.status(403).json({
          error: "Exports are not enabled for your current plan.",
          code: "FEATURE_LOCKED",
          feature: "exports",
          requiredTier: "starter",
        });
      }

      const requestedFormat = String(req.query.format || "json")
        .trim()
        .toLowerCase() as AuditExportFormat;
      const format: AuditExportFormat = AUDIT_EXPORT_FORMATS.has(requestedFormat)
        ? requestedFormat
        : "json";

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(
        auditId,
        userId,
        "a.id, a.url, a.visibility_score, a.result, a.created_at, a.updated_at",
        pool,
      );
      if (!auditRow) {
        return res.status(404).json({ error: "Audit not found" });
      }

      const payload = toAuditExportPayload(auditRow);
      const filenameBase = getAuditExportFilenameBase(auditId);

      if (format === "json") {
        const fileName = `${filenameBase}.json`;
        await writeAuditExportEvent({
          userId,
          workspaceId,
          auditId,
          format,
          fileName,
          metadata: { source: "direct_export", schema_version: AUDIT_EXPORT_SCHEMA_VERSION },
        });
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${fileName}`,
        );
        return res.status(200).send(JSON.stringify(payload, null, 2));
      }

      if (format === "csv") {
        const csv = serializeAuditExportCsv(payload);
        const fileName = `${filenameBase}.csv`;
        await writeAuditExportEvent({
          userId,
          workspaceId,
          auditId,
          format,
          fileName,
          metadata: { source: "direct_export", schema_version: AUDIT_EXPORT_SCHEMA_VERSION },
        });
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${fileName}`,
        );
        return res.status(200).send(csv);
      }

      if (format === "md") {
        const markdown = serializeAuditExportMarkdown(payload);
        const fileName = `${filenameBase}.md`;
        await writeAuditExportEvent({
          userId,
          workspaceId,
          auditId,
          format,
          fileName,
          metadata: { source: "direct_export", schema_version: AUDIT_EXPORT_SCHEMA_VERSION },
        });
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${fileName}`,
        );
        return res.status(200).send(markdown);
      }

      if (format === "txt") {
        const text = serializeAuditExportText(payload);
        const fileName = `${filenameBase}.txt`;
        await writeAuditExportEvent({
          userId,
          workspaceId,
          auditId,
          format,
          fileName,
          metadata: { source: "direct_export", schema_version: AUDIT_EXPORT_SCHEMA_VERSION },
        });
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=${fileName}`,
        );
        return res.status(200).send(text);
      }

      // White-label (Agency): use the workspace branding when it is set up.
      // ?branded=0 forces the standard AiVIS report. Before this, direct
      // exports were always AiVIS-branded; only scheduled deliveries used
      // branding.
      let exportBranding: Awaited<ReturnType<typeof getBranding>> = null;
      if (TIER_LIMITS[auditTier].hasWhiteLabel && workspaceId && String(req.query.branded || '') !== '0') {
        exportBranding = await getBranding(String(userId), String(workspaceId)).catch(() => null);
      }
      const html = buildAuditReportHtml({
        auditId,
        url: payload.url,
        result: payload.result || {},
        branding: exportBranding,
        branded: Boolean(exportBranding?.company_name),
      });
      const pdf = await renderPdfFromHtml(html);
      const fileName = `${filenameBase}.pdf`;
      await writeAuditExportEvent({
        userId,
        workspaceId,
        auditId,
        format,
        fileName,
        metadata: { source: "direct_export", schema_version: AUDIT_EXPORT_SCHEMA_VERSION },
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename=${fileName}`,
      );
      res.setHeader("Content-Length", pdf.length);
      return res.status(200).send(pdf);
    } catch (err: any) {
      console.error("[Audits] Export error:", err);
      return res.status(500).json({ error: "Failed to export audit" });
    }
  },
);

app.post(
  "/api/audits/:id/export-jobs",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      const auditId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (
        !TIER_LIMITS[auditTier].hasReportHistory ||
        !TIER_LIMITS[auditTier].hasExports ||
        !meetsMinimumTier(auditTier, "alignment")
      ) {
        return res.status(403).json({
          error: "Queued exports require Alignment tier or higher.",
          code: "FEATURE_LOCKED",
          feature: "queuedExports",
          requiredTier: "alignment",
        });
      }

      const rawFormats = Array.isArray((req.body as any)?.formats)
        ? ((req.body as any).formats as string[])
        : ["pdf"];
      const formats = Array.from(
        new Set(
          rawFormats
            .map((item) => String(item || "").trim().toLowerCase())
            .filter((item): item is AuditExportFormat =>
              AUDIT_EXPORT_FORMATS.has(item as AuditExportFormat),
            ),
        ),
      );
      if (!formats.length) {
        return res.status(400).json({ error: "At least one export format is required." });
      }

      const requestedCadence = String((req.body as any)?.cadence || "daily")
        .trim()
        .toLowerCase() as AuditExportCadence;
      const cadence: AuditExportCadence = AUDIT_EXPORT_CADENCES.has(requestedCadence)
        ? requestedCadence
        : "daily";

      const requestedDestination = String((req.body as any)?.destination || "download")
        .trim()
        .toLowerCase() as AuditExportDestination;
      const destination: AuditExportDestination = AUDIT_EXPORT_DESTINATIONS.has(
        requestedDestination,
      )
        ? requestedDestination
        : "download";

      const webhookUrl =
        destination === "webhook"
          ? String((req.body as any)?.webhookUrl || "").trim()
          : "";
      if (destination === "webhook" && !/^https:\/\//i.test(webhookUrl)) {
        return res
          .status(400)
          .json({ error: "Webhook destination must use an https URL." });
      }

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(auditId, userId, "a.id", pool);
      if (!auditRow) {
        return res.status(404).json({ error: "Audit not found" });
      }

      await ensureAuditExportOpsTables();
      const jobId = randomUUID();
      const nowIso = new Date().toISOString();

      await pool.query(
        `INSERT INTO audit_export_jobs
          (id, user_id, workspace_id, audit_id, status, cadence, destination, webhook_url, formats, schema_version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'queued', $5, $6, $7, $8::jsonb, $9, $10, $10)`,
        [
          jobId,
          userId,
          workspaceId,
          auditId,
          cadence,
          destination,
          webhookUrl || null,
          JSON.stringify(formats),
          AUDIT_EXPORT_SCHEMA_VERSION,
          nowIso,
        ],
      );

      // Enqueue into BullMQ for scheduling/execution. Non-fatal: if Redis is
      // unavailable the DB row stays 'queued' and can be picked up later.
      try {
        await enqueueExportJob({
          jobId,
          userId,
          workspaceId,
          auditId,
          destination,
          webhookUrl: webhookUrl || null,
          formats,
          schemaVersion: AUDIT_EXPORT_SCHEMA_VERSION,
        });
      } catch (enqErr: any) {
        console.warn(
          `[Audits] Failed to enqueue export job ${jobId} (non-fatal):`,
          enqErr?.message || enqErr,
        );
      }

      return res.status(201).json({
        success: true,
        job: {
          id: jobId,
          audit_id: auditId,
          status: "queued",
          cadence,
          destination,
          webhook_url: webhookUrl || null,
          formats,
          schema_version: AUDIT_EXPORT_SCHEMA_VERSION,
          created_at: nowIso,
          updated_at: nowIso,
        },
      });
    } catch (err: any) {
      console.error("[Audits] Create export job error:", err);
      return res.status(500).json({ error: "Failed to create export job" });
    }
  },
);

app.get(
  "/api/export-jobs",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!meetsMinimumTier(auditTier, "alignment")) {
        return res.status(403).json({
          error: "Queued exports require Alignment tier or higher.",
          code: "FEATURE_LOCKED",
          feature: "queuedExports",
          requiredTier: "alignment",
        });
      }

      const limit = Math.max(1, Math.min(100, Number(req.query.limit || 25)));
      await ensureAuditExportOpsTables();
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT id, audit_id, status, cadence, destination, webhook_url, formats, schema_version, created_at, updated_at, last_error
         FROM audit_export_jobs
         WHERE user_id = $1
           AND workspace_id IS NOT DISTINCT FROM $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [userId, workspaceId, limit],
      );

      return res.json({ success: true, jobs: rows });
    } catch (err: any) {
      console.error("[Audits] List export jobs error:", err);
      return res.status(500).json({ error: "Failed to list export jobs" });
    }
  },
);

app.get(
  "/api/export-jobs/:id",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      const jobId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!jobId) return res.status(400).json({ error: "Missing job id" });

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!meetsMinimumTier(auditTier, "alignment")) {
        return res.status(403).json({
          error: "Queued exports require Alignment tier or higher.",
          code: "FEATURE_LOCKED",
          feature: "queuedExports",
          requiredTier: "alignment",
        });
      }

      await ensureAuditExportOpsTables();
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT id, audit_id, status, cadence, destination, webhook_url, formats, schema_version, created_at, updated_at, last_error
         FROM audit_export_jobs
         WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3`,
        [jobId, userId, workspaceId],
      );
      if (!rows.length) {
        return res.status(404).json({ error: "Export job not found" });
      }

      return res.json({ success: true, job: rows[0] });
    } catch (err: any) {
      console.error("[Audits] Get export job error:", err);
      return res.status(500).json({ error: "Failed to fetch export job" });
    }
  },
);

app.get(
  "/api/export-events",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!meetsMinimumTier(auditTier, "alignment")) {
        return res.status(403).json({
          error: "Export logs require Alignment tier or higher.",
          code: "FEATURE_LOCKED",
          feature: "exportLogs",
          requiredTier: "alignment",
        });
      }

      const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
      await ensureAuditExportOpsTables();
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT id, audit_id, format, delivery_mode, status, file_name, schema_version, metadata, created_at
         FROM audit_export_events
         WHERE user_id = $1
           AND workspace_id IS NOT DISTINCT FROM $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [userId, workspaceId, limit],
      );

      return res.json({ success: true, events: rows });
    } catch (err: any) {
      console.error("[Audits] List export events error:", err);
      return res.status(500).json({ error: "Failed to list export events" });
    }
  },
);

// ── Manual dead-letter retry ─────────────────────────────────────────────────
app.post(
  "/api/export-jobs/:id/retry",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      const jobId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!jobId) return res.status(400).json({ error: "Missing job id" });

      const auditTier = uiTierFromCanonical(
        ((req as any).user?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!meetsMinimumTier(auditTier, "alignment")) {
        return res.status(403).json({
          error: "Queued exports require Alignment tier or higher.",
          code: "FEATURE_LOCKED",
          feature: "queuedExports",
          requiredTier: "alignment",
        });
      }

      const requeued = await requeueDeadLetterJob(jobId, userId, workspaceId);
      if (!requeued) {
        return res.status(404).json({
          error: "Job not found or not in dead_letter state",
        });
      }

      return res.json({ success: true, message: "Job re-queued for retry" });
    } catch (err: any) {
      console.error("[Audits] Retry export job error:", err);
      return res.status(500).json({ error: "Failed to retry export job" });
    }
  },
);

app.get(
  "/api/audits/target-count",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const workspaceId = req.workspace?.id ?? null;
      const rawUrl = String(req.query.url || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!rawUrl)
        return res.status(400).json({ error: "Missing url query parameter" });

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!TIER_LIMITS[auditTier].hasReportHistory) {
        return res.status(403).json({
          error: "Audit history is not enabled for your current plan.",
          code: "FEATURE_LOCKED",
          feature: "reportHistory",
          requiredTier: "starter",
        });
      }

      const targetKey = normalizeAuditTargetKey(rawUrl);
      const pool = getPool();

      // Fetch all audits for this user in this workspace, then normalize and match in JS
      // Also include pre-workspace audits (workspace_id IS NULL) so legacy scans count
      const { rows } = await pool.query(
        `SELECT url FROM audits
       WHERE user_id = $1`,
        [userId],
      );

      // Normalize each URL and count matches
      const total = rows.filter(
        (row: any) =>
          normalizeAuditTargetKey(String(row.url || "")) === targetKey,
      ).length;

      return res.json({
        url: rawUrl,
        target_key: targetKey,
        total,
      });
    } catch (err: any) {
      console.error("[Audits] Target-count error:", err);
      return res
        .status(500)
        .json({ error: "Failed to fetch target scan count" });
    }
  },
);

// Background live checks (answer presence + multi-model probe) finish after
// the audit is returned. The report polls this small owner-only endpoint so
// results appear without re-opening the audit. Any tier: these are fields of
// the user's own audit, not report history.
app.get(
  "/api/audits/:id/live-checks",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!isUuidV4(auditId)) return res.status(400).json({ error: "Invalid audit id" });
      const row = await loadAccessibleAuditWithColumns(auditId, userId, 'a.result', getPool());
      if (!row) return res.status(404).json({ error: "Audit not found" });
      const r = (typeof row.result === 'string' ? JSON.parse(row.result) : row.result) || {};
      return res.json({
        answer_presence_status: r.answer_presence_status ?? null,
        answer_presence: r.answer_presence ?? null,
        citation_measurement_status: r.citation_measurement_status ?? null,
        citation_measurement: r.citation_measurement ?? null,
        ai_platform_basis: r.ai_platform_basis ?? null,
        ai_platform_scores: r.ai_platform_scores ?? null,
      });
    } catch (err: any) {
      console.error("[Audits] live-checks error:", err?.message || err);
      return res.status(500).json({ error: "Failed to load live checks" });
    }
  },
);

app.get(
  "/api/audits/:id",
  authRequired,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).id || "").trim();
      // GET /api/audits/share-events is registered later in this file.
      if (auditId === "share-events") return next();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!TIER_LIMITS[auditTier].hasReportHistory) {
        return res.status(403).json({
          error: "Audit history is not enabled for your current plan.",
          code: "FEATURE_LOCKED",
          feature: "reportHistory",
          requiredTier: "starter",
        });
      }

      const pool = getPool();
      const rawRow = await loadAccessibleAuditWithColumns(auditId, userId, 'a.*', pool);
      if (!rawRow)
        return res.status(404).json({ error: "Audit not found" });

      const normalizedResult = normalizeAuditResultDimensions(rawRow?.result);
      // Ensure result contains url + analyzed_at (queue-worker audits omit these).
      const enrichedResult = isRecord(normalizedResult) ? {
        ...normalizedResult,
        url: normalizedResult.url ?? rawRow.url ?? "",
        analyzed_at: normalizedResult.analyzed_at ?? rawRow.created_at ?? new Date().toISOString(),
      } : normalizedResult;
      const auditRow = { ...rawRow, result: enrichedResult };

      return res.json(auditRow);
    } catch (err: any) {
      console.error("[Audits] Get error:", err);
      return res.status(500).json({ error: "Failed to fetch audit" });
    }
  },
);

app.delete(
  "/api/audits/:id",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).id || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const auditUser = (req as any).user;
      const auditTier = uiTierFromCanonical(
        (auditUser?.tier || "observer") as CanonicalTier | LegacyTier,
      );
      if (!TIER_LIMITS[auditTier].hasReportHistory) {
        return res.status(403).json({
          error: "Audit history is not enabled for your current plan.",
          code: "FEATURE_LOCKED",
          feature: "reportHistory",
          requiredTier: "starter",
        });
      }

      const pool = getPool();
      const accessibleAudit = await loadAccessibleAudit(auditId, userId, pool);
      if (!accessibleAudit) {
        return res.status(404).json({ error: "Audit not found" });
      }
      // Read access comes from any workspace role. Deleting someone else's
      // audit in a shared workspace needs owner/admin there; viewers and
      // members may only delete their own audits.
      if (!(await userCanDeleteAudit(accessibleAudit, userId, pool))) {
        return res.status(403).json({
          error: "Only the audit's creator or a workspace owner/admin can delete it",
          code: "WORKSPACE_PERMISSION_DENIED",
        });
      }

      const { rowCount } = await pool.query(
        "DELETE FROM audits WHERE id = $1",
        [auditId],
      );

      if (!rowCount) {
        return res.status(404).json({ error: "Audit not found" });
      }

      return res.json({ success: true, id: auditId });
    } catch (err: any) {
      console.error("[Audits] Delete error:", err);
      return res.status(500).json({ error: "Failed to delete audit" });
    }
  },
);

const FIXPACK_ALLOWED_STATUSES = new Set([
  "open",
  "in-progress",
  "blocked",
  "resolved",
  "validated",
  "verification_failed",
  "closed",
]);

const FIXPACK_ALLOWED_LIFECYCLE_STATES = new Set([
  "opened",
  "acknowledged",
  "blocked",
  "fix_deployed",
  "validated",
  "closed",
  "verification_failed",
]);

function deriveFixpackLifecycle(status: string, lifecycleStateRaw: string) {
  const lifecycleState = FIXPACK_ALLOWED_LIFECYCLE_STATES.has(lifecycleStateRaw)
    ? lifecycleStateRaw
    : status === "in-progress"
      ? "acknowledged"
      : status === "blocked"
        ? "blocked"
        : status === "resolved"
          ? "fix_deployed"
          : status === "validated"
            ? "validated"
            : status === "closed"
              ? "closed"
              : status === "verification_failed"
                ? "verification_failed"
                : "opened";

  const normalizedStatus =
    status ||
    (lifecycleState === "acknowledged"
      ? "in-progress"
      : lifecycleState === "blocked"
        ? "blocked"
        : lifecycleState === "fix_deployed"
          ? "resolved"
          : lifecycleState === "validated" || lifecycleState === "closed"
            ? "validated"
            : lifecycleState === "verification_failed"
              ? "verification_failed"
              : "open");

  const verificationStatus =
    lifecycleState === "validated" || lifecycleState === "closed"
      ? "passed"
      : lifecycleState === "verification_failed"
        ? "failed"
        : lifecycleState === "fix_deployed"
          ? "pending_reaudit"
          : "not_requested";

  return { lifecycleState, normalizedStatus, verificationStatus };
}

async function loadOwnedAuditWithResult(
  pool: any,
  userId: string,
  auditId: string,
) {
  return loadAccessibleAuditWithColumns(auditId, userId, 'a.id, a.result', pool);
}

async function seedFixpackLifecycleRows(
  pool: any,
  userId: string,
  auditId: string,
  auditResult: Record<string, unknown> | null,
) {
  const strictRubric = auditResult?.strict_rubric as
    | Record<string, unknown>
    | undefined;
  const requiredFixpacks = Array.isArray(strictRubric?.required_fixpacks)
    ? (strictRubric.required_fixpacks as Array<Record<string, unknown>>)
    : [];

  for (const fixpack of requiredFixpacks) {
    const fixpackId = String(fixpack?.id || "").trim();
    if (!fixpackId) continue;

    const { rows } = await pool.query(
      `INSERT INTO fixpack_status (user_id, audit_id, fixpack_id, status, verification_status)
       VALUES ($1, $2, $3, 'open', 'not_requested')
       ON CONFLICT (user_id, audit_id, fixpack_id) DO UPDATE SET updated_at = NOW()
       RETURNING id`,
      [userId, auditId, fixpackId],
    );

    // Phase 3: Link evidence to this fixpack (BRAG evidence chain moat)
    if (rows[0]) {
      const fixpackStatusId = rows[0].id as string;
      const evidenceIds = Array.isArray(fixpack?.evidenceIds)
        ? (fixpack.evidenceIds as string[])
        : [];

      if (evidenceIds.length > 0) {
        try {
          const { linkEvidenceToFixpack } = await import(
            './services/evidenceRemediationService.js'
          );
          // Build evidence metadata map from evidenceIds
          const evidenceMap: Record<string, { selector?: string | null; rule?: string; confidence?: number }> = {};
          for (const evId of evidenceIds) {
            evidenceMap[evId] = {
              rule: String(fixpack?.type || 'unknown'),
              confidence: 0.95,
            };
          }
          await linkEvidenceToFixpack(fixpackStatusId, evidenceMap);
        } catch (err) {
          console.warn(
            `[Phase 3] Failed to link evidence to fixpack: fixpack_status_id=${fixpackStatusId} ` +
            `evidence_count=${evidenceIds.length} error=${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
  }
}

app.get(
  "/api/audits/:auditId/fixpacks",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).auditId || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const pool = getPool();
      const auditRow = await loadOwnedAuditWithResult(pool, userId, auditId);
      if (!auditRow) return res.status(404).json({ error: "Audit not found" });

      await seedFixpackLifecycleRows(
        pool,
        userId,
        auditId,
        auditRow.result as Record<string, unknown> | null,
      );

      const { rows } = await pool.query(
        "SELECT * FROM fixpack_status WHERE user_id = $1 AND audit_id = $2 ORDER BY created_at ASC",
        [userId, auditId],
      );
      return res.json({ fixpacks: rows });
    } catch (err: any) {
      console.error("[Fixpack] List error:", err);
      return res
        .status(500)
        .json({ error: "Failed to fetch fixpack statuses" });
    }
  },
);

app.patch(
  "/api/audits/:auditId/fixpacks/:packId",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).auditId || "").trim();
      const packId = String((req.params as any).packId || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId || !packId)
        return res.status(400).json({ error: "Missing parameters" });

      const body = (req.body || {}) as Record<string, unknown>;
      const status = String(body?.status || "").trim();
      if (!FIXPACK_ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({
          error:
            "status must be one of open, in-progress, blocked, resolved, validated, verification_failed, or closed",
        });
      }
      const lifecycleStateRaw = String(body?.lifecycleState || "").trim();
      const owner = body?.owner
        ? String(body.owner).trim().slice(0, 255)
        : null;
      const blockerReason = body?.blockerReason
        ? String(body.blockerReason).trim().slice(0, 1000)
        : null;
      const verificationNotes = body?.verificationNotes
        ? String(body.verificationNotes).trim().slice(0, 2000)
        : null;
      const reAuditId = body?.reAuditId ? String(body.reAuditId).trim() : null;

      const pool = getPool();
      const auditRow = await loadOwnedAuditWithResult(pool, userId, auditId);
      if (!auditRow) return res.status(404).json({ error: "Audit not found" });

      await seedFixpackLifecycleRows(
        pool,
        userId,
        auditId,
        auditRow.result as Record<string, unknown> | null,
      );

      if (reAuditId) {
        const reAuditRow = await loadAccessibleAuditWithColumns(reAuditId, userId, 'a.id', pool);
        if (!reAuditRow) {
          return res
            .status(400)
            .json({ error: "reAuditId must reference one of your audits" });
        }
      }

      const lifecycle = deriveFixpackLifecycle(status, lifecycleStateRaw);

      const { rows } = await pool.query(
        `INSERT INTO fixpack_status (
         user_id, audit_id, fixpack_id, status, lifecycle_state, owner,
         started_at, blocked_at, resolved_at, validated_at,
         re_audit_id, blocker_reason, verification_status, verification_notes, reopened_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         CASE WHEN $5::text = 'acknowledged' THEN NOW() ELSE NULL END,
         CASE WHEN $5::text = 'blocked' THEN NOW() ELSE NULL END,
         CASE WHEN $5::text = 'fix_deployed' THEN NOW() ELSE NULL END,
         CASE WHEN $5::text IN ('validated', 'closed') THEN NOW() ELSE NULL END,
         $7, $8, $9, $10,
         CASE WHEN $5::text = 'opened' THEN NOW() ELSE NULL END
       )
       ON CONFLICT (user_id, audit_id, fixpack_id) DO UPDATE SET
         status = EXCLUDED.status,
         lifecycle_state = EXCLUDED.lifecycle_state,
         owner = COALESCE(EXCLUDED.owner, fixpack_status.owner),
         started_at = CASE WHEN EXCLUDED.lifecycle_state = 'acknowledged' AND fixpack_status.started_at IS NULL
                           THEN NOW() ELSE fixpack_status.started_at END,
         blocked_at = CASE WHEN EXCLUDED.lifecycle_state = 'blocked' THEN NOW()
                           ELSE fixpack_status.blocked_at END,
         resolved_at = CASE WHEN EXCLUDED.lifecycle_state = 'fix_deployed' THEN NOW()
                            ELSE fixpack_status.resolved_at END,
         validated_at = CASE WHEN EXCLUDED.lifecycle_state IN ('validated', 'closed') THEN NOW()
                             ELSE fixpack_status.validated_at END,
         re_audit_id = COALESCE(EXCLUDED.re_audit_id, fixpack_status.re_audit_id),
         blocker_reason = CASE WHEN EXCLUDED.lifecycle_state = 'blocked'
                               THEN COALESCE(EXCLUDED.blocker_reason, fixpack_status.blocker_reason)
                               ELSE fixpack_status.blocker_reason END,
         verification_status = COALESCE(EXCLUDED.verification_status, fixpack_status.verification_status),
         verification_notes = COALESCE(EXCLUDED.verification_notes, fixpack_status.verification_notes),
         reopened_at = CASE WHEN EXCLUDED.lifecycle_state = 'opened' AND fixpack_status.lifecycle_state <> 'opened'
                            THEN NOW() ELSE fixpack_status.reopened_at END,
         updated_at = NOW()
       RETURNING *`,
        [
          userId,
          auditId,
          packId,
          lifecycle.normalizedStatus,
          lifecycle.lifecycleState,
          owner,
          reAuditId,
          blockerReason,
          lifecycle.verificationStatus,
          verificationNotes,
        ],
      );
      return res.json({ fixpack: rows[0] });
    } catch (err: any) {
      console.error("[Fixpack] Update error:", err);
      return res.status(500).json({ error: "Failed to update fixpack status" });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic audit layer endpoints
// ─────────────────────────────────────────────────────────────────────────────

app.get(
  "/api/audits/:auditId/evidence",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).auditId || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(auditId, userId, 'a.id', pool);
      if (!auditRow)
        return res.status(404).json({ error: "Audit not found" });

      const evidence = await loadEvidenceForRun(auditId);
      return res.json({ evidence });
    } catch (err: any) {
      console.error("[Evidence] Load error:", err);
      return res.status(500).json({ error: "Failed to load evidence" });
    }
  },
);

app.get(
  "/api/audits/:auditId/cite-ledger",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const auditId = String((req.params as any).auditId || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });
      if (!isUuidV4(auditId)) {
        return res.status(400).json({ error: "Invalid audit id" });
      }

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(auditId, userId, 'a.id, a.result', pool);
      if (!auditRow) {
        return res.status(404).json({ error: "Audit not found" });
      }

      const rawResult = auditRow?.result;
      const parsedResult =
        typeof rawResult === "string" ? safeJsonParse<Record<string, unknown>>(rawResult) : rawResult;
      const normalizedResult = normalizeAuditResultDimensions(parsedResult) as
        | Record<string, unknown>
        | null;

      const { rows } = await pool.query(
        `SELECT id, scan_id, query_id, source_id, position, mentioned, cited, context, sentiment, confidence, model, created_at
         FROM citation_ledger
         WHERE scan_id = $1
         ORDER BY created_at DESC
         LIMIT 1000`,
        [auditId],
      );

      const citedCount = rows.filter((row: any) => row?.cited === true).length;
      const mentionedCount = rows.filter((row: any) => row?.mentioned === true).length;

      return res.json({
        audit_id: auditId,
        total_rows: rows.length,
        cited_rows: citedCount,
        mentioned_rows: mentionedCount,
        ai_platform_scores: normalizedResult?.ai_platform_scores ?? null,
        ledger: rows,
      });
    } catch (err: any) {
      console.error("[CiteLedger] Load error:", err);
      return res.status(500).json({ error: "Failed to load cite ledger" });
    }
  },
);

app.get(
  "/api/audits/:auditId/score-roadmap",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const auditId = String((req.params as any).auditId || "").trim();
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!auditId) return res.status(400).json({ error: "Missing audit id" });

      const pool = getPool();
      const auditRow = await loadAccessibleAuditWithColumns(auditId, userId, 'a.id', pool);
      if (!auditRow)
        return res.status(404).json({ error: "Audit not found" });

      const [ruleResults, scoreSnap, fixpacks, brag] = await Promise.all([
        pool.query(
          `SELECT id, audit_id, family, rule_id, title, passed, severity,
                  is_hard_blocker, score_cap, evidence_ids, details, created_at
           FROM audit_rule_results
           WHERE audit_id = $1
           ORDER BY rule_id
           LIMIT 100`,
          [auditId],
        ),
        pool.query(
          "SELECT * FROM audit_score_snapshots WHERE audit_id = $1 ORDER BY created_at DESC LIMIT 1",
          [auditId],
        ),
        pool.query(
          `SELECT id, audit_run_id, user_id, title, summary, priority, type,
                  framework_targets, auto_generatable, estimated_lift_min, estimated_lift_max,
                  evidence_ids_json, rule_ids_json, verification_checks, status, created_at, updated_at
           FROM fixpacks
           WHERE audit_run_id = $1
           ORDER BY fixpack_type
           LIMIT 50`,
          [auditId],
        ),
        pool.query(
          `SELECT id, audit_run_id, recommendation_id, build_source, reference_ids,
                  audit_linkage, ground_output, confidence, advisory_only, created_at
           FROM brag_trail
           WHERE audit_run_id = $1
           ORDER BY created_at
           LIMIT 50`,
          [auditId],
        ),
      ]);

      return res.json({
        rules: ruleResults.rows,
        score: scoreSnap.rows[0] || null,
        fixpacks: fixpacks.rows,
        brag_trail: brag.rows,
      });
    } catch (err: any) {
      console.error("[ScoreRoadmap] Load error:", err);
      return res.status(500).json({ error: "Failed to load score roadmap" });
    }
  },
);

app.get(
  "/api/users/me/score-history",
  authRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT s.audit_id, s.final_score, s.family_scores, s.blocker_count, s.score_version, s.created_at,
              a.url
       FROM audit_score_snapshots s
       JOIN audits a ON a.id = s.audit_id
       WHERE a.user_id = $1
       ORDER BY s.created_at DESC
       LIMIT 100`,
        [userId],
      );
      return res.json({ scores: rows });
    } catch (err: any) {
      console.error("[ScoreHistory] Load error:", err);
      return res.status(500).json({ error: "Failed to load score history" });
    }
  },
);


/**
 * A share link made while answer presence is still running would quote
 * "Live AI answer checks were still running". Wait briefly for it to finish so
 * the first share text carries real results. The link is also rewritten when
 * the checks finish later (patchAuditResult -> refreshPublicReportLinkLiveChecks).
 */
async function awaitPendingLiveChecks(
  auditId: string,
  current: any,
  maxWaitMs = Number(process.env.SHARE_LINK_LIVE_CHECK_WAIT_MS ?? 25_000),
): Promise<any> {
  let result = current ?? {};
  const deadline = Date.now() + Math.max(0, maxWaitMs);
  // Also wait for this run's model probe: seocontrol.app (17 Dec 2026) shared
  // "checks were still running" though the probe finished 37 s after the audit.
  const stillRunning = (r: any) =>
    r?.answer_presence_status === 'pending' || r?.citation_measurement_status === 'running';
  while (stillRunning(result) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2_500));
    try {
      const { rows } = await getPool().query(`SELECT result FROM audits WHERE id = $1 LIMIT 1`, [auditId]);
      const raw = rows[0]?.result;
      if (raw) result = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      break;
    }
  }
  return result;
}

app.post(
  "/api/audits/share-link",
  authRequired,
  workspaceRequired,
  // Viewers are read-only: only members and above may publish public report
  // links (owner decision, 15 Dec 2026).
  requireWorkspacePermission("audit:run"),
  heavyActionLimiter,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const workspaceId = req.workspace?.id;
      const {
        url: rawUrl,
        analyzedAt,
        auditId,
        entityName,
        customMessage,
      } = (req.body || {}) as {
        url?: string;
        analyzedAt?: string;
        auditId?: string;
        entityName?: string;
        customMessage?: string;
      };

      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!workspaceId)
        return res.status(400).json({ error: "Workspace context missing" });

      // Tier gate: feature-flag based share-link entitlement
      const shareLinkUser = (req as any).user;
      const shareLinkTier = (shareLinkUser?.tier || "observer") as
        | CanonicalTier
        | LegacyTier;
      const shareLinkUiTier = uiTierFromCanonical(shareLinkTier);
      if (!TIER_LIMITS[shareLinkUiTier].hasShareableLink) {
        return res.status(403).json({
          error:
            "Shareable report links are not enabled for your current plan.",
          code: "TIER_INSUFFICIENT",
          feature: "shareableLink",
        });
      }

      if (!rawUrl || !rawUrl.trim())
        return res.status(400).json({ error: "Missing url" });
      if (!auditId && (!analyzedAt || Number.isNaN(Date.parse(analyzedAt)))) {
        return res
          .status(400)
          .json({ error: "Missing or invalid analyzedAt timestamp" });
      }
      if (!PUBLIC_REPORT_SIGNING_SECRET) {
        return res
          .status(500)
          .json({ error: "Public report signing is not configured" });
      }

      // Default ON: every fallback below is still scoped to user_id = caller, so
      // it only ever resolves the user's OWN audit that landed under a different
      // workspace_id (workspace switch / pre-auto-assign). Set the env to "false"
      // to force strict workspace-only matching.
      const allowCrossWorkspaceFallback =
        String(process.env.ALLOW_CROSS_WORKSPACE_AUDIT_FALLBACK || "true")
          .trim()
          .toLowerCase() !== "false";

      const pool = getPool();
      // Primary lookup: workspace-scoped (includes NULL workspace for legacy audits)
      let { rows } = auditId
        ? await pool.query(
          `SELECT id, created_at, visibility_score, result
           FROM audits
           WHERE id = $1 AND user_id = $2
             AND (workspace_id IS NOT DISTINCT FROM $3 OR workspace_id IS NULL)
           LIMIT 1`,
          [auditId, userId, workspaceId || null],
        )
        : await pool.query(
          `SELECT id, created_at, visibility_score, result
           FROM audits
           WHERE user_id = $1
             AND (workspace_id IS NOT DISTINCT FROM $2 OR workspace_id IS NULL)
             AND url = $3
           ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - $4::timestamptz))) ASC
           LIMIT 1`,
          [userId, workspaceId || null, rawUrl.trim(), analyzedAt],
        );

      // Fallback: if workspace-scoped query missed, try user-only ownership check.
      // This covers audits that ended up with a different workspace_id (e.g. user
      // switched workspaces, or audit was created before workspace auto-assign).
      if (!rows[0]?.id && auditId && allowCrossWorkspaceFallback) {
        const fallback = await pool.query(
          `SELECT id, created_at, visibility_score, result FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1`,
          [auditId, userId],
        );
        rows = fallback.rows;
        if (rows[0]?.id) {
          console.log(
            `[Share-link] Fallback matched audit ${rows[0].id} (workspace mismatch resolved)`,
          );
        }
      } else if (!rows[0]?.id && !auditId && allowCrossWorkspaceFallback) {
        // Fallback 1: exact URL match (no workspace filter)
        const fallback = await pool.query(
          `SELECT id, created_at, visibility_score, result FROM audits
         WHERE user_id = $1 AND url = $2
         ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - $3::timestamptz))) ASC
         LIMIT 1`,
          [userId, rawUrl.trim(), analyzedAt],
        );
        rows = fallback.rows;
        if (rows[0]?.id) {
          console.log(
            `[Share-link] Fallback matched audit ${rows[0].id} by url+timestamp (workspace mismatch resolved)`,
          );
        }
      }

      // Fallback 2: if still no match, try the most recent audit for this user + URL
      // This handles URL normalization edge cases (trailing slash, protocol, etc.)
      if (!rows[0]?.id && allowCrossWorkspaceFallback) {
        const normalizedTarget = normalizeAuditTargetKey(rawUrl.trim());
        const broadFallback = await pool.query(
          `SELECT id, url, created_at, visibility_score, result FROM audits
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
          [userId],
        );
        const match = broadFallback.rows.find(
          (row: any) =>
            normalizeAuditTargetKey(String(row.url || "")) === normalizedTarget,
        );
        if (match?.id) {
          rows = [match];
          console.log(
            `[Share-link] Broad fallback matched audit ${match.id} by normalized URL key`,
          );
        }
      }

      const auditRow = rows[0] || null;
      let audit: Record<string, unknown> | null = null;
      if (auditRow?.id) {
        const accessibleAudit = await loadAccessibleAudit(String(auditRow.id), userId, pool);
        if (accessibleAudit) {
          audit = { ...auditRow, ...(accessibleAudit as Record<string, unknown>) } as Record<string, unknown>;
        }
      }

      if (!audit?.id) {
        console.error(
          "[Share-link] Audit NOT FOUND even after all fallbacks. Params:",
          JSON.stringify({
            auditId: auditId || null,
            userId,
            workspaceId: workspaceId || null,
            url: rawUrl?.trim()?.substring(0, 80),
            analyzedAt: analyzedAt || null,
          }),
        );
        return res
          .status(404)
          .json({ error: "Matching audit not found for this report" });
      }

      const targetKey = normalizeAuditTargetKey(rawUrl.trim());
      const { rows: allUserAuditRows } = await pool.query(
        `SELECT id, url, created_at
       FROM audits
       WHERE user_id = $1`,
        [userId],
      );

      const matchingTargetAudits = allUserAuditRows
        .filter(
          (row: any) =>
            normalizeAuditTargetKey(String(row.url || "")) === targetKey,
        )
        .sort((left: any, right: any) => {
          const leftTime = new Date(left.created_at).getTime();
          const rightTime = new Date(right.created_at).getTime();
          if (leftTime !== rightTime) return leftTime - rightTime;
          return String(left.id || "").localeCompare(String(right.id || ""));
        });

      const scanOrdinalIndex = matchingTargetAudits.findIndex(
        (row: any) => String(row.id) === String(audit.id),
      );
      const scanOrdinal = scanOrdinalIndex >= 0 ? scanOrdinalIndex + 1 : 1;
      const scanLabel =
        scanOrdinal <= 1 ? "First scan" : `Scan #${scanOrdinal}`;

      // Extract rich audit findings for share-message generation
      const auditResult = await awaitPendingLiveChecks(String(audit.id), (() => {
        try { return typeof audit.result === 'string' ? JSON.parse(audit.result) : (audit.result ?? {}); } catch { return {}; }
      })());
      const resolvedEntityName = String(entityName || auditResult?.entity_name || auditResult?.primaryEntity || '').trim();
      // Derive top gap: explicit field first, then fall back to first recommendation title
      const derivedTopGap: string | undefined = (() => {
        const explicit = auditResult?.top_gap ?? auditResult?.topGap ?? auditResult?.biggest_gap;
        if (explicit && String(explicit).trim()) return String(explicit).trim();
        const recs = Array.isArray(auditResult?.recommendations) ? auditResult.recommendations : [];
        const firstRec = recs[0];
        if (firstRec?.title && String(firstRec.title).trim()) return String(firstRec.title).trim().slice(0, 80);
        return undefined;
      })();
      const auditData = {
        entityName: resolvedEntityName || rawUrl.trim(),
        score: Number(audit.visibility_score ?? auditResult?.visibility_score ?? auditResult?.score ?? 0),
        citationRate: auditResult?.citation_rate ?? auditResult?.citationRate ?? auditResult?.brand_mention_rate,
        authoritySources: auditResult?.authority_sources ?? auditResult?.authoritySources,
        topGap: derivedTopGap,
        topModel: auditResult?.top_model ?? auditResult?.topModel ?? auditResult?.best_platform,
        ...liveChecksFromResult(auditResult),
        // Only the confidence gate (too few page captures) makes the score preliminary.
        // A scoring model that did not respond is reported separately.
        preliminary: auditResult?.score_commit?.allowed === false,
        scoringModelsMissing: (() => {
          if (auditResult?.score_commit?.allowed === false) return undefined;
          const tc = auditResult?.triple_check || auditResult?.triple_check_summary;
          const failed = Array.isArray(tc?.model_errors) ? tc.model_errors.length : 0;
          const ok = Number(tc?.models_succeeded ?? 0);
          return failed > 0 && ok > 0 ? { succeeded: ok, total: ok + failed } : undefined;
        })(),
      };

      const shareLink = await createOrRefreshPublicReportLink({
        auditId: String(audit.id),
        userId: String(userId),
        workspaceId: workspaceId || null,
        targetUrl: rawUrl.trim(),
        entityName: resolvedEntityName || undefined,
        auditData,
      });

      // Custom message from client overrides the generated one; fall back to generated
      const requestedShareMessage = String(customMessage || '').replace(/\s+/g, ' ').trim().slice(0, 420);
      const responseShareMessage = requestedShareMessage || shareLink.shareMessage;
      const _scanLabel = scanLabel; // kept for event metadata

      fireMeasurementEvent("share_link_created", req, {
        workspace_id: workspaceId,
        scan_ordinal: scanOrdinal,
        target_scans: matchingTargetAudits.length,
      });

      await logSocialShareEvent({
        userId: String(userId),
        workspaceId: workspaceId || null,
        auditId: String(audit.id),
        context: "audit",
        eventType: "link_created",
        platform: "system",
        canonicalUrl: `${String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "")}/reports/${shareLink.slug}`,
        shareUrl: `${String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "")}${shareLink.sharePath}`,
        slug: shareLink.slug,
        hookText: responseShareMessage,
        badgeLabel: _scanLabel,
        metadata: {
          scanOrdinal,
          scanCountForTarget: matchingTargetAudits.length,
          targetKey,
        },
        userAgent: String(req.get("user-agent") || ""),
        ipAddress: String(req.ip || ""),
        referrer: String(req.get("referer") || ""),
      }).catch((shareErr: any) => {
        console.warn("[Audits] Share-link event log failed:", shareErr?.message || shareErr);
      });

      return res.json({
        token: shareLink.token,
        slug: shareLink.slug,
        expires_at: shareLink.expiresAt,
        share_path: shareLink.sharePath,
        legacy_share_path: shareLink.legacySharePath,
        graph_projection: {
          mode: "observe",
          node_id: shareLink.slug,
          depth: 2,
          view: "ledger",
          snapshot: "latest",
        },
        scan_ordinal: scanOrdinal,
        scan_count_for_target: matchingTargetAudits.length,
        scan_label: _scanLabel,
        target_key: targetKey,
        share_message: responseShareMessage,
        report_title: shareLink.reportTitle,
        report_summary: shareLink.reportSummary,
        headline: shareLink.headline,
        share_link_expiration_days: 0,
        permanent: true,
        public_url: shareLink.publicUrl,
        public_view: {
          tier: shareLinkUiTier,
          redacted: shareLinkUiTier === "observer",
        },
      });
    } catch (err: any) {
      console.error("[Audits] Share-link error:", err);
      return res.status(500).json({ error: "Failed to create share link" });
    }
  },
);

app.post(
  "/api/public/audits/share-link",
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const {
        url: rawUrl,
        analyzedAt,
        auditId,
        entityName,
        customMessage,
      } = (req.body || {}) as {
        url?: string;
        analyzedAt?: string;
        auditId?: string;
        entityName?: string;
        customMessage?: string;
      };

      if (!rawUrl || !rawUrl.trim()) {
        return res.status(400).json({ error: "Missing url" });
      }
      if (!auditId || !String(auditId).trim()) {
        return res.status(400).json({ error: "Missing auditId for public share" });
      }
      if (!analyzedAt || Number.isNaN(Date.parse(analyzedAt))) {
        return res
          .status(400)
          .json({ error: "Missing or invalid analyzedAt timestamp" });
      }
      if (!PUBLIC_REPORT_SIGNING_SECRET) {
        return res
          .status(500)
          .json({ error: "Public report signing is not configured" });
      }

      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT id, created_at, url, user_id, visibility_score, result
         FROM audits
         WHERE id = $1
         LIMIT 1`,
        [String(auditId).trim()],
      );

      const audit = rows[0];
      if (!audit?.id) {
        return res.status(404).json({ error: "Matching audit not found for this report" });
      }

      const requestedKey = normalizeAuditTargetKey(rawUrl.trim());
      const auditKey = normalizeAuditTargetKey(String(audit.url || ""));
      if (!requestedKey || !auditKey || requestedKey !== auditKey) {
        return res.status(404).json({ error: "Matching audit not found for this report" });
      }

      // Only allow anonymous/ownerless audits through this public endpoint.
      // Signed-in accounts should use the authenticated /api/audits/share-link route.
      if (audit.user_id) {
        return res.status(403).json({
          error: "Authenticated share link required for this audit",
          code: "AUTH_REQUIRED",
        });
      }

      const { rows: anonymousRows } = await pool.query(
        `SELECT id, url, created_at
         FROM audits
         WHERE user_id IS NULL`,
        [],
      );

      const matchingTargetAudits = anonymousRows
        .filter(
          (row: any) =>
            normalizeAuditTargetKey(String(row.url || "")) === requestedKey,
        )
        .sort((left: any, right: any) => {
          const leftTime = new Date(left.created_at).getTime();
          const rightTime = new Date(right.created_at).getTime();
          if (leftTime !== rightTime) return leftTime - rightTime;
          return String(left.id || "").localeCompare(String(right.id || ""));
        });

      const scanOrdinalIndex = matchingTargetAudits.findIndex(
        (row: any) => String(row.id) === String(audit.id),
      );
      const scanOrdinal = scanOrdinalIndex >= 0 ? scanOrdinalIndex + 1 : 1;
      const scanLabel =
        scanOrdinal <= 1 ? "First scan" : `Scan #${scanOrdinal}`;
      const publicAuditResult = await awaitPendingLiveChecks(String(audit.id), (() => {
        try { return typeof audit.result === 'string' ? JSON.parse(audit.result) : (audit.result ?? {}); } catch { return {}; }
      })());
      const publicEntityName = String(entityName || publicAuditResult?.entity_name || publicAuditResult?.primaryEntity || '').trim();
      const publicDerivedTopGap: string | undefined = (() => {
        const explicit = publicAuditResult?.top_gap ?? publicAuditResult?.topGap;
        if (explicit && String(explicit).trim()) return String(explicit).trim();
        const recs = Array.isArray(publicAuditResult?.recommendations) ? publicAuditResult.recommendations : [];
        const firstRec = recs[0];
        if (firstRec?.title && String(firstRec.title).trim()) return String(firstRec.title).trim().slice(0, 80);
        return undefined;
      })();
      const publicAuditData = {
        entityName: publicEntityName || rawUrl.trim(),
        score: Number(audit.visibility_score ?? publicAuditResult?.visibility_score ?? 0),
        citationRate: publicAuditResult?.citation_rate ?? publicAuditResult?.citationRate,
        topGap: publicDerivedTopGap,
        topModel: publicAuditResult?.top_model ?? publicAuditResult?.topModel,
        ...liveChecksFromResult(publicAuditResult),
        // Only the confidence gate (too few page captures) makes the score preliminary.
        // A scoring model that did not respond is reported separately.
        preliminary: publicAuditResult?.score_commit?.allowed === false,
        scoringModelsMissing: (() => {
          if (publicAuditResult?.score_commit?.allowed === false) return undefined;
          const tc = publicAuditResult?.triple_check || publicAuditResult?.triple_check_summary;
          const failed = Array.isArray(tc?.model_errors) ? tc.model_errors.length : 0;
          const ok = Number(tc?.models_succeeded ?? 0);
          return failed > 0 && ok > 0 ? { succeeded: ok, total: ok + failed } : undefined;
        })(),
      };

      const shareLink = await createOrRefreshPublicReportLink({
        auditId: String(audit.id),
        userId: null,
        workspaceId: null,
        targetUrl: rawUrl.trim(),
        entityName: publicEntityName || undefined,
        auditData: publicAuditData,
      });

      const requestedShareMessage = String(customMessage || '').replace(/\s+/g, ' ').trim().slice(0, 420);
      const responseShareMessage = requestedShareMessage || shareLink.shareMessage;

      return res.json({
        token: shareLink.token,
        slug: shareLink.slug,
        expires_at: shareLink.expiresAt,
        share_path: shareLink.sharePath,
        legacy_share_path: shareLink.legacySharePath,
        graph_projection: {
          mode: "observe",
          node_id: shareLink.slug,
          depth: 2,
          view: "ledger",
          snapshot: "latest",
        },
        scan_ordinal: scanOrdinal,
        scan_count_for_target: matchingTargetAudits.length,
        scan_label: scanLabel,
        target_key: requestedKey,
        share_message: responseShareMessage,
        report_title: shareLink.reportTitle,
        report_summary: shareLink.reportSummary,
        headline: shareLink.headline,
        share_link_expiration_days: 0,
        permanent: true,
        public_url: shareLink.publicUrl,
        public_view: {
          tier: "observer",
          redacted: true,
        },
      });
    } catch (err: any) {
      console.error("[Audits] Public share-link error:", err);
      return res.status(500).json({ error: "Failed to create public share link" });
    }
  },
);

app.post(
  "/api/audits/share-events",
  authRequired,
  workspaceRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;

      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      if (!workspaceId) {
        return res.status(400).json({ success: false, error: "Workspace context missing" });
      }

      const payload = (req.body || {}) as Record<string, unknown>;
      const context = String(payload.context || "").trim().toLowerCase();
      const eventType = String(payload.eventType || "").trim().toLowerCase();

      const allowedContexts = new Set(["audit", "blog", "press", "page"]);
      const allowedEventTypes = new Set([
        "link_created",
        "share_clicked",
        "share_copied",
        "share_native",
        "share_viewed",
      ]);

      if (!allowedContexts.has(context)) {
        return res.status(400).json({ success: false, error: "Invalid share event context" });
      }
      if (!allowedEventTypes.has(eventType)) {
        return res.status(400).json({ success: false, error: "Invalid share event type" });
      }

      await logSocialShareEvent({
        userId,
        workspaceId,
        auditId: String(payload.auditId || "").trim() || null,
        context: context as "audit" | "blog" | "press" | "page",
        eventType: eventType as
          | "link_created"
          | "share_clicked"
          | "share_copied"
          | "share_native"
          | "share_viewed",
        platform: String(payload.platform || "").trim() || null,
        canonicalUrl: String(payload.canonicalUrl || "").trim() || null,
        shareUrl: String(payload.shareUrl || "").trim() || null,
        slug: String(payload.slug || "").trim() || null,
        hookText: String(payload.hookText || "").trim() || null,
        badgeLabel: String(payload.badgeLabel || "").trim() || null,
        metadata:
          payload.metadata && typeof payload.metadata === "object"
            ? (payload.metadata as Record<string, unknown>)
            : {},
        userAgent: String(req.get("user-agent") || ""),
        ipAddress: String(req.ip || ""),
        referrer: String(req.get("referer") || ""),
      });

      return res.json({ success: true });
    } catch (err: any) {
      console.error("[Audits] Share-event log error:", err?.message || err);
      return res.status(500).json({ success: false, error: "Failed to log share event" });
    }
  },
);

app.get(
  "/api/audits/share-events",
  authRequired,
  workspaceRequired,
  async (req: Request, res: Response) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      const workspaceId = req.workspace?.id || null;
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

      const events = await listSocialShareEvents({
        userId,
        workspaceId,
        auditId: String(req.query.auditId || "").trim() || undefined,
        context: String(req.query.context || "").trim().toLowerCase() as
          | "audit"
          | "blog"
          | "press"
          | "page"
          | undefined,
        limit: Number(req.query.limit || 50),
      });

      return res.json({ success: true, events });
    } catch (err: any) {
      console.error("[Audits] Share-events fetch error:", err?.message || err);
      return res.status(500).json({ success: false, error: "Failed to load share events" });
    }
  },
);

app.post(
  "/api/public/deploy-hooks/:hookId",
  ipRateLimit({ maxRequests: 5, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const hookId = String(req.params.hookId || "").trim();
      const providedSecret = String(
        req.get("x-aivis-deploy-secret") ||
        req.get("authorization")?.replace(/^Bearer\s+/i, "") ||
        "",
      ).trim();

      if (!hookId || !providedSecret) {
        return res
          .status(401)
          .json({ success: false, error: "Deploy hook secret required" });
      }


      app.get(
        ["/audits/:slug/visibility-audit", "/audits/:slug/visibility-audit/:period"],
        ipRateLimit({ maxRequests: 45, windowMs: 60_000 }),
        async (req: Request, res: Response) => {
          try {
            const slug = String(req.params.slug || "").trim().toLowerCase();
            const period = String(req.params.period || "current").trim().toLowerCase();
            if (!slug) {
              return res.status(400).type("text/plain").send("Missing audit slug");
            }

            const resolved = await resolvePublicReportReference(slug);
            if (!resolved?.auditId) {
              return res.status(404).type("text/plain").send("Public audit not found");
            }

            const pool = getPool();
            const { rows } = await pool.query(
              `SELECT a.id, a.url, a.visibility_score, a.result, a.created_at, COALESCE(u.tier, 'observer') AS owner_tier
             FROM audits a
             JOIN users u ON u.id = a.user_id
             WHERE a.id = $1
             LIMIT 1`,
              [resolved.auditId],
            );

            const audit = rows[0];
            if (!audit) {
              return res.status(404).type("text/plain").send("Public audit not found");
            }

            const shared = buildPublicSharedResult(
              audit.result,
              audit.owner_tier || "observer",
            );
            const resultRecord = isRecord(shared.result)
              ? (shared.result as Record<string, unknown>)
              : {};

            const recommendationsRaw = Array.isArray(resultRecord.recommendations)
              ? (resultRecord.recommendations as Array<Record<string, unknown>>)
              : [];
            const recommendations = recommendationsRaw.slice(0, 8).map((rec) => ({
              title: String(rec.title || rec.recommendation || "Recommendation"),
              priority: String(rec.priority || "medium"),
              description: String(rec.description || rec.implementation || ""),
            }));

            const aiPlatformScores = isRecord(resultRecord.ai_platform_scores)
              ? (resultRecord.ai_platform_scores as Record<string, unknown>)
              : {};

            const evidenceSnapshot = getPublicAuditEvidenceSnapshot(resultRecord);
            const visibilityScore = Number(
              audit.visibility_score ?? resultRecord.visibility_score ?? resultRecord.overallScore ?? 0,
            );
            const canonicalUrl = `${req.protocol}://${req.get("host")}/audits/${encodeURIComponent(slug)}/visibility-audit/${encodeURIComponent(period)}`;
            const createdAt = new Date(audit.created_at || new Date().getTime()).toISOString();

            const structuredData = buildPublicAuditStructuredData({
              canonicalUrl,
              auditId: String(audit.id),
              pageUrl: String(audit.url || ""),
              createdAt,
              visibilityScore,
              aiPlatformScores,
              recommendationsCount: recommendations.length,
              evidenceSnapshot,
            });

            const summary = String(
              resultRecord.text_summary ||
              resultRecord.summary ||
              "This report provides evidence-backed AI visibility diagnostics and corrective actions.",
            );

            const nonce = String(res.locals.nonce || "");
            const html = renderPublicAuditHtml({
              nonce,
              canonicalUrl,
              slug,
              period,
              auditId: String(audit.id),
              pageUrl: String(audit.url || ""),
              createdAt,
              visibilityScore,
              summary,
              aiPlatformScores,
              recommendations,
              evidenceSnapshot,
              structuredData,
            });

            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
            return res.status(200).send(html);
          } catch (err: any) {
            console.error("[PublicAuditHtml] Render error:", err);
            return res.status(500).type("text/plain").send("Failed to render public audit");
          }
        },
      );
      const hook = await resolveDeployHookBySecret(hookId, providedSecret);
      if (!hook) {
        return res
          .status(401)
          .json({ success: false, error: "Invalid deploy hook credentials" });
      }

      const body =
        req.body && typeof req.body === "object"
          ? (req.body as Record<string, unknown>)
          : {};
      const payload = extractDeployHookPayload(hook.provider as any, body);
      const targetUrl = payload.url || hook.default_url;
      const normalized = targetUrl
        ? normalizePublicHttpUrl(targetUrl)
        : { ok: false, error: "No deployment URL found in hook payload" };
      if (!normalized.ok || !("url" in normalized)) {
        return res
          .status(400)
          .json({ success: false, error: normalized.error });
      }

      const job = await createDeployVerificationJob({
        userId: String(hook.user_id),
        workspaceId: String(hook.workspace_id),
        url: normalized.url,
        source: `${hook.provider}_deploy_webhook`,
        provider: hook.provider,
        environment: payload.environment,
        deploymentId: payload.deploymentId,
        commitSha: payload.commitSha,
        triggerMetadata: payload.triggerMetadata,
      });

      return res.status(202).json({
        success: true,
        data: {
          jobId: job.id,
          scheduledFor: job.scheduled_for,
          url: job.url,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: String(err?.message || "Failed to ingest deploy hook"),
      });
    }
  },
);

app.get(
  "/api/public/entities/:entitySlug",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const entitySlug = String(req.params.entitySlug || "").trim().toLowerCase();
      if (!entitySlug) {
        return res.status(400).json({ error: "Missing entity slug" });
      }

      const payload = await getPublicEntityNode(entitySlug);
      if (!payload) {
        return res.status(404).json({ error: "Entity node not found" });
      }

      return res.json(payload);
    } catch (err: any) {
      console.error("[Entities] Public entity fetch error:", err);
      return res.status(500).json({ error: "Failed to fetch public entity node" });
    }
  },
);

app.get(
  "/sitemap-entities.xml",
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (_req: Request, res: Response) => {
    try {
      const entries = await listPublicEntitySitemapEntries();
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries
        .map((entry) => `  <url><loc>${entry.loc}</loc><lastmod>${entry.lastmod}</lastmod></url>`)
        .join("\n")}\n</urlset>`;

      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.status(200).send(xml);
    } catch (err: any) {
      console.error("[Entities] Sitemap generation error:", err);
      return res.status(500).send("Failed to generate entity sitemap");
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Public audit by UUID , unauthenticated, used by share links (/audits/:id)
// ─────────────────────────────────────────────────────────────────────────────
app.get(
  "/api/public/audits/id/:auditId",
  ipRateLimit({ maxRequests: 30, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const auditId = String((req.params as any).auditId || "").trim();
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!auditId || !uuidRe.test(auditId)) {
        return res.status(400).json({ error: "Invalid audit ID" });
      }

      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT a.id, a.url, a.visibility_score, a.result, a.created_at, COALESCE(u.tier, 'observer') AS owner_tier
         FROM audits a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.id = $1
         LIMIT 1`,
        [auditId],
      );

      const audit = rows[0];
      if (!audit) return res.status(404).json({ error: "Report not found" });

      const shared = buildPublicSharedResult(
        audit.result,
        audit.owner_tier || "observer",
      );
      const ownerCanonical = uiTierFromCanonical(
        (audit.owner_tier || "observer") as CanonicalTier | LegacyTier,
      );

      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=60");
      return res.json({
        id: audit.id,
        url: audit.url,
        visibility_score: audit.visibility_score,
        created_at: audit.created_at,
        result: shared.result,
        is_public_share: true,
        redacted: shared.redacted,
        redaction_note: shared.redaction_note,
        analysis_tier: ownerCanonical,
        analysis_tier_display: getTierDisplayName(
          (audit.owner_tier || "observer") as CanonicalTier | LegacyTier,
        ),
      });
    } catch (err: any) {
      console.error("[Audits] Public audit-by-id fetch error:", err);
      return res.status(500).json({ error: "Failed to fetch public report" });
    }
  },
);

app.get(
  "/api/public/audits/:token",
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (req: Request, res: Response) => {
    try {
      const token = String((req.params as any).token || "");
      if (!token) {
        console.warn("[public-report] Empty share reference received");
        return res.status(400).json({ error: "Missing report token" });
      }
      const decoded = await resolvePublicReportReference(token);
      if (!decoded) {
        console.warn(
          `[public-report] Reference resolution returned null (len=${token.length}, isLegacy=${token.includes(".")})`,
        );
        return res
          .status(401)
          .json({ error: "Invalid or expired public report token" });
      }

      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT a.id, a.url, a.visibility_score, a.result, a.created_at, COALESCE(u.tier, 'observer') AS owner_tier
       FROM audits
       a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.id = $1
       LIMIT 1`,
        [decoded.auditId],
      );

      const audit = rows[0];
      if (!audit) return res.status(404).json({ error: "Report not found" });

      const shared = buildPublicSharedResult(
        audit.result,
        audit.owner_tier || "observer",
      );
      const ownerCanonical = uiTierFromCanonical(
        (audit.owner_tier || "observer") as CanonicalTier | LegacyTier,
      );

      return res.json({
        id: audit.id,
        url: audit.url,
        visibility_score: audit.visibility_score,
        created_at: audit.created_at,
        result: shared.result,
        is_public_share: true,
        redacted: shared.redacted,
        redaction_note: shared.redaction_note,
        analysis_tier: ownerCanonical,
        analysis_tier_display: getTierDisplayName(
          (audit.owner_tier || "observer") as CanonicalTier | LegacyTier,
        ),
      });
    } catch (err: any) {
      console.error("[Audits] Public report fetch error:", err);
      return res.status(500).json({ error: "Failed to fetch public report" });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Preview scan , public, no auth, returns a mini audit result
// ─────────────────────────────────────────────────────────────────────────────
app.post(
  "/api/analyze/preview",
  ipRateLimit({ maxRequests: 20, windowMs: 3_600_000 }),
  async (req: Request, res: Response) => {
    const startTime = new Date().getTime();
    try {
      const rawUrl =
        typeof req.body?.url === "string" ? req.body.url.trim() : "";
      if (!rawUrl) {
        return res.status(400).json({ error: "URL is required" });
      }
      if (rawUrl.length > 2048) {
        return res.status(400).json({ error: "URL too long" });
      }

      const { valid, url: targetUrl, error: urlError } = await validateUrl(rawUrl);
      if (!valid || !targetUrl) {
        return res.status(400).json({ error: urlError || "Invalid URL" });
      }

      // Scrape the page (reuses the full scraper with its SSRF protection)
      let scrapeResult;
      try {
        scrapeResult = await scrapeWebsite(targetUrl, { tier: "observer" });
      } catch (scrapeErr: any) {
        console.error("[Preview] Scrape failed:", scrapeErr?.message);
        return res.status(422).json({
          error: "Could not fetch the page. Check the URL and try again.",
        });
      }

      // Extract evidence deterministically
      const evidence = extractEvidenceFromScrape(scrapeResult);

      // Score deterministically
      const scoring = scoreEvidence(evidence);

      // Build the mini result
      const preview = buildPreviewResult(targetUrl, evidence, scoring);

      return res.json({
        success: true,
        preview: {
          ...preview,
          score_source: "preview" as const,
        },
        processing_time_ms: new Date().getTime() - startTime,
      });
    } catch (err: any) {
      console.error("[Preview] Unexpected error:", err);
      return res
        .status(500)
        .json({ error: "Preview scan failed. Please try again." });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Streaming scan , public, no auth, Server-Sent Events
// GET /api/analyze/stream?url=<encoded-url>
// ─────────────────────────────────────────────────────────────────────────────
app.get(
  "/api/analyze/timeline/:scanId",
  ipRateLimit({ maxRequests: 3_600, windowMs: 3_600_000 }),
  async (req: Request, res: Response) => {
    const viewerUserId = await resolveAuthenticatedTimelineViewer(req);
    if (!viewerUserId) {
      return res
        .status(401)
        .json({ error: "Authentication required", code: "NO_TOKEN" });
    }

    const rawScanId = String(req.params.scanId || "").trim();
    if (!rawScanId) {
      return res.status(400).json({ error: "scanId is required" });
    }

    const ownerUserId = await resolveTimelineOwner(rawScanId);
    if (!ownerUserId) {
      return res
        .status(404)
        .json({ error: "scan timeline not found", code: "TIMELINE_NOT_FOUND" });
    }
    if (ownerUserId !== viewerUserId) {
      return res
        .status(403)
        .json({ error: "Forbidden", code: "TIMELINE_FORBIDDEN" });
    }

    const limit = Math.max(
      1,
      Math.min(1000, Number(req.query.limit || 300) || 300),
    );

    const events = await readScanEvents(rawScanId, limit);
    return res.json({
      success: true,
      scanId: rawScanId,
      count: events.length,
      events,
    });
  },
);

app.get(
  "/api/analyze/timeline/:scanId/stream",
  ipRateLimit({ maxRequests: 3_600, windowMs: 3_600_000 }),
  async (req: Request, res: Response) => {
    const viewerUserId = await resolveAuthenticatedTimelineViewer(req);
    if (!viewerUserId) {
      return res
        .status(401)
        .json({ error: "Authentication required", code: "NO_TOKEN" });
    }

    const rawScanId = String(req.params.scanId || "").trim();
    if (!rawScanId) {
      return res.status(400).json({ error: "scanId is required" });
    }

    const ownerUserId = await resolveTimelineOwner(rawScanId);
    if (!ownerUserId) {
      return res
        .status(404)
        .json({ error: "scan timeline not found", code: "TIMELINE_NOT_FOUND" });
    }
    if (ownerUserId !== viewerUserId) {
      return res
        .status(403)
        .json({ error: "Forbidden", code: "TIMELINE_FORBIDDEN" });
    }

    const limit = Math.max(
      1,
      Math.min(1000, Number(req.query.limit || 300) || 300),
    );
    let lastSeq = Math.max(-1, Number(req.query.fromSeq || -1) || -1);
    let closed = false;

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const writeEvent = (eventName: string, payload: Record<string, unknown>) => {
      if (closed) return;
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(pollTimer);
      clearInterval(heartbeatTimer);
    };

    const flushNewEvents = async () => {
      const events = await readScanEvents(rawScanId, limit);
      const nextEvents = events.filter((event) => event.seq > lastSeq);
      if (nextEvents.length === 0) return;

      lastSeq = nextEvents[nextEvents.length - 1].seq;
      writeEvent("timeline", {
        success: true,
        scanId: rawScanId,
        count: nextEvents.length,
        events: nextEvents,
      });

      for (let index = nextEvents.length - 1; index >= 0; index -= 1) {
        const terminalEvent = nextEvents[index]?.event?.type;
        if (terminalEvent === "SCAN_COMPLETED" || terminalEvent === "ERROR") {
          writeEvent("complete", {
            success: true,
            scanId: rawScanId,
            seq: lastSeq,
            terminalEvent,
          });
          cleanup();
          res.end();
          break;
        }
      }
    };

    writeEvent("connected", { success: true, scanId: rawScanId, fromSeq: lastSeq });

    const heartbeatTimer = setInterval(() => {
      if (closed) return;
      res.write(": ping\n\n");
    }, 10_000);

    const pollTimer = setInterval(() => {
      void flushNewEvents();
    }, 700);

    void flushNewEvents();

    req.on("close", () => {
      cleanup();
    });
  },
);

app.get(
  "/api/analyze/stream",
  ipRateLimit({ maxRequests: 30, windowMs: 3_600_000 }),
  async (req: Request, res: Response) => {
    const rawUrl =
      typeof req.query.url === "string" ? req.query.url.trim() : "";

    if (!rawUrl) {
      return res.status(400).json({ error: "url query parameter is required" });
    }
    if (rawUrl.length > 2048) {
      return res.status(400).json({ error: "URL too long" });
    }

    const { valid, url: targetUrl, error: urlError } = await validateUrl(rawUrl);
    if (!valid || !targetUrl) {
      return res.status(400).json({ error: urlError || "Invalid URL" });
    }

    const queryScanId =
      typeof req.query.scanId === "string" ? req.query.scanId.trim() : "";
    const scanId = queryScanId || `scan_${new Date().getTime()}_${randomUUID().replace(/-/g, '').slice(0, 7)}`;

    // Pre-scan discovery answers (intent + competitor hint). Recorded so a
    // later authenticated audit for the same domain inherits the user-stated
    // assumption as citation probe context.
    const discovery = recordDiscoveryContext(targetUrl, {
      intent: req.query.intent,
      competitor: req.query.competitor,
    });
    if (discovery) {
      console.log(
        `[scan-discovery] domain=${new URL(targetUrl).hostname} ` +
        `intent=${discovery.intent ?? 'none'} competitor=${discovery.competitor ?? 'none'}`,
      );
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no"); // disable nginx buffering
    res.setHeader("X-Scan-Id", scanId);
    res.flushHeaders();

    let streamClosed = false;
    let seq = 0;
    let latestVisibilityScore = 0;
    let citeCount = 0;

    const emit = (event: ScanEvent) => {
      if (streamClosed) return;
      const emitEnriched = (eventPayload: ScanEvent) => {
        seq += 1;
        const enriched = {
          ...eventPayload,
          scanId,
          seq,
        };

        try {
          res.write(`data: ${JSON.stringify(enriched)}\n\n`);
        } catch {
          streamClosed = true;
          return;
        }
        void appendScanEvent(scanId, seq, eventPayload);
      };

      if (event.type === "score:update" && event.layer === "semantic") {
        latestVisibilityScore = Number(event.value) || latestVisibilityScore;
      }
      if (event.type === "cite:add") {
        citeCount += 1;
      }

      if (event.type === "PIPELINE_STAGE") {
        emitEnriched({
          type: "scan:progress",
          step: String(event.stage),
          percent: Math.round(Math.max(0, Math.min(1, Number(event.progress || 0))) * 100),
          stage: event.stage,
          timestamp: Number(event.timestamp || new Date().getTime()),
        });
        if (streamClosed) return;
      }

      emitEnriched(event);
    };

    // Keep-alive heartbeat , prevents Cloudflare/Railway proxy from closing
    // idle SSE connections before runScan emits its terminal event.
    const heartbeat = setInterval(() => {
      if (streamClosed) return;
      try { res.write(": ping\n\n"); } catch { streamClosed = true; }
    }, 15_000);

    // Hard deadline: emit a graceful ERROR if runScan hangs beyond the
    // proxy limit so the client sees "Scan failed" instead of "Connection lost".
    const STREAM_DEADLINE_MS = 70_000;
    const deadlineTimer = setTimeout(() => {
      if (streamClosed) return;
      emit({ type: "ERROR", stage: "ORCHESTRATOR", message: "Scan timed out. Please try again." });
      streamClosed = true;
      clearInterval(heartbeat);
      res.end();
    }, STREAM_DEADLINE_MS);

    const closeStream = () => {
      if (streamClosed) return;
      streamClosed = true;
      clearInterval(heartbeat);
      clearTimeout(deadlineTimer);
    };

    req.on("close", () => {
      closeStream();
    });

    try {
      await runScan(targetUrl, emit, { scanId });

      const domain = (() => {
        try {
          return new URL(targetUrl).hostname;
        } catch {
          return targetUrl;
        }
      })();
      const streamUserId =
        typeof (req as Request & { user?: { id?: unknown } }).user?.id === "string"
          ? String((req as Request & { user?: { id?: unknown } }).user?.id)
          : null;

      void runCiteLedgerPipeline({
        userId: streamUserId,
        domain,
        url: targetUrl,
        auditRunId: scanId,
        score: latestVisibilityScore,
        evidenceCount: citeCount,
        scoreSource: "streamed_scan_orchestrator",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Scan failed";
      emit({ type: "ERROR", stage: "ORCHESTRATOR", message: msg });
    }

    closeStream();
    res.end();
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Analyze endpoint
// ─────────────────────────────────────────────────────────────────────────────
let determinismGateCache: {
  expiresAt: number;
  report: Awaited<ReturnType<typeof runProductionHardChecks>>;
} | null = null;

const getDeterminismGateReport = async (): Promise<
  Awaited<ReturnType<typeof runProductionHardChecks>>
> => {
  const now = new Date().getTime();
  const cached = determinismGateCache;
  const ttlMs = Math.max(
    5_000,
    Number(process.env.DETERMINISM_GATE_CACHE_MS || 30_000),
  );

  const report =
    cached && cached.expiresAt > now
      ? cached.report
      : await runProductionHardChecks();

  if (!cached || cached.expiresAt <= now) {
    determinismGateCache = {
      report,
      expiresAt: now + ttlMs,
    };
  }

  return report;
};

const enforceDeterminismGate = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const report = await getDeterminismGateReport();

    if (!report.ok) {
      return res.status(503).json({
        error: "determinism_gate_failed",
        code: "DETERMINISM_GATE_FAILED",
        report: report.checks,
      });
    }

    return next();
  } catch (err: any) {
    return res.status(503).json({
      error: "determinism_gate_unavailable",
      code: "DETERMINISM_GATE_UNAVAILABLE",
      details: err?.message || "Failed to run production checks",
    });
  }
};

app.get(
  "/api/determinism/verify",
  ipRateLimit({ maxRequests: 20, windowMs: 60_000 }),
  async (_req, res) => {
    const publicDeterminismVerifyEnabled = ["1", "true", "yes", "on"].includes(
      String(process.env.PUBLIC_DETERMINISM_VERIFY || "")
        .trim()
        .toLowerCase(),
    );
    if (NODE_ENV === "production" && !publicDeterminismVerifyEnabled) {
      return res.status(404).json({
        ok: false,
        error: "not_found",
      });
    }

    try {
      const report = await getDeterminismGateReport();
      return res.status(report.ok ? 200 : 503).json({
        ok: report.ok,
        checks: report.checks,
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(503).json({
        ok: false,
        error: "determinism_verify_unavailable",
        details: err?.message || "Failed to verify deterministic contract",
      });
    }
  },
);

app.post(
  "/api/analyze",
  authRequired,
  workspaceRequired,
  requireWorkspacePermission("audit:run"),
  tieredRateLimit("analyze"),
  heavyActionLimiter,
  enforceDeterminismGate,
  usageGate,
  incrementUsage,
  async (req: Request, res: Response) => {
    const startTime = new Date().getTime();
    let analyzeLockKey = "";
    let meteringDegraded = false;

    const requestId =
      ((req.body as any)?.requestId as string) ||
      (req.headers["x-request-id"] as string) ||
      `req_${new Date().getTime()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;

    req.setTimeout(ANALYZE_ROUTE_TIMEOUT_MS);
    res.setTimeout(ANALYZE_ROUTE_TIMEOUT_MS, () => {
      if (res.headersSent) return;
      return res.status(408).json({
        error: "Analysis timed out before completion",
        code: "ANALYZE_TIMEOUT",
        request_id: requestId,
      });
    });

    try {
      const ownerUserId = String(
        (req as any).user?.id || (req as any).userId || "",
      ).trim();
      if (!ownerUserId) {
        return res.status(401).json({
          error: "Unauthorized",
          code: "NO_USER",
          request_id: requestId,
        });
      }

      trackEvent(
        "audit_started",
        {
          source: "live_analyze",
          requestId,
          path: "/api/analyze",
        },
        ownerUserId,
      );

      // Zod shape validation on the request body
      const zParsed = analyzeRequestSchema.safeParse(req.body);
      if (!zParsed.success) {
        logMalformedPayload(req, ownerUserId, "Zod validation failed", {
          issues: zParsed.error.issues,
          route: "/api/analyze",
        });
        return res.status(400).json({
          error: "Invalid request body",
          code: "VALIDATION_ERROR",
          request_id: requestId,
          details: zParsed.error.issues,
        });
      }

      auditProgress.set(requestId, {
        step: "initializing",
        percent: 0,
        timeline_seq: 0,
        listeners: new Set(),
        owner_user_id: ownerUserId,
      });
      // Persist ownership metadata in Redis for cross-instance SSE lookups
      const _analyzeMetaRedis = getRedis();
      if (_analyzeMetaRedis) {
        const _analyzeMetaKey = `audit:progress:meta:${requestId}`;
        _analyzeMetaRedis.hset(_analyzeMetaKey, 'owner_user_id', ownerUserId).catch(() => { });
        _analyzeMetaRedis.expire(_analyzeMetaKey, 1800).catch(() => { });
      }
      await bindTimelineOwner(requestId, ownerUserId).catch(() => undefined);
      res.setHeader("X-Audit-Request-Id", requestId);

      // Deterministic ledger context , serialises all writes for this trace.
      // requestId is the trace_id; all writes are fire-and-forget after res.json().
      const ledger = createAnalysisLedgerContext(requestId);
      const citationGuideReferenceIds = getCitationGuideReferenceIds();
      const citationGuideReferences = getCitationGuideReferences().map((guide) => ({
        id: guide.id,
        title: guide.title,
        version: guide.version,
        sha256: guide.sha256,
        repo_path: guide.repoPath,
      }));

      const {
        url: rawUrl,
        apiKey: clientKey,
        findabilityGoals: rawFindabilityGoals,
      } = (req.body || {}) as any;
      if (clientKey) {
        logInvalidApiKey(req, "client-provided-provider-key");
        return res.status(400).json({
          error: "Client-provided API keys not allowed",
          code: "CLIENT_KEY_REJECTED",
          request_id: requestId,
        });
      }

      const { valid, url: targetUrl, error } = await validateUrl(rawUrl || "");
      if (!valid || !targetUrl) {
        const reason = error || "Invalid URL";
        if (/private|localhost|loopback/i.test(reason)) {
          logPrivateHostAttempt(req, ownerUserId, String(rawUrl || ""));
        } else {
          logMalformedPayload(req, ownerUserId, reason, {
            rawUrl,
            route: "/api/analyze",
          });
        }
        return res.status(400).json({
          error: error || "Invalid URL",
          code: "INVALID_URL",
          request_id: requestId,
        });
      }

      const requestedAnalyzeMode =
        String((req.body as any)?.mode || req.query.mode || process.env.ANALYZE_EXECUTION_MODE || "async")
          .trim()
          .toLowerCase();
      const workerStatus = buildAuditWorkerRuntimeStatus();
      const allowExternalAuditWorker = parseBooleanFlag(process.env.ALLOW_EXTERNAL_AUDIT_WORKER);
      const noLocalAuditWorker =
        workerStatus.auditWorkersStatus === "unavailable" ||
        (workerStatus.auditWorkersStatus === "skipped" && !allowExternalAuditWorker);
      const useAsyncAnalyzeFlow = requestedAnalyzeMode !== "sync";

      if (noLocalAuditWorker) {
        console.error("[analyze] Worker pool unavailable , rejecting request", {
          request_id: requestId,
          requested_mode: requestedAnalyzeMode,
          worker_role: workerStatus.role,
          queue_core_workers_enabled: workerStatus.queueWorkersExpectedHere,
          redis_available: workerStatus.redisAvailable,
        });
        return res.status(503).json({
          error: "service_unavailable",
          message: "Audit workers are not available. Please retry shortly.",
          request_id: requestId,
        });
      }

      if (useAsyncAnalyzeFlow) {
        const userTier = String((req as any).user?.tier || "observer").toLowerCase();
        const workspaceId = (req as any).workspace?.id ? String((req as any).workspace.id) : undefined;
        const pagesPerScan = (TIER_LIMITS as Record<string, { pagesPerScan?: number }>)[userTier]?.pagesPerScan
          ?? TIER_LIMITS.observer.pagesPerScan;

        if (req.usingPackCredits) {
          const charge = await chargeAuditPackCredit({
            userId: ownerUserId,
            requestId,
            url: targetUrl,
            mode: "async",
          });
          if (!charge.charged) {
            return res.status(402).json({ ...PACK_CREDIT_GONE_RESPONSE, request_id: requestId });
          }
        }

        const queuedSession = await createAuditSession({
          targetUrl,
          sessionType: "user_url",
          source: "user_request",
          status: "queued",
          executionClass: userTier,
          eventSchemaVersion: 2,
        });

        await appendAuditEvent({
          sessionId: queuedSession.id,
          eventType: "scan:queued",
          eventPayload: {
            request_id: requestId,
            mode: "async",
            target_url: targetUrl,
            owner_user_id: ownerUserId,
          },
        });
        await bindTimelineOwner(queuedSession.id, ownerUserId).catch(() => undefined);

        const jobId = await enqueueAuditJob({
          url: targetUrl,
          userId: ownerUserId,
          workspaceId,
          priority:
            (req.body as any)?.priority === "high" || (req.body as any)?.repeatAudit === true
              ? "high"
              : "normal",
          tier: userTier,
          pagesPerScan,
          traceId: queuedSession.id,
          idempotencyKey: `${ownerUserId}:${targetUrl}`,
          quotaSource: "internal-system",
          quotaVerifiedAt: new Date().toISOString(),
          // What this audit used, so a final failure refunds it. A ledger
          // reservation (USAGE_LEDGER_RESERVATION) is settled by its own flow.
          charge: req.usingPackCredits
            ? auditChargeFor(true)
            : !req.usageSkipIncrement && !(req as any).usageReservationId
              ? auditChargeFor(false)
              : undefined,
        });

        const streamUrl = `/api/analyze/timeline/${queuedSession.id}/stream`;
        // The worker saves the audit row under the job id (auditWorker: auditRunId = job.id),
        // so links and auditId must use it. The session id only addresses the timeline.
        const nextUrl = `/dashboard/scans/${String(jobId)}`;
        return res.status(202).json({
          ok: true,
          success: true,
          status: "queued",
          mode: "async",
          execution_contract: "deterministic_evidence_stream_first",
          ai_scoring: {
            status: "pending",
            decoupled: true,
            note: "AI scoring executes independently and may complete, partially complete, or fail without blocking deterministic evidence streaming.",
          },
          scanId: queuedSession.id,
          auditId: String(jobId),
          streamUrl,
          nextUrl,
          request_id: requestId,
          session_id: queuedSession.id,
          job_id: String(jobId),
          jobId: String(jobId),
          queueName: "audit-queue",
          message: "Scan accepted and queued for background execution.",
          stream: {
            session_timeline: streamUrl,
            queue_progress: `/api/queue/audit/progress/${jobId}`,
          },
        });
      }

      appendTimelineEvent(requestId, {
        type: "SCAN_STARTED",
        url: targetUrl,
        ts: new Date().getTime(),
      });

      if (ANALYZE_REENTRANCY_GUARD_ENABLED) {
        analyzeLockKey = `${ownerUserId}:${normalizeAuditTargetKey(targetUrl)}`;
        const lockState = acquireAnalyzeLock(analyzeLockKey, requestId);
        if (!lockState.acquired) {
          const now = new Date().getTime();
          const active = lockState.active;
          const retryAfterMs = active
            ? Math.max(0, ANALYZE_LOCK_TTL_MS - (now - active.startedAt))
            : ANALYZE_LOCK_TTL_MS;
          return res.status(409).json({
            error: "An analysis for this target is already in progress",
            code: "ANALYSIS_IN_PROGRESS",
            request_id: requestId,
            active_request_id: active?.requestId,
            retry_after_ms: retryAfterMs,
          });
        }
      }

      const userTier = (req as any).user?.tier || "observer";
      const normalizedRequestTier = uiTierFromCanonical(
        (userTier || "observer") as CanonicalTier | LegacyTier,
      );
      const strictNoDegradedOutput =
        process.env.NODE_ENV === "production" ||
        parseBooleanFlag((req.body as any)?.strictNoDegradedOutput);
      const forceRefreshRequested =
        parseBooleanFlag((req.body as any)?.forceRefresh) ||
        parseBooleanFlag(req.query.force);
      const requireLiveAi = parseBooleanFlag((req.body as any)?.requireLiveAi);
      // Observer tier silently falls back to cache - paid tiers get fresh results
      const forceRefresh =
        forceRefreshRequested &&
        TIER_LIMITS[normalizedRequestTier].hasForceRefresh;
      const retryRequested =
        parseBooleanFlag((req.body as any)?.retryRequested) || forceRefresh;
      const findabilityGoals = parseFindabilityGoals(rawFindabilityGoals);
      const hasFindabilityGoals = findabilityGoals.length > 0;
      const auditCreditPlan = buildAuditCreditPlan({
        retryRequested,
        hasFindabilityGoals,
      });
      const effectiveMonthlyLimit =
        Number((req as any).monthlyLimit ?? 0) ||
        TIER_LIMITS[normalizedRequestTier]?.scansPerMonth ||
        0;
      const effectiveCurrentUsage = Number((req as any).currentUsage ?? 0);
      const remainingMonthlyScans = Math.max(
        0,
        effectiveMonthlyLimit - effectiveCurrentUsage,
      );

      if (auditCreditPlan.total > 0) {
        const availableCredits = await getAvailablePackCredits(ownerUserId);
        if (
          availableCredits < auditCreditPlan.total &&
          remainingMonthlyScans <= 0
        ) {
          return res.status(402).json({
            error: `This audit requires ${auditCreditPlan.total.toFixed(2)} credits from your balance. Available: ${availableCredits.toFixed(2)}.`,
            code: "INSUFFICIENT_PACK_CREDITS",
            required_credits: auditCreditPlan.total,
            available_credits: availableCredits,
            reasons: auditCreditPlan.reasons,
            request_id: requestId,
          });
        }
      }

      const consumeAuditCreditsOrThrow = async () => {
        if (auditCreditPlan.total <= 0) return null;
        const availableCredits = await getAvailablePackCredits(ownerUserId);

        // Referral / pack credits are the discounted path for reruns and add-ons.
        // If they are not available, fall back to the standard monthly scan allowance.
        if (availableCredits < auditCreditPlan.total) {
          if (remainingMonthlyScans > 0) {
            return {
              total: 0,
              reasons: auditCreditPlan.reasons,
              remaining_balance: availableCredits,
              funding_source: "monthly_scan_allowance",
            };
          }

          throw Object.assign(
            new Error(
              `This audit requires ${auditCreditPlan.total.toFixed(2)} credits from your balance. Available: ${availableCredits.toFixed(2)}.`,
            ),
            {
              code: "INSUFFICIENT_PACK_CREDITS",
              status: 402,
            },
          );
        }

        const charge = await consumePackCredits(
          ownerUserId,
          auditCreditPlan.total,
          "audit_advanced_validation",
          {
            url: targetUrl,
            requestId,
            retryRequested,
            hasFindabilityGoals,
          },
        );

        if (!charge.consumed) {
          throw Object.assign(
            new Error(
              "Advanced audit credits were no longer available. Please refresh your balance and retry.",
            ),
            {
              code: "INSUFFICIENT_PACK_CREDITS",
              status: 402,
            },
          );
        }

        req.usageSkipIncrement = true;

        return {
          total: auditCreditPlan.total,
          reasons: auditCreditPlan.reasons,
          remaining_balance: charge.remaining,
          funding_source: "pack_or_referral_credits",
        };
      };

      // Garbage-collect expired provider backoffs. Active backoffs from recent
      // failures (e.g. 24 h for 404, 2 min for 429) are preserved intentionally.
      clearProviderBackoff();

      const cacheKey = `${targetUrl}::tier:${normalizedRequestTier}`;
      const cacheStart = new Date().getTime();
      const cached =
        forceRefresh || hasFindabilityGoals || requireLiveAi || strictNoDegradedOutput
          ? null
          : await AnalysisCacheService.get(cacheKey);
      console.log(
        `[${requestId}] Cache check took ${new Date().getTime() - cacheStart}ms`,
      );

      if (cached) {
        const cacheDecision = decideAnalyzeCacheUsage(
          cached as any,
          normalizedRequestTier as CanonicalTier,
        );
        const cachedScore = (cached as any).visibility_score;
        if (cacheDecision.shouldServe) {
          req.usageSkipIncrement = true;
          console.log(
            `[${requestId}] Cache hit for ${cacheKey} (score: ${cachedScore})`,
          );
          const cachedFallbackMode =
            typeof (cached as any).fallback_mode === "string" &&
              (cached as any).fallback_mode.trim().length > 0
              ? (cached as any).fallback_mode.trim()
              : undefined;
          const cachedWarnings = [
            typeof (cached as any).scrape_warning === "string"
              ? (cached as any).scrape_warning
              : "",
            typeof (cached as any).thin_content_warning === "string"
              ? (cached as any).thin_content_warning
              : "",
          ].filter(Boolean);
          const cachedMode = cachedFallbackMode
            ? "deterministic-fallback"
            : cachedWarnings.length > 0
              ? "scrape-only"
              : "live";
          const cachedWithIntegrity = {
            ...cached,
            analysis_integrity:
              (cached as any).analysis_integrity ||
              buildAnalysisIntegrity({
                mode: cachedMode,
                evidenceManifest: (cached as any).evidence_manifest,
                modelCount: Number((cached as any).model_count || 1),
                tripleCheckEnabled: Boolean(
                  (cached as any).triple_check_enabled,
                ),
                recommendationEvidenceSummary: (cached as any)
                  .recommendation_evidence_summary,
                normalizedTargetUrl: targetUrl,
                fallbackMode: cachedFallbackMode,
                warnings: cachedWarnings,
              }),
          };

          let cachedAuditId: string | null = null;
          try {
            const userId = (req as any).user?.id;
            const workspaceId = req.workspace?.id;
            if (userId) {
              cachedAuditId = await persistAuditRecord({
                userId,
                workspaceId,
                url: targetUrl,
                visibilityScore: Number((cached as any).visibility_score || 0),
                result: cachedWithIntegrity as Record<string, unknown>,
                tierAtAnalysis: normalizedRequestTier,
              });
            }
          } catch (cacheInsertErr: any) {
            console.warn(
              `[${requestId}] Cache-hit audit insert failed (non-fatal):`,
              cacheInsertErr?.message,
            );
          }
          const cachedTextSummary = generateTextSummary(
            cachedWithIntegrity as any,
            getTextSummaryDepth(normalizedRequestTier as CanonicalTier),
          );
          const cachedNistProfile = computeNistRmfProfile(
            cachedWithIntegrity as Record<string, any>,
            normalizedRequestTier as CanonicalTier,
          );
          const cachedPayload = {
            ...cachedWithIntegrity,
            score_source: "cache_hit" as const,
            cached: true,
            processing_time_ms: new Date().getTime() - startTime,
            request_id: requestId,
            ...(meteringDegraded ? { metering_degraded: true } : {}),
            ...(cachedAuditId ? { audit_id: cachedAuditId } : {}),
            ...(cachedNistProfile ? { nist_rmf_profile: cachedNistProfile } : {}),
            text_summary: cachedTextSummary,
          };

          // ── Enrich cached response with causal context + voice ───────────────────
          const cachedAudience = inferAudienceRole((req as any).user?.tier);
          const cachedEnriched = buildAuditApiResponse(cachedPayload, 'full', true, cachedAudience);
          const cachedResponse = {
            ...applyTierResultStripping(cachedEnriched, normalizedRequestTier),
            causal_context: cachedEnriched.causalContext,
            voice_explanations: cachedEnriched.voiceExplanations,
          };
          return res.json(cachedResponse);
        }
        console.log(
          `[${requestId}] Skipping cached result for ${cacheKey} (score: ${cachedScore}, reason: ${cacheDecision.reason}) - will re-analyze`,
        );
      }

      // Increment usage AFTER cache check - only fresh analysis costs a credit.
      // Cache hits return above without consuming a scan.
      // Past the monthly limit the audit is paid with one pack credit, unless the
      // advanced-validation charge below already bills this run from the balance.
      if (req.usingPackCredits && !req.usageSkipIncrement && auditCreditPlan.total <= 0) {
        const charge = await chargeAuditPackCredit({
          userId: ownerUserId,
          requestId,
          url: targetUrl,
          mode: "sync",
        });
        if (!charge.charged) {
          return res.status(402).json({ ...PACK_CREDIT_GONE_RESPONSE, request_id: requestId });
        }
      }
      if (!req.usageSkipIncrement && !req.usingPackCredits) {
        try {
          await executeTransaction(async (client: any) => {
            await client.query(
              `INSERT INTO usage_daily (user_id, date, requests)
             VALUES ($1, CURRENT_DATE, 1)
             ON CONFLICT (user_id, date)
             DO UPDATE SET requests = usage_daily.requests + 1`,
              [ownerUserId],
            );
          });
          req.usageDailyIncrements = Number(req.usageDailyIncrements || 0) + 1;
        } catch (meterErr: any) {
          console.error(
            `[${requestId}] CRITICAL: Metering write failed:`,
            meterErr?.message || meterErr,
          );
          if (ANALYZE_METERING_FAILFAST_ENABLED) {
            return res.status(503).json({
              error: "Usage metering temporarily unavailable. Please try again.",
              code: "METERING_UNAVAILABLE",
              request_id: requestId,
            });
          }
          meteringDegraded = true;
          console.warn(
            `[${requestId}] Continuing analyze in metering-degraded mode (set ANALYZE_METERING_FAILFAST_ENABLED=true to restore hard fail-fast)`,
          );
        }
      }

      const apiKey = getServerApiKey();
      if (!apiKey)
        return res.status(503).json({
          error: "AI provider unavailable: key not configured",
          code: "AI_PROVIDER_UNAVAILABLE",
          request_id: requestId,
        });

      const parsedTargetUrl = new URL(targetUrl);
      emitProgress(requestId, "dns", 5);
      // Real DNS resolution - lookup A/AAAA records for the target host before crawling
      try {
        const dnsHostname = parsedTargetUrl.hostname;
        await Promise.race([
          dnsLookup(dnsHostname, { all: true }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("DNS timeout")), 5_000),
          ),
        ]);
        console.log(`[${requestId}] DNS resolved: ${dnsHostname}`);
      } catch (dnsErr: any) {
        // Non-fatal - Puppeteer will surface a proper error if the host is truly unreachable
        console.warn(
          `[${requestId}] DNS pre-check failed (non-fatal): ${dnsErr.message}`,
        );
      }
      emitProgress(requestId, "crawl", 15);
      // Ledger: audit started
      fireLedgerEvent(ledger.started({
        url: targetUrl,
        tier: normalizedRequestTier,
        userId: ownerUserId,
        referenceGuides: citationGuideReferenceIds,
      }));

      let scraped: Awaited<ReturnType<typeof scrapeWebsite>>;
      let scrapeWarning: string | null = null;

      try {
        scraped = await scrapeWebsite(targetUrl, {
          tier: normalizedRequestTier as CanonicalTier,
          // Paid/manual force-refresh requests bypass extraction cache.
          ignoreCache: forceRefresh,
        });
        const htmlBytes = (scraped?.data?.html || "").length;
        appendTimelineEvent(requestId, {
          type: "HTML_FETCHED",
          bytes: htmlBytes,
        });
        appendTimelineEvent(requestId, {
          type: "DOM_PARSED",
          nodes: Math.max(1, Math.round(htmlBytes / 80)),
        });
        // Ledger: crawl complete
        fireLedgerEvent(ledger.crawlComplete({
          url: targetUrl,
          wordCount: Number((scraped?.data as any)?.wordCount ?? 0) || undefined,
        }));
      } catch (scrapeErr: any) {
        if (strictNoDegradedOutput || requireLiveAi) {
          if (!STRICT_LIVE_SOFT_FAIL_ENABLED) {
            return res.status(503).json({
              error:
                "Live crawl failed. Demo strict mode requires successful live crawl + AI analysis. Retry on a crawlable URL.",
              code: "LIVE_CRAWL_REQUIRED",
              request_id: requestId,
            });
          }
          if (strictNoDegradedOutput) {
            return res.status(503).json({
              error:
                "Strict production mode rejected degraded crawl output. Retry with a crawlable URL or resolve source-site blocking.",
              code: "STRICT_CRAWL_REQUIRED",
              request_id: requestId,
            });
          }
          console.warn(
            `[${requestId}] Strict live mode soft-fail: crawl failed, returning degraded domain-only output`,
          );
        }
        console.warn(
          `[${requestId}] Scrape failed - using domain-only fallback: ${scrapeErr.message}`,
        );
        scrapeWarning = requireLiveAi
          ? "Strict live mode fallback applied: crawl could not be completed, so a degraded domain-intelligence result was returned for continuity."
          : "Website could not be scraped directly (bot protection / IP block). Analysis is based on domain intelligence only.";
        const parsedFallback = new URL(targetUrl);
        scraped = {
          url: targetUrl,
          data: {
            title: parsedFallback.hostname,
            body: `Domain: ${parsedFallback.hostname}. Unable to fetch page content directly.`,
            html: "",
            meta: {
              description: "",
              keywords: "",
              ogTitle: "",
              ogDescription: "",
            },
            headings: { h1: [], h2: [], h3: [] },
            canonical: "",
            links: { internal: 0, external: 0 },
            images: 0,
            wordCount: 0,
          },
        };
      }

      emitProgress(requestId, "extract", 25);
      const sd = scraped.data;
      // Extract BRAG scrape info for the response
      const scrapeInfo = scraped.bragInfo || undefined;
      if (!sd)
        return res.status(500).json({
          error: "Failed to scrape website",
          code: "SCRAPE_FAILED",
          request_id: requestId,
        });

      // ── Triple-Check Stage 1: Structured Evidence Extraction + Rule Engine ──
      // Build the typed evidence ledger from scraped data (30 evidence items + contradiction detection).
      // Then run the 30-rule deterministic rule engine pre-AI to establish evidence-derived score bounds.
      const evidenceLedger = extractEvidenceFromScrapedData(requestId, scraped);
      const ruleResults = evaluateRules(evidenceLedger.items, evidenceLedger.contradictions);
      const ruleSnapshot = computeRuleScore(ruleResults, evidenceLedger.items, evidenceLedger.contradictions.length);

      // ── Pipeline state tracker ──
      // Tracks each sequential stage for transparency and failure visibility.
      const pipelineStages: import("@aivis/shared-types").PipelineStageRecord[] = [
        {
          stage: 'scrape',
          status: 'completed',
          started_at: new Date(startTime).toISOString(),
          completed_at: new Date().toISOString(),
          duration_ms: new Date().getTime() - startTime,
          item_count: sd.wordCount || 0,
        },
        {
          stage: 'evidence',
          status: 'completed',
          completed_at: new Date().toISOString(),
          item_count: evidenceLedger.items.length,
          note: `${evidenceLedger.items.filter(i => i.status === 'present').length} present, ${evidenceLedger.contradictions.length} contradictions`,
        },
        {
          stage: 'rules',
          status: 'completed',
          completed_at: new Date().toISOString(),
          item_count: ruleResults.length,
          note: `score_cap=${ruleSnapshot.scoreCap ?? 'none'}, hard_blockers=${ruleSnapshot.hardBlockerCount}`,
        },
      ];
      let pipelineScoreSource: 'evidence' | 'ai_fallback' | 'deterministic' | 'hard_guard_zero' = 'evidence';

      // ── Evidence-first guardrail ──
      // If evidence extraction yielded zero "present" items, no scoring can be
      // evidence-derived. Return score 0 immediately , no exceptions.
      const presentEvidence = evidenceLedger.items.filter(i => i.status === 'present');
      if (presentEvidence.length === 0) {
        console.warn(`[${requestId}] Evidence-first guardrail: 0 present evidence items , returning score 0`);
        pipelineStages.push({
          stage: 'ai_analysis', status: 'skipped', note: 'No evidence to score',
        });
        pipelineStages.push({
          stage: 'brag_gate', status: 'skipped', note: 'No evidence to validate',
        });
        pipelineStages.push({
          stage: 'finalize', status: 'completed', completed_at: new Date().toISOString(),
        });
        const processingTime = new Date().getTime() - startTime;
        return res.status(200).json({
          visibility_score: 0,
          avs: ruleSnapshot.avs,
          ai_platform_scores: { chatgpt: 0, perplexity: 0, google_ai: 0, claude: 0 },
          recommendations: [],
          schema_markup: { json_ld_count: 0, has_organization_schema: false, has_faq_schema: false, schema_types: [] },
          content_analysis: {} as any,
          summary: `No extractable evidence found for ${parsedTargetUrl.hostname}. The page may be JavaScript-rendered, behind authentication, or otherwise inaccessible.`,
          key_takeaways: ['No evidence could be extracted from this page'],
          topical_keywords: [],
          brand_entities: [],
          domain_intelligence: {} as any,
          technical_signals: {} as any,
          crypto_intelligence: { has_crypto_signals: false, summary: 'No content available', detected_assets: [], keywords: [], wallet_addresses: [], sentiment: 'neutral' as const, risk_notes: [], chain_networks: [], onchain_enriched: false, experimental: true as const },
          url: targetUrl,
          analyzed_at: new Date().toISOString(),
          processing_time_ms: processingTime,
          cached: false,
          scrape_info: scrapeInfo,
          triple_check_enabled: false,
          model_count: 0,
          evidence_manifest: { total_items: evidenceLedger.items.length, present_count: 0, absent_count: evidenceLedger.items.filter(i => i.status === 'absent').length, partial_count: evidenceLedger.items.filter(i => i.status === 'partial').length, error_count: evidenceLedger.items.filter(i => i.status === 'error').length },
          rule_engine: { score: ruleSnapshot.finalScore, hard_blocker_count: ruleSnapshot.hardBlockerCount, score_cap: ruleSnapshot.scoreCap, family_scores: ruleSnapshot.familyScores, contradiction_count: evidenceLedger.contradictions.length, score_version: ruleSnapshot.scoreVersion, avs: ruleSnapshot.avs },
          pipeline_state: {
            stages: pipelineStages,
            completed: true,
            score_source: 'evidence',
            total_ms: processingTime,
          },
          pipeline_mode: 'evidence_zero',
          request_id: requestId,
        });
      }

      const normalizedTier = normalizedRequestTier;
      const isTripleCheck =
        normalizedTier === "signal" || normalizedTier === "scorefix";
      const isscorefixTier = normalizedTier === "scorefix";
      const isFree = userTier === "observer";

      // ── Tier-based model allocation (updated 2026-05-28) ──
      // Observer [Free]:     free OpenRouter models plus native fallback when configured
      // Starter [$15]:       Claude Sonnet 4.5 primary with paid fallbacks
      // Alignment [Core]:    Claude Sonnet 4.5 primary with paid fallbacks
      // Signal [Premium]:    Claude Sonnet 4.5 (AI1) → Grok 4.3 (AI2) → GLM 5.2 (AI3)
      // scorefix [AutoFix PR]:   same premium 3-family pipeline plus native fallback
      let providers: typeof PROVIDERS;
      if (isTripleCheck) {
        const ai1 = isscorefixTier ? SCOREFIX_AI1 : SIGNAL_AI1;
        // Include paid-tier fallbacks so a primary model timeout does not skip
        // straight to deterministic.  AI2/AI3 (triple-check critique stages)
        // are NOT suitable fallbacks for AI1 , they use different prompts.
        const ai1Fallbacks = PROVIDERS.filter((p) => p.model !== ai1.model);
        providers = [ai1, ...ai1Fallbacks, ...getPaidNonOpenRouterFallbacks()];
      } else if (isFree) {
        providers = [...FREE_PROVIDERS, ...getObserverNonOpenRouterFallbacks()];
      } else {
        // Deduplicate: ALIGNMENT_PRIMARY may be the same model as PROVIDERS[0].
        // Filter PROVIDERS to skip any model that matches the primary.
        const primaryModel = ALIGNMENT_PRIMARY.model;
        const fallbacks = PROVIDERS.filter((p) => p.model !== primaryModel);
        providers = [ALIGNMENT_PRIMARY, ...fallbacks, ...getPaidNonOpenRouterFallbacks()];
      }

      if (!providers.length)
        return res.status(500).json({
          error: "No AI providers configured",
          code: "NO_PROVIDERS",
          request_id: requestId,
        });

      const providerCount = isTripleCheck ? 3 : providers.length;

      // ── Dynamic OCR fallback: if scrape captured <60% and Python cross-check ≥85%, ──
      // ── augment body with OCR-extracted content so AI models get the full picture. ──
      // NOTE: ocrValidationResult is populated later by the OCR validation block (~line 7600).
      // It must be declared here (before first read) with a safe default to avoid TDZ errors.
      let ocrValidationResult: {
        ocrData: OcrPageResult | null;
        crossCheck: Awaited<ReturnType<typeof ocrCrossCheck>> | null;
        usePythonPayload: boolean;
      } = { ocrData: null, crossCheck: null, usePythonPayload: false };

      // Default body snippet , recomputed after OCR validation if Python fallback activates
      let bodySnippet: string = (sd.body || "").substring(0, AI1_BODY_CHARS);
      let ocrFallbackApplied = false;

      // ── Diagnostic pre-compute (deterministic, runs before AI) ──────────────
      const _metaDesc = (sd.meta?.description || "").trim();
      const _title = (sd.title || "").trim();
      const _h1s = sd.headings?.h1 || [];
      const _h2s = sd.headings?.h2 || [];
      const _lcpMs = sd.lcpMs || sd.pageLoadMs || 0;

      const _metaDescLen = _metaDesc.length;
      const _metaDescGrade =
        _metaDescLen === 0
          ? "MISSING - CRITICAL"
          : _metaDescLen < 70
            ? `${_metaDescLen} chars - TOO SHORT (target 120–160)`
            : _metaDescLen > 165
              ? `${_metaDescLen} chars - TOO LONG (will truncate in SERPs/AI previews)`
              : `${_metaDescLen} chars - OK`;

      const _titleLen = _title.length;
      const _titleGrade =
        _titleLen === 0
          ? "MISSING - CRITICAL"
          : _titleLen < 30
            ? `${_titleLen} chars - TOO SHORT (target 50–60)`
            : _titleLen > 65
              ? `${_titleLen} chars - TOO LONG (may truncate in SERPs)`
              : `${_titleLen} chars - OK`;

      const _h1Grade =
        _h1s.length === 0
          ? "MISSING - CRITICAL (AI models need a primary heading to anchor citations)"
          : _h1s.length === 1
            ? `1 H1: "${_h1s[0].substring(0, 80)}" - OK`
            : `${_h1s.length} H1 tags - WARNING (only 1 recommended)`;

      const _lcpGrade =
        _lcpMs <= 0
          ? "Not measured"
          : _lcpMs < 1200
            ? `${_lcpMs}ms - FAST`
            : _lcpMs < 2500
              ? `${_lcpMs}ms - NEEDS IMPROVEMENT (target <2.5s)`
              : `${_lcpMs}ms - POOR (target <2.5s, currently ${(_lcpMs / 1000).toFixed(1)}s)`;

      const _htmlRaw = sd.html || "";
      const _imgTags = _htmlRaw.match(/<img[^>]*>/gi) || [];
      const _imgsNoAlt = _imgTags.filter((t) => !/alt\s*=/i.test(t)).length;
      const _imgAltGrade =
        _imgTags.length === 0
          ? "No images detected"
          : _imgsNoAlt === 0
            ? `${_imgTags.length} images - all have alt text - OK`
            : `${_imgsNoAlt}/${_imgTags.length} images MISSING alt text - affects AI context extraction and accessibility`;

      const _robotsAllowsGpt =
        sd.robots?.fetched === false
          ? null
          : sd.robots?.allows?.gptbot === false ||
            (sd.robots?.allows as any)?.GPTBot === false ||
            (sd.robots?.allows as any)?.openai === false
            ? false
            : sd.robots?.fetched
              ? true
              : null;
      const _robotsAiGrade = (() => {
        const robotsPart =
          _robotsAllowsGpt === false
            ? "GPTBot/AI crawlers BLOCKED in robots.txt - CRITICAL: AI indexing prevented"
            : _robotsAllowsGpt === true
              ? "No AI crawler blocks in robots.txt - OK"
              : "robots.txt not fetched or unknown";
        const lt = (sd as any).llmsTxt;
        const llmsPart = !lt?.fetched
          ? ""
          : lt.present
            ? " | llms.txt PRESENT - AI guidance file found"
            : " | llms.txt MISSING - no /llms.txt AI guidance file";
        return robotsPart + llmsPart;
      })();

      const _qH2s = sd.questionH2s || [];
      const _qH2Grade =
        _qH2s.length === 0
          ? "0 question-format H2s - add W/H question headings to qualify for FAQ/AEO extraction"
          : `${_qH2s.length} question-format H2s: ${_qH2s
            .slice(0, 3)
            .map((q) => `"${q.substring(0, 55)}"`)
            .join(", ")}`;

      const _ogComplete =
        sd.meta?.ogTitle && sd.meta?.ogDescription
          ? "og:title + og:description present - OK"
          : !sd.meta?.ogTitle && !sd.meta?.ogDescription
            ? "og:title MISSING, og:description MISSING - no social/AI preview coverage"
            : !sd.meta?.ogTitle
              ? "og:title MISSING"
              : "og:description MISSING";

      const _wordCountGrade =
        (sd.wordCount || 0) < 200
          ? `${sd.wordCount || 0} words - CRITICAL (below 200 - insufficient for AI citation eligibility)`
          : (sd.wordCount || 0) < 500
            ? `${sd.wordCount || 0} words - LOW (target 800+ for knowledge-base eligibility)`
            : (sd.wordCount || 0) < 800
              ? `${sd.wordCount || 0} words - MODERATE (target 800+ preferred)`
              : `${sd.wordCount || 0} words - adequate`;

      const _intLinkGrade =
        (sd.links?.internal || 0) < 3
          ? `${sd.links?.internal || 0} internal links - SPARSE (hinders AI crawler graph navigation)`
          : `${sd.links?.internal || 0} internal links - OK`;

      const _canonicalGrade = sd.canonical
        ? `present: ${sd.canonical}`
        : "MISSING - duplicate content not resolved, canonical tag absent";

      const diagnosticFlags: string[] = [
        `Title: ${_titleGrade}`,
        `Meta description: ${_metaDescGrade}`,
        `H1: ${_h1Grade}`,
        `Word count: ${_wordCountGrade}`,
        `Open Graph: ${_ogComplete}`,
        `Image alt text: ${_imgAltGrade}`,
        `Robots/AI crawler access: ${_robotsAiGrade}`,
        `Question-format H2s: ${_qH2Grade}`,
        `LCP / page load: ${_lcpGrade}`,
        `Internal links: ${_intLinkGrade}`,
        `Canonical tag: ${_canonicalGrade}`,
        `HTTPS: ${targetUrl.startsWith("https") ? "enabled - OK" : "NOT HTTPS - CRITICAL trust signal missing"}`,
        `TLDR / summary block: ${sd.hasTldr ? `detected - "${(sd.tldrText || "").substring(0, 80)}"` : "not detected - consider adding a key-takeaways or TL;DR section"}`,
      ];

      // ── Content clarity diagnostics (ICP, jargon, benefit vs feature, schema completeness) ──
      const _bodyLower = (sd.body || "").toLowerCase();
      const _bodyText = sd.body || "";

      // ICP / target audience detection
      const icpPatterns =
        /\b(for|built for|designed for|ideal for|perfect for|made for|helps?)\s+(seo|marketing|content|product|dev|founder|startup|agenc|team|manager|executive|cmo|cto|marketer|writer|freelance|small business|enterprise|saas|ecommerce|b2b|b2c)/i;
      const hasIcp = icpPatterns.test(_bodyText);
      diagnosticFlags.push(
        `Target audience (ICP): ${hasIcp ? "DETECTED - page identifies a specific audience" : 'NOT DETECTED - no explicit target audience statement found. Pages that name their ICP (e.g. "built for SEO managers") convert and get cited more reliably'}`,
      );

      // Unexplained acronyms / jargon detection
      const acronymRe = /\b[A-Z]{2,6}\b/g;
      const foundAcronyms = new Set(
        (_bodyText.match(acronymRe) || []).filter(
          (a) =>
            ![
              "AI",
              "SEO",
              "URL",
              "HTML",
              "CSS",
              "API",
              "FAQ",
              "PDF",
              "CSV",
              "US",
              "UK",
              "EU",
              "CEO",
              "CTO",
              "CMO",
              "ROI",
              "KPI",
              "PR",
              "QA",
              "CMS",
              "DNS",
              "SSL",
              "TLS",
              "HTTP",
              "HTTPS",
              "JSON",
              "XML",
              "RSS",
              "CDN",
              "SPA",
              "SSR",
              "SSG",
              "CTA",
              "OG",
              "USD",
              "GBP",
              "EUR",
              "OK",
            ].includes(a),
        ),
      );
      const unexplainedAcronyms: string[] = [];
      for (const acr of foundAcronyms) {
        // Check if the acronym is expanded/explained nearby
        const expandedRe = new RegExp(
          `${acr}\\s*[:(–-]|stands for|meaning|abbreviated|also known as`,
          "i",
        );
        if (!expandedRe.test(_bodyText)) unexplainedAcronyms.push(acr);
      }
      diagnosticFlags.push(
        `Unexplained acronyms: ${unexplainedAcronyms.length === 0 ? "none found - OK" : `${unexplainedAcronyms.length} found (${unexplainedAcronyms.slice(0, 8).join(", ")}) - consider expanding on first use for non-technical readers and AI extraction`}`,
      );

      // Benefit vs feature analysis (pricing / feature sections)
      const featureOnlyPatterns =
        /\b(api access|csv export|pdf export|white.?label|scheduled|triple.?check|competitor track|citation test|brand mention|force.?refresh)\b/i;
      const benefitPatterns =
        /\b(save time|increase|improve|boost|reduce|find out|discover|track .*(progress|changes)|share with|measure|monitor|automate|get (cited|found|visible))\b/i;
      const hasFeatureOnly = featureOnlyPatterns.test(_bodyText);
      const hasBenefitLanguage = benefitPatterns.test(_bodyText);
      diagnosticFlags.push(
        `Benefit orientation: ${hasBenefitLanguage ? "benefit language DETECTED" : "NO benefit language found"} | ${hasFeatureOnly && !hasBenefitLanguage ? "Features listed without outcome context - consider framing features as user benefits" : "OK"}`,
      );

      // Schema completeness (Review, Product, FAQ count)
      // These get updated later after schema extraction, but we flag the intent here
      diagnosticFlags.push(
        `Schema completeness intent: check for Review/AggregateRating, Product with Offer pricing, FAQPage with 8+ items, HowTo steps`,
      );

      // ────────────────────────────────────────────────────────────────────────

      // Evidence manifest
      const evidenceManifest: Record<string, string> = {
        ev_title: `${_titleGrade} | "${_title.substring(0, 80)}"`,
        ev_meta_desc: `${_metaDescGrade} | value: "${_metaDesc.substring(0, 120)}"`,
        ev_meta_kw: sd.meta?.keywords || "(none)",
        ev_og_title: sd.meta?.ogTitle || "(MISSING)",
        ev_og_desc: sd.meta?.ogDescription || "(MISSING)",
        ev_og_status: _ogComplete,
        ev_h1: _h1Grade,
        ev_h2: `${_h2s.length} H2 headings: ${JSON.stringify(_h2s.slice(0, 8))}`,
        ev_h3: `${(sd.headings?.h3 || []).length} H3 headings`,
        ev_question_h2s: _qH2Grade,
        ev_canonical: _canonicalGrade,
        ev_https: targetUrl.startsWith("https")
          ? "HTTPS enabled - OK"
          : "NOT HTTPS - CRITICAL",
        ev_word_count: _wordCountGrade,
        ev_links_int: _intLinkGrade,
        ev_links_ext: `${sd.links?.external || 0} external links`,
        ev_images: `${sd.images || 0} total images`,
        ev_img_alt: _imgAltGrade,
        ev_robots: _robotsAiGrade,
        ev_icp: hasIcp
          ? "Target audience explicitly identified on page"
          : "No explicit target audience / ICP statement found on page",
        ev_jargon:
          unexplainedAcronyms.length === 0
            ? "No unexplained acronyms detected"
            : `${unexplainedAcronyms.length} unexplained acronym(s): ${unexplainedAcronyms.slice(0, 8).join(", ")}`,
        ev_benefit_framing: `${hasBenefitLanguage ? "Benefit language present" : "No benefit/outcome language detected"}${hasFeatureOnly && !hasBenefitLanguage ? " - features listed without user outcome context" : ""}`,
        ev_llms_txt: (() => {
          const lt = (sd as any).llmsTxt;
          if (!lt?.fetched)
            return "llms.txt: not fetched (timeout or not attempted)";
          if (!lt.present)
            return "llms.txt: NOT PRESENT - add /llms.txt to guide AI crawlers on what to index and cite";
          const preview = (lt.raw || "").substring(0, 120).replace(/\n/g, " ");
          return `llms.txt: PRESENT - "${preview}${lt.raw?.length > 120 ? "…" : ""}"`;
        })(),
        ev_lcp_ms: _lcpGrade,
        ev_tldr: sd.hasTldr
          ? `TLDR/summary detected: "${(sd.tldrText || "").substring(0, 100)}"`
          : "No TLDR/summary block detected",
        ev_schema: "0 JSON-LD blocks (updated post-extraction)",
        ev_faq_schema: "FAQPage schema: unknown (updated post-extraction)",
        ev_body: bodySnippet.substring(0, 500),
      };

      const domainIntelligence = {
        domain: parsedTargetUrl.hostname,
        page_title: sd.title || "",
        page_description: sd.meta?.description || "",
        canonical_url: sd.canonical || targetUrl,
        language: "en",
        robots: "index, follow",
        primary_topics: [] as string[],
        citation_domains: [] as string[],
        citation_strength: [] as CitationStrength[],
        entity_clarity_score: 0,
        entity_clarity_excerpt: "",
        open_graph: {
          title: sd.meta?.ogTitle || "",
          description: sd.meta?.ogDescription || "",
        } as { title?: string; description?: string; image?: string },
      };

      const externalDomains = Array.from(
        new Set(
          Array.from((sd.html || "").matchAll(/https?:\/\/([^/\s"'>]+)/gi))
            .map((m) => m[1].replace(/^www\./, "").toLowerCase())
            .filter((h) => h && h !== parsedTargetUrl.hostname),
        ),
      );
      domainIntelligence.citation_domains = externalDomains;

      const contentAnalysis = {
        word_count: sd.wordCount || 0,
        headings: {
          h1: sd.headings?.h1?.length || 0,
          h2: sd.headings?.h2?.length || 0,
          h3: sd.headings?.h3?.length || 0,
        },
        has_proper_h1: (sd.headings?.h1?.length || 0) > 0,
        has_meta_description: !!(sd.meta?.description || "").trim(),
        faq_count: Number(sd?.questionH2Count || 0),
        review_sentiment: undefined as any,
      };

      // Enrichment calls are now heuristic-based (no AI calls) - instant, free,
      // and cannot poison provider backoff or consume rate limits.
      const [citationStrengths, clarity, sentiment] = (await Promise.all([
        assessCitationStrength(externalDomains, sd.body || "", apiKey).catch(
          (e: any) => {
            console.warn(
              `[${requestId}] citation strength heuristic failed (non-fatal):`,
              e?.message,
            );
            return null;
          },
        ),
        assessEntityClarity(sd.body || "", apiKey).catch((e: any) => {
          console.warn(
            `[${requestId}] entity clarity heuristic failed (non-fatal):`,
            e?.message,
          );
          return null;
        }),
        analyzeReviewSentiment(sd.body || "", apiKey).catch((e: any) => {
          console.warn(
            `[${requestId}] review sentiment heuristic failed (non-fatal):`,
            e?.message,
          );
          return null;
        }),
      ])) as [
          CitationStrength[] | null,
          Awaited<ReturnType<typeof assessEntityClarity>> | null,
          Awaited<ReturnType<typeof analyzeReviewSentiment>> | null,
        ];

      if (citationStrengths) {
        domainIntelligence.citation_strength = citationStrengths;
      }
      // Deterministic entity clarity + grounded findings from REAL scraped evidence
      // (Organization/Person schema, sameAs links incl. Wikidata, structured data).
      // Replaces the prior text-heuristic clarity and the thin/LLM report narrative
      // with value-bearing, target-grounded statements. Additive + non-fatal.
      const ssfrEvidenceForGrounding = extractEvidenceFromScrape(scraped);
      const detEntityClarity = computeEntityClarity(scraped.url, ssfrEvidenceForGrounding);
      domainIntelligence.entity_clarity_score = detEntityClarity.score;
      if (clarity?.excerpt) domainIntelligence.entity_clarity_excerpt = clarity.excerpt;
      try {
        const groundedAudit = buildGroundedAudit(scraped.url, ssfrEvidenceForGrounding);
        (domainIntelligence as Record<string, unknown>).grounded_summary = groundedAudit.summary;
        (domainIntelligence as Record<string, unknown>).grounded_findings = groundedAudit.findings;
        (domainIntelligence as Record<string, unknown>).entity_clarity_detail = groundedAudit.entityClarity;
        (domainIntelligence as Record<string, unknown>).model_analysis = groundedAudit.modelAnalysis;
        (domainIntelligence as Record<string, unknown>).grounding_validation = groundedAudit.validation;
      } catch (err) {
        console.warn(`[${requestId}] grounded findings generation failed (non-fatal):`, (err as Error)?.message);
      }
      if (sentiment) {
        (contentAnalysis as any).review_sentiment = sentiment;
      }

      const technicalSignals = {
        response_time_ms: Number(
          sd.pageLoadMs || sd.lcpMs || new Date().getTime() - startTime,
        ),
        status_code: 200,
        content_length: (sd.html || "").length,
        image_count: sd.images || 0,
        link_count: (sd.links?.internal || 0) + (sd.links?.external || 0),
        https_enabled: targetUrl.startsWith("https"),
        has_canonical: !!sd.canonical,
      };

      const schemaMarkup = extractSchemaSignalsFromHtml(sd.html || "") as { json_ld_count: number; has_organization_schema: boolean; has_faq_schema: boolean; schema_types: string[]; validation_errors: string[]; schema_score?: { total: number; validity: { score: number; max: number; details: string[] }; typeCoverage: { score: number; max: number; details: string[] }; propertyCompleteness: { score: number; max: number; details: string[] }; entityGraph: { score: number; max: number; details: string[] }; contentAlignment: { score: number; max: number; details: string[] }; advancedVocabulary: { score: number; max: number; details: string[] }; relationshipDepth: { score: number; max: number; details: string[] }; bestPractices: { score: number; max: number; details: string[] }; evidenceSummary: string[]; declaredIds: string[]; crossReferences: string[]; issues: string[] }; };

      // ── Merge scraper's full-DOM structured data (not subject to HTML truncation) ──
      if (sd.structuredData) {
        if (sd.structuredData.hasFAQ && !schemaMarkup.has_faq_schema) {
          schemaMarkup.has_faq_schema = true;
        }
        if (
          sd.structuredData.hasLocalBusiness &&
          !schemaMarkup.has_organization_schema
        ) {
          schemaMarkup.has_organization_schema = true;
        }
        if (sd.structuredData.jsonLdCount > schemaMarkup.json_ld_count) {
          schemaMarkup.json_ld_count = sd.structuredData.jsonLdCount;
        }
        for (const t of sd.structuredData.uniqueTypes) {
          if (!schemaMarkup.schema_types.includes(t)) {
            schemaMarkup.schema_types.push(t);
          }
        }
      }

      // ── Comprehensive schema quality scoring ──
      try {
        const pageContentSignals = deriveContentSignals(
          sd.body || "",
          sd.wordCount || 0,
          (sd.headings?.h2 || []) as string[],
        );
        schemaMarkup.schema_score = scoreSchema(
          sd.html || "",
          pageContentSignals,
        );
      } catch (schemaScoreErr: any) {
        console.warn(
          `[${requestId}] Schema quality scoring failed (non-fatal):`,
          schemaScoreErr?.message,
        );
      }

      // Count question-like headings from both H2 and H3
      const questionReFaq =
        /\?|^(who|what|when|where|why|how|is|are|does|do|can|should|which)\b/i;
      const questionH3Count = (sd.headings?.h3 || []).filter((t: string) =>
        questionReFaq.test(t),
      ).length;
      contentAnalysis.faq_count = Math.max(
        contentAnalysis.faq_count + questionH3Count,
        schemaMarkup.has_faq_schema ? 5 : 0,
      );

      emitProgress(requestId, "schema", 35);

      const bodyWordCount = sd.wordCount || 0;
      const headingSignalCount =
        (sd.headings?.h1?.length || 0) + (sd.headings?.h2?.length || 0);
      const hasStructuredSignals =
        schemaMarkup.json_ld_count > 0 || schemaMarkup.schema_types.length > 0;
      const hasMetaSignals =
        !!sd.title || !!sd.meta?.description || !!sd.canonical;
      const hasLinkSignals =
        (sd.links?.internal || 0) + (sd.links?.external || 0) > 0;
      const hasRenderableSignals =
        hasStructuredSignals ||
        hasMetaSignals ||
        hasLinkSignals ||
        headingSignalCount > 0;
      const shouldReturnThinFallback =
        bodyWordCount < 30 && !hasRenderableSignals;
      const goalAlignment = computeGoalAlignment(findabilityGoals, sd);
      const contentIntegrityScan = computeContentIntegrityScan(sd);
      const scoreAdjustmentTotal =
        goalAlignment.score_adjustment + contentIntegrityScan.score_adjustment;

      if (shouldReturnThinFallback) {
        // Detect likely SPA / client-rendered site for better messaging
        const rawHtml = sd.html || "";
        const spaIndicators = [
          rawHtml.includes('id="root"') ||
          rawHtml.includes('id="app"') ||
          rawHtml.includes('id="__next"'),
          rawHtml.includes("__NEXT_DATA__") || rawHtml.includes("__NUXT__"),
          /\bnonce=["'][^"']+["']/.test(rawHtml) && bodyWordCount < 5,
          (rawHtml.match(/<script/gi) || []).length > 3 && bodyWordCount < 10,
        ];
        const likelySpa = spaIndicators.filter(Boolean).length >= 1;
        const thinReason = likelySpa
          ? `This site appears to be a JavaScript-rendered application (SPA). The page content is loaded dynamically after the initial HTML, which means search engines and AI answer engines may also struggle to read it. Only ${bodyWordCount} word(s) were found in the crawl-accessible HTML.`
          : `${parsedTargetUrl.hostname} returned only ${bodyWordCount} crawl-accessible word(s) with minimal structural signals. The page may block bots, require authentication, or deliver content only via JavaScript.`;

        if (requireLiveAi) {
          if (!STRICT_LIVE_SOFT_FAIL_ENABLED) {
            return res.status(422).json({
              error: `Strict live mode rejected this target: only ${bodyWordCount} crawl-accessible words were found. Use a content-rich URL for demo reliability.`,
              code: "THIN_CONTENT_REJECTED",
              request_id: requestId,
            });
          }
          scrapeWarning = `Strict live mode fallback applied: target had only ${bodyWordCount} crawl-accessible words, so a degraded scrape-only result was returned.`;
        }
        console.warn(
          `[${requestId}] Extremely thin content detected (${bodyWordCount} words, no crawl signals) - building scrape-only result`,
        );
        emitProgress(requestId, "complete", 100);

        const thinBaseScore = Math.min(15, bodyWordCount * 2);
        const thinFinalScore = clampScore(thinBaseScore + scoreAdjustmentTotal);
        const thinSeoDiagnostics = computeSeoDiagnostics(
          sd,
          schemaMarkup,
          technicalSignals,
          "url",
        );
        const thinEvidenceFixPlan = buildEvidenceFixPlan(
          thinSeoDiagnostics,
          [],
          evidenceManifest,
          normalizedTier === "scorefix" ? "thorough" : "standard",
        );
        const thinCitationParityAudit = buildCitationParityAudit({
          url: targetUrl,
          analyzedAt: new Date().toISOString(),
          visibilityScore: thinFinalScore,
          categoryGrades: [],
          recommendations: [],
          contentHighlights: [],
          evidenceManifest,
          schemaMarkup,
          contentAnalysis,
          domainIntelligence,
          technicalSignals,
          topicalKeywords: [],
          brandEntities: [],
          goalAlignment,
          recommendationEvidenceSummary: {
            evidence_ref_integrity_percent: 100,
            evidence_coverage_percent: 0,
            recommendations_with_evidence: 0,
          },
        });
        const thinRailEvidenceAudit = buildRailEvidenceAudit({
          sourceType: "url",
          evidenceManifest,
          contentAnalysis,
          schemaMarkup,
          domainIntelligence,
          technicalSignals,
          recommendationEvidenceSummary: {
            evidence_coverage_percent: 0,
            evidence_ref_integrity_percent: 100,
            recommendations_with_evidence: 0,
          },
          evidenceFixPlan: thinEvidenceFixPlan,
          citationParityAudit: thinCitationParityAudit,
        });
        const thinStrictRubric = buildStrictRubricSystem({
          sourceType: "url",
          visibilityScore: thinFinalScore,
          seoDiagnostics: thinSeoDiagnostics,
          recommendationEvidenceSummary: {
            evidence_coverage_percent: 0,
            evidence_ref_integrity_percent: 100,
            recommendations_with_evidence: 0,
          },
          evidenceFixPlan: thinEvidenceFixPlan,
          citationParityAudit: thinCitationParityAudit,
          railEvidenceAudit: thinRailEvidenceAudit,
        });

        const thinResult = attachTruthSignals({
          visibility_score: thinFinalScore,
          score_source: "deterministic" as const,
          ai_platform_scores: derivePlatformScores(
            thinFinalScore,
            sd,
            schemaMarkup,
            targetUrl,
          ),
          ai_model_scores: deriveModelScores({
            baseScore: thinFinalScore,
            categoryGrades: [],
            pipelineModels: [providers[0]?.model],
          }),
          summary: thinReason,
          key_takeaways: [
            `Only ${bodyWordCount} crawl-accessible word(s) detected at audit time`,
            ...(likelySpa
              ? [
                "This appears to be a JavaScript-rendered (SPA) page - content is not in the initial HTML",
                "AI answer engines (ChatGPT, Perplexity, Gemini) cannot read client-side-only content",
                "Implement SSR (server-side rendering), SSG (static site generation), or prerendering to make content crawlable",
              ]
              : [
                "The page delivered minimal headings, metadata, links, and structured data signals",
                "Expose a crawlable content route (SSR/SSG/prerendered HTML) for core intent pages",
                "Ensure title/meta/canonical/JSON-LD are present in initial HTML and not only client-side",
              ]),
          ],
          topical_keywords: [],
          keyword_intelligence: [],
          brand_entities: [],
          primary_topics: [],
          faq_count: contentAnalysis.faq_count,
          category_grades: [],
          content_highlights: [],
          recommendations: [],
          crypto_intelligence: {
            has_crypto_signals: false,
            summary: "No analysis performed - insufficient content",
            detected_assets: [],
            keywords: [],
            wallet_addresses: [],
            sentiment: "neutral" as const,
            risk_notes: [],
            chain_networks: [],
            onchain_enriched: false,
            experimental: true as const,
          },
          audit_version: {
            version: 1,
            timestamp: new Date().toISOString(),
            audit_id: requestId,
            models: ["scrape-only"],
          },
          schema_markup: schemaMarkup,
          content_analysis: contentAnalysis,
          javascript_detection: sd.javascriptDetection,
          domain_intelligence: domainIntelligence,
          technical_signals: technicalSignals,
          seo_diagnostics: thinSeoDiagnostics,
          url: targetUrl,
          analyzed_at: new Date().toISOString(),
          processing_time_ms: new Date().getTime() - startTime,
          cached: false,
          scrape_info: scrapeInfo,
          triple_check_enabled: false,
          model_count: 0,
          triple_check_summary: {
            ai1_score: thinFinalScore,
            ai2_adjustment: 0,
            ai3_validated: false,
            confidence: "low" as const,
          },
          findability_goals: findabilityGoals,
          goal_alignment: {
            coverage: Number(goalAlignment.coverage.toFixed(3)),
            matched_goals: goalAlignment.matched_goals,
            missing_goals: goalAlignment.missing_goals,
            score_adjustment: goalAlignment.score_adjustment,
          },
          content_integrity_scan: contentIntegrityScan,
          evidence_manifest: evidenceManifest,
          analysis_integrity: buildAnalysisIntegrity({
            mode: "scrape-only",
            evidenceManifest,
            modelCount: 0,
            tripleCheckEnabled: false,
            normalizedTargetUrl: targetUrl,
            recommendationEvidenceSummary: {
              evidence_coverage_percent: 0,
              evidence_ref_integrity_percent: 100,
            },
            warnings: [
              `Only ${bodyWordCount} crawl-accessible words available`,
            ],
          }),
          evidence_fix_plan: thinEvidenceFixPlan,
          citation_parity_audit: thinCitationParityAudit,
          rail_evidence_audit: thinRailEvidenceAudit,
          strict_rubric: thinStrictRubric,
          cache_tier: normalizedRequestTier,
          thin_content_warning:
            thinReason +
            (likelySpa
              ? " Implement server-side rendering (SSR) or static site generation (SSG) so AI crawlers and answer engines can read your content."
              : " Consider SSR/SSG or a prerendered marketing/documentation route for AI visibility."),
        });

        // Thin-content (scrape-only) results ran no AI analysis, so they are
        // not billed: no pack credits, and any metered monthly scan is refunded.
        req.usageSkipIncrement = true;
        const thinBilling = await refundSyntheticAuditUsage({
          userId: ownerUserId,
          requestId,
          kind: "thin_content",
          dailyIncrements: Number(req.usageDailyIncrements || 0),
          reservationId: req.usageReservationId,
        });

        try {
          await AnalysisCacheService.set(cacheKey, thinResult as any);
        } catch (cacheErr: any) {
          console.warn(`[${requestId}] Thin audit cache write failed (non-fatal):`, cacheErr?.message);
        }

        try {
          const userId = (req as any).user?.id || (req as any).userId;
          const workspaceId = req.workspace?.id;
          if (userId) {
            await persistAuditRecord({
              userId,
              workspaceId,
              url: targetUrl,
              visibilityScore: thinResult.visibility_score,
              result: thinResult as Record<string, unknown>,
              tierAtAnalysis: normalizedRequestTier,
            });
            settleReferralCreditsIfEligible(userId).catch((err: any) => {
              console.error(
                `[${requestId}] Referral settlement after thin audit failed:`,
                err?.message || err,
              );
            });

            fireMeasurementEvent("audit_completed", req, {
              source: "live_analyze",
              workspace_id: String(workspaceId || ""),
              visibility_score: thinResult.visibility_score,
              model_count: 0,
              is_thin_fallback: true,
            });
          }
        } catch (thinPersistErr: any) {
          console.error(
            `[${requestId}] THIN-AUDIT PERSIST FAILED:`,
            thinPersistErr?.message,
          );
        }

        // Billing is per-request, so it rides on the response, not the cache entry.
        const thinPayload = {
          ...thinResult,
          request_id: requestId,
          billing: thinBilling,
          credit_charge: {
            total: 0,
            reasons: [],
            funding_source: thinBilling.funding_source,
          },
          text_summary: generateTextSummary(
            thinResult as any,
            getTextSummaryDepth(normalizedRequestTier as CanonicalTier),
          ),
          ...(computeNistRmfProfile(
            thinResult as Record<string, any>,
            normalizedRequestTier as CanonicalTier,
          )
            ? {
              nist_rmf_profile: computeNistRmfProfile(
                thinResult as Record<string, any>,
                normalizedRequestTier as CanonicalTier,
              ),
            }
            : {}),
        };
        return res.json(
          applyTierResultStripping(thinPayload, normalizedRequestTier),
        );
      }

      emitProgress(requestId, "technical", 38);

      // Crypto scan + Threat intel (parallel, 5s cap each)
      emitProgress(requestId, "security", 42);
      let cryptoScanResult: Awaited<ReturnType<typeof runCryptoScan>> | null =
        null;
      let privateExposureScanResult: Awaited<
        ReturnType<typeof runPrivateExposureScan>
      > | null = null;
      let threatIntelResult: Awaited<ReturnType<typeof assessUrlRisk>> | null =
        null;
      const canRunPrivateExposureScan = meetsMinimumTier(
        ((req as any).user?.tier || "observer") as CanonicalTier | LegacyTier,
        "alignment",
      );
      try {
        const withTimeout = <T>(
          promise: Promise<T>,
          ms: number,
          timeoutMessage: string,
        ): Promise<T> => {
          return new Promise<T>((resolve, reject) => {
            const timeoutId = setTimeout(() => {
              reject(new Error(timeoutMessage));
            }, ms);

            promise.then(
              (value) => {
                clearTimeout(timeoutId);
                resolve(value);
              },
              (error) => {
                clearTimeout(timeoutId);
                reject(error);
              },
            );
          });
        };

        const [cryptoRes, privateExposureRes, threatRes] = await Promise.all([
          withTimeout(
            runCryptoScan(sd.body || "", sd.html || ""),
            5_000,
            "Crypto scan timeout (5s)",
          ).catch((e: any) => {
            console.warn(
              `[${requestId}] Crypto scan skipped (non-fatal):`,
              e.message,
            );
            return null;
          }),
          canRunPrivateExposureScan
            ? withTimeout(
              runPrivateExposureScan({
                targetUrl,
                ownershipAsserted: true,
                authenticatedContextProvided: false,
              }),
              8_000,
              "Private exposure scan timeout (8s)",
            ).catch((e: any) => {
              console.warn(
                `[${requestId}] Private exposure scan skipped (non-fatal):`,
                e.message,
              );
              return null;
            })
            : Promise.resolve(null),
          withTimeout(
            assessUrlRisk(targetUrl),
            5_000,
            "Threat intel timeout (5s)",
          ).catch((e: any) => {
            console.warn(
              `[${requestId}] Threat intel skipped (non-fatal):`,
              e.message,
            );
            return null;
          }),
        ]);
        cryptoScanResult = cryptoRes;
        privateExposureScanResult = privateExposureRes;
        threatIntelResult = threatRes;
      } catch (parallelErr: any) {
        console.warn(
          `[${requestId}] Security scans skipped (non-fatal):`,
          parallelErr.message,
        );
      }

      // ── Signal+ OCR parallel validation ─────────────────────────────────
      // For Signal/scorefix tiers: run OCR content validation in parallel,
      // cross-check with Python, and inject OCR evidence for AI model mapping.

      if (isTripleCheck && sd.ocrData && sd.ocrData.images.length > 0) {
        try {
          const ocrData = sd.ocrData;
          const ocrTexts = ocrData.images.map((img) => img.ocrText);
          const coverage = computeOcrCoverage(ocrData.images, sd.body || "");

          // Run Python cross-check (if Python is available)
          const crossCheck = await ocrCrossCheck({
            url: targetUrl,
            scraped_text: (sd.body || "").substring(0, 10000),
            ocr_texts: ocrTexts,
            scraped_word_count: sd.wordCount || 0,
            ocr_word_count: ocrData.totalOcrWords,
          });

          // Dynamic fallback: only affect score if scrape < 60% AND Python ≥ 85%
          const scrapeCoverage =
            crossCheck?.scrape_coverage_ratio ?? coverage.overlapRatio;
          const pythonEvidenceQuality = crossCheck?.evidence_quality ?? 0;
          const usePythonPayload =
            scrapeCoverage < 0.6 && pythonEvidenceQuality >= 85;

          ocrValidationResult = { ocrData, crossCheck, usePythonPayload };

          console.log(
            `[${requestId}] OCR validation: ${ocrData.images.length} images, coverage=${(scrapeCoverage * 100).toFixed(1)}%, python_quality=${pythonEvidenceQuality}, fallback=${usePythonPayload ? "PYTHON" : "SCRAPE"}`,
          );
        } catch (ocrValErr: any) {
          console.warn(
            `[${requestId}] OCR validation failed (non-fatal):`,
            ocrValErr?.message,
          );
        }
      }

      // Inject OCR evidence into evidence manifest (for all tiers that have OCR data)
      if (sd.ocrData && sd.ocrData.images.length > 0) {
        const ocrEvidence = buildOcrEvidenceBlock(sd.ocrData);
        Object.assign(evidenceManifest, ocrEvidence);
      }

      evidenceManifest["ev_schema"] =
        schemaMarkup.json_ld_count === 0
          ? `0 JSON-LD blocks - CRITICAL: no structured data found; AI models rely on schema for entity disambiguation`
          : `${schemaMarkup.json_ld_count} JSON-LD block(s), types: ${JSON.stringify(schemaMarkup.schema_types)}`;
      evidenceManifest["ev_faq_schema"] = schemaMarkup.has_faq_schema
        ? "FAQPage schema PRESENT - eligible for FAQ rich results and AI Q&A extraction"
        : "FAQPage schema MISSING - add FAQPage JSON-LD to enable AI Q&A extraction";
      // ── Schema quality evidence (comprehensive scorer) ──
      if (schemaMarkup.schema_score) {
        const ss = schemaMarkup.schema_score;
        evidenceManifest["ev_schema_quality"] =
          `Schema quality score: ${ss.total}/100 - Validity: ${ss.validity.score}/${ss.validity.max}, Types: ${ss.typeCoverage.score}/${ss.typeCoverage.max}, Properties: ${ss.propertyCompleteness.score}/${ss.propertyCompleteness.max}, Graph: ${ss.entityGraph.score}/${ss.entityGraph.max}, Alignment: ${ss.contentAlignment.score}/${ss.contentAlignment.max}, Vocabulary: ${ss.advancedVocabulary.score}/${ss.advancedVocabulary.max}, Relationships: ${ss.relationshipDepth.score}/${ss.relationshipDepth.max}, Practices: ${ss.bestPractices.score}/${ss.bestPractices.max}`;
        if (ss.declaredIds.length > 0) {
          evidenceManifest["ev_schema_graph"] =
            `Entity @id graph: ${ss.declaredIds.length} declared, ${ss.crossReferences.length} cross-references${ss.crossReferences.length > 0 ? " - coherent entity graph" : " - isolated entities (no cross-refs)"}`;
        }
        if (ss.issues.length > 0) {
          evidenceManifest["ev_schema_issues"] =
            `Schema issues (${ss.issues.length}): ${ss.issues.slice(0, 5).join("; ")}`;
        }
      }
      // Update diagnostic flags with resolved schema state
      diagnosticFlags.push(
        `Schema / JSON-LD: ${evidenceManifest["ev_schema"]}`,
      );
      diagnosticFlags.push(`FAQ schema: ${evidenceManifest["ev_faq_schema"]}`);
      if (evidenceManifest["ev_schema_quality"]) {
        diagnosticFlags.push(
          `Schema quality: ${evidenceManifest["ev_schema_quality"]}`,
        );
      }
      // Schema completeness: check for Review, Product, HowTo types
      const _schemaTypes = schemaMarkup.schema_types.map((t: string) =>
        t.toLowerCase(),
      );
      const hasReviewSchema = _schemaTypes.some(
        (t: string) => t.includes("review") || t.includes("aggregaterating"),
      );
      const hasProductSchema = _schemaTypes.some((t: string) =>
        t.includes("product"),
      );
      const hasHowToSchema = _schemaTypes.some((t: string) =>
        t.includes("howto"),
      );
      const schemaGaps: string[] = [];
      if (!hasReviewSchema) schemaGaps.push("Review/AggregateRating");
      if (!hasProductSchema) schemaGaps.push("Product with Offer");
      if (!hasHowToSchema) schemaGaps.push("HowTo");
      if (!schemaMarkup.has_faq_schema) schemaGaps.push("FAQPage");
      evidenceManifest["ev_schema_completeness"] =
        schemaGaps.length === 0
          ? "All key schema types present (Review, Product, HowTo, FAQ)"
          : `Missing schema types: ${schemaGaps.join(", ")} - adding these improves rich result eligibility and AI citation confidence`;
      diagnosticFlags.push(
        `Schema completeness: ${evidenceManifest["ev_schema_completeness"]}`,
      );
      diagnosticFlags.push(`llms.txt: ${evidenceManifest["ev_llms_txt"]}`);

      // ── Recompute bodySnippet now that OCR validation has populated ocrValidationResult ──
      if (ocrValidationResult.usePythonPayload && sd.ocrData) {
        const ocrTextBlock = sd.ocrData.images
          .map((img) => img.ocrText)
          .join("\n\n")
          .substring(0, 3000);
        bodySnippet = `${(sd.body || "").substring(0, 1200)}\n\n[OCR-EXTRACTED IMAGE CONTENT , validated by Python cross-check at ${ocrValidationResult.crossCheck?.evidence_quality ?? 0}% quality]:\n${ocrTextBlock}`;
        ocrFallbackApplied = true;
        evidenceManifest["ev_body"] = bodySnippet.substring(0, 500);
        console.log(
          `[${requestId}] Dynamic OCR fallback ACTIVE: body augmented with ${sd.ocrData.totalOcrWords} OCR words`,
        );
      }

      const evidenceBlock = Object.entries(evidenceManifest)
        .map(([id, value]) => `[${id}] ${value}`)
        .join("\n");

      const validEvidenceIds = new Set(Object.keys(evidenceManifest));

      // ── Run LLM readability validation (entity clarity sub-signal) ──
      let llmReadabilityResult: LLMReadabilityScore | null = null;
      try {
        llmReadabilityResult = validateLLMReadability(
          domainIntelligence as any,
          contentAnalysis as any,
          schemaMarkup as any,
        );
      } catch (llmValErr: any) {
        console.warn(
          `[${requestId}] LLM readability validation failed (non-fatal):`,
          llmValErr?.message,
        );
      }

      // ── Compute evidence-based scoring bounds ──
      const evidenceBounds = computeEvidenceScores(
        sd,
        schemaMarkup,
        targetUrl,
        llmReadabilityResult,
      );
      const boundsBlock = REQUIRED_CATEGORIES.map(({ label }) => {
        const b = evidenceBounds[label];
        return b
          ? `- ${label}: ${b.floor}–${b.ceiling} (${b.reasons.join("; ")})`
          : `- ${label}: 0–100`;
      }).join("\n");

      const findabilityGoalsBlock = hasFindabilityGoals
        ? `\nFINDABILITY GOALS (user-defined target topics/queries):\n${findabilityGoals.map((goal, index) => `${index + 1}. ${goal}`).join("\n")}\n\nGoal-alignment requirement:\n- Evaluate how clearly the page supports these goals.\n- If goals are weakly represented, lower "AI Readability" and the final score.\n- Recommendations should prioritize closing those exact goal gaps.`
        : "";

      const contentIntegrityScanBlock = "";

      // Build platform intelligence block from rail-derived scoring
      let platformIntelBlock = "";
      try {
        const platformSignals = extractPlatformSignals(
          sd,
          schemaMarkup,
          targetUrl,
        );
        const platformScores = computePlatformScores(platformSignals);
        platformIntelBlock =
          "\n" + buildPlatformIntelligencePromptBlock(platformScores) + "\n";
      } catch (platErr: any) {
        console.warn(
          `[${requestId}] Platform intelligence prompt block failed (non-fatal):`,
          platErr?.message,
        );
      }

      // ── Tier-specific prompt prefix (scorefix gets fix-focused instructions) ──
      const tierPromptPrefix = isscorefixTier
        ? `SCORE FIX MODE - This analysis is for an automated remediation pipeline.
Your PRIMARY objective is to identify the fastest, highest-impact fixes that will raise this site's AI visibility score.
For each recommendation:
- Prioritize fixes by estimated score lift (highest first).
- Include complete, copy-pasteable code/markup/config that can be applied directly.
- Tag each fix with a scorefix_category so it can be routed to the correct PR file path.
- Focus on what is BROKEN or MISSING vs. what is already working.
- Skip praise - go straight to actionable fixes with measured values and specific targets.

`
        : "";

      const prompt1 = renderPrompt("audit.primary", {
        tierPromptPrefix,
        targetUrl,
        hostname: parsedTargetUrl.hostname,
        evidenceBlock,
        diagnosticFlags,
        bodySnippet,
        platformIntelBlock,
        findabilityGoalsBlock,
        contentIntegrityScanBlock,
        boundsBlock,
      }).prompt;

      emitProgress(requestId, "ai1", 45);

      const elapsedBeforeAI = new Date().getTime() - startTime;
      const remainingPipelineMs = Math.max(
        0,
        PIPELINE_DEADLINE_MS - elapsedBeforeAI,
      );
      const aiBudgetMs = Math.max(
        Math.min(MIN_AI_BUDGET_MS, remainingPipelineMs),
        remainingPipelineMs - PIPELINE_FLUSH_BUFFER_MS,
      );

      // Track AI phase start so each fallback provider gets the REMAINING budget,
      // not a fresh full budget.  Without this, 6 free providers × 36 s = 216 s.
      const aiPhaseStartMs = new Date().getTime();
      const aiPhaseDeadlineMs = aiPhaseStartMs + aiBudgetMs;
      const MIN_FALLBACK_BUDGET_MS = 8_000; // don't bother if less than 8 s left
      const MIN_PROVIDER_ATTEMPT_MS = 3_500; // minimum useful per-provider attempt window
      // Cap primary model at 20s to guarantee ≥20s for the fallback chain.
      // Without this cap the primary's 30s axios default eats the entire budget.
      const PRIMARY_MODEL_CAP_MS = AI1_PRIMARY_CAP_MS;
      // Cap each fallback provider at 15s so no single fallback hogs the budget.
      // With a ~43s AI budget: primary 20s + fallback1 15s = 35s → 8s left for fallback2.
      // Without this cap, a single slow fallback consumes the remaining ~23s, leaving
      // zero budget for faster providers (e.g. Claude Sonnet after two OpenAI timeouts).
      const FALLBACK_PROVIDER_CAP_MS = AI1_FALLBACK_CAP_MS;

      let activeDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
      const makeDeadlinePromise = (label: string, budgetMs: number) =>
        new Promise<never>((_, reject) => {
          activeDeadlineTimer = setTimeout(
            () =>
              reject(
                new Error(
                  `Pipeline deadline (${label}) - ${budgetMs}ms budget exhausted`,
                ),
              ),
            budgetMs,
          );
        });

      let aiAnalysis: any;
      let aiFallbackWarning: string | null = null;
      const aiProviderFailureTrace: string[] = [];

      const traceAiProviderFailure = (
        stage: "ai1" | "ai2" | "ai3",
        provider: string,
        model: string,
        detail: unknown,
      ) => {
        const compact = String(detail || "unknown")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 220);
        aiProviderFailureTrace.push(`${stage}:${provider}:${model}:${compact}`);
        reportAsyncError(new Error(compact), {
          source: 'ai_provider',
          route: '/api/analyze',
          requestId,
          workspaceId: (req as any).workspaceId,
          userId: (req as any).user?.id,
          provider,
          model,
          tags: { stage },
          extra: {
            stage,
            trace_count: aiProviderFailureTrace.length,
          },
        });
      };

      // Model provenance tracking for AI1 (hoisted: read later when building the response)
      let ai1Provenance: ModelProvenance | null = null;
      try {
        let ai1Raw: string | null = null;
        let ai1ParseResult:
          | { ok: true; value: any }
          | { ok: false; error: string }
          | null = null;
        let usedModel = providers[0].model;
        let lastErr: Error = new Error("AI1 not started");
        let openRouterFreeRouteBlocked = false;
        let ai1Repaired = false;

        // Model provenance tracking for AI1
        // ai1Provenance is declared above the try so the response builder can read it
        const ai1Attempts: ModelAttempt[] = [];
        const ai1RequestedModel = providers[0]?.model || '';
        const ai1RequestedProvider = providers[0]?.provider || 'openrouter';
        const ai1RequestedTier: ModelTier = 'paid';

        // ── AI1 fallback loop: try each provider in order until one yields valid JSON ──
        for (let pi = 0; pi < providers.length; pi++) {
          const prov = providers[pi];
          if (
            openRouterFreeRouteBlocked &&
            prov.provider === "openrouter" &&
            prov.model.includes(":free")
          ) {
            continue;
          }
          usedModel = prov.model;
          ai1Raw = null;
          ai1ParseResult = null;

          // Use REMAINING budget, not the original full budget
          const providerBudgetMs = Math.max(0, aiPhaseDeadlineMs - new Date().getTime());
          if (providerBudgetMs < MIN_FALLBACK_BUDGET_MS && pi > 0) {
            console.warn(
              `[${requestId}] AI1 fallback budget exhausted (${providerBudgetMs}ms < ${MIN_FALLBACK_BUDGET_MS}ms) after ${pi} providers - stopping`,
            );
            break;
          }
          // Primary model (pi=0) is capped at PRIMARY_MODEL_CAP_MS so fallbacks
          // always have meaningful time budget. Each fallback is capped at
          // FALLBACK_PROVIDER_CAP_MS so no single slow provider hogs the budget.
          let effectiveBudgetMs =
            pi === 0
              ? Math.min(providerBudgetMs, PRIMARY_MODEL_CAP_MS)
              : Math.min(providerBudgetMs, FALLBACK_PROVIDER_CAP_MS);

          // Reserve enough budget so at least one additional fallback can run.
          // This prevents two sequential provider timeouts from starving the chain.
          if (pi < providers.length - 1) {
            const reserveBudgetMs = MIN_FALLBACK_BUDGET_MS;
            const maxThisAttemptMs = providerBudgetMs - reserveBudgetMs;
            if (maxThisAttemptMs > MIN_PROVIDER_ATTEMPT_MS) {
              effectiveBudgetMs = Math.min(effectiveBudgetMs, maxThisAttemptMs);
            }
          }

          if (effectiveBudgetMs < MIN_PROVIDER_ATTEMPT_MS) {
            console.warn(
              `[${requestId}] AI1 provider budget too low (${effectiveBudgetMs}ms < ${MIN_PROVIDER_ATTEMPT_MS}ms) for ${prov.model} - stopping`,
            );
            break;
          }

          try {
            ai1Raw = await Promise.race([
              callAIProvider({
                provider: prov.provider,
                model: prov.model,
                prompt: prompt1,
                apiKey,
                endpoint: prov.endpoint,
                opts: {
                  max_tokens: Number(
                    process.env.AI1_MAX_TOKENS || (isscorefixTier ? 6000 : 4096),
                  ),
                  temperature: 0.1,
                  timeoutMs: effectiveBudgetMs,
                  retryOnTimeout: false,
                  monitorContext: {
                    route: '/api/analyze',
                    requestId,
                    workspaceId: (req as any).workspaceId,
                    userId: (req as any).user?.id,
                  },
                },
              }),
              makeDeadlinePromise("primary", effectiveBudgetMs),
            ]);
            if (activeDeadlineTimer) {
              clearTimeout(activeDeadlineTimer);
              activeDeadlineTimer = null;
            }
            if (ai1Raw) {
              const parsed = safeJsonParse<any>(ai1Raw);
              if (parsed.ok && isUsableAiAnalysisPayload(parsed.value)) {
                // Record successful AI1 provenance
                ai1Attempts.push({
                  modelId: prov.model,
                  provider: prov.provider,
                  tier: 'paid',
                  success: true,
                  latencyMs: 0, // Will be updated if we have timing
                  timestamp: new Date().toISOString(),
                });

                ai1Provenance = createModelProvenance(
                  'extraction',
                  ai1RequestedModel,
                  ai1RequestedProvider,
                  ai1RequestedTier,
                  prov.model,
                  prov.provider,
                  'paid',
                  false,
                  undefined,
                  ai1Attempts
                );

                ai1ParseResult = parsed;
                ai1Repaired = Boolean((parsed as any).repaired);
                if (ai1Repaired) {
                  // Output hit max_tokens and was cut off. The repaired JSON keeps
                  // the fields written before the cut; later ones are missing.
                  traceAiProviderFailure(
                    "ai1",
                    prov.provider,
                    prov.model,
                    "output truncated, JSON repaired; missing fields backfilled from crawl evidence",
                  );
                }
                break; // success - stop iterating
              } else if (parsed.ok) {
                lastErr = new Error(
                  `AI1 ${prov.model} payload incomplete (missing summary/categories/recommendations)`,
                );
                recordProviderFailure({
                  stage: "ai1",
                  provider: prov.provider,
                  model: prov.model,
                  reason: classifyProviderFailureReason(lastErr.message),
                  requestId,
                });
                traceAiProviderFailure(
                  "ai1",
                  prov.provider,
                  prov.model,
                  lastErr.message,
                );
              } else {
                lastErr = new Error(
                  `AI1 ${prov.model} JSON parse failed: ${(parsed as any).error}`,
                );
                recordProviderFailure({
                  stage: "ai1",
                  provider: prov.provider,
                  model: prov.model,
                  reason: classifyProviderFailureReason(lastErr.message),
                  requestId,
                });
                traceAiProviderFailure(
                  "ai1",
                  prov.provider,
                  prov.model,
                  lastErr.message,
                );
              }
            } else {
              lastErr = new Error(`AI1 ${prov.model} returned null`);
              recordProviderFailure({
                stage: "ai1",
                provider: prov.provider,
                model: prov.model,
                reason: classifyProviderFailureReason(lastErr.message),
                requestId,
              });
              traceAiProviderFailure(
                "ai1",
                prov.provider,
                prov.model,
                lastErr.message,
              );
            }
          } catch (provErr: any) {
            if (activeDeadlineTimer) {
              clearTimeout(activeDeadlineTimer);
              activeDeadlineTimer = null;
            }
            lastErr = provErr;
            recordProviderFailure({
              stage: "ai1",
              provider: prov.provider,
              model: prov.model,
              reason: classifyProviderFailureReason(provErr?.message || provErr),
              requestId,
            });
            traceAiProviderFailure(
              "ai1",
              prov.provider,
              prov.model,
              provErr?.message || provErr,
            );

            // Record failed attempt for provenance
            ai1Attempts.push({
              modelId: prov.model,
              provider: prov.provider,
              tier: 'paid',
              success: false,
              error: provErr?.message || String(provErr),
              httpStatus: provErr?.response?.status,
              timestamp: new Date().toISOString(),
            });

            // Check if this is a credit exhaustion error
            if (isCreditExhaustionError(provErr)) {
              console.warn(`[${requestId}] Credit exhaustion detected for AI1 model ${prov.model}, will attempt free models`);
              // We'll handle free model fallback after the paid model loop
            }

            if (
              isFree &&
              prov.provider === "openrouter" &&
              prov.model.includes(":free") &&
              isOpenRouterPolicyBlockedError(String(provErr?.message || provErr))
            ) {
              openRouterFreeRouteBlocked = true;
              console.warn(
                `[${requestId}] OpenRouter free route policy-blocked for observer tier, short-circuiting remaining :free OpenRouter models`,
              );
            }
            // If pipeline deadline exhausted, no point trying more providers
            const errMsg = String(provErr?.message || "").toLowerCase();
            if (
              errMsg.includes("pipeline deadline") ||
              errMsg.includes("budget exhausted") ||
              errMsg.includes("deadline")
            ) {
              break;
            }
          }

          if (pi < providers.length - 1) {
            console.warn(
              `[${requestId}] AI1 provider ${prov.model} failed, trying fallback ${providers[pi + 1].model}...`,
            );
            emitProgress(requestId, "ai1", 40 + pi * 3);
          }
        }

        if (!ai1ParseResult?.ok) {
          emitProgress(requestId, "ai1", 50);
          throw lastErr;
        }
        const parsedAiPayload = ai1ParseResult.value;
        const validatedAiPayload = validateAuditResponseStrict(parsedAiPayload);

        aiAnalysis = normalizeAnalysis(validatedAiPayload, evidenceBounds);

        // A truncated or sparse provider payload used to ship as a complete
        // audit (1 recommendation, no keywords/entities). Fill only the empty
        // fields from deterministic crawl evidence and record what was filled.
        const gapReport = backfillAnalysisGaps(
          aiAnalysis,
          buildDeterministicAnalysis(
            sd,
            schemaMarkup,
            targetUrl,
            evidenceBounds,
            parsedTargetUrl.hostname,
          ),
        );
        if (ai1Repaired || gapReport.filled.length > 0) {
          aiAnalysis.analysis_completeness = {
            provider_output_truncated: ai1Repaired,
            backfilled_from_crawl_evidence: gapReport.filled,
            thin_fields: gapReport.thinFields,
          };
          console.warn(`[${requestId}] AI1 payload incomplete; backfilled`, aiAnalysis.analysis_completeness);
        }
      } catch (aiErr: any) {
        const msg = String(aiErr?.message || "").toLowerCase();
        const isPipelineDeadline =
          msg.includes("pipeline deadline") ||
          msg.includes("budget exhausted") ||
          msg.includes("deadline");
        const isProviderFailure =
          msg.includes("ai provider") ||
          msg.includes("openrouter") ||
          msg.includes("timed out") ||
          msg.includes("timeout") ||
          msg.includes("backoff") ||
          msg.includes("rate limit") ||
          msg.includes("generation interrupted") ||
          msg.includes("json parse failed") ||
          msg.includes("payload incomplete") ||
          msg.includes("returned null");

        if (!isPipelineDeadline && !isProviderFailure) {
          throw aiErr;
        }

        console.error(
          `[${requestId}] AI1 scoring failed - deterministic evidence path required`,
          {
            reason: isPipelineDeadline
              ? "pipeline-deadline"
              : "provider-failure",
            error: msg.substring(0, 300),
            elapsedMs: new Date().getTime() - startTime,
            budgetMs: aiBudgetMs,
            providerDiagnostics: {
              apiKeyMissing: !(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY),
              responseEmpty: msg.includes("returned null") || msg.includes("empty"),
              jsonParseFailed: msg.includes("json parse failed") || msg.includes("unterminated"),
              timedOut: msg.includes("timed out") || msg.includes("timeout") || msg.includes("deadline"),
              rateLimited: msg.includes("rate limit"),
              schemaValidationFailed: msg.includes("payload incomplete") || msg.includes("missing"),
              fallbackAvailable: true,
              scanId: requestId,
              traceId: requestId,
            },
          },
        );

        aiFallbackWarning = isPipelineDeadline
          ? "Provider analysis budget was exhausted during AI scoring. The crawl evidence is fresh, but provider-backed scoring did not complete for this run."
          : "AI providers were temporarily unavailable during scoring. The crawl evidence is fresh, but provider-backed scoring did not complete for this run.";

        aiAnalysis = buildDeterministicAnalysis(
          sd,
          schemaMarkup,
          targetUrl,
          evidenceBounds,
          parsedTargetUrl.hostname,
        );
      } finally {
        if (activeDeadlineTimer) {
          clearTimeout(activeDeadlineTimer);
          activeDeadlineTimer = null;
        }
      }

      if (
        aiFallbackWarning &&
        !scrapeWarning &&
        (aiAnalysis?.visibility_score ?? 0) === 0
      ) {
        scrapeWarning = aiFallbackWarning;
      }

      if ((strictNoDegradedOutput || requireLiveAi) && aiFallbackWarning) {
        if (strictNoDegradedOutput) {
          const hasDeterministicEvidence =
            Boolean(sd?.html?.length) ||
            Boolean(sd?.body?.length) ||
            (schemaMarkup?.json_ld_count ?? 0) > 0 ||
            (aiAnalysis?.recommendations?.length ?? 0) > 0;

          if (hasDeterministicEvidence) {
            return res.status(200).json({
              ok: true,
              status: "partial",
              mode: "deterministic_fallback",
              scanId: requestId,
              warning: {
                code: "provider_incomplete",
                message:
                  "Provider-backed scoring did not return a complete result. Deterministic audit evidence is available.",
              },
              traceId: requestId,
              request_id: requestId,
              retryScoringAvailable: true,
              evidence: {
                crawlAvailable: Boolean(sd?.html?.length || sd?.body?.length),
                extractAvailable: (schemaMarkup?.json_ld_count ?? 0) > 0,
                deterministicChecksAvailable: (aiAnalysis?.recommendations?.length ?? 0) > 0,
              },
              provider_failures: toClientSafeProviderFailures(aiProviderFailureTrace),
            });
          }

          return res.status(503).json({
            ok: false,
            status: "failed",
            code: "provider_incomplete",
            message: "Provider-backed scoring is temporarily unavailable.",
            traceId: requestId,
            request_id: requestId,
            retryAfterSeconds: 60,
            provider_failures: toClientSafeProviderFailures(aiProviderFailureTrace),
          });
        }
        scrapeWarning = aiFallbackWarning;
        console.warn(
          `[${requestId}] Strict live mode soft-fail: accepted provider-incomplete deterministic scoring due to provider instability`,
        );
      }

      if (aiFallbackWarning && !ALLOW_DETERMINISTIC_AUDIT_FALLBACK) {
        return res.status(503).json({
          error:
            "Provider-backed scoring failed before completion. Deterministic fallback is disabled for this environment.",
          code: "PROVIDER_QUOTA_EXCEEDED",
          request_id: requestId,
          provider_phase: "ai_analysis",
          details: aiFallbackWarning,
          provider_failures: toClientSafeProviderFailures(aiProviderFailureTrace),
        });
      }

      const ai1Score =
        typeof aiAnalysis.visibility_score === "number"
          ? clampScore(aiAnalysis.visibility_score)
          : computeWeightedCategoryScore(
            aiAnalysis.category_grades,
            evidenceBounds,
          );

      // Record AI analysis stage completion in pipeline state
      pipelineStages.push({
        stage: 'ai_analysis',
        status: 'completed',
        completed_at: new Date().toISOString(),
        duration_ms: new Date().getTime() - startTime,
        item_count: aiAnalysis.recommendations?.length || 0,
        note: `ai1_score=${ai1Score}, model=${providers[0]?.model || 'unknown'}`,
      });

      // ─────────────────────────────────────────────────────────────────────
      // Triple-Check Pipeline (Signal + Score Fix tiers)
      //   AI2 = Grok 4.3 independent score
      //   AI3 = GLM 5.2 independent backstop score
      // STRICT MODE: for Signal/scorefix, both AI2 and AI3 must succeed.
      // If either stage fails, the request fails with a hard error.
      // ─────────────────────────────────────────────────────────────────────
      let tripleCheckResult: {
        enabled: boolean;
        ai2_adjustment: number;
        ai2_raw_adjustment: number;
        ai2_penalty_neutralized: boolean;
        ai2_penalty_reasons: string[];
        ai2_critique: string;
        ai2_extra_recommendations: string[];
        ai2_model: string;
        ai3_validated: boolean;
        ai3_verdict: string;
        ai3_model: string;
        final_score: number;
        ai3_recommended_score?: number;
        confidence: "high" | "medium" | "low";
      } = {
        enabled: false,
        ai2_adjustment: 0,
        ai2_raw_adjustment: 0,
        ai2_penalty_neutralized: false,
        ai2_penalty_reasons: [],
        ai2_critique: "",
        ai2_extra_recommendations: [],
        ai2_model: "",
        ai3_validated: false,
        ai3_verdict: "",
        ai3_model: "",
        final_score: ai1Score,
        confidence: "medium",
      };

      if (isTripleCheck && !aiFallbackWarning) {
        const strictTripleCheck = /^(1|true)$/i.test(
          String(process.env.TRIPLE_CHECK_STRICT_ENABLED || ""),
        );
        let ai2StageCompleted = false;
        let ai3StageCompleted = false;
        const tcStartMs = new Date().getTime();
        const tcRemainingMs = Math.max(
          0,
          PIPELINE_DEADLINE_MS - (new Date().getTime() - startTime),
        );
        const tcBudgetMs = Math.max(
          Math.min(MIN_AI_BUDGET_MS, tcRemainingMs),
          tcRemainingMs - PIPELINE_FLUSH_BUFFER_MS,
        );
        const ai2Provider = isscorefixTier ? SCOREFIX_AI2 : SIGNAL_AI2;
        const ai3Provider = isscorefixTier ? SCOREFIX_AI3 : SIGNAL_AI3;

        // ── AI2: Peer Critique ──
        emitProgress(requestId, "ai2", 60);
        const ai2BudgetMs = Math.max(
          Math.min(4_000, tcBudgetMs),
          Math.floor(tcBudgetMs * 0.55),
        ); // 55% of TC budget to AI2

        const ai2Prompt = renderPrompt("audit.peer_review", {
          targetUrl,
          ai1Score,
          primaryAnalysis: {
            visibility_score: ai1Score,
            category_grades: aiAnalysis.category_grades,
            summary: aiAnalysis.summary,
            key_takeaways: aiAnalysis.key_takeaways,
            content_highlights: aiAnalysis.content_highlights,
          },
          evidenceBlock,
        }).prompt;

        try {
          const ai2Raw = await Promise.race([
            callAIProvider({
              provider: ai2Provider.provider,
              model: ai2Provider.model,
              prompt: ai2Prompt,
              apiKey,
              endpoint: ai2Provider.endpoint,
              opts: {
                max_tokens: 600,
                temperature: 0.2,
                timeoutMs: ai2BudgetMs,
                retryOnTimeout: false,
              },
            }),
            makeDeadlinePromise("AI2-critique", ai2BudgetMs),
          ]);
          if (activeDeadlineTimer) {
            clearTimeout(activeDeadlineTimer);
            activeDeadlineTimer = null;
          }

          if (ai2Raw) {
            const ai2Parsed = safeJsonParse<any>(ai2Raw);
            if (ai2Parsed.ok) {
              const adj = ai2Parsed.value.score_adjustment;
              const clampedAdj =
                typeof adj === "number"
                  ? Math.max(-15, Math.min(10, Math.round(adj)))
                  : 0;
              const ai2Critique =
                typeof ai2Parsed.value.critique === "string"
                  ? ai2Parsed.value.critique
                  : "";
              const ai2MissedIssues = Array.isArray(
                ai2Parsed.value.missed_issues,
              )
                ? ai2Parsed.value.missed_issues
                  .filter((issue: any) => typeof issue === "string")
                  .slice(0, 5)
                : [];
              const ai2ExtraRecommendations = Array.isArray(
                ai2Parsed.value.extra_recommendations,
              )
                ? ai2Parsed.value.extra_recommendations
                  .filter((r: any) => typeof r === "string")
                  .slice(0, 5)
                : [];
              const peerCritiqueFacts = {
                hasTldr: sd.hasTldr === true,
                metaDescriptionLength: _metaDescLen,
                h1Count: _h1s.length,
                questionH2Count: _qH2s.length,
                schemaJsonLdCount: schemaMarkup.json_ld_count,
                hasFaqSchema: schemaMarkup.has_faq_schema,
                externalLinkCount: sd.links?.external || 0,
                wordCount: bodyWordCount,
              };
              const critiqueConflicts = detectPeerCritiqueEvidenceConflicts(
                [ai2Critique, ...ai2MissedIssues].join("\n"),
                peerCritiqueFacts,
              );
              const filteredAi2ExtraRecommendations =
                ai2ExtraRecommendations.filter(
                  (recommendation: string) =>
                    detectPeerCritiqueEvidenceConflicts(
                      recommendation,
                      peerCritiqueFacts,
                    ).length === 0,
                );
              const penaltyGate = evaluateAi2PenaltyGate(peerCritiqueFacts);
              const gateNeutralizedNegative =
                clampedAdj < 0 && !penaltyGate.allowNegativePenalty;
              const conflictNeutralizedNegative =
                clampedAdj < 0 && critiqueConflicts.length > 0;
              const ai2PenaltyNeutralized =
                gateNeutralizedNegative || conflictNeutralizedNegative;

              const ai2PenaltyReasons: string[] = [];
              if (conflictNeutralizedNegative) {
                ai2PenaltyReasons.push(
                  `Conflict with crawl evidence: ${critiqueConflicts.join("; ")}`,
                );
              }
              if (gateNeutralizedNegative) {
                ai2PenaltyReasons.push(
                  `Objective quality gate passed (${penaltyGate.passCount}/8): ${penaltyGate.passedChecks.join("; ")}`,
                );
              }

              tripleCheckResult.ai2_raw_adjustment = clampedAdj;
              tripleCheckResult.ai2_penalty_neutralized = ai2PenaltyNeutralized;
              tripleCheckResult.ai2_penalty_reasons = ai2PenaltyReasons;
              tripleCheckResult.ai2_adjustment = ai2PenaltyNeutralized
                ? 0
                : clampedAdj;
              tripleCheckResult.ai2_critique =
                critiqueConflicts.length > 0
                  ? `Peer critique contained evidence conflicts and was discounted: ${critiqueConflicts.join("; ")}.`
                  : ai2Critique;
              tripleCheckResult.ai2_extra_recommendations =
                filteredAi2ExtraRecommendations;
              tripleCheckResult.ai2_model = ai2Provider.model;
              tripleCheckResult.confidence =
                ai2Parsed.value.confidence || "medium";

              if (critiqueConflicts.length > 0) {
                console.warn(
                  `[${requestId}] AI2 critique conflicted with crawl evidence; neutralized adjustment ${clampedAdj} -> ${tripleCheckResult.ai2_adjustment}. Conflicts: ${critiqueConflicts.join("; ")}`,
                );
              }
              if (gateNeutralizedNegative) {
                console.warn(
                  `[${requestId}] AI2 negative adjustment neutralized by objective quality gate (${penaltyGate.passCount}/8 checks passed).`,
                );
              }
              if (
                filteredAi2ExtraRecommendations.length !==
                ai2ExtraRecommendations.length
              ) {
                console.warn(
                  `[${requestId}] Filtered ${ai2ExtraRecommendations.length - filteredAi2ExtraRecommendations.length} AI2 recommendation(s) that conflicted with crawl evidence.`,
                );
              }

              // Apply category overrides from AI2 if provided
              if (Array.isArray(ai2Parsed.value.category_overrides)) {
                for (const override of ai2Parsed.value.category_overrides) {
                  if (
                    !override?.label ||
                    typeof override.adjusted_score !== "number"
                  )
                    continue;
                  if (DETERMINISTIC_CATEGORY_LABELS.has(String(override.label)))
                    continue;
                  const catIdx = aiAnalysis.category_grades.findIndex(
                    (g: any) => g.label === override.label,
                  );
                  if (catIdx >= 0) {
                    const bounds = evidenceBounds[override.label as string];
                    const boundedScore = bounds
                      ? Math.max(
                        bounds.floor,
                        Math.min(bounds.ceiling, override.adjusted_score),
                      )
                      : override.adjusted_score;
                    const newScore = Math.round(
                      Math.min(100, Math.max(0, boundedScore)),
                    );
                    aiAnalysis.category_grades[catIdx] = {
                      ...aiAnalysis.category_grades[catIdx],
                      score: newScore,
                      grade: scoreToGrade(newScore),
                    };
                  }
                }
              }

              console.log(
                `[${requestId}] AI2 peer critique: adjustment=${clampedAdj}, critique="${tripleCheckResult.ai2_critique.substring(0, 80)}..."`,
              );
              ai2StageCompleted = true;
            } else {
              throw new Error(
                `AI2 JSON parse failed: ${(ai2Parsed as any).error}`,
              );
            }
          }
        } catch (ai2Err: any) {
          if (activeDeadlineTimer) {
            clearTimeout(activeDeadlineTimer);
            activeDeadlineTimer = null;
          }
          recordProviderFailure({
            stage: "ai2",
            provider: ai2Provider.provider,
            model: ai2Provider.model,
            reason: classifyProviderFailureReason(ai2Err?.message || ai2Err),
            requestId,
          });
          if (strictTripleCheck) {
            throw new Error(`TRIPLE_CHECK_AI2_FAILED: ${ai2Err.message}`);
          }
          console.warn(
            `[${requestId}] AI2 peer critique failed (non-fatal): ${ai2Err.message}`,
          );
        }

        // ── AI3: Validation Gate ──
        const ai3ElapsedMs = new Date().getTime() - tcStartMs;
        const ai3RemainingTcMs = Math.max(0, tcBudgetMs - ai3ElapsedMs);
        const ai3BudgetMs = Math.max(
          Math.min(4_000, ai3RemainingTcMs),
          tcBudgetMs - ai3ElapsedMs - 2_000,
        );

        if (ai3BudgetMs > 4_000) {
          emitProgress(requestId, "ai3", 75);

          const proposedScore = Math.max(
            0,
            Math.min(100, ai1Score + tripleCheckResult.ai2_adjustment),
          );

          const ai3Prompt = renderPrompt("audit.validation_gate", {
            targetUrl,
            ai1Score,
            ai2Adjustment: tripleCheckResult.ai2_adjustment,
            ai2Model: tripleCheckResult.ai2_model,
            ai2Critique: tripleCheckResult.ai2_critique,
            proposedScore,
            categoryGrades: aiAnalysis.category_grades.map((g: any) => ({
              label: g.label,
              grade: g.grade,
              score: g.score,
            })),
            evidenceManifest,
          }).prompt;

          try {
            const ai3Raw = await Promise.race([
              callAIProvider({
                provider: ai3Provider.provider,
                model: ai3Provider.model,
                prompt: ai3Prompt,
                apiKey,
                endpoint: ai3Provider.endpoint,
                opts: {
                  max_tokens: 400,
                  temperature: 0.1,
                  timeoutMs: ai3BudgetMs,
                  retryOnTimeout: false,
                },
              }),
              makeDeadlinePromise("AI3-validate", ai3BudgetMs),
            ]);
            if (activeDeadlineTimer) {
              clearTimeout(activeDeadlineTimer);
              activeDeadlineTimer = null;
            }

            if (ai3Raw) {
              const ai3Parsed = safeJsonParse<any>(ai3Raw);
              if (ai3Parsed.ok) {
                tripleCheckResult.ai3_validated =
                  ai3Parsed.value.validated === true;
                tripleCheckResult.ai3_verdict =
                  typeof ai3Parsed.value.verdict === "string"
                    ? ai3Parsed.value.verdict
                    : "";
                tripleCheckResult.ai3_model = ai3Provider.model;
                tripleCheckResult.enabled = true;

                if (ai3Parsed.value.validated) {
                  // AI3 agrees - use proposed score
                  tripleCheckResult.final_score = proposedScore;
                  tripleCheckResult.confidence =
                    ai3Parsed.value.confidence || tripleCheckResult.confidence;
                } else {
                  // AI3 overrides - use AI3's final_score
                  const ai3Final =
                    typeof ai3Parsed.value.final_score === "number"
                      ? Math.round(
                        Math.max(
                          0,
                          Math.min(100, ai3Parsed.value.final_score),
                        ),
                      )
                      : proposedScore;
                  tripleCheckResult.final_score = ai3Final;
                  tripleCheckResult.confidence =
                    ai3Parsed.value.confidence || "medium";
                }
                console.log(
                  `[${requestId}] AI3 validation: validated=${tripleCheckResult.ai3_validated}, final=${tripleCheckResult.final_score}, verdict="${tripleCheckResult.ai3_verdict.substring(0, 80)}..."`,
                );
                ai3StageCompleted = true;
              } else {
                throw new Error(
                  `AI3 JSON parse failed: ${(ai3Parsed as any).error}`,
                );
              }
            }
          } catch (ai3Err: any) {
            if (activeDeadlineTimer) {
              clearTimeout(activeDeadlineTimer);
              activeDeadlineTimer = null;
            }
            recordProviderFailure({
              stage: "ai3",
              provider: ai3Provider.provider,
              model: ai3Provider.model,
              reason: classifyProviderFailureReason(ai3Err?.message || ai3Err),
              requestId,
            });
            if (strictTripleCheck) {
              throw new Error(`TRIPLE_CHECK_AI3_FAILED: ${ai3Err.message}`);
            }
            console.warn(
              `[${requestId}] AI3 validation failed (non-fatal): ${ai3Err.message}`,
            );
            // Fall back to AI1 + AI2 adjustment
            tripleCheckResult.final_score = Math.max(
              0,
              Math.min(100, ai1Score + tripleCheckResult.ai2_adjustment),
            );
            tripleCheckResult.enabled = !!tripleCheckResult.ai2_model;
          }
        } else {
          if (strictTripleCheck) {
            throw new Error(
              `TRIPLE_CHECK_AI3_SKIPPED_INSUFFICIENT_BUDGET: ${ai3BudgetMs}ms`,
            );
          }
          console.warn(
            `[${requestId}] Skipping AI3 - insufficient budget (${ai3BudgetMs}ms)`,
          );
          tripleCheckResult.final_score = Math.max(
            0,
            Math.min(100, ai1Score + tripleCheckResult.ai2_adjustment),
          );
          tripleCheckResult.enabled = !!tripleCheckResult.ai2_model;
        }

        if (
          strictTripleCheck &&
          (!ai2StageCompleted ||
            !ai3StageCompleted ||
            !tripleCheckResult.enabled)
        ) {
          throw new Error(
            "TRIPLE_CHECK_INCOMPLETE: Required Signal/scorefix 3-model pipeline did not complete successfully",
          );
        }
      }

      const evidenceDerivedScore = computeWeightedCategoryScore(
        aiAnalysis.category_grades,
        evidenceBounds,
        ai1Score,
      );

      // Use triple-check final score if pipeline ran, otherwise AI1 score
      const rawFinalVisibilityScore = tripleCheckResult.enabled
        ? tripleCheckResult.final_score
        : ai1Score;

      // Allow the triple-check pipeline to gently nudge the evidence-derived score within a bounded range,
      // while still keeping category grades + evidence constraints as the primary source of truth.
      let tripleCheckScoreDelta = 0;
      if (
        tripleCheckResult.enabled &&
        typeof tripleCheckResult.ai2_adjustment === "number"
      ) {
        // AI2 peer critique can only LOWER the evidence-anchored score, never inflate it.
        // The LLM must not generate the score , it may only identify missing evidence that
        // warrants a penalty. Positive nudges are forbidden per the no-sycophancy invariant.
        const boundedAi2Adjustment = Math.max(
          -8,
          Math.min(0, tripleCheckResult.ai2_adjustment),
        );
        tripleCheckScoreDelta = boundedAi2Adjustment;
      }

      // Final score source of truth: weighted category grades constrained by evidence bounds.
      // This prevents contradictions where category grades imply one score while AI3 forces another.
      const evidenceAnchoredScore = clampScore(
        evidenceDerivedScore + scoreAdjustmentTotal,
      );
      let finalVisibilityScore = clampScore(
        evidenceAnchoredScore + tripleCheckScoreDelta,
      );

      // Guardrail: AI models may only reduce the evidence-anchored score, never inflate it.
      // The evidence-anchored score is the ceiling. AI2/AI3 can only detect missing evidence
      // that lowers the score , never apply optimism or positive overrides.
      if (tripleCheckResult.enabled && isTripleCheck) {
        const minAllowed = clampScore(evidenceAnchoredScore - 8);
        const maxAllowed = evidenceAnchoredScore; // AI cannot inflate beyond evidence-derived score
        finalVisibilityScore = Math.max(
          minAllowed,
          Math.min(maxAllowed, finalVisibilityScore),
        );
      }

      // ── Rule engine hard blocker cap (deterministic override) ──
      // If the 30-rule engine detected hard blockers (e.g. AI crawlers blocked,
      // missing title, missing JSON-LD), enforce the score cap regardless of AI output.
      if (ruleSnapshot.scoreCap !== null && finalVisibilityScore > ruleSnapshot.scoreCap) {
        finalVisibilityScore = ruleSnapshot.scoreCap;
      }

      const citationReasoningSignals = deriveCitationReasoningSignals(sd, schemaMarkup);
      if (citationReasoningSignals.penalty > 0) {
        finalVisibilityScore = clampScore(
          finalVisibilityScore - citationReasoningSignals.penalty,
        );
      }

      // Keep AI3 raw recommendation for diagnostics/transparency, but do not let it override
      // the evidence-weighted final score directly.
      if (tripleCheckResult.enabled) {
        tripleCheckResult.ai3_recommended_score = rawFinalVisibilityScore;
        tripleCheckResult.final_score = finalVisibilityScore;
      }

      const elapsedTotal = new Date().getTime() - startTime;
      if (
        elapsedTotal > PIPELINE_DEADLINE_MS &&
        aiFallbackWarning &&
        ALLOW_DETERMINISTIC_AUDIT_FALLBACK
      ) {
        const deterministic = buildDeterministicAnalysis(
          sd,
          schemaMarkup,
          targetUrl,
          evidenceBounds,
          parsedTargetUrl.hostname,
        );
        emitProgress(requestId, "complete", 100);
        const deterministicFinalScore = clampScore(
          deterministic.visibility_score + scoreAdjustmentTotal,
        );
        const deterministicCitationParityAudit = buildCitationParityAudit({
          url: targetUrl,
          analyzedAt: new Date().toISOString(),
          visibilityScore: deterministicFinalScore,
          categoryGrades: deterministic.category_grades,
          recommendations: deterministic.recommendations,
          contentHighlights: deterministic.content_highlights,
          evidenceManifest,
          schemaMarkup,
          contentAnalysis,
          domainIntelligence,
          technicalSignals,
          topicalKeywords: deterministic.topical_keywords,
          brandEntities: deterministic.brand_entities,
          goalAlignment,
        });
        const deterministicRailEvidenceAudit = buildRailEvidenceAudit({
          sourceType: "url",
          evidenceManifest,
          contentAnalysis,
          schemaMarkup,
          domainIntelligence,
          technicalSignals,
          recommendationEvidenceSummary: {
            evidence_coverage_percent: 0,
            evidence_ref_integrity_percent: 100,
            recommendations_with_evidence: 0,
          },
          citationParityAudit: deterministicCitationParityAudit,
        });
        const deterministicSeoDiagnostics = computeSeoDiagnostics(
          sd,
          schemaMarkup,
          technicalSignals,
          "url",
        );
        const deterministicStrictRubric = buildStrictRubricSystem({
          sourceType: "url",
          visibilityScore: deterministicFinalScore,
          seoDiagnostics: deterministicSeoDiagnostics,
          recommendationEvidenceSummary: {
            evidence_coverage_percent: 0,
            evidence_ref_integrity_percent: 100,
            recommendations_with_evidence: 0,
          },
          evidenceFixPlan: {
            issues: deterministic.recommendations.map((rec, index) => ({
              id: rec.id || `det_fix_${index + 1}`,
              area: rec.category,
              actual_fix: rec.implementation,
              validation_steps: [
                "Re-run deterministic audit and confirm recommendation is resolved.",
              ],
              evidence_ids: Array.isArray(rec.evidence_ids)
                ? rec.evidence_ids
                : [],
            })),
          },
          citationParityAudit: deterministicCitationParityAudit,
          railEvidenceAudit: deterministicRailEvidenceAudit,
        });
        const partial = attachTruthSignals({
          visibility_score: deterministicFinalScore,
          score_source: "deterministic_fallback" as const,
          // Law 2: this is a deterministic fallback (AI providers unavailable).
          // Stamp it SYNTHETIC so it is labeled everywhere and excluded from
          // scoring/ledger — it must never masquerade as a production audit.
          provenance: buildAuditProvenance({
            scoreSource: "deterministic_fallback",
            syntheticReason: "AI providers unavailable; deterministic fallback result",
          }),
          ai_platform_scores: derivePlatformScores(
            deterministicFinalScore,
            sd,
            schemaMarkup,
            targetUrl,
          ),
          ai_model_scores: deriveModelScores({
            baseScore: deterministicFinalScore,
            categoryGrades: deterministic.category_grades,
            pipelineModels: [providers[0]?.model],
          }),
          recommendations: deterministic.recommendations,
          category_grades: deterministic.category_grades,
          content_highlights: deterministic.content_highlights,
          audit_version: {
            version: 1,
            timestamp: new Date().toISOString(),
            audit_id: requestId,
            models: providers.map((p: any) => p.model),
          },
          schema_markup: schemaMarkup,
          content_analysis: contentAnalysis,
          javascript_detection: sd.javascriptDetection,
          domain_intelligence: domainIntelligence,
          technical_signals: technicalSignals,
          seo_diagnostics: deterministicSeoDiagnostics,
          crypto_intelligence: deterministic.crypto_intelligence,
          summary: deterministic.summary,
          key_takeaways: deterministic.key_takeaways,
          topical_keywords: deterministic.topical_keywords,
          keyword_intelligence: deterministic.keyword_intelligence,
          brand_entities: deterministic.brand_entities,
          url: targetUrl,
          analyzed_at: new Date().toISOString(),
          processing_time_ms: elapsedTotal,
          cached: false,
          scrape_info: scrapeInfo,
          triple_check_enabled: false,
          triple_check_summary: {
            ai1_score: deterministicFinalScore,
            ai2_adjustment: 0,
            ai3_validated: false,
            confidence: "medium" as const,
          },
          model_count: providerCount,
          findability_goals: findabilityGoals,
          goal_alignment: {
            coverage: Number(goalAlignment.coverage.toFixed(3)),
            matched_goals: goalAlignment.matched_goals,
            missing_goals: goalAlignment.missing_goals,
            score_adjustment: goalAlignment.score_adjustment,
          },
          content_integrity_scan: contentIntegrityScan,
          evidence_manifest: evidenceManifest,
          analysis_integrity: buildAnalysisIntegrity({
            mode: "deterministic-fallback",
            evidenceManifest,
            modelCount: providerCount,
            tripleCheckEnabled: false,
            normalizedTargetUrl: targetUrl,
            recommendationEvidenceSummary: {
              evidence_coverage_percent: 0,
              evidence_ref_integrity_percent: 100,
            },
            fallbackMode: "partial-analysis-failure",
            warnings: [
              "AI provider budget exceeded before provider-backed scoring completed",
              ...aiProviderFailureTrace.slice(-5),
            ],
          }),
          citation_parity_audit: deterministicCitationParityAudit,
          rail_evidence_audit: deterministicRailEvidenceAudit,
          strict_rubric: deterministicStrictRubric,
          fallback_mode: "partial-analysis-failure",
          cache_tier: normalizedRequestTier,
          ...(privateExposureScanResult
            ? { private_exposure_scan: privateExposureScanResult }
            : {}),
          ...(llmReadabilityResult
            ? { llm_readability: llmReadabilityResult }
            : {}),
        });

        // SYNTHETIC results are never billed (Phase 13 G4 / Phase 14 P0.4).
        // Do not consume pack credits, and give back any monthly scan this
        // request already metered (usage_daily and/or ledger reservation).
        req.usageSkipIncrement = true;
        const syntheticBilling = await refundSyntheticAuditUsage({
          userId: ownerUserId,
          requestId,
          dailyIncrements: Number(req.usageDailyIncrements || 0),
          reservationId: req.usageReservationId,
        });

        AnalysisCacheService.set(cacheKey, partial as any).catch((e: any) =>
          console.error(
            `[${requestId}] Partial-analysis cache write failed:`,
            e?.message,
          ),
        );
        // Billing is per-request, so it rides on the response, not the cache entry.
        const partialPayload = {
          ...partial,
          request_id: requestId,
          billing: syntheticBilling,
          credit_charge: {
            total: 0,
            reasons: [],
            funding_source: syntheticBilling.funding_source,
          },
          ...(meteringDegraded ? { metering_degraded: true } : {}),
          text_summary: generateTextSummary(
            partial as any,
            getTextSummaryDepth(normalizedRequestTier as CanonicalTier),
          ),
          ...(computeNistRmfProfile(
            partial as Record<string, any>,
            normalizedRequestTier as CanonicalTier,
          )
            ? {
              nist_rmf_profile: computeNistRmfProfile(
                partial as Record<string, any>,
                normalizedRequestTier as CanonicalTier,
              ),
            }
            : {}),
        };
        return res.json(
          applyTierResultStripping(partialPayload, normalizedRequestTier),
        );
      } else if (elapsedTotal > PIPELINE_DEADLINE_MS) {
        console.warn(
          `[${requestId}] Soft deadline exceeded (${elapsedTotal}ms) but preserving successful AI analysis output`,
        );
      }

      // Use score-proportional defaults instead of static 25-30 so different
      // final scores produce proportionally different platform breakdowns.
      const derivedPlatformScores = derivePlatformScores(
        finalVisibilityScore,
        sd,
        schemaMarkup,
        targetUrl,
      );
      const rawPlatformScores = {
        chatgpt:
          aiAnalysis.ai_platform_scores?.chatgpt ??
          derivedPlatformScores.chatgpt,
        perplexity:
          aiAnalysis.ai_platform_scores?.perplexity ??
          derivedPlatformScores.perplexity,
        google_ai:
          aiAnalysis.ai_platform_scores?.google_ai ??
          derivedPlatformScores.google_ai,
        claude:
          aiAnalysis.ai_platform_scores?.claude ?? derivedPlatformScores.claude,
      };

      // Evidence conflict resolution for AI1 base recommendations
      const ai1EvidenceConflictFacts = {
        hasTldr: sd.hasTldr === true,
        metaDescriptionLength: _metaDescLen,
        h1Count: _h1s.length,
        questionH2Count: _qH2s.length,
        schemaJsonLdCount: schemaMarkup.json_ld_count,
        hasFaqSchema: schemaMarkup.has_faq_schema,
        externalLinkCount: sd.links?.external || 0,
        wordCount: bodyWordCount,
      };
      const ai1RecommendationsFiltered = (
        aiAnalysis.recommendations || []
      ).filter((rec: any) => {
        const conflicts = detectPeerCritiqueEvidenceConflicts(
          rec.title + " " + rec.description,
          ai1EvidenceConflictFacts,
        );
        if (conflicts.length > 0) {
          console.warn(
            `[${requestId}] Filtered AI1 recommendation conflicting with evidence: ${rec.title || rec.description || "unnamed"}`,
          );
          return false;
        }
        return true;
      });

      const recommendations = ai1RecommendationsFiltered.map(
        (rec: any, idx: number) => ({
          id: `rec_${idx + 1}`,
          priority: rec.priority || "medium",
          category: rec.category || "General",
          title: rec.title || "Recommendation",
          description: rec.description || "",
          impact: rec.impact || "Moderate improvement",
          difficulty: rec.difficulty || "medium",
          implementation: rec.implementation || "",
          evidence_ids: Array.isArray(rec.evidence_ids)
            ? rec.evidence_ids.filter(
              (id: unknown): id is string => typeof id === "string",
            )
            : [],
          scorefix_category:
            typeof rec.scorefix_category === "string"
              ? rec.scorefix_category
              : undefined,
          consequenceStatement:
            typeof rec.consequenceStatement === "string"
              ? rec.consequenceStatement
              : undefined,
          estimatedVisibilityLoss:
            typeof rec.estimatedVisibilityLoss === "string"
              ? rec.estimatedVisibilityLoss
              : undefined,
          estimatedTimeMinutes:
            typeof rec.estimatedTimeMinutes === "number"
              ? rec.estimatedTimeMinutes
              : undefined,
        }),
      );

      const validGrades = ["A", "B", "C", "D", "F"];
      const categoryGrades = (aiAnalysis.category_grades || []).map(
        (g: any) => ({
          grade: validGrades.includes(g.grade) ? g.grade : "C",
          label: g.label || "General",
          score:
            typeof g.score === "number"
              ? Math.min(100, Math.max(0, g.score))
              : evidenceMidpointScore(
                g.label || "General",
                evidenceBounds,
                finalVisibilityScore,
              ),
          summary: g.summary || "",
          strengths: Array.isArray(g.strengths)
            ? g.strengths.filter((s: any) => typeof s === "string")
            : [],
          improvements: Array.isArray(g.improvements)
            ? g.improvements.filter((s: any) => typeof s === "string")
            : [],
        }),
      );

      const validAreas = [
        "heading",
        "meta-tags",
        "schema",
        "content",
        "technical",
        "readability",
      ];
      const validStatuses = ["good", "warning", "critical", "missing"];
      const contentHighlights = (aiAnalysis.content_highlights || []).map(
        (h: any) => ({
          area: validAreas.includes(h.area) ? h.area : "content",
          found: typeof h.found === "string" ? h.found.substring(0, 500) : "",
          status: validStatuses.includes(h.status) ? h.status : "warning",
          note: typeof h.note === "string" ? h.note : "",
          source_id:
            typeof h.source_id === "string" && validEvidenceIds.has(h.source_id)
              ? h.source_id
              : undefined,
        }),
      );

      const processingTime = new Date().getTime() - startTime;

      const auditVersion = {
        version: 1,
        timestamp: new Date().toISOString(),
        audit_id: requestId,
        models: providers.map((p: any) => p.model),
      };

      // Merge AI2 extra recommendations into the main recommendations list
      const allRecommendations = [...recommendations];
      if (tripleCheckResult.ai2_extra_recommendations.length > 0) {
        for (const extraRec of tripleCheckResult.ai2_extra_recommendations) {
          allRecommendations.push({
            id: `rec_tc_${allRecommendations.length + 1}`,
            priority: "medium" as const,
            category: "AI Peer Critique",
            title:
              extraRec.length > 60
                ? extraRec.substring(0, 57) + "..."
                : extraRec,
            description: extraRec,
            impact: "Identified by peer critique model",
            difficulty: "medium" as const,
            implementation: "",
            evidence_ids: [],
          });
        }
      }

      const dedupedRecommendations = dedupeRecommendations(allRecommendations);
      const verifiedRecommendationBundle = verifyRecommendationEvidence(
        dedupedRecommendations,
        validEvidenceIds,
      );
      const finalizedRecommendationBundle = requireLiveAi
        ? verifyRecommendationEvidence(
          verifiedRecommendationBundle.recommendations.filter(
            (rec: any) => rec.verification_status !== "unverified",
          ),
          validEvidenceIds,
        )
        : verifiedRecommendationBundle;

      if (
        requireLiveAi &&
        finalizedRecommendationBundle.summary.recommendations_with_evidence <= 0
      ) {
        return res.status(503).json({
          error:
            "Strict live mode rejected output with no evidence-linked recommendations. Retry for a fully grounded run.",
          code: "LIVE_EVIDENCE_QUALITY_REQUIRED",
          request_id: requestId,
        });
      }

      // ── BRAG Validation Gate , single source of truth for scoring ──
      // Every finding (rule engine + AI recommendations) must pass through
      // the BRAG gate to earn a BRAG ID. Only BRAG-validated findings surface
      // to the user. Score is derived purely from validated findings:
      //   0 BRAG findings → score 100 (nothing is wrong)
      //   N findings → score = max(0, 100 − Σ severity_weights)
      let bragValidation: import("@aivis/shared-types").BragValidationResult | null = null;
      try {
        bragValidation = await runBragValidationGate({
          auditId: requestId,
          url: targetUrl,
          evidenceItems: evidenceLedger.items,
          ruleResults,
          aiRecommendations: finalizedRecommendationBundle.recommendations.map((rec: any) => ({
            title: rec.title || '',
            description: rec.description || '',
            priority: rec.priority || 'medium',
            evidence_ids: rec.evidence_ids || [],
            category: rec.category || '',
            implementation: rec.implementation || '',
          })),
          scrapeSummary: {
            word_count: sd.body?.split(/\s+/).length || 0,
            title: sd.title || '',
            meta_description: sd.meta?.description || '',
            json_ld_blocks: sd.structuredData?.raw || [],
          },
        });

        // BRAG-derived score IS the final visibility score , evidence is the single source of truth.
        // The AI-derived score (evidenceAnchoredScore) is kept for diagnostics only.
        if (bragValidation) {
          finalVisibilityScore = Math.round(bragValidation.derived_score);
          // Re-apply rule engine hard blocker cap: BRAG's severity-deduction model can produce a
          // higher score than the deterministic rule engine cap (e.g. AI crawlers blocked → cap 40).
          // The rule engine is more conservative and must win when it asserts a hard cap.
          if (ruleSnapshot.scoreCap !== null && finalVisibilityScore > ruleSnapshot.scoreCap) {
            console.warn(
              `[${requestId}] BRAG score (${finalVisibilityScore}) exceeds rule engine hard cap (${ruleSnapshot.scoreCap}) , clamping`,
            );
            finalVisibilityScore = ruleSnapshot.scoreCap;
          }
          pipelineScoreSource = 'evidence';
        }

        pipelineStages.push({
          stage: 'brag_gate',
          status: 'completed',
          completed_at: new Date().toISOString(),
          item_count: bragValidation.finding_count,
          note: `derived_score=${bragValidation.derived_score}, rejected=${bragValidation.rejected_count}, ledger_len=${bragValidation.cite_ledger.length}`,
        });

        console.log(
          `[${requestId}] BRAG gate: ${bragValidation.finding_count} findings, ${bragValidation.rejected_count} rejected, derived_score=${bragValidation.derived_score}, gate=${bragValidation.gate_version}`,
        );
      } catch (bragErr: unknown) {
        const bragMsg = bragErr instanceof Error ? bragErr.message : String(bragErr);
        console.warn(`[${requestId}] BRAG gate failed (non-fatal, score from AI fallback): ${bragMsg}`);
        pipelineScoreSource = 'ai_fallback';
        pipelineStages.push({
          stage: 'brag_gate',
          status: 'failed',
          note: `BRAG gate error: ${bragMsg.slice(0, 200)}`,
        });
      }

      const seoDiagnostics = computeSeoDiagnostics(
        sd,
        schemaMarkup,
        technicalSignals,
        "url",
      );
      const evidenceFixPlan = buildEvidenceFixPlan(
        seoDiagnostics,
        finalizedRecommendationBundle.recommendations,
        evidenceManifest,
        normalizedTier === "scorefix" ? "thorough" : "standard",
      );
      const citationParityAudit = buildCitationParityAudit({
        url: targetUrl,
        analyzedAt: new Date().toISOString(),
        visibilityScore: finalVisibilityScore,
        categoryGrades,
        recommendations: finalizedRecommendationBundle.recommendations,
        contentHighlights,
        evidenceManifest,
        schemaMarkup,
        contentAnalysis,
        domainIntelligence,
        technicalSignals,
        topicalKeywords: aiAnalysis.topical_keywords || [],
        brandEntities: aiAnalysis.brand_entities || [],
        goalAlignment,
        recommendationEvidenceSummary: finalizedRecommendationBundle.summary,
      });
      const railEvidenceAudit = buildRailEvidenceAudit({
        sourceType: "url",
        evidenceManifest,
        contentAnalysis,
        schemaMarkup,
        domainIntelligence,
        technicalSignals,
        recommendationEvidenceSummary: finalizedRecommendationBundle.summary,
        evidenceFixPlan: evidenceFixPlan,
        citationParityAudit: citationParityAudit,
      });
      const strictRubric = buildStrictRubricSystem({
        sourceType: "url",
        visibilityScore: finalVisibilityScore,
        seoDiagnostics,
        recommendationEvidenceSummary: finalizedRecommendationBundle.summary,
        evidenceFixPlan,
        citationParityAudit,
        railEvidenceAudit,
      });

      const modelScores = deriveModelScores({
        baseScore: finalVisibilityScore,
        categoryGrades,
        pipelineModels: [
          providers[0]?.model,
          tripleCheckResult.ai2_model,
          tripleCheckResult.ai3_model,
        ],
      });

      // ── Hard Guard: score > 0 requires evidence ────────────────────────
      // This invariant prevents the root architectural bug: scoring without evidence.
      const presentEvidenceCount = evidenceLedger.items.filter(
        (e: { status: string }) => e.status === 'present',
      ).length;
      if (finalVisibilityScore > 0 && presentEvidenceCount === 0) {
        console.error(
          `[${requestId}] HARD GUARD VIOLATION: score=${finalVisibilityScore} with 0 evidence items. Forcing score to 0.`,
        );
        finalVisibilityScore = 0;
        pipelineScoreSource = 'hard_guard_zero';
      }

      const normalizedPlatformScores = {
        chatgpt: Math.round(Math.min(100, Math.max(0, rawPlatformScores.chatgpt))),
        perplexity: Math.round(
          Math.min(100, Math.max(0, rawPlatformScores.perplexity)),
        ),
        google_ai: Math.round(
          Math.min(100, Math.max(0, rawPlatformScores.google_ai)),
        ),
        claude: Math.round(Math.min(100, Math.max(0, rawPlatformScores.claude))),
      };

      const strategicBreakdown = buildStrategicBreakdown({
        visibilityScore: finalVisibilityScore,
        aiPlatformScores: normalizedPlatformScores,
        recommendations: finalizedRecommendationBundle.recommendations,
        categoryGrades,
        hasCloudflareBotSignals: Boolean(
          scrapeInfo?.pipeline?.some(
            (step: any) => step?.method === 'cf_browser_run' && step?.attempted,
          ),
        ),
        hasKnowledgeGraphSignals: Boolean(
          Number((domainIntelligence as any)?.entity_clarity_score || 0) > 0 ||
          (aiAnalysis.brand_entities || []).length > 0,
        ),
        hasQueryDemandSignals: Boolean(
          (aiAnalysis.keyword_intelligence || []).length > 0 ||
          (aiAnalysis.topical_keywords || []).length > 0,
        ),
        hasSerpAnswerSignals: Boolean(
          Array.isArray((domainIntelligence as any)?.citation_domains) &&
          (domainIntelligence as any).citation_domains.length > 0,
        ),
        hasTechnicalHealthSignals: Boolean(
          typeof technicalSignals?.status_code === 'number' &&
          technicalSignals.status_code > 0,
        ),
        hasEvidenceFixIssues: (evidenceFixPlan?.issues || []).length > 0,
        hasBragVerification: Boolean((bragValidation as any)?.root_hash),
      });

      const result = attachTruthSignals({
        visibility_score: finalVisibilityScore,
        score_source: pipelineScoreSource,
        ai_platform_scores: normalizedPlatformScores,
        strategic_breakdown: strategicBreakdown,
        ai_model_scores: modelScores,
        recommendations: finalizedRecommendationBundle.recommendations,
        category_grades: categoryGrades,
        content_highlights: contentHighlights,
        audit_version: auditVersion,
        schema_markup: schemaMarkup,
        content_analysis: contentAnalysis,
        javascript_detection: sd.javascriptDetection,
        domain_intelligence: domainIntelligence,
        technical_signals: technicalSignals,
        seo_diagnostics: seoDiagnostics,
        crypto_intelligence: (() => {
          const scan = cryptoScanResult;
          const aiCrypto = aiAnalysis.crypto_intelligence;
          if (scan) {
            return {
              has_crypto_signals:
                scan.has_crypto_signals ||
                aiCrypto?.has_crypto_signals ||
                false,
              summary: scan.summary,
              detected_assets: [
                ...new Set([
                  ...(scan.detected_assets || []),
                  ...(aiCrypto?.detected_assets || []),
                ]),
              ],
              keywords: [
                ...new Set([
                  ...(scan.keywords || []),
                  ...(aiCrypto?.keywords || []),
                ]),
              ],
              wallet_addresses: [
                ...new Set([
                  ...(scan.wallet_addresses || []),
                  ...(aiCrypto?.wallet_addresses || []),
                ]),
              ],
              sentiment: scan.sentiment || aiCrypto?.sentiment || "neutral",
              risk_notes: [
                ...new Set([
                  ...(scan.risk_notes || []),
                  ...(aiCrypto?.risk_notes || []),
                ]),
              ],
              chain_networks: [
                ...new Set([
                  ...(scan.chain_networks || []),
                  ...(aiCrypto?.chain_networks || []),
                ]),
              ],
              onchain_data: scan.onchain_data,
              onchain_enriched: scan.onchain_enriched,
              experimental: true as const,
            };
          }
          return (
            aiCrypto || {
              has_crypto_signals: false,
              summary: "No cryptocurrency-related content detected",
              detected_assets: [],
              keywords: [],
              wallet_addresses: [],
              sentiment: "neutral" as const,
              risk_notes: [],
              chain_networks: [],
              onchain_enriched: false,
              experimental: true as const,
            }
          );
        })(),
        summary:
          aiAnalysis.summary ||
          `Evidence-backed site analysis for AI answers Platform analysis for ${parsedTargetUrl.hostname}`,
        key_takeaways: aiAnalysis.key_takeaways || [],
        topical_keywords: aiAnalysis.topical_keywords || [],
        keyword_intelligence: aiAnalysis.keyword_intelligence || [],
        brand_entities: aiAnalysis.brand_entities || [],
        avs: ruleSnapshot.avs,
        findability_goals: findabilityGoals,
        goal_alignment: {
          coverage: Number(goalAlignment.coverage.toFixed(3)),
          matched_goals: goalAlignment.matched_goals,
          missing_goals: goalAlignment.missing_goals,
          score_adjustment: goalAlignment.score_adjustment,
        },
        content_integrity_scan: contentIntegrityScan,
        evidence_manifest: evidenceManifest,
        citation_reason_codes: citationReasoningSignals.codes,
        citation_reasoning_registry: {
          guides: citationGuideReferences,
        },
        rule_engine: {
          score: ruleSnapshot.finalScore,
          hard_blocker_count: ruleSnapshot.hardBlockerCount,
          score_cap: ruleSnapshot.scoreCap,
          family_scores: ruleSnapshot.familyScores,
          contradiction_count: evidenceLedger.contradictions.length,
          score_version: ruleSnapshot.scoreVersion,
          avs: ruleSnapshot.avs,
        },
        ...(privateExposureScanResult
          ? { private_exposure_scan: privateExposureScanResult }
          : {}),
        ...(threatIntelResult ? { threat_intel: threatIntelResult } : {}),
        url: targetUrl,
        analyzed_at: new Date().toISOString(),
        processing_time_ms: processingTime,
        cached: false,
        scrape_info: scrapeInfo,
        triple_check_enabled: tripleCheckResult.enabled,
        triple_check_summary: {
          ai1_score: ai1Score,
          ai2_adjustment: tripleCheckResult.ai2_adjustment,
          ai2_raw_adjustment: tripleCheckResult.ai2_raw_adjustment,
          ai2_penalty_neutralized: tripleCheckResult.ai2_penalty_neutralized,
          ai2_penalty_reasons:
            tripleCheckResult.ai2_penalty_reasons.length > 0
              ? tripleCheckResult.ai2_penalty_reasons
              : undefined,
          ai3_validated: tripleCheckResult.ai3_validated,
          confidence: tripleCheckResult.confidence,
          ai1_model: providers[0]?.model || "",
          ai2_model: tripleCheckResult.ai2_model || undefined,
          ai3_model: tripleCheckResult.ai3_model || undefined,
          ai2_critique: tripleCheckResult.ai2_critique || undefined,
          ai3_verdict: tripleCheckResult.ai3_verdict || undefined,
          ai2_extra_recommendations:
            tripleCheckResult.ai2_extra_recommendations.length > 0
              ? tripleCheckResult.ai2_extra_recommendations
              : undefined,
          final_score: tripleCheckResult.enabled
            ? tripleCheckResult.final_score
            : undefined,
          ai3_recommended_score: tripleCheckResult.enabled
            ? tripleCheckResult.ai3_recommended_score
            : undefined,
        },
        // Model provenance tracking for audit transparency
        modelProvenance: {
          observer: ai1Provenance,
          alignment: ai1Provenance, // AI1 is used for alignment tier
          signal: ai1Provenance, // AI1 is used for signal tier
        },
        model_count: tripleCheckResult.enabled ? 3 : providerCount,
        ...(scrapeWarning ? { scrape_warning: scrapeWarning } : {}),
        recommendation_evidence_summary: finalizedRecommendationBundle.summary,
        analysis_integrity: buildAnalysisIntegrity({
          mode: "live",
          evidenceManifest,
          modelCount: tripleCheckResult.enabled ? 3 : providerCount,
          tripleCheckEnabled: tripleCheckResult.enabled,
          normalizedTargetUrl: targetUrl,
          recommendationEvidenceSummary: finalizedRecommendationBundle.summary,
          warnings: [scrapeWarning || ""].filter(Boolean),
        }),
        evidence_fix_plan: evidenceFixPlan,
        citation_parity_audit: citationParityAudit,
        rail_evidence_audit: railEvidenceAudit,
        strict_rubric: strictRubric,
        cache_tier: normalizedRequestTier,
        pipeline_mode: "live_ai",
        ...(bragValidation ? { brag_validation: bragValidation } : {}),
        pipeline_state: (() => {
          pipelineStages.push({
            stage: 'finalize',
            status: 'completed',
            completed_at: new Date().toISOString(),
          });
          return {
            stages: pipelineStages,
            completed: true,
            score_source: pipelineScoreSource,
            total_ms: new Date().getTime() - startTime,
          };
        })(),
        ...(llmReadabilityResult
          ? { llm_readability: llmReadabilityResult }
          : {}),
        ...(sd.ocrData && sd.ocrData.images.length > 0
          ? {
            ocr_validation: {
              images_processed: sd.ocrData.images.length,
              total_ocr_words: sd.ocrData.totalOcrWords,
              processing_time_ms: sd.ocrData.processingTimeMs,
              cross_check: ocrValidationResult.crossCheck
                ? {
                  evidence_quality:
                    ocrValidationResult.crossCheck.evidence_quality,
                  scrape_coverage_ratio:
                    ocrValidationResult.crossCheck.scrape_coverage_ratio,
                  recommendation:
                    ocrValidationResult.crossCheck.recommendation,
                }
                : null,
              fallback_applied: ocrFallbackApplied,
              context_alts: sd.ocrData.images
                .filter((img) => !img.alt && img.contextAlt)
                .map((img) => ({
                  src: img.src,
                  suggested_alt: img.contextAlt,
                }))
                .slice(0, 10),
            },
          }
          : {}),
      });

      (result as Record<string, unknown>).google_schema_compliance =
        computeGoogleSchemaComplianceFromResult(result as Record<string, unknown>);

      const liveCreditCharge = await consumeAuditCreditsOrThrow();
      if (liveCreditCharge) {
        (result as any).credit_charge = liveCreditCharge;
      }

      emitProgress(requestId, "compile", 90);
      emitProgress(requestId, "finalize", 95);
      emitProgress(requestId, "complete", 100);

      // Insert audit record BEFORE sending response so audit_id reaches the client
      let dbAuditId: string | null = null;
      try {
        const userId = (req as any).user?.id;
        const workspaceId = req.workspace?.id;
        if (userId) {
          dbAuditId = await persistAuditRecord({
            userId,
            workspaceId,
            url: targetUrl,
            visibilityScore: result.visibility_score,
            result: result as Record<string, unknown>,
            tierAtAnalysis: normalizedRequestTier,
          });

          // Enrich trace context with audit_id for observability (Law 6)
          if (dbAuditId) {
            enrichTraceContext({ audit_id: dbAuditId, tenant_id: userId });
          }

          const autoSeedCandidates = discoverHighIntentMonitoringUrlsFromScrape(sd, targetUrl);
          if (autoSeedCandidates.length > 0 && workspaceId) {
            const autoSeedOutcome = await autoSeedScheduledRescans({
              userId: String(userId),
              workspaceId: String(workspaceId),
              tier: normalizedRequestTier,
              urls: autoSeedCandidates,
              preferredFrequency: 'weekly',
            });

            (result as any).monitoring_automation = {
              auto_seed_attempted: autoSeedOutcome.attempted,
              auto_seed_inserted: autoSeedOutcome.inserted,
              auto_seed_skipped: autoSeedOutcome.skipped,
              scheduled_urls: autoSeedOutcome.scheduledUrls,
              reason: autoSeedOutcome.reason,
            };
          }
        }
      } catch (preInsertErr: any) {
        console.error(
          `[${requestId}] AUDIT PERSIST FAILED - audit will not be shareable:`,
          preInsertErr?.message,
          preInsertErr?.stack?.split("\n").slice(0, 3).join(" | "),
        );
      }

      // ── Auto-competitor detection ────────────────────────────────────────────
      let competitorHint: Record<string, unknown> | null = null;
      try {
        const hintUser = (req as any).user as
          | import("./models/User.js").User
          | undefined;
        if (hintUser?.id) {
          const userWebsite = String(hintUser.website || "").trim();
          const profileComplete = Boolean(userWebsite);

          // Extract domain from analyzed URL
          let analyzedDomain = "";
          try {
            analyzedDomain = new URL(targetUrl).hostname
              .replace(/^www\./, "")
              .toLowerCase();
          } catch {
            /* skip */
          }

          let userDomain = "";
          if (userWebsite) {
            try {
              const candidate = /^https?:\/\//i.test(userWebsite)
                ? userWebsite
                : `https://${userWebsite}`;
              userDomain = new URL(candidate).hostname
                .replace(/^www\./, "")
                .toLowerCase();
            } catch {
              /* skip */
            }
          }

          // Don't flag the user's own site as a competitor
          // Check domain match AND brand name match to catch same-brand different TLDs
          const userEntityFp = await getEntityFingerprint(hintUser.id).catch(
            () => null,
          );
          const userBrandName = userEntityFp?.brand_name?.toLowerCase() || "";
          const domainBase = userDomain.replace(/\.[^.]+$/, ""); // strip TLD for fuzzy match
          const analyzedBase = analyzedDomain.replace(/\.[^.]+$/, "");
          const isSelf =
            (userDomain && analyzedDomain && userDomain === analyzedDomain) ||
            (domainBase && analyzedBase && domainBase === analyzedBase); // same brand, different TLD

          if (!isSelf && analyzedDomain && profileComplete) {
            const pool = getPool();

            // Check if already tracked
            const { rows: existingComp } = await pool.query(
              `SELECT id FROM competitor_tracking WHERE user_id = $1 AND competitor_url ILIKE $2 LIMIT 1`,
              [hintUser.id, `%${analyzedDomain}%`],
            );
            const alreadyTracked = existingComp.length > 0;

            // Compare topical keywords between user's last audit and this audit
            const topicalKeywords: string[] = Array.isArray(
              (result as any).topical_keywords,
            )
              ? (result as any).topical_keywords
              : [];
            const brandEntities: string[] = Array.isArray(
              (result as any).brand_entities,
            )
              ? (result as any).brand_entities
              : [];

            // Get user's own latest audit keywords for comparison
            let userKeywords: string[] = [];
            try {
              const { rows: userAudit } = await pool.query(
                `SELECT result->'topical_keywords' AS keywords FROM audits
               WHERE user_id = $1 AND url ILIKE $2
               ORDER BY created_at DESC LIMIT 1`,
                [hintUser.id, `%${userDomain}%`],
              );
              if (
                userAudit[0]?.keywords &&
                Array.isArray(userAudit[0].keywords)
              ) {
                userKeywords = userAudit[0].keywords.map((k: unknown) =>
                  String(k).toLowerCase(),
                );
              }
            } catch {
              /* non-fatal */
            }

            // Find shared signals , use word-boundary matching and exclude own brand
            const analyzedKeywordsLower = topicalKeywords.map((k) =>
              k.toLowerCase(),
            );
            const sharedKeywords = userKeywords.filter((k) =>
              analyzedKeywordsLower.includes(k),
            );
            const validUserKeywords = userKeywords.filter(
              (k) => k && typeof k === "string",
            );
            const sharedBrands = brandEntities.filter((b) => {
              if (!b || typeof b !== "string") return false;
              const bLow = b.toLowerCase();
              // Skip the user's own brand name , not a competitor signal
              if (
                userBrandName &&
                (bLow === userBrandName ||
                  textMentionsBrand(bLow, userBrandName) ||
                  textMentionsBrand(userBrandName, bLow))
              ) {
                return false;
              }
              // Use word-boundary matching instead of substring includes()
              return validUserKeywords.some((uk) =>
                textMentionsBrand(uk, bLow),
              );
            });
            const sharedSignals = [
              ...new Set([...sharedKeywords, ...sharedBrands]),
            ].slice(0, 8);

            // Determine if potential competitor: at least 2 shared signals OR same niche keywords overlap >20%
            const overlapRatio =
              userKeywords.length > 0
                ? sharedKeywords.length / userKeywords.length
                : 0;
            const isPotentialCompetitor =
              sharedSignals.length >= 2 || overlapRatio >= 0.2;

            if (isPotentialCompetitor || !alreadyTracked) {
              const matchReasons: string[] = [];
              if (sharedKeywords.length >= 2)
                matchReasons.push(
                  `${sharedKeywords.length} shared topical keywords`,
                );
              if (overlapRatio >= 0.2)
                matchReasons.push(
                  `${Math.round(overlapRatio * 100)}% keyword overlap with your site`,
                );
              if (sharedBrands.length > 0)
                matchReasons.push(`Shared brand/entity signals`);

              if (isPotentialCompetitor) {
                competitorHint = {
                  is_potential_competitor: true,
                  match_reasons: matchReasons,
                  user_website: userWebsite,
                  analyzed_domain: analyzedDomain,
                  shared_signals: sharedSignals,
                  already_tracked: alreadyTracked,
                  profile_complete: true,
                };
              }
            }
          } else if (!profileComplete && analyzedDomain) {
            // User has no website in profile - nudge them
            competitorHint = {
              is_potential_competitor: false,
              match_reasons: [],
              user_website: "",
              analyzed_domain: analyzedDomain,
              shared_signals: [],
              already_tracked: false,
              profile_complete: false,
            };
          }
        }
      } catch (hintErr: any) {
        // Non-fatal - competitor hint is a nice-to-have
        console.warn(
          `[${requestId}] Competitor hint detection failed (non-fatal):`,
          hintErr?.message,
        );
      }

      // ── Platform benchmark comparison ──────────────────────────────────────
      let platformBenchmark: {
        global_avg: number;
        total_audits: number;
        percentile: number;
      } | null = null;
      try {
        const pool = getPool();
        // UNION audits + historical analysis_cache to include all platform data
        const { rows: benchRows } = await pool.query(
          `WITH all_audits AS (
           SELECT visibility_score FROM audits WHERE visibility_score IS NOT NULL
           UNION ALL
           SELECT (result->>'visibility_score')::int AS visibility_score
           FROM analysis_cache
           WHERE result->>'visibility_score' IS NOT NULL
             AND url NOT IN (SELECT DISTINCT url FROM audits WHERE visibility_score IS NOT NULL)
         )
         SELECT
           COUNT(*)::int AS total_audits,
           ROUND(AVG(visibility_score))::int AS global_avg,
           (SELECT COUNT(*)::int FROM all_audits WHERE visibility_score <= $1) AS below_count
         FROM all_audits`,
          [finalVisibilityScore],
        );
        if (benchRows[0] && benchRows[0].total_audits > 0) {
          const total = benchRows[0].total_audits;
          const belowCount = benchRows[0].below_count || 0;
          platformBenchmark = {
            global_avg: benchRows[0].global_avg || 0,
            total_audits: total,
            percentile: Math.min(99, Math.round((belowCount / total) * 100)),
          };
        }
      } catch (benchErr: any) {
        // Non-fatal - benchmark is a nice-to-have
        console.warn(
          `[${requestId}] Platform benchmark query failed (non-fatal):`,
          benchErr?.message,
        );
      }

      // ── Text summary narrative (tier-gated) ──────────────────────────────────
      const textSummaryDepth = getTextSummaryDepth(
        normalizedRequestTier as CanonicalTier,
      );
      const textSummary = generateTextSummary(result as any, textSummaryDepth);

      // ── NIST AI RMF Trustworthiness Profile (tier >= alignment) ──────────────
      const nistRmfProfile = computeNistRmfProfile(
        result as Record<string, any>,
        normalizedRequestTier as CanonicalTier,
      );

      const fullPayload = {
        ...result,
        request_id: requestId,
        ...(meteringDegraded ? { metering_degraded: true } : {}),
        ...(dbAuditId ? { audit_id: dbAuditId } : {}),
        ...(!dbAuditId ? { _persist_warning: "audit_not_saved" } : {}),
        ...(competitorHint ? { competitor_hint: competitorHint } : {}),
        ...(platformBenchmark ? { platform_benchmark: platformBenchmark } : {}),
        ...(nistRmfProfile ? { nist_rmf_profile: nistRmfProfile } : {}),
        text_summary: textSummary,
      };

      // ── Build response with causal context + voice-specific explanations ────────
      const audience = inferAudienceRole((req as any).user?.tier);
      const enrichedResponse = buildAuditApiResponse(fullPayload, 'full', false, audience);

      // Merge enriched response with tier-stripped payload
      const responsePayload = {
        ...applyTierResultStripping(enrichedResponse, normalizedRequestTier),
        // Preserve causal context and voice explanations even after tier stripping
        causal_context: enrichedResponse.causalContext,
        voice_explanations: enrichedResponse.voiceExplanations,
      };
      res.json(responsePayload);

      // ── Fire telemetry probes (non-blocking) ───────────────────────────────
      // After audit completes successfully, record presence/persistence telemetry
      (async () => {
        try {
          // Extract target entities from the audit result
          const targetEntities = [
            (result as any).url || '',
            ...(Array.isArray((result as any).brand_entities) ? ((result as any).brand_entities as string[]) : []),
          ].filter(Boolean);

          if (targetEntities.length > 0) {
            await graphRAGTelemetryService.runFullAudit(
              targetUrl,
              targetEntities,
              requestId,
            );
            console.log(`[GraphRAGTelemetry] Probes fired for audit ${requestId}`);
          }
        } catch (telemetryErr: any) {
          console.warn(
            `[GraphRAGTelemetry] Probe firing failed (non-fatal) for audit ${requestId}:`,
            telemetryErr?.message,
          );
        }
      })();

      // Fire audit-complete notification (non-blocking)
      {
        const notifUserId = String((req as any).user?.id || "");
        if (notifUserId) {
          createUserNotification({
            userId: notifUserId,
            eventType: "audit_completed",
            title: "Audit Complete",
            message: `${parsedTargetUrl.hostname} scored ${result.visibility_score}%`,
            metadata: {
              url: targetUrl,
              score: result.visibility_score,
              auditId: dbAuditId,
              requestId,
            },
          }).catch(() => { });
        }
      }

      if (!result.scrape_warning) {
        AnalysisCacheService.set(cacheKey, result as any).catch((e: any) =>
          console.error(`[${requestId}] Cache write failed:`, e?.message),
        );
      }

      // Ledger: record score + completion (fire-and-forget, after response is sent)
      fireLedgerEvent(ledger.scoreComputed({
        score: result.visibility_score,
        visibilityIndex: typeof (result as any).visibility_index === 'number'
          ? (result as any).visibility_index
          : undefined,
        referenceGuides: citationGuideReferenceIds,
      }));
      fireLedgerEvent(ledger.completed({ score: result.visibility_score }));
      // Prime the snapshot cache in background
      ledger.snapshot().catch(() => { });

      (async () => {
        try {
          const userId = (req as any).user?.id;
          const workspaceId = req.workspace?.id;
          if (userId && dbAuditId) {
            const pool = getPool();
            const auditInsert = { rows: [{ id: dbAuditId }] }; // already inserted before res.json
            settleReferralCreditsIfEligible(userId).catch((err: any) => {
              console.error(
                `[${requestId}] Referral settlement after audit failed:`,
                err?.message || err,
              );
            });
            const auditId = auditInsert.rows[0]?.id;
            if (auditId) {
              await pool.query(
                `UPDATE competitor_tracking
               SET latest_audit_id = $1, latest_score = $2, updated_at = NOW()
               WHERE user_id = $3
                 AND lower(regexp_replace(regexp_replace(competitor_url, '^https?://(www\\.)?', ''), '/+$', ''))
                   = lower(regexp_replace(regexp_replace($4, '^https?://(www\\.)?', ''), '/+$', ''))`,
                [auditId, result.visibility_score, userId, targetUrl],
              );
              // Dispatch webhooks for audit.completed
              if (workspaceId) {
                dispatchWebhooks(userId, workspaceId, "audit.completed", {
                  audit_id: auditId,
                  url: targetUrl,
                  visibility_score: result.visibility_score,
                  model_count: result.model_count || 1,
                }).catch((e: any) =>
                  console.warn(
                    `[${requestId}] Webhook dispatch failed:`,
                    e?.message,
                  ),
                );

                dispatchAuditReportDeliveries({
                  userId,
                  workspaceId,
                  auditId,
                  url: targetUrl,
                  result,
                  ownerTier: (req as any).user?.tier || "observer",
                }).catch((e: any) =>
                  console.warn(
                    `[${requestId}] Report delivery failed:`,
                    e?.message,
                  ),
                );
              }

              fireMeasurementEvent("audit_completed", req, {
                source: "live_analyze",
                workspace_id: String(workspaceId || ""),
                visibility_score: result.visibility_score,
                model_count: result.model_count || 1,
                has_scrape_warning: Boolean(result.scrape_warning),
              });

              trackEvent(
                "audit_completed",
                {
                  source: "live_analyze",
                  requestId,
                  workspaceId: String(workspaceId || ""),
                  visibilityScore: Number(result.visibility_score || 0),
                  modelCount: Number(result.model_count || 1),
                },
                String((req as any).user?.id || ""),
              );
            }
          }

          // ── Background niche ranking (fire-and-forget, no response delay) ──
          const rankingApiKey =
            process.env.OPEN_ROUTER_API_KEY ||
            process.env.OPEN_ROUTER_API_KEY ||
            null;
          const userTier = ((req as any).user?.tier || "observer") as string;
          const canRank =
            rankingApiKey &&
            (userTier === "signal" ||
              userTier === "scorefix" ||
              userTier === "alignment" ||
              userTier === "starter" ||
              userTier === "agency");
          if (canRank) {
            const brandEntities: string[] = Array.isArray(
              (result as any).brand_entities,
            )
              ? (result as any).brand_entities
              : [];
            const topicalKeywords: string[] = Array.isArray(
              (result as any).topical_keywords,
            )
              ? (result as any).topical_keywords
              : [];
            const brandName =
              String(brandEntities[0] || "").trim() ||
              (() => {
                try {
                  return (
                    new URL(targetUrl).hostname
                      .replace(/^www\./, "")
                      .split(".")[0] || ""
                  );
                } catch {
                  return "";
                }
              })();
            const nicheKeywords = topicalKeywords.slice(0, 10);
            const niche =
              nicheKeywords.slice(0, 3).join(", ") ||
              "SaaS tools and online software";
            if (brandName) {
              backgroundWithTimeout(
                `niche-ranking:${requestId}`,
                runNicheRanking({
                  targetUrl,
                  brandName,
                  niche,
                  nicheKeywords,
                  apiKey: rankingApiKey!,
                  userId,
                }),
              );
            }
          }

          // ── Background deterministic audit layer (fire-and-forget) ──
          if (dbAuditId && scraped) {
            const traceCtx = getTraceContext();
            backgroundWithTimeout(
              `deterministic:${requestId}`,
              (async () => {
                // Run within the original request's trace context (Law 6)
                return runWithTraceContext(traceCtx || {
                  trace_id: requestId,
                  span_id: randomUUID(),
                  audit_id: dbAuditId,
                  tenant_id: userId,
                  started_at: new Date().toISOString(),
                }, async () => {
                  const deterministicResult = await runDeterministicAuditLayer(dbAuditId, userId, scraped);
                  if (deterministicResult) {
                    const additions =
                      buildDeterministicResponseAdditions(deterministicResult);
                    await attachDeterministicToAudit(
                      dbAuditId!,
                      additions,
                    ).catch((e: any) => {
                      console.warn(
                        `[${requestId}] Deterministic attach failed (non-fatal):`,
                        e?.message,
                      );
                    });
                  }
                });
              })(),
            );
          }

          // ── Background SSFR evidence + rule engine + fixpack generation ──
          if (dbAuditId && scraped) {
            const traceCtx = getTraceContext();
            backgroundWithTimeout(
              `ssfr:${requestId}`,
              (async () => {
                return runWithTraceContext(traceCtx || {
                  trace_id: requestId,
                  span_id: randomUUID(),
                  audit_id: dbAuditId,
                  tenant_id: userId,
                  started_at: new Date().toISOString(),
                }, async () => {
                  const ssfrEvidence = extractEvidenceFromScrape(scraped);
                  const enriched = enrichEvidenceFromAnalysis(
                    ssfrEvidence,
                    result as any,
                  );
                  const ruleResults = evaluateSSFRRules(enriched);
                  const fixpacks = generateFixpacks(
                    ruleResults,
                    enriched,
                    targetUrl,
                  );
                  const pool = getPool();
                  await persistSSFRResults(
                    pool,
                    dbAuditId!,
                    enriched,
                    ruleResults,
                    fixpacks,
                  );
                  const summary = buildSSFRSummary(ruleResults);
                  console.log(
                    `[${requestId}] SSFR pipeline complete: ${summary.passed_rules}/${summary.total_rules} rules passed, ${fixpacks.length} fixpacks, cap=${summary.effective_score_cap ?? "none"}`,
                  );
                });
              })(),
            );
          }

          // ── Background Python deep analysis + cryptographic evidence ledger ──
          if (dbAuditId && scraped) {
            const traceCtx = getTraceContext();

            // Persist rule engine results + score snapshot (fire-and-forget)
            backgroundWithTimeout(
              `rule-engine:${requestId}`,
              (async () => {
                return runWithTraceContext(traceCtx || {
                  trace_id: requestId,
                  span_id: randomUUID(),
                  audit_id: dbAuditId,
                  tenant_id: userId,
                  started_at: new Date().toISOString(),
                }, async () => {
                  await persistRuleResults(dbAuditId!, ruleResults, userId);
                  await persistScoreSnapshot(
                    dbAuditId!,
                    userId,
                    targetUrl,
                    ruleSnapshot,
                    undefined,
                  );
                  console.log(
                    `[${requestId}] Rule engine persisted: score=${ruleSnapshot.finalScore}, blockers=${ruleSnapshot.hardBlockerCount}, cap=${ruleSnapshot.scoreCap ?? "none"}`,
                  );
                });
              })(),
            );

            // ── Persist BRAG validation trail + cite ledger (fire-and-forget) ──
            if (bragValidation && bragValidation.finding_count > 0) {
              backgroundWithTimeout(
                `brag-trail:${requestId}`,
                (async () => {
                  return runWithTraceContext(traceCtx || {
                    trace_id: requestId,
                    span_id: randomUUID(),
                    audit_id: dbAuditId,
                    tenant_id: userId,
                    started_at: new Date().toISOString(),
                  }, async () => {
                    const pool = getPool();
                    await persistBragTrail(pool, dbAuditId!, bragValidation!);
                    await persistCiteLedger(pool, dbAuditId!, bragValidation!.cite_ledger);
                    console.log(
                      `[${requestId}] BRAG trail persisted: ${bragValidation!.finding_count} findings, root_hash=${bragValidation!.root_hash.slice(0, 12)}…`,
                    );
                  });
                })(),
              );
            }

            // ── Cite Ledger Pipeline: entity resolution + drift tracking ──
            {
              const domain = (() => { try { return new URL(targetUrl).hostname; } catch { return targetUrl; } })();
              backgroundWithTimeout(
                `cite-ledger:${requestId}`,
                runWithTraceContext(traceCtx || {
                  trace_id: requestId,
                  span_id: randomUUID(),
                  audit_id: dbAuditId,
                  tenant_id: userId,
                  started_at: new Date().toISOString(),
                }, () => runCiteLedgerPipeline({
                  userId,
                  domain,
                  url: targetUrl,
                  auditRunId: dbAuditId!,
                  score: finalVisibilityScore,
                  evidenceCount: presentEvidenceCount,
                  scoreSource: pipelineScoreSource,
                })),
              );
            }

            // ── Answer Presence Pipeline: identity → queries → evidence → gaps ──
            // Fire-and-forget: attaches answer_presence to apiResponse
            if (scraped?.data?.html || scraped?.data?.body) {
              const domain = (() => { try { return new URL(targetUrl).hostname; } catch { return targetUrl; } })();
              // Mark answer_presence as pending; set to ready when complete
              (fullPayload as Record<string, unknown>).answer_presence_status = 'pending';
              (fullPayload as Record<string, unknown>).audit_lifecycle = deriveAuditLifecycle(fullPayload);
              const traceCtx = getTraceContext();
              backgroundWithTimeout(
                `answer-presence:${requestId}`,
                (async () => {
                  return runWithTraceContext(traceCtx || {
                    trace_id: requestId,
                    span_id: randomUUID(),
                    audit_id: dbAuditId,
                    tenant_id: userId,
                    started_at: new Date().toISOString(),
                  }, () => runAnswerPresenceAnalysis({
                    url: targetUrl,
                    domain,
                    html: (scraped.data?.html || scraped.data?.body || '') as string,
                    brandName: (fullPayload as Record<string, unknown>)?.brand_entities
                      ? ((fullPayload as Record<string, unknown>).brand_entities as string[])[0]
                      : undefined,
                    scrapeResult: scraped,
                    tier: userTier as 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix',
                    apiKey: (process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '').trim() || undefined,
                    auditId: dbAuditId || undefined,
                  }));
                })().then(async (result) => {
                  (fullPayload as Record<string, unknown>).answer_presence = result;
                  (fullPayload as Record<string, unknown>).answer_presence_status = 'ready';
                  (fullPayload as Record<string, unknown>).audit_lifecycle = {
                    ...deriveAuditLifecycle({ ...fullPayload, answer_presence: result, answer_presence_status: 'ready' }),
                    status: 'ready',
                  };

                  // Attach SPA visibility report if present (invisible instrumentation layer)
                  if ((result as any).spa_visibility_report) {
                    (fullPayload as Record<string, unknown>).spa_visibility_report = (result as any).spa_visibility_report;
                  }

                  // Compute citation divergence: gap between on-page technical
                  // score and actual off-page citation behaviour.
                  try {
                    const divergence = computeCitationDivergence(finalVisibilityScore, result);
                    (fullPayload as Record<string, unknown>).citation_divergence = divergence;
                    if (divergence.direction !== 'aligned') {
                      console.log(
                        `[${requestId}] Citation divergence: ${divergence.direction} delta=${divergence.divergence_delta} ` +
                        `(on_page=${divergence.on_page_score}, off_page=${divergence.off_page_score}, confidence=${divergence.confidence})`,
                      );
                    }
                  } catch (divErr) {
                    console.warn(`[${requestId}] Citation divergence computation failed (non-fatal):`, (divErr as Error)?.message);
                  }

                  if (dbAuditId) {
                    await mergeAuditResultFields(dbAuditId, {
                      answer_presence: result,
                      answer_presence_status: 'ready',
                      audit_lifecycle: (fullPayload as Record<string, unknown>).audit_lifecycle,
                      ...((result as any).spa_visibility_report
                        ? { spa_visibility_report: (result as any).spa_visibility_report }
                        : {}),
                      ...((fullPayload as Record<string, unknown>).citation_divergence
                        ? { citation_divergence: (fullPayload as Record<string, unknown>).citation_divergence }
                        : {}),
                    });
                  }

                  console.log(
                    `[${requestId}] Answer presence: ${result.mentions_found}/${result.queries_tested} queries mentioned, score=${result.answer_presence_score}`,
                  );
                }).catch((err) => {
                  (fullPayload as Record<string, unknown>).answer_presence_status = 'failed';
                  (fullPayload as Record<string, unknown>).audit_lifecycle = {
                    ...deriveAuditLifecycle({ ...fullPayload, answer_presence_status: 'failed' }),
                    status: 'failed',
                  };
                  if (dbAuditId) {
                    mergeAuditResultFields(dbAuditId, {
                      answer_presence_status: 'failed',
                      audit_lifecycle: (fullPayload as Record<string, unknown>).audit_lifecycle,
                    }).catch((persistErr) => {
                      console.warn(`[${requestId}] Answer presence failure status persistence failed:`, persistErr?.message || persistErr);
                    });
                  }
                  console.error(`[${requestId}] Answer presence failed:`, err?.message || err);
                }),
              );
            }

            backgroundWithTimeout(
              `deep-analysis:${requestId}`,
              (async () => {
                const pyAvailable = await isPythonServiceAvailable();
                if (!pyAvailable) return;

                const scrapedText =
                  scraped.data?.body || scraped.data?.html || "";
                const scrapedHeadings = [
                  ...(scraped.data?.headings?.h1 || []),
                  ...(scraped.data?.headings?.h2 || []),
                  ...(scraped.data?.headings?.h3 || []),
                ];

                // Run deep NLP analysis
                const deepResult = await analyzeContentDeep({
                  url: targetUrl,
                  text: scrapedText,
                  title: scraped.data?.title || "",
                  meta_description: scraped.data?.meta?.description || "",
                  headings: scrapedHeadings,
                  json_ld_blocks:
                    scraped.data?.structuredData?.raw?.map((block: any) =>
                      typeof block === "string" ? block : JSON.stringify(block),
                    ) || [],
                });

                if (deepResult) {
                  // Record evidence in cryptographic ledger
                  const evidenceEntries = deepResult.evidence || [];
                  const ledgerResult = await recordEvidenceLedger({
                    audit_id: dbAuditId!,
                    url: targetUrl,
                    evidence_entries: evidenceEntries as Array<
                      Record<string, unknown>
                    >,
                  });

                  // Generate content fingerprint
                  const fingerprint = await generateFingerprint({
                    text: scrapedText,
                    url: targetUrl,
                  });

                  // Persist deep analysis results to audit record
                  const pool = getPool();
                  await pool.query(
                    `UPDATE audits SET result = jsonb_set(
                    COALESCE(result, '{}'::jsonb),
                    '{deep_analysis}',
                    $1::jsonb
                  ) WHERE id = $2`,
                    [
                      JSON.stringify({
                        nlp: deepResult,
                        evidence_ledger: ledgerResult
                          ? {
                            root_hash: ledgerResult.root_hash,
                            entry_count: ledgerResult.entry_count,
                          }
                          : null,
                        content_fingerprint: fingerprint
                          ? {
                            fingerprint: fingerprint.fingerprint,
                            method: fingerprint.method,
                          }
                          : null,
                        enriched_at: new Date().toISOString(),
                      }),
                      dbAuditId!,
                    ],
                  );

                  console.log(
                    `[${requestId}] Python deep analysis complete: readability=${deepResult.readability?.reading_level}, entities=${deepResult.entities?.total_entity_count}, ledger_root=${ledgerResult?.root_hash?.slice(0, 12) ?? "none"}`,
                  );
                }
              })(),
            );
          }
        } catch (auditErr: any) {
          console.error(
            `[${requestId}] Failed to store audit trail:`,
            auditErr.message,
          );
        }
      })();

      return;
    } catch (err: any) {
      console.error(`[${requestId}] Analysis error:`, err);
      trackEvent(
        "audit_failed",
        {
          source: "live_analyze",
          requestId,
          path: "/api/analyze",
          error: String(err?.message || "Analysis failed"),
        },
        String((req as any).user?.id || ""),
      );
      if (process.env.SENTRY_DSN) Sentry.captureException(err);
      appendTimelineEvent(requestId, {
        type: "ERROR",
        stage: "ANALYZE",
        message: String(err?.message || "Analysis failed"),
      });
      const code = err.code || "INTERNAL_ERROR";
      const errMsg = String(err?.message || "");
      const isStrictTripleCheckFailure = errMsg.includes("TRIPLE_CHECK_");
      const status =
        Number(err?.status) ||
        (code === "INVALID_URL" ? 400 : isStrictTripleCheckFailure ? 503 : 500);
      return res.status(status).json({
        error: "Analysis failed. Please try again.",
        code,
        request_id: requestId,
      });
    } finally {
      releaseAnalyzeLock(analyzeLockKey);
    }
  },
);

app.post(
  "/api/analyze/upload",
  authRequired,
  workspaceRequired,
  requireWorkspacePermission("audit:run"),
  tieredRateLimit("analyze"),
  heavyActionLimiter,
  usageGate,
  incrementUsage,
  async (req: Request, res: Response) => {
    const startTime = new Date().getTime();
    const requestId =
      ((req.body as any)?.requestId as string) ||
      (req.headers["x-request-id"] as string) ||
      `req_${new Date().getTime()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;

    // An upload that ends in an error response did not produce an audit, so give
    // back the usage that incrementUsage metered for it. Runs once per response.
    res.on("finish", () => {
      if (res.statusCode < 400) return;
      void refundSyntheticAuditUsage({
        userId: String((req as any).user?.id || (req as any).userId || "") || null,
        requestId,
        kind: "processing_failed",
        dailyIncrements: Number(req.usageDailyIncrements || 0),
        reservationId: req.usageReservationId || null,
      }).then((billing) => {
        if (billing.refund_errors?.length)
          console.error(`[${requestId}] Upload refund incomplete:`, billing.refund_errors);
      });
    });

    req.setTimeout(ANALYZE_ROUTE_TIMEOUT_MS);
    res.setTimeout(ANALYZE_ROUTE_TIMEOUT_MS, () => {
      if (res.headersSent) return;
      return res.status(408).json({
        error: "Upload analysis timed out before completion",
        code: "UPLOAD_ANALYZE_TIMEOUT",
        request_id: requestId,
      });
    });

    try {
      const ownerUserId = String(
        (req as any).user?.id || (req as any).userId || "",
      ).trim();
      if (!ownerUserId) {
        return res.status(401).json({
          error: "Unauthorized",
          code: "NO_USER",
          request_id: requestId,
        });
      }
      auditProgress.set(requestId, {
        step: "initializing",
        percent: 0,
        timeline_seq: 0,
        listeners: new Set(),
        owner_user_id: ownerUserId,
      });
      // Persist ownership metadata in Redis for cross-instance SSE lookups
      const _uploadMetaRedis = getRedis();
      if (_uploadMetaRedis) {
        const _uploadMetaKey = `audit:progress:meta:${requestId}`;
        _uploadMetaRedis.hset(_uploadMetaKey, 'owner_user_id', ownerUserId).catch(() => { });
        _uploadMetaRedis.expire(_uploadMetaKey, 1800).catch(() => { });
      }
      res.setHeader("X-Audit-Request-Id", requestId);

      const userTier = ((req as any).user?.tier || "observer") as
        | CanonicalTier
        | LegacyTier;
      if (!meetsMinimumTier(userTier, "alignment")) {
        logInsufficientTier(req, ownerUserId, "alignment", String(userTier));
        return res.status(403).json({
          error:
            "Document upload analysis requires Alignment, Signal, or Score Fix.",
          code: "TIER_INSUFFICIENT",
          requiredTier: "alignment",
          request_id: requestId,
        });
      }

      const normalizedTier = uiTierFromCanonical(userTier);
      const maxFiles =
        normalizedTier === "scorefix"
          ? MAX_UPLOAD_FILES_BY_TIER.scorefix
          : normalizedTier === "signal"
            ? MAX_UPLOAD_FILES_BY_TIER.signal
            : MAX_UPLOAD_FILES_BY_TIER.alignment;
      const maxBytesPerFile =
        normalizedTier === "scorefix"
          ? 50 * 1024 * 1024
          : normalizedTier === "signal"
            ? 25 * 1024 * 1024
            : 10 * 1024 * 1024;
      const maxTotalBytes =
        normalizedTier === "scorefix"
          ? MAX_UPLOAD_TOTAL_BYTES_BY_TIER.scorefix
          : normalizedTier === "signal"
            ? MAX_UPLOAD_TOTAL_BYTES_BY_TIER.signal
            : MAX_UPLOAD_TOTAL_BYTES_BY_TIER.alignment;

      const body = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        content?: string;
        encoding?: UploadEncoding;
        files?: UploadPayloadFile[];
      };

      const incomingFiles = Array.isArray(body.files)
        ? body.files
        : [
          {
            fileName: body.fileName,
            mimeType: body.mimeType,
            content: body.content,
            encoding: body.encoding,
          },
        ];

      const validIncomingFiles = incomingFiles.filter(
        (entry) =>
          entry &&
          typeof entry.fileName === "string" &&
          typeof entry.mimeType === "string" &&
          typeof entry.content === "string",
      );

      if (validIncomingFiles.length === 0) {
        logMalformedPayload(req, ownerUserId, "Missing files payload", {
          route: "/api/analyze/upload",
        });
        return res.status(400).json({
          error:
            "Missing files payload. Provide fileName, mimeType, and content.",
          code: "INVALID_UPLOAD_PAYLOAD",
          request_id: requestId,
        });
      }

      if (validIncomingFiles.length > maxFiles) {
        logInvalidUpload(
          req,
          ownerUserId,
          "upload batch exceeds tier file limit",
          {
            route: "/api/analyze/upload",
            tier: normalizedTier,
            maxFiles,
            receivedFiles: validIncomingFiles.length,
          },
        );
        return res.status(400).json({
          error: `Too many files in one upload. ${normalizedTier === "scorefix" ? "Score Fix" : normalizedTier === "signal" ? "Signal" : "Alignment"} allows up to ${maxFiles} files per request.`,
          code: "UPLOAD_FILE_COUNT_EXCEEDED",
          request_id: requestId,
        });
      }

      const parsedFiles: ParsedUploadFile[] = [];
      let totalByteSize = 0;

      for (const item of validIncomingFiles) {
        const fileName = String(item.fileName || "").trim();
        const mimeType = String(item.mimeType || "")
          .trim()
          .toLowerCase();
        const content = typeof item.content === "string" ? item.content : "";
        const encoding: UploadEncoding =
          item.encoding === "base64" ? "base64" : "utf8";

        if (!fileName || !mimeType || !content) {
          logMalformedPayload(
            req,
            ownerUserId,
            "Missing upload file metadata",
            { fileName, mimeType, route: "/api/analyze/upload" },
          );
          return res.status(400).json({
            error:
              "Each uploaded file requires fileName, mimeType, and content.",
            code: "INVALID_UPLOAD_PAYLOAD",
            request_id: requestId,
          });
        }

        const uploadKind = resolveUploadKind(fileName, mimeType);
        if (!uploadKind) {
          logInvalidUpload(req, ownerUserId, "unsupported upload media type", {
            fileName,
            mimeType,
            route: "/api/analyze/upload",
          });
          return res.status(415).json({
            error:
              "Unsupported file type. Supported: docs and source files (.txt, .md, .html, .pdf, .docx, .png, .jpg, .jpeg, .webp, .js, .ts, .py, .php, .css, .json, etc.)",
            code: "UNSUPPORTED_MEDIA_TYPE",
            request_id: requestId,
          });
        }

        const rawContent = decodeUploadContent(content, encoding);
        const decodedContent = rawContent.toString("utf8");
        const byteSize = rawContent.byteLength;

        if (byteSize > maxBytesPerFile) {
          logInvalidUpload(
            req,
            ownerUserId,
            "upload file exceeds tier size limit",
            {
              fileName,
              mimeType,
              byteSize,
              maxBytesPerFile,
              route: "/api/analyze/upload",
            },
          );
          return res.status(413).json({
            error: `${fileName} exceeds per-file size limit (${Math.floor(maxBytesPerFile / 1024 / 1024)}MB).`,
            code: "FILE_TOO_LARGE",
            request_id: requestId,
          });
        }

        totalByteSize += byteSize;
        parsedFiles.push({
          fileName,
          mimeType,
          uploadKind,
          rawContent,
          decodedContent,
          byteSize,
        });
      }

      if (totalByteSize > maxTotalBytes) {
        logInvalidUpload(
          req,
          ownerUserId,
          "combined upload exceeds request size limit",
          {
            totalByteSize,
            maxTotalBytes,
            fileCount: parsedFiles.length,
            route: "/api/analyze/upload",
          },
        );
        return res.status(413).json({
          error: `Combined upload size exceeds request limit (${Math.floor(maxTotalBytes / 1024 / 1024)}MB total).`,
          code: "UPLOAD_TOTAL_TOO_LARGE",
          request_id: requestId,
        });
      }

      emitProgress(requestId, "extract", 20);
      const extractedByFile: Array<
        ParsedUploadFile & { extracted: UploadExtractedData }
      > = [];

      for (const parsedFile of parsedFiles) {
        try {
          const extracted = await extractUploadData(
            parsedFile.fileName,
            parsedFile.uploadKind,
            parsedFile.decodedContent,
            parsedFile.rawContent,
          );
          extractedByFile.push({ ...parsedFile, extracted });
        } catch (parseErr: any) {
          return res.status(422).json({
            error:
              parseErr?.message ||
              `Failed to parse uploaded file ${parsedFile.fileName}`,
            code: "UPLOAD_PARSE_FAILED",
            request_id: requestId,
          });
        }
      }

      if (parsedFiles.length === 1) {
        const primary = parsedFiles[0];
        const parsedAuditPayload = tryParseUploadedAuditPayload(primary.decodedContent);
        if (parsedAuditPayload) {
          const importedAuditUrl =
            typeof parsedAuditPayload.url === "string" && parsedAuditPayload.url.trim()
              ? parsedAuditPayload.url
              : `upload://${encodeURIComponent(primary.fileName || "imported-audit.json")}`;
          const importedAuditResponse = {
            ...parsedAuditPayload,
            source_type: "upload" as const,
            upload_analysis_mode: "audit_import",
            upload_content_type: "json",
            upload_analysis_reasons: ["Imported precomputed audit JSON payload"],
            url: importedAuditUrl,
            analyzed_at:
              typeof parsedAuditPayload.analyzed_at === "string" &&
                parsedAuditPayload.analyzed_at.trim()
                ? parsedAuditPayload.analyzed_at
                : new Date().toISOString(),
            request_id: requestId,
          };
          emitProgress(requestId, "complete", 100);
          return res.json(importedAuditResponse);
        }
      }

      const primaryFileName = parsedFiles[0]?.fileName || "uploaded-document";
      const syntheticUrl =
        parsedFiles.length === 1
          ? `upload://${encodeURIComponent(primaryFileName)}`
          : `upload://batch-${requestId}`;
      const sd = mergeUploadData(
        extractedByFile.map((f) => f.extracted),
        parsedFiles.length === 1
          ? primaryFileName
          : `${parsedFiles.length} uploaded files`,
      );

      const apiKey = getServerApiKey();
      if (!apiKey) {
        return res.status(503).json({
          error: "AI provider unavailable: key not configured",
          code: "AI_PROVIDER_UNAVAILABLE",
          request_id: requestId,
        });
      }

      emitProgress(requestId, "schema", 35);
      const schemaMarkup = {
        json_ld_count: 0,
        has_organization_schema: false,
        has_faq_schema: false,
        schema_types: [] as string[],
      };

      for (const file of extractedByFile) {
        if (file.uploadKind !== "html" || !file.extracted.html) continue;
        const fileSchema = extractSchemaSignalsFromHtml(file.extracted.html);
        schemaMarkup.json_ld_count += fileSchema.json_ld_count;
        schemaMarkup.has_organization_schema =
          schemaMarkup.has_organization_schema ||
          fileSchema.has_organization_schema;
        schemaMarkup.has_faq_schema =
          schemaMarkup.has_faq_schema || fileSchema.has_faq_schema;
        if (
          Array.isArray(fileSchema.schema_types) &&
          fileSchema.schema_types.length > 0
        ) {
          schemaMarkup.schema_types.push(...fileSchema.schema_types);
        }
      }

      schemaMarkup.schema_types = Array.from(
        new Set(
          schemaMarkup.schema_types
            .map((entry) => String(entry).trim())
            .filter(Boolean),
        ),
      );

      const evidenceBounds = computeEvidenceScores(
        sd,
        schemaMarkup,
        syntheticUrl,
        null,
      );
      const boundsBlock = REQUIRED_CATEGORIES.map(({ label }) => {
        const b = evidenceBounds[label];
        return b
          ? `- ${label}: ${b.floor}–${b.ceiling} (${b.reasons.join("; ")})`
          : `- ${label}: 0–100`;
      }).join("\n");

      const uploadTier = uiTierFromCanonical(userTier);
      // Document/content uploads lead with UPLOAD_AUDIT_PRIMARY
      // (meta-llama/llama-3.3-70b-instruct): strong long-document parsing +
      // citation-readiness scoring, off the main audit chain's rate limits.
      // The regular audit chain follows as fallback.
      const uploadAi1 = uploadTier === "scorefix" ? SCOREFIX_AI1 : SIGNAL_AI1;
      const uploadFallbacks = ["signal", "scorefix"].includes(uploadTier)
        ? [uploadAi1, ...PROVIDERS.filter((p) => p.model !== uploadAi1.model)]
        : [ALIGNMENT_PRIMARY, ...PROVIDERS.filter((p) => p.model !== ALIGNMENT_PRIMARY.model)];
      const providers = [
        UPLOAD_AUDIT_PRIMARY,
        ...uploadFallbacks.filter((p) => p.model !== UPLOAD_AUDIT_PRIMARY.model),
        ...getPaidNonOpenRouterFallbacks(),
      ];

      const distinctKinds = [
        ...new Set(extractedByFile.map((f) => f.uploadKind)),
      ];
      const evidenceManifest: Record<string, string> = {
        up_file_name:
          parsedFiles.length === 1
            ? primaryFileName
            : `${parsedFiles.length} uploaded files`,
        up_file_ext:
          parsedFiles.length === 1
            ? getExtension(primaryFileName) || "(none)"
            : "mixed",
        up_mime: parsedFiles.length === 1 ? parsedFiles[0].mimeType : "mixed",
        up_kind: distinctKinds.length === 1 ? distinctKinds[0] : "mixed",
        up_file_count: String(parsedFiles.length),
        up_file_list: parsedFiles
          .map((f) => f.fileName)
          .join(" | ")
          .slice(0, 1000),
        up_total_bytes: String(totalByteSize),
        up_title: sd.title || "(none)",
        up_h1: (sd.headings?.h1 || []).join(" | ") || "(none)",
        up_word_count: String(sd.wordCount || 0),
        up_body: (sd.body || "").slice(0, 4000),
      };
      const validUploadEvidenceIds = new Set(Object.keys(evidenceManifest));

      const uploadRouting = detectUploadAnalysisMode(parsedFiles, sd);

      let prompt = `Evidence-backed site analysis for AI answers Platform - Code & Template Audit for uploaded document ${parsedFiles.length === 1 ? `"${primaryFileName}"` : "batch"}.
  Write in a direct, technical voice. No filler. Never use a comma before "and", "or", "but", or "etc."
  Treat this as uploaded source code or template content (not a live URL crawl).
  The upload includes ${parsedFiles.length} file(s): ${parsedFiles.map((f) => f.fileName).join(", ")}.

  THIS IS NOT A FULL CODE REVIEW. Evaluate only these dimensions:
  1. SEO signals: meta tags, title, canonical, Open Graph, heading structure, alt text, keyword placement if rendered as HTML.
  2. AEO signals: structured data / schema markup, FAQ readiness, direct-answer potential, entity clarity.
  3. GEO signals: localization readiness, hreflang, language tags, regional content signals.
  4. Security signals: exposed secrets/keys, inline scripts, mixed content, unsafe patterns (NOT a full vulnerability audit).
  5. AI extractability: would an LLM or RAG pipeline get clean, structured text from this? Chunk-friendliness, heading hierarchy, semantic HTML.

  If the file is source code (.js/.ts/.py/.css etc), evaluate what it would produce when rendered/deployed.
  If the file is an HTML template, evaluate it as a deployable page.
  Base findings only on evidence below and return valid JSON.

  EVIDENCE:\n${Object.entries(evidenceManifest)
          .map(([id, value]) => `[${id}] ${value}`)
          .join("\n")}

  MANDATORY SCORING BOUNDS (enforced server-side):\n${boundsBlock}
  Score near the LOWER end of each range unless evidence clearly demonstrates exceptional quality.

  Required category_grades labels (EXACT strings):
  - "Schema & Structured Data"
  - "Content Depth"
  - "Technical Trust"
  - "Meta Tags & Open Graph"
  - "AI Readability"
  - "Heading Structure"
  - "Security & Trust"

  Grading: A=90-100, B=75-89, C=50-74, D=25-49, F=0-24. Grade letter MUST match numeric score.
  Return 8 to 12 recommendations minimum.

  Return ONLY valid JSON:
  {"visibility_score":<0-100>,"ai_platform_scores":{"chatgpt":<0-100>,"perplexity":<0-100>,"google_ai":<0-100>,"claude":<0-100>},"summary":"<2-3 sentences>","key_takeaways":["<3-5 items>"],"topical_keywords":["<5-10>"],"brand_entities":["<entities>"],"primary_topics":["<3-5>"],"recommendations":[{"priority":"high|medium|low","category":"<cat>","title":"<short>","description":"<detail>","impact":"<impact>","difficulty":"easy|medium|hard","implementation":"<steps>","evidence_ids":["up_*"]}],"category_grades":[{"grade":"A|B|C|D|F","label":"<category>","score":<0-100>,"summary":"<1-2 sent>","strengths":[],"improvements":[]}],"content_highlights":[{"area":"heading|meta-tags|schema|content|technical|readability","found":"<quote>","status":"good|warning|critical|missing","note":"<why>","source_id":"up_*"}]}`;

      if (uploadRouting.mode === "writing_audit") {
        prompt = `Evidence-backed site analysis for AI answers Platform - Deep Content & Editorial Audit for uploaded ${uploadRouting.contentType}.
This is a WRITING and EDITORIAL analysis, not a live website crawl.
Upload: ${parsedFiles.length} file(s): ${parsedFiles.map((f) => f.fileName).join(", ")}.

EVIDENCE:\n${Object.entries(evidenceManifest)
            .map(([id, value]) => `[${id}] ${value}`)
            .join("\n")}

═══════════════════════════════════════════════════════════════
AUDIT METHODOLOGY - 7-PASS CONTENT INTELLIGENCE FRAMEWORK
═══════════════════════════════════════════════════════════════

PASS 1 - INTENT & RELEVANCE
- What query or need does this content answer?
- Is the audience clearly identified? What awareness level (unaware / problem-aware / solution-aware)?
- Does the content fulfill a clear search intent (informational / navigational / transactional)?

PASS 2 - CONTENT QUALITY & INFORMATION GAIN
- Assess originality: does this add unique value beyond what already exists on this topic?
- Score information gain (0-100): new insights, unique data, original frameworks vs. rehashed generics.
- Check for AI-generic phrasing, robotic repetition, em-dash overuse. Score de-AI quality.
- Evaluate freshness: are claims, stats, and references current?
- Word count and depth - is it thorough enough for the topic?

PASS 3 - FACTUAL INTEGRITY
- Identify every factual claim. For each: classify as verified / unverified / disputed / missing_source.
- Check if claims are within ~200 words of a trust anchor (citation, data point, named source).
- Flag unsupported statistics, vague attributions ("studies show"), and outdated data.

PASS 4 - STRUCTURE & EXTRACTABILITY
- Heading hierarchy: proper H1 → H2 → H3 flow?
- Vector chunking integrity: flag any paragraph >150 words without a structural break.
- Are there Q&A-style headings that match People Also Ask patterns?
- Does content include 40-60 word direct-answer blocks AI models can extract as citations?
- Readability level assessment (estimate grade level).

PASS 5 - SEO SURFACE & ENTITY CLARITY
- Title tag quality: keyword-front, <60 chars, compelling.
- Entity clarity 4-element check: (1) NAME - what is the subject? (2) WHAT - what does it do/cover? (3) WHO - who created/authored it? (4) WHY - why does it matter?
- Internal/external link quality. Schema opportunities. Image alt text.
- Title-to-text parity: does the title promise match what the body delivers?

PASS 6 - AEO & CITATION READINESS
- How likely are AI models (ChatGPT, Perplexity, Claude, Google AI) to cite/quote this?
- Does it contain self-contained, quotable passages?
- FAQ or Q&A structure present?
- Schema markup recommendations (FAQ, HowTo, Article, etc.).
- Would this content survive RAG extraction - is it chunk-friendly?

PASS 7 - BUSINESS & EDITORIAL VERDICT
- Does this serve a clear business goal (lead gen, authority, conversion)?
- Final verdict: KEEP (publish as-is), REFRESH (update sections), REBUILD (rewrite from scratch), MERGE (combine with another piece), or KILL (archive/delete).

═══════════════════════════════════════════════════════════════
WEIGHTED RUBRIC (score each 0-100)
═══════════════════════════════════════════════════════════════
- Content Quality & Depth: weight 25%
- Factual Integrity: weight 20%
- Structure & Extractability: weight 15%
- SEO Surface: weight 15%
- AEO & Citation Readiness: weight 15%
- Business Relevance: weight 10%

MANDATORY RULES:
- Do NOT use em dashes anywhere. Use commas, periods, or hyphens only.
- Provide concrete editorial corrections and a true rewrite with logged diffs.
- All recommendations must reference up_* evidence IDs.
- Return 8 to 12 recommendations minimum.

Required category_grades labels (EXACT strings):
- "Schema & Structured Data"
- "Content Depth"
- "Technical Trust"
- "Meta Tags & Open Graph"
- "AI Readability"
- "Heading Structure"
- "Security & Trust"

MANDATORY SCORING BOUNDS (enforced server-side):\n${boundsBlock}
Score near the LOWER end of each range unless evidence clearly demonstrates exceptional quality.

Return ONLY valid JSON:
{"visibility_score":<0-100>,"ai_platform_scores":{"chatgpt":<0-100>,"perplexity":<0-100>,"google_ai":<0-100>,"claude":<0-100>},"summary":"<2-3 sentences>","key_takeaways":["<3-5 items>"],"topical_keywords":["<5-10>"],"brand_entities":["<entities>"],"primary_topics":["<3-5>"],"recommendations":[{"priority":"high|medium|low","category":"<cat>","title":"<short>","description":"<detail>","impact":"<impact>","difficulty":"easy|medium|hard","implementation":"<steps>","evidence_ids":["up_*"]}],"category_grades":[{"grade":"A|B|C|D|F","label":"<category>","score":<0-100>,"summary":"<1-2 sent>","strengths":[],"improvements":[]}],"content_highlights":[{"area":"heading|meta-tags|schema|content|technical|readability","found":"<quote>","status":"good|warning|critical|missing","note":"<why>","source_id":"up_*"}],"writing_audit":{"content_type":"blog|article|ebook|research|general","seo_title":"<improved SEO title>","hook":"<improved opening hook, max 2 sentences>","seo_title_score":<0-100>,"hook_score":<0-100>,"de_ai_score":<0-100>,"freshness_findings":["<issues or passes>"],"de_ai_findings":["<issues or passes>"],"verdict":"keep|refresh|rebuild|merge|kill","rubric_scores":{"content":<0-100>,"facts":<0-100>,"structure":<0-100>,"seo":<0-100>,"aeo":<0-100>,"business":<0-100>},"entity_clarity":{"name":"<subject name>","what":"<what it covers>","who":"<author/creator>","why":"<why it matters>","score":<0-100>},"information_gain_score":<0-100>,"citation_readiness_score":<0-100>,"fact_check_items":[{"claim":"<claim text>","status":"verified|unverified|disputed|missing_source","note":"<context>"}],"readability_level":"<e.g. Grade 8>","chunking_issues":["<paragraph or section description if >150 words without break>"],"rewrite":{"rewritten_text":"<polished rewrite, no em dashes>","diff":[{"type":"title|hook|clarity|tone|seo|freshness|de_ai|structure|fact","original":"<before>","revised":"<after>","reason":"<why>"}]}}}`;
      }

      emitProgress(requestId, "ai1", 55);
      const providerCandidates = providers.filter(
        (provider) => !isProviderInBackoff(provider.provider, provider.model),
      );
      const aiDeadlineMs = Date.now() + UPLOAD_AI_BUDGET_MS;
      const fallback = await runDeterministicProviderFallback({
        providers: providerCandidates,
        execute: (provider, model) => {
          const remainingMs = aiDeadlineMs - Date.now();
          if (remainingMs < 5_000) {
            // Budget spent: fail fast so the client gets an error, not a 408.
            return Promise.reject(
              new Error(`AI time budget of ${UPLOAD_AI_BUDGET_MS}ms exhausted before ${provider}:${model}`),
            );
          }
          return callAIProvider({
            provider,
            model,
            prompt,
            apiKey,
            endpoint: providers.find((p) => p.provider === provider && p.model === model)?.endpoint,
            opts: {
              max_tokens: 3000,
              timeoutMs: Math.min(30_000, remainingMs),
              monitorContext: {
                route: '/api/analyze/upload',
                requestId,
                workspaceId: (req as any).workspaceId,
                userId: (req as any).user?.id,
              },
            },
          });
        },
        validate: (value) => validateAuditResponseStrict(value),
        createDegraded: (failures) => {
          throw new Error(`No AI response from providers: ${failures.map((f) => `${f.provider}:${f.model}`).join(', ')}`);
        },
      });

      const aiAnalysis = normalizeAnalysis(fallback.value, evidenceBounds);
      const normalizedRecommendations = (
        Array.isArray(aiAnalysis.recommendations)
          ? aiAnalysis.recommendations
          : []
      ).map((rec: any, idx: number) => ({
        id: typeof rec?.id === "string" ? rec.id : `rec_up_${idx + 1}`,
        priority:
          rec?.priority === "high" ||
            rec?.priority === "medium" ||
            rec?.priority === "low"
            ? rec.priority
            : "medium",
        category: typeof rec?.category === "string" ? rec.category : "General",
        title: typeof rec?.title === "string" ? rec.title : "Recommendation",
        description:
          typeof rec?.description === "string" ? rec.description : "",
        impact:
          typeof rec?.impact === "string" ? rec.impact : "Moderate improvement",
        difficulty:
          rec?.difficulty === "easy" ||
            rec?.difficulty === "medium" ||
            rec?.difficulty === "hard"
            ? rec.difficulty
            : "medium",
        implementation:
          typeof rec?.implementation === "string"
            ? rec.implementation
            : String(rec?.implementation ?? ""),
        evidence_ids: Array.isArray(rec?.evidence_ids)
          ? rec.evidence_ids.filter(
            (id: unknown): id is string => typeof id === "string",
          )
          : [],
      }));
      const dedupedUploadRecommendations = dedupeRecommendations(
        normalizedRecommendations,
      );
      const verifiedUploadRecommendationBundle = verifyRecommendationEvidence(
        dedupedUploadRecommendations,
        validUploadEvidenceIds,
      );

      const uploadVisibilityScore =
        typeof aiAnalysis.visibility_score === "number"
          ? clampScore(aiAnalysis.visibility_score)
          : computeWeightedCategoryScore(
            aiAnalysis.category_grades,
            evidenceBounds,
          );
      const uploadModelScores = deriveModelScores({
        baseScore: uploadVisibilityScore,
        categoryGrades: Array.isArray(aiAnalysis.category_grades)
          ? aiAnalysis.category_grades
          : [],
        pipelineModels: [providers[0]?.model],
      });
      const uploadDerivedPlatformScores = derivePlatformScores(
        uploadVisibilityScore,
        sd,
        schemaMarkup,
        syntheticUrl,
      );
      const uploadSeoDiagnostics = computeSeoDiagnostics(
        sd,
        schemaMarkup,
        {
          https_enabled: false,
          has_canonical: !!sd.canonical,
        },
        "upload",
      );
      const uploadEvidenceFixPlan = buildEvidenceFixPlan(
        uploadSeoDiagnostics,
        verifiedUploadRecommendationBundle.recommendations,
        evidenceManifest,
        normalizedTier === "scorefix" ? "thorough" : "standard",
      );
      const uploadCitationParityAudit = buildCitationParityAudit({
        url: syntheticUrl,
        analyzedAt: new Date().toISOString(),
        visibilityScore: uploadVisibilityScore,
        categoryGrades: Array.isArray(aiAnalysis.category_grades)
          ? aiAnalysis.category_grades
          : [],
        recommendations: verifiedUploadRecommendationBundle.recommendations,
        contentHighlights: Array.isArray(aiAnalysis.content_highlights)
          ? aiAnalysis.content_highlights
          : [],
        evidenceManifest,
        schemaMarkup,
        contentAnalysis: {
          word_count: sd.wordCount || 0,
          faq_count:
            Array.isArray(schemaMarkup?.schema_types) &&
              schemaMarkup.schema_types.some(
                (t: string) => String(t).toLowerCase() === "faqpage",
              )
              ? 5
              : 0,
          headings: {
            h1: sd.headings?.h1?.length || 0,
            h2: sd.headings?.h2?.length || 0,
            h3: sd.headings?.h3?.length || 0,
          },
          has_meta_description: !!(sd.meta?.description || "").trim(),
        },
        domainIntelligence: {
          entity_clarity_score: 0,
          primary_topics: Array.isArray(aiAnalysis.primary_topics)
            ? aiAnalysis.primary_topics
            : [],
          citation_domains: [],
        },
        technicalSignals: {
          https_enabled: false,
          has_canonical: !!sd.canonical,
          status_code: 200,
          response_time_ms: new Date().getTime() - startTime,
          link_count: (sd.links?.internal || 0) + (sd.links?.external || 0),
          image_count: sd.images || 0,
        },
        topicalKeywords: Array.isArray(aiAnalysis.topical_keywords)
          ? aiAnalysis.topical_keywords
          : [],
        brandEntities: Array.isArray(aiAnalysis.brand_entities)
          ? aiAnalysis.brand_entities
          : [],
        recommendationEvidenceSummary:
          verifiedUploadRecommendationBundle.summary,
      });
      const uploadRailEvidenceAudit = buildRailEvidenceAudit({
        sourceType: "upload",
        evidenceManifest,
        contentAnalysis: {
          word_count: sd.wordCount || 0,
          faq_count:
            Array.isArray(schemaMarkup?.schema_types) &&
              schemaMarkup.schema_types.some(
                (t: string) => String(t).toLowerCase() === "faqpage",
              )
              ? 5
              : 0,
          headings: {
            h1: sd.headings?.h1?.length || 0,
            h2: sd.headings?.h2?.length || 0,
            h3: sd.headings?.h3?.length || 0,
          },
        },
        schemaMarkup,
        domainIntelligence: {
          page_title: sd.title || primaryFileName,
          page_description: sd.meta?.description || "",
          canonical_url: "",
        },
        technicalSignals: {
          https_enabled: false,
          has_canonical: !!sd.canonical,
          has_robots_txt: false,
        },
        recommendationEvidenceSummary:
          verifiedUploadRecommendationBundle.summary,
        evidenceFixPlan: uploadEvidenceFixPlan,
        citationParityAudit: uploadCitationParityAudit,
      });
      const uploadStrictRubric = buildStrictRubricSystem({
        sourceType: "upload",
        visibilityScore: uploadVisibilityScore,
        seoDiagnostics: uploadSeoDiagnostics,
        recommendationEvidenceSummary:
          verifiedUploadRecommendationBundle.summary,
        evidenceFixPlan: uploadEvidenceFixPlan,
        citationParityAudit: uploadCitationParityAudit,
        railEvidenceAudit: uploadRailEvidenceAudit,
      });

      const writingAudit =
        uploadRouting.mode === "writing_audit"
          ? normalizeWritingAudit(
            (aiAnalysis as any)?.writing_audit || {},
            uploadRouting.contentType,
          )
          : null;

      const result = attachTruthSignals({
        visibility_score: uploadVisibilityScore,
        score_source: "evidence" as const,
        source_type: "upload" as const,
        upload_analysis_mode: uploadRouting.mode,
        upload_content_type: uploadRouting.contentType,
        upload_analysis_reasons: uploadRouting.reasons,
        source_files: parsedFiles.map((f) => ({
          name: f.fileName,
          mime: f.mimeType,
          bytes: f.byteSize,
        })),
        ai_platform_scores: {
          chatgpt: clampScore(
            aiAnalysis.ai_platform_scores?.chatgpt ??
            uploadDerivedPlatformScores.chatgpt,
          ),
          perplexity: clampScore(
            aiAnalysis.ai_platform_scores?.perplexity ??
            uploadDerivedPlatformScores.perplexity,
          ),
          google_ai: clampScore(
            aiAnalysis.ai_platform_scores?.google_ai ??
            uploadDerivedPlatformScores.google_ai,
          ),
          claude: clampScore(
            aiAnalysis.ai_platform_scores?.claude ??
            uploadDerivedPlatformScores.claude,
          ),
        },
        ai_model_scores: uploadModelScores,
        recommendations: verifiedUploadRecommendationBundle.recommendations,
        category_grades: Array.isArray(aiAnalysis.category_grades)
          ? aiAnalysis.category_grades
          : [],
        content_highlights: Array.isArray(aiAnalysis.content_highlights)
          ? aiAnalysis.content_highlights
          : [],
        schema_markup: schemaMarkup,
        content_analysis: {
          word_count: sd.wordCount || 0,
          headings: {
            h1: sd.headings?.h1?.length || 0,
            h2: sd.headings?.h2?.length || 0,
            h3: sd.headings?.h3?.length || 0,
          },
          has_proper_h1: (sd.headings?.h1?.length || 0) > 0,
          has_meta_description: !!(sd.meta?.description || "").trim(),
          faq_count:
            Array.isArray(schemaMarkup?.schema_types) &&
              schemaMarkup.schema_types.some(
                (t: string) => String(t).toLowerCase() === "faqpage",
              )
              ? 5
              : 0,
        },
        domain_intelligence: {
          domain: "uploaded-document",
          page_title: sd.title || primaryFileName,
          page_description: sd.meta?.description || "",
          canonical_url: "",
          language: "en",
          robots: "n/a",
          primary_topics: Array.isArray(aiAnalysis.primary_topics)
            ? aiAnalysis.primary_topics
            : [],
        },
        technical_signals: {
          response_time_ms: new Date().getTime() - startTime,
          status_code: 200,
          content_length: totalByteSize,
          image_count: sd.images || 0,
          link_count: (sd.links?.internal || 0) + (sd.links?.external || 0),
          https_enabled: false,
          has_canonical: !!sd.canonical,
        },
        seo_diagnostics: uploadSeoDiagnostics,
        crypto_intelligence: {
          has_crypto_signals: false,
          summary: "No cryptocurrency-related content detected",
          detected_assets: [],
          keywords: [],
          wallet_addresses: [],
          sentiment: "neutral" as const,
          risk_notes: [],
          chain_networks: [],
          onchain_enriched: false,
          experimental: true as const,
        },
        summary:
          aiAnalysis.summary ||
          `AI visibility analysis for uploaded ${parsedFiles.length === 1 ? `file ${primaryFileName}` : `${parsedFiles.length} files`}`,
        key_takeaways: Array.isArray(aiAnalysis.key_takeaways)
          ? aiAnalysis.key_takeaways
          : [],
        topical_keywords: Array.isArray(aiAnalysis.topical_keywords)
          ? aiAnalysis.topical_keywords
          : [],
        keyword_intelligence: Array.isArray(aiAnalysis.keyword_intelligence)
          ? aiAnalysis.keyword_intelligence
          : [],
        brand_entities: Array.isArray(aiAnalysis.brand_entities)
          ? aiAnalysis.brand_entities
          : [],
        url: syntheticUrl,
        analyzed_at: new Date().toISOString(),
        processing_time_ms: new Date().getTime() - startTime,
        cached: false,
        triple_check_enabled: false,
        model_count: 1,
        evidence_manifest: evidenceManifest,
        analysis_integrity: buildAnalysisIntegrity({
          mode: "upload",
          evidenceManifest,
          modelCount: 1,
          tripleCheckEnabled: false,
          recommendationEvidenceSummary:
            verifiedUploadRecommendationBundle.summary,
          warnings: [],
        }),
        recommendation_evidence_summary:
          verifiedUploadRecommendationBundle.summary,
        evidence_fix_plan: uploadEvidenceFixPlan,
        citation_parity_audit: uploadCitationParityAudit,
        rail_evidence_audit: uploadRailEvidenceAudit,
        strict_rubric: uploadStrictRubric,
        writing_audit: writingAudit,
        request_id: requestId,
      });

      emitProgress(requestId, "complete", 100);
      const observerCheckTier = ((req as any).user?.tier ||
        "observer") as CanonicalTier;
      const uploadTextSummary = generateTextSummary(
        result as any,
        getTextSummaryDepth(observerCheckTier),
      );
      const uploadNistProfile = computeNistRmfProfile(
        result as Record<string, any>,
        observerCheckTier,
      );
      // Populate answer_presence with minimal values derived from the upload
      // (full answer_presence computation requires external AI queries, skipped for upload)
      const minimalAnswerPresence: Record<string, unknown> = {
        primary_entity: sd.title || primaryFileName || 'uploaded-document',
        aliases: [],
        queries_tested: 0,
        mentions_found: 0,
        evidence: [],
        gaps: [],
        entity_clarity_score: 0,
        citation_coverage_score: 0,
        authority_alignment_score: 0,
        answer_presence_score: 0,
        synthesis_inclusion: {
          brand_mention_rate: 0,
          prompt_coverage: 0,
          ai_share_of_voice: 0,
          citation_share: 0,
          contextual_citation_density: 0,
          sentiment_alignment_score: 0,
          information_accuracy_score: 0,
          ai_visibility_score: 0,
          score_weights: {
            bmr: 0.333,
            sov: 0.333,
            accuracy: 0.334,
          },
        },
      };

      const uploadPayload = {
        ...result,
        ...(uploadNistProfile ? { nist_rmf_profile: uploadNistProfile } : {}),
        text_summary: uploadTextSummary,
        answer_presence: minimalAnswerPresence,
        answer_presence_status: 'skipped' as const,
      };
      res.json(applyTierResultStripping(uploadPayload, observerCheckTier));

      try {
        const userId = (req as any).user?.id;
        const workspaceId = req.workspace?.id;
        if (userId) {
          const auditId = await persistAuditRecord({
            userId,
            workspaceId,
            url: result.url,
            visibilityScore: result.visibility_score,
            result: result as Record<string, unknown>,
            tierAtAnalysis: String((req as any).user?.tier || "observer"),
          });
          settleReferralCreditsIfEligible(userId).catch((err: any) => {
            console.error(
              `[${requestId}] Referral settlement after upload audit failed:`,
              err?.message || err,
            );
          });

          fireMeasurementEvent("upload_audit_completed", req, {
            source: "upload_analyze",
            workspace_id: String(workspaceId || ""),
            visibility_score: result.visibility_score,
            file_count: parsedFiles.length,
            audit_id: auditId,
          });
        }
      } catch (dbErr: any) {
        console.error(
          `[${requestId}] Failed to persist upload audit:`,
          dbErr?.message || dbErr,
        );
      }

      return;
    } catch (err: any) {
      console.error(`[${requestId}] Upload analysis error:`, err);
      return res.status(500).json({
        error: err?.message || "Upload analysis failed",
        code: "UPLOAD_ANALYSIS_FAILED",
        request_id: requestId,
      });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Intelligence Analysis endpoint , modular engine pipeline (Phase 1)
// Runs Citation + Trust + Entity engines concurrently, writes AuditEvidenceEntry
// rows to citation_ledger (truth contract), then assembles response.
// Observer/Starter fall back to legacy /api/analyze (scored by brag gate).
// ─────────────────────────────────────────────────────────────────────────────
app.post(
  "/api/analyze/intelligence",
  authRequired,
  workspaceRequired,
  requireWorkspacePermission("audit:run"),
  heavyActionLimiter,
  enforceDeterminismGate,
  usageGate,
  incrementUsage,
  intelligenceAnalyzeHandler,
);

// Admin endpoints
const adminLimiter = rateLimit({
  windowMs: 30_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isRateLimitExempt(req),
});

function requireAdminKey(req: Request, res: Response): boolean {
  const configured = String(process.env.ADMIN_KEY || "").trim();
  if (!configured || isPlaceholderValue(configured)) {
    res.status(503).json({
      error: "Admin endpoint disabled - ADMIN_KEY not configured",
      code: "ADMIN_DISABLED",
    });
    return false;
  }

  const adminKey = req.headers["x-admin-key"];
  if (!adminKey || typeof adminKey !== "string") {
    res.status(403).json({ error: "Unauthorized", code: "INVALID_ADMIN_KEY" });
    return false;
  }
  const expected = Buffer.from(configured);
  const actual = Buffer.from(adminKey);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    console.warn(`[Admin] Invalid key attempt from ${req.ip} on ${req.method} ${req.path}`);
    res.status(403).json({ error: "Unauthorized", code: "INVALID_ADMIN_KEY" });
    return false;
  }
  return true;
}


type StartupPhaseStatus = "completed" | "failed";

type StartupPhaseTiming = {
  phase: string;
  started_at: string;
  duration_ms: number;
  status: StartupPhaseStatus;
  detail?: string;
};

type WorkerCapabilitySnapshot = {
  worker: string;
  role: string;
  enabled: boolean;
  capabilities: Record<string, boolean>;
  metadata?: Record<string, string | number | boolean | null>;
  captured_at: string;
};

const startupPhaseTimings: StartupPhaseTiming[] = [];
const workerCapabilitySnapshots = new Map<string, WorkerCapabilitySnapshot>();
let startupObservedAt: string | null = null;
let startupCompletedAt: string | null = null;
let startupTotalDurationMs: number | null = null;
let startupRoleSnapshot: Record<string, string | boolean | number | null> = {};

async function measureStartupPhase<T>(
  phase: string,
  fn: () => Promise<T> | T,
  detail?: (result: T) => string | undefined,
): Promise<T> {
  const startedAt = new Date();
  const startedMs = Date.now();
  try {
    const result = await fn();
    startupPhaseTimings.push({
      phase,
      started_at: startedAt.toISOString(),
      duration_ms: Date.now() - startedMs,
      status: "completed",
      ...(detail ? { detail: detail(result) } : {}),
    });
    return result;
  } catch (error: any) {
    startupPhaseTimings.push({
      phase,
      started_at: startedAt.toISOString(),
      duration_ms: Date.now() - startedMs,
      status: "failed",
      detail: error?.message || String(error),
    });
    throw error;
  }
}

function recordWorkerCapabilitySnapshot(snapshot: Omit<WorkerCapabilitySnapshot, "captured_at">) {
  workerCapabilitySnapshots.set(snapshot.worker, {
    ...snapshot,
    captured_at: new Date().toISOString(),
  });
}

function getOperationalStartupSnapshot() {
  return {
    generated_at: new Date().toISOString(),
    startup: {
      observed_at: startupObservedAt,
      completed_at: startupCompletedAt,
      total_duration_ms: startupTotalDurationMs,
      role: startupRoleSnapshot,
      phases: startupPhaseTimings,
    },
    workers: Array.from(workerCapabilitySnapshots.values()).sort((a, b) =>
      a.worker.localeCompare(b.worker),
    ),
  };
}

async function getSchemaReadiness() {
  const pool = getPool();
  const requiredTables = [
    "users",
    "audits",
    "analysis_cache",
    "credit_ledger",
    "scan_pack_credits",
    "scans",
    "entities",
    "claims",
    "cluster_members",
  ];

  const checks = await Promise.all(
    requiredTables.map(async (tableName) => {
      const { rows } = await pool.query(
        `SELECT to_regclass($1) IS NOT NULL AS present`,
        [tableName],
      );
      return {
        table: tableName,
        present: Boolean(rows?.[0]?.present),
      };
    }),
  );

  const missing = checks.filter((c) => !c.present).map((c) => c.table);
  return {
    ok: missing.length === 0,
    required: requiredTables.length,
    present: requiredTables.length - missing.length,
    missing,
    checks,
  };
}

app.get("/api/admin/workers/health", adminLimiter, async (_req: Request, res: Response) => {
  if (!requireAdminKey(_req, res)) return;
  try {
    const runtime = buildAuditWorkerRuntimeStatus();
    const pool = getPool();
    let dbConnected = false;
    try {
      await pool.query("SELECT 1");
      dbConnected = true;
    } catch (dbErr: any) {
      console.error('[WorkerStatus] DB connectivity check failed:', dbErr?.message);
    }

    const redis = getRedis();
    const redisConnected = Boolean(redis);
    const queueSnapshot = getQueueObservabilitySnapshot();
    const auditDepth = queueSnapshot.depth.find((q) => q.queueName === "audit-queue");
    const waiting = Number(auditDepth?.waiting || 0);
    const delayed = Number(auditDepth?.delayed || 0);
    const active = Number(auditDepth?.active || 0);
    const oldestPendingAgeSeconds = 0;

    const tracker = getProgressTracker();
    const workers = tracker.getAllMetrics().map((m) => m.workerId);

    return res.json({
      ok: true,
      role: runtime.role,
      redis_connected: redisConnected,
      db_connected: dbConnected,
      queue_core_enabled: runtime.queueWorkersExpectedHere,
      fix_worker_enabled: runtime.role === "fix" || runtime.role === "all",
      pr_worker_enabled: runtime.role === "fix" || runtime.role === "all",
      audit_queue_depth: waiting + delayed + active,
      oldest_pending_audit_age_seconds: oldestPendingAgeSeconds,
      workers_registered: workers,
    });
  } catch (error: any) {
    return res.status(500).json({ ok: false, error: error?.message || "worker_health_failed" });
  }
});

app.post("/api/admin/cache/clear", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  try {
    await AnalysisCacheService.clearAll();
    console.log("[Admin] Cache cleared by authenticated request");
    // SOC1: persist admin action
    try {
      const { logAdminAction } =
        await import("./services/securityAuditService.js");
      await logAdminAction(
        "admin",
        "admin.cache_cleared",
        undefined,
        req.ip || undefined,
      );
    } catch {
      /* audit log is non-critical */
    }
    return res.json({ success: true, timestamp: new Date().toISOString() });
  } catch (e: any) {
    console.error("[Admin] Cache clear failed:", e);
    return res.status(500).json({ error: "Failed to clear cache" });
  }
});

app.get("/api/admin/provider-failures", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const limitRaw = Number.parseInt(String(req.query.limit || "100"), 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, limitRaw)) : 100;
  return res.json({
    success: true,
    snapshot: getProviderFailureSnapshot(limit),
  });
});

app.get("/api/admin/ops/startup", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  return res.json({
    success: true,
    snapshot: getOperationalStartupSnapshot(),
  });
});

app.get("/api/admin/mcp/deduction-recovery", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const snapshot = await getMcpDeductionRecoverySnapshot();
    return res.json({
      success: true,
      snapshot,
    });
  } catch (error: any) {
    console.error("[Admin] MCP deduction recovery snapshot failed:", error);
    return res.status(500).json({ error: "Failed to load MCP deduction recovery snapshot" });
  }
});

app.post("/api/admin/verify-user", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "email required" });

  try {
    const result = await getPool().query(
      `UPDATE users SET is_verified = TRUE, verification_token = NULL, verification_token_expires = NULL, updated_at = NOW()
       WHERE email = $1 RETURNING id, email, is_verified`,
      [email.toLowerCase().trim()],
    );
    if (result.rowCount === 0)
      return res.status(404).json({ error: "User not found" });
    console.log(`[Admin] Force-verified user: ${email}`);
    return res.json({ success: true, user: result.rows[0] });
  } catch (e: any) {
    console.error("[Admin] Force-verify failed:", e);
    return res.status(500).json({ error: "Failed to verify user" });
  }
});

app.post("/api/admin/set-tier", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const { email, tier } = req.body;
  if (!email || !tier)
    return res.status(400).json({ error: "email and tier required" });

  const normalizedEmail = String(email).toLowerCase().trim();
  const normalizedTier = String(tier).toLowerCase().trim();
  const validTiers = ["observer", "starter", "alignment", "signal", "agency", "scorefix"];
  if (!validTiers.includes(normalizedTier))
    return res
      .status(400)
      .json({ error: `tier must be one of: ${validTiers.join(", ")}` });

  try {
    const pool = getPool();
    const userResult = await pool.query(
      `SELECT id, email, tier, trial_ends_at
         FROM users
        WHERE LOWER(email) = $1
        LIMIT 1`,
      [normalizedEmail],
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ error: "User not found" });

    const recurringPaidTiers = ["starter", "alignment", "signal", "agency"];
    const allowlist = getAllowlistedElevatedEmails();
    const isAllowlisted = allowlist.has(String(user.email || "").toLowerCase());
    const hasActiveTrial = user.trial_ends_at && new Date(user.trial_ends_at) > new Date();

    if (recurringPaidTiers.includes(normalizedTier) && !isAllowlisted && !hasActiveTrial) {
      const billingEvidence = await pool.query(
        `WITH active_billing AS (
            SELECT s.user_id
              FROM subscriptions s
             WHERE s.status IN ('active', 'trialing', 'past_due')
               AND (s.current_period_end IS NULL OR s.current_period_end > NOW())
            UNION
            SELECT p.user_id
              FROM payments p
             WHERE p.stripe_subscription_id IS NOT NULL
               AND COALESCE(p.subscription_status, p.status) IN ('active', 'trialing', 'past_due', 'completed')
               AND (p.current_period_end IS NULL OR p.current_period_end > NOW())
            UNION
            SELECT u_sub.id AS user_id
              FROM users u_sub
             WHERE NULLIF(BTRIM(u_sub.stripe_subscription_id), '') IS NOT NULL
               AND NOT EXISTS (
                 SELECT 1 FROM subscriptions s_terminal
                  WHERE s_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                    AND s_terminal.status IN ('canceled', 'cancelled', 'unpaid', 'incomplete_expired')
               )
               AND NOT EXISTS (
                 SELECT 1 FROM payments p_terminal
                  WHERE p_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                    AND COALESCE(p_terminal.subscription_status, p_terminal.status) IN ('canceled', 'cancelled', 'failed', 'unpaid', 'incomplete_expired')
               )
          )
          SELECT EXISTS (SELECT 1 FROM active_billing b WHERE b.user_id = $1) AS has_billing`,
        [user.id],
      );

      if (billingEvidence.rows[0]?.has_billing !== true) {
        return res.status(409).json({
          error: "Recurring paid tier changes require active Stripe billing evidence or an active platform trial.",
          code: "billing_evidence_required",
          allowedActions: ["set observer", "set scorefix", "add account to platform-owner allowlist", "complete Stripe checkout"],
        });
      }
    }

    const result = await pool.query(
      `UPDATE users SET tier = $1, updated_at = NOW() WHERE id = $2 RETURNING id, email, tier`,
      [normalizedTier, user.id],
    );
    console.log(`[Admin] Set tier for ${normalizedEmail} → ${normalizedTier}`);
    return res.json({ success: true, user: result.rows[0] });
  } catch (e: any) {
    console.error("[Admin] Set-tier failed:", e);
    return res.status(500).json({ error: "Failed to set tier" });
  }
});

// ─── Admin: IndexNow bulk URL submission ─────────────────────────────────────
app.post("/api/admin/indexnow/submit", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  try {
    const { submitToIndexNow } = await import("./services/indexNowService.js");
    const { urls } = req.body as { urls?: string[] };
    const result = await submitToIndexNow(urls);
    console.log(`[Admin/IndexNow] submitted=${result.submitted} batches=${result.batches} sitemapPinged=${result.sitemapPinged}`);
    return res.json({ success: true, ...result });
  } catch (e: any) {
    console.error("[Admin/IndexNow] Submit failed:", e);
    return res.status(500).json({ error: "IndexNow submission failed", detail: e.message });
  }
});

// ─── Admin: Audit paid-tier users (Signal/Alignment) , identify freeloaders ──
app.get("/api/admin/tier-audit", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  try {
    const allowlist = getAllowlistedElevatedEmails();
    const result = await getPool().query(
      `SELECT u.id, u.email, u.name, u.tier,
              u.stripe_subscription_id,
              u.stripe_customer_id,
              u.trial_ends_at,
              u.trial_used,
              u.trial_converted,
              u.trial_started_at,
              u.created_at,
              u.updated_at,
              (SELECT s.status FROM subscriptions s WHERE s.user_id = u.id ORDER BY s.updated_at DESC LIMIT 1) AS sub_status,
              (SELECT s.current_period_end FROM subscriptions s WHERE s.user_id = u.id ORDER BY s.updated_at DESC LIMIT 1) AS sub_period_end,
              (SELECT COUNT(*) FROM payments p WHERE p.user_id = u.id AND p.status = 'completed') AS completed_payments
       FROM users u
       WHERE u.tier NOT IN ('observer', 'free')
       ORDER BY u.tier DESC, u.created_at DESC`,
    );

    const users = result.rows.map((u: any) => {
      const isAllowlisted = allowlist.has(String(u.email || "").toLowerCase());
      const hasSubscription = !!u.stripe_subscription_id;
      const hasPaid = Number(u.completed_payments) > 0;
      const isTrialing =
        u.trial_ends_at && new Date(u.trial_ends_at) > new Date();
      const trialExpired =
        u.trial_ends_at && new Date(u.trial_ends_at) <= new Date();

      let status: string;
      if (isAllowlisted) status = "allowlisted";
      else if (
        hasSubscription &&
        (u.sub_status === "active" || u.sub_status === "trialing")
      )
        status = "paid_active";
      else if (isTrialing) status = "trial_active";
      else if (hasPaid && hasSubscription) status = "paid_lapsed";
      else if (trialExpired && !hasPaid) status = "FREELOADER_TRIAL_EXPIRED";
      else if (!hasSubscription && !hasPaid && !isTrialing)
        status = "FREELOADER_NO_PAYMENT";
      else status = "unknown";

      return {
        id: u.id,
        email: u.email,
        name: u.name,
        tier: u.tier,
        status,
        stripe_subscription_id: u.stripe_subscription_id || null,
        sub_status: u.sub_status || null,
        sub_period_end: u.sub_period_end || null,
        trial_ends_at: u.trial_ends_at || null,
        trial_used: u.trial_used,
        trial_converted: u.trial_converted,
        completed_payments: Number(u.completed_payments),
        created_at: u.created_at,
      };
    });

    const freeloaders = users.filter((u: any) =>
      u.status.startsWith("FREELOADER"),
    );
    const summary = {
      total_paid_tier_users: users.length,
      allowlisted: users.filter((u: any) => u.status === "allowlisted").length,
      paid_active: users.filter((u: any) => u.status === "paid_active").length,
      trial_active: users.filter((u: any) => u.status === "trial_active")
        .length,
      freeloaders: freeloaders.length,
      unknown: users.filter((u: any) => u.status === "unknown").length,
    };

    return res.json({ success: true, summary, freeloaders, all_users: users });
  } catch (e: any) {
    console.error("[Admin] Tier audit failed:", e);
    return res.status(500).json({ error: "Tier audit failed" });
  }
});

// ─── Admin: Force-downgrade freeloaders to observer ──────────────────────────
app.post("/api/admin/downgrade-freeloaders", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  try {
    const allowlist = getAllowlistedElevatedEmails();
    const dryRun = req.body?.dryRun !== false; // default: dry run

    // Find users on paid tiers with no subscription, no payment, no active trial, not allowlisted
    const result = await getPool().query(
      `SELECT u.id, u.email, u.tier, u.trial_ends_at, u.stripe_subscription_id
       FROM users u
       WHERE u.tier NOT IN ('observer', 'free')
         AND u.stripe_subscription_id IS NULL
         AND u.trial_converted = FALSE
         AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id AND p.status = 'completed')
         AND (u.trial_ends_at IS NULL OR u.trial_ends_at < NOW())`,
    );

    const candidates = result.rows.filter(
      (u: any) => !allowlist.has(String(u.email || "").toLowerCase()),
    );

    if (!dryRun && candidates.length > 0) {
      const ids = candidates.map((u: any) => u.id);
      await getPool().query(
        `UPDATE users SET tier = 'observer', trial_ends_at = NULL, updated_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      console.log(
        `[Admin] Downgraded ${ids.length} freeloader(s): ${candidates.map((u: any) => u.email).join(", ")}`,
      );
    }

    return res.json({
      success: true,
      dryRun,
      count: candidates.length,
      affected: candidates.map((u: any) => ({
        id: u.id,
        email: u.email,
        tier: u.tier,
      })),
    });
  } catch (e: any) {
    console.error("[Admin] Downgrade freeloaders failed:", e);
    return res.status(500).json({ error: "Downgrade failed" });
  }
});

app.post("/api/admin/newsletter/preview", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const body = (req.body || {}) as Record<string, any>;
  const to = String(body.to || "").trim() || "preview@aivis.biz";
  const userName = String(body.userName || "").trim() || "Preview User";
  const tier = String(body.tier || "observer")
    .trim()
    .toLowerCase();
  const validTiers = ["observer", "starter", "alignment", "signal", "agency", "scorefix"];

  if (!validTiers.includes(tier)) {
    return res
      .status(400)
      .json({ error: `tier must be one of: ${validTiers.join(", ")}` });
  }

  const auditCountRaw = Number(body.auditCount ?? 7);
  const auditCount = Number.isFinite(auditCountRaw)
    ? Math.max(0, Math.floor(auditCountRaw))
    : 7;

  const latestScoreRaw = body.latestScore;
  const parsedLatestScore =
    latestScoreRaw === null ||
      latestScoreRaw === "" ||
      typeof latestScoreRaw === "undefined"
      ? null
      : Number(latestScoreRaw);
  const latestScore = Number.isFinite(parsedLatestScore as number)
    ? Math.max(0, Math.min(100, Math.round(parsedLatestScore as number)))
    : null;

  const editionLabel =
    String(body.editionLabel || "").trim() || getCurrentNewsletterEditionKey();
  const sendTest =
    body.sendTest === true ||
    String(body.sendTest || "").toLowerCase() === "true";
  const htmlOnly = String(req.query.format || "").toLowerCase() === "html";

  try {
    const payload = buildNewsletterEmailPayload({
      to,
      userName,
      tier,
      editionLabel,
      snapshot: {
        auditCount,
        latestScore,
      },
    });

    const rendered = renderPlatformNewsletterEmail(payload);
    if (sendTest) {
      await sendPlatformNewsletterEmail(payload);
    }

    if (htmlOnly) {
      res.type("text/html");
      return res.send(rendered.html);
    }

    return res.json({
      success: true,
      sent: sendTest,
      preview: rendered,
      meta: {
        to,
        tier,
        editionLabel,
        auditCount,
        latestScore,
      },
    });
  } catch (e: any) {
    console.error("[Admin] Newsletter preview failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Newsletter preview failed" });
  }
});

app.get("/api/admin/newsletter/settings", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const settings = await getNewsletterDispatchSettings();
    return res.json({ success: true, settings });
  } catch (e: any) {
    console.error("[Admin] Newsletter settings read failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Failed to read newsletter settings" });
  }
});

app.post("/api/admin/newsletter/settings", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const body = (req.body || {}) as Record<string, any>;

  try {
    const next = await upsertNewsletterDispatchSettings({
      automationEnabled:
        typeof body.automationEnabled === "boolean"
          ? body.automationEnabled
          : undefined,
      batchSize: Number.isFinite(Number(body.batchSize))
        ? Number(body.batchSize)
        : undefined,
      delayMs: Number.isFinite(Number(body.delayMs))
        ? Number(body.delayMs)
        : undefined,
      tierFilter: Array.isArray(body.tierFilter) ? body.tierFilter : undefined,
    });
    return res.json({ success: true, settings: next });
  } catch (e: any) {
    console.error("[Admin] Newsletter settings update failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Failed to update newsletter settings" });
  }
});

app.post("/api/admin/newsletter/dispatch", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const body = (req.body || {}) as Record<string, any>;

  const editionLabel =
    String(body.editionLabel || "").trim() || getCurrentNewsletterEditionKey();
  const options = {
    editionKey: editionLabel,
    dryRun:
      body.dryRun === true ||
      String(body.dryRun || "").toLowerCase() === "true",
    forceResend:
      body.forceResend === true ||
      String(body.forceResend || "").toLowerCase() === "true",
    batchSize: Number.isFinite(Number(body.batchSize))
      ? Number(body.batchSize)
      : undefined,
    delayMs: Number.isFinite(Number(body.delayMs))
      ? Number(body.delayMs)
      : undefined,
    tierFilter: Array.isArray(body.tierFilter) ? body.tierFilter : undefined,
  };

  try {
    const result = await runNewsletterDispatchCycle(options);

    if (!result.dryRun) {
      await getPool().query(
        `UPDATE newsletter_editions
         SET status = 'sent', sent_at = NOW(), updated_at = NOW(),
             metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
         WHERE edition_key = $1`,
        [
          result.editionKey,
          JSON.stringify({
            attempted: result.attempted,
            sent: result.sent,
            failed: result.failed,
          }),
        ],
      );
    }

    return res.json({ success: true, result });
  } catch (e: any) {
    console.error("[Admin] Newsletter dispatch failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Newsletter dispatch failed" });
  }
});

app.post("/api/admin/mention-digest/run", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const body = (req.body || {}) as Record<string, unknown>;
  const dryRun = body.dryRun === true || String(body.dryRun || "").toLowerCase() === "true";
  const limit = Number.isFinite(Number(body.limit)) ? Number(body.limit) : undefined;

  try {
    const result = await runMentionDigestCycle({ dryRun, limit });
    return res.json({ success: true, result });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Mention digest run failed";
    console.error("[Admin] Mention digest run failed:", e);
    return res.status(500).json({ error: msg });
  }
});

app.get("/api/admin/newsletter/editions", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const status = String(req.query.status || "")
    .trim()
    .toLowerCase();
  const limitRaw = Number(req.query.limit || 50);
  const limit = Math.min(
    200,
    Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 50),
  );

  try {
    const params: unknown[] = [];
    let where = "";
    if (status) {
      params.push(status);
      where = `WHERE status = $1`;
    }
    params.push(limit);
    const limitParam = `$${params.length}`;

    const { rows } = await getPool().query(
      `SELECT id, edition_key, title, summary, status, metadata, created_by, sent_at, created_at, updated_at
       FROM newsletter_editions
       ${where}
       ORDER BY created_at DESC
       LIMIT ${limitParam}`,
      params,
    );

    return res.json({ success: true, editions: rows });
  } catch (e: any) {
    console.error("[Admin] Newsletter editions list failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Failed to list newsletter editions" });
  }
});

app.post("/api/admin/newsletter/editions", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const body = (req.body || {}) as Record<string, any>;
  const editionLabel =
    String(body.editionLabel || "").trim() ||
    `${getCurrentNewsletterEditionKey()}-${new Date().toISOString().slice(11, 19).replace(/:/g, "")}`;
  const title =
    String(body.title || "").trim() || `AiVIS Cite Ledger Newsletter ${editionLabel}`;
  const summary = String(body.summary || "").trim() || null;

  try {
    const { rows } = await getPool().query(
      `INSERT INTO newsletter_editions (edition_key, title, summary, status, metadata, created_by)
       VALUES ($1, $2, $3, 'draft', $4::jsonb, 'admin-key')
       ON CONFLICT (edition_key)
       DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary, metadata = EXCLUDED.metadata, updated_at = NOW()
       RETURNING id, edition_key, title, summary, status, metadata, created_by, sent_at, created_at, updated_at`,
      [editionLabel, title, summary, JSON.stringify(body.metadata || {})],
    );
    return res.json({ success: true, edition: rows[0] });
  } catch (e: any) {
    console.error("[Admin] Newsletter edition create failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Failed to create newsletter edition" });
  }
});

// ─── Admin: Broadcast - send custom one-off announcement to users ────────────

app.post("/api/admin/broadcast/preview", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const body = (req.body || {}) as Record<string, any>;
  const subject = String(body.subject || "").trim();
  const headline = String(body.headline || "").trim();
  const broadcastBody = String(body.body || "").trim();
  const ctaLabel = String(body.ctaLabel || "").trim() || undefined;
  const ctaUrl = String(body.ctaUrl || "").trim() || undefined;
  const sendTest =
    body.sendTest === true ||
    String(body.sendTest || "").toLowerCase() === "true";
  const testTo = String(body.to || "").trim();

  if (!subject || !headline || !broadcastBody) {
    return res
      .status(400)
      .json({ error: "subject, headline, and body are required" });
  }

  try {
    const args = { subject, headline, body: broadcastBody, ctaLabel, ctaUrl };
    const rendered = renderBroadcastEmail(args, testTo || "preview@aivis.biz");

    if (sendTest && testTo) {
      await sendBroadcastEmail(args, testTo);
    }

    const htmlOnly = String(req.query.format || "").toLowerCase() === "html";
    if (htmlOnly) {
      res.type("text/html");
      return res.send(rendered.html);
    }

    return res.json({
      success: true,
      sent: sendTest && !!testTo,
      preview: rendered,
    });
  } catch (e: any) {
    console.error("[Admin] Broadcast preview failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Broadcast preview failed" });
  }
});

app.post("/api/admin/broadcast/send", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const body = (req.body || {}) as Record<string, any>;
  const subject = String(body.subject || "").trim();
  const headline = String(body.headline || "").trim();
  const broadcastBody = String(body.body || "").trim();
  const ctaLabel = String(body.ctaLabel || "").trim() || undefined;
  const ctaUrl = String(body.ctaUrl || "").trim() || undefined;
  const dryRun =
    body.dryRun === true || String(body.dryRun || "").toLowerCase() === "true";
  const tierFilter: string[] = Array.isArray(body.tierFilter)
    ? body.tierFilter
    : [];
  const batchSize = Math.min(2000, Math.max(1, Number(body.batchSize) || 200));
  const delayMs = Math.min(10_000, Math.max(500, Number(body.delayMs) || 550));

  if (!subject || !headline || !broadcastBody) {
    return res
      .status(400)
      .json({ error: "subject, headline, and body are required" });
  }

  try {
    const pool = getPool();
    const args = { subject, headline, body: broadcastBody, ctaLabel, ctaUrl };

    // Query eligible users
    const params: unknown[] = [];
    const whereClauses = [
      `u.is_verified = TRUE`,
      `u.email IS NOT NULL`,
      `u.email <> ''`,
      `COALESCE(np.email_notifications, TRUE) = TRUE`,
    ];

    if (tierFilter.length > 0) {
      params.push(tierFilter);
      whereClauses.push(
        `COALESCE(u.tier, 'observer') = ANY($${params.length}::text[])`,
      );
    }

    params.push(batchSize);

    const { rows: users } = await pool.query(
      `SELECT u.id, u.email, u.name, COALESCE(u.tier, 'observer') AS tier
       FROM users u
       LEFT JOIN user_notification_preferences np ON np.user_id = u.id
       WHERE ${whereClauses.join("\n         AND ")}
       ORDER BY u.created_at ASC
       LIMIT $${params.length}`,
      params,
    );

    let sent = 0;
    let failed = 0;

    for (const row of users) {
      try {
        if (!dryRun) {
          await sendBroadcastEmail(args, String(row.email));
          await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        }
        sent += 1;
      } catch (err: any) {
        failed += 1;
        console.error(
          `[Broadcast] Failed for ${row.email}:`,
          err?.message || err,
        );
      }
    }

    // Log the broadcast action
    try {
      const { logAdminAction } =
        await import("./services/securityAuditService.js");
      await logAdminAction(
        "admin",
        "admin.broadcast_sent",
        undefined,
        req.ip || undefined,
      );
    } catch {
      /* audit log is non-critical */
    }

    return res.json({
      success: true,
      dryRun,
      attempted: users.length,
      sent,
      failed,
      tierFilter,
      batchSize,
      delayMs,
    });
  } catch (e: any) {
    console.error("[Admin] Broadcast send failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Broadcast send failed" });
  }
});

// ─── Admin: DB stats - table sizes, row counts, total DB size ────────────────
app.get("/api/admin/db/stats", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const pool = getPool();
    const [dbSize, tables, counts] = await Promise.all([
      pool.query("SELECT pg_database_size(current_database()) as bytes"),
      pool.query(`
        SELECT t.tablename as name,
               pg_total_relation_size(format('%I.%I', 'public', t.tablename)) as size_bytes,
               s.n_live_tup as row_count
        FROM pg_tables t
        LEFT JOIN pg_stat_user_tables s ON s.relname = t.tablename AND s.schemaname = 'public'
        WHERE t.schemaname = 'public'
        ORDER BY pg_total_relation_size(format('%I.%I', 'public', t.tablename)) DESC
      `),
      pool.query(`
        SELECT
          (SELECT COUNT(*) FROM users) as users,
          (SELECT COUNT(*) FROM audits) as audits,
          (SELECT COUNT(*) FROM analysis_cache) as cache_entries,
          (SELECT COUNT(*) FROM user_sessions) as sessions,
          (SELECT COUNT(*) FROM rate_limit_events) as rate_limit_events,
          (SELECT COUNT(*) FROM notifications) as notifications
      `),
    ]);

    const totalBytes = parseInt(dbSize.rows[0].bytes, 10);
    return res.json({
      success: true,
      database: {
        size_bytes: totalBytes,
        size_mb: +(totalBytes / 1048576).toFixed(2),
      },
      summary: counts.rows[0],
      tables: tables.rows.map((r: any) => ({
        name: r.name,
        size_bytes: parseInt(r.size_bytes, 10),
        size_kb: +(parseInt(r.size_bytes, 10) / 1024).toFixed(1),
        rows: parseInt(r.row_count ?? "0", 10),
      })),
    });
  } catch (e: any) {
    console.error("[Admin] DB stats failed:", e);
    return res.status(500).json({ error: "Failed to fetch DB stats" });
  }
});

// ─── Admin: Pitch-ready metrics for investor decks ──────────────────────────
app.get("/api/admin/pitch-metrics", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const pool = getPool();
    const [
      totalsResult,
      tierDistResult,
      weeklyGrowthResult,
      revenueResult,
      conversionResult,
      featureAdoptionResult,
      topScoresResult,
    ] = await Promise.all([
      // Core totals
      pool.query(`
        SELECT
          (SELECT COUNT(*) FROM users) AS total_users,
          (SELECT COUNT(*) FROM users WHERE is_verified = TRUE) AS verified_users,
          (SELECT COUNT(*) FROM audits) AS total_audits,
          (SELECT COUNT(DISTINCT user_id) FROM audits) AS users_who_audited,
          (SELECT COALESCE(AVG(score), 0) FROM audits WHERE score IS NOT NULL) AS avg_score,
          (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '7 days') AS signups_last_7d,
          (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '30 days') AS signups_last_30d,
          (SELECT COUNT(*) FROM audits WHERE created_at > NOW() - INTERVAL '7 days') AS audits_last_7d,
          (SELECT COUNT(*) FROM audits WHERE created_at > NOW() - INTERVAL '30 days') AS audits_last_30d
      `),
      // Tier distribution
      pool.query(`
        SELECT COALESCE(tier, 'observer') AS tier, COUNT(*) AS count
        FROM users GROUP BY COALESCE(tier, 'observer') ORDER BY count DESC
      `),
      // Weekly user growth (last 12 weeks)
      pool.query(`
        SELECT date_trunc('week', created_at)::date AS week, COUNT(*) AS signups
        FROM users
        WHERE created_at > NOW() - INTERVAL '12 weeks'
        GROUP BY week ORDER BY week
      `),
      // Revenue metrics
      pool.query(`
        SELECT
          COALESCE(SUM(amount_cents) FILTER (WHERE status = 'completed'), 0) AS total_revenue_cents,
          COUNT(*) FILTER (WHERE status = 'completed') AS completed_payments,
          COUNT(*) FILTER (WHERE subscription_status = 'active') AS active_subscriptions,
          COALESCE(SUM(amount_cents) FILTER (WHERE status = 'completed' AND completed_at > NOW() - INTERVAL '30 days'), 0) AS revenue_last_30d_cents,
          COUNT(*) FILTER (WHERE status = 'completed' AND completed_at > NOW() - INTERVAL '30 days') AS payments_last_30d
        FROM payments
      `),
      // Conversion funnel
      pool.query(`
        SELECT
          (SELECT COUNT(*) FROM users) AS total_signups,
          (SELECT COUNT(*) FROM users WHERE is_verified = TRUE) AS verified,
          (SELECT COUNT(DISTINCT user_id) FROM audits) AS ran_audit,
          (SELECT COUNT(*) FROM users WHERE tier IN ('alignment', 'signal', 'scorefix')) AS paid_tier,
          (SELECT COUNT(*) FROM users WHERE trial_used = TRUE) AS started_trial,
          (SELECT COUNT(*) FROM users WHERE trial_converted = TRUE) AS converted_trial
      `),
      // Feature adoption (last 30 days)
      pool.query(`
        SELECT
          (SELECT COUNT(DISTINCT user_id) FROM competitor_tracking WHERE created_at > NOW() - INTERVAL '30 days') AS competitor_users,
          (SELECT COUNT(DISTINCT user_id) FROM citation_tests WHERE created_at > NOW() - INTERVAL '30 days') AS citation_users,
          (SELECT COUNT(*) FROM auto_score_fix_jobs WHERE created_at > NOW() - INTERVAL '30 days') AS autofix_jobs,
          (SELECT COUNT(*) FROM audits WHERE created_at > NOW() - INTERVAL '30 days' AND tier_at_analysis = 'signal') AS signal_audits_30d
      `),
      // Top score improvements (for case studies)
      pool.query(`
        SELECT score_before, score_after, score_delta, domain, created_at
        FROM auto_score_fix_jobs
        WHERE rescan_completed_at IS NOT NULL AND score_delta > 0
        ORDER BY score_delta DESC LIMIT 5
      `),
    ]);

    const totals = totalsResult.rows[0] || {};
    const revenue = revenueResult.rows[0] || {};
    const conversion = conversionResult.rows[0] || {};
    const adoption = featureAdoptionResult.rows[0] || {};

    return res.json({
      success: true,
      generated_at: new Date().toISOString(),
      headline: {
        total_users: Number(totals.total_users || 0),
        total_audits: Number(totals.total_audits || 0),
        avg_score: Math.round(Number(totals.avg_score || 0)),
        signups_last_7d: Number(totals.signups_last_7d || 0),
        signups_last_30d: Number(totals.signups_last_30d || 0),
        audits_last_7d: Number(totals.audits_last_7d || 0),
        audits_last_30d: Number(totals.audits_last_30d || 0),
      },
      tier_distribution: tierDistResult.rows.map((r: any) => ({
        tier: r.tier,
        count: Number(r.count),
      })),
      weekly_growth: weeklyGrowthResult.rows.map((r: any) => ({
        week: r.week,
        signups: Number(r.signups),
      })),
      revenue: {
        total_cents: Number(revenue.total_revenue_cents || 0),
        total_usd: +(Number(revenue.total_revenue_cents || 0) / 100).toFixed(2),
        completed_payments: Number(revenue.completed_payments || 0),
        active_subscriptions: Number(revenue.active_subscriptions || 0),
        last_30d_cents: Number(revenue.revenue_last_30d_cents || 0),
        last_30d_usd: +(
          Number(revenue.revenue_last_30d_cents || 0) / 100
        ).toFixed(2),
        mrr_estimate_usd: +(
          Number(revenue.revenue_last_30d_cents || 0) / 100
        ).toFixed(2),
      },
      conversion_funnel: {
        total_signups: Number(conversion.total_signups || 0),
        verified: Number(conversion.verified || 0),
        ran_audit: Number(conversion.ran_audit || 0),
        paid_tier: Number(conversion.paid_tier || 0),
        started_trial: Number(conversion.started_trial || 0),
        converted_trial: Number(conversion.converted_trial || 0),
        signup_to_audit_pct:
          Number(conversion.total_signups) > 0
            ? +(
              (Number(conversion.ran_audit) /
                Number(conversion.total_signups)) *
              100
            ).toFixed(1)
            : 0,
        audit_to_paid_pct:
          Number(conversion.ran_audit) > 0
            ? +(
              (Number(conversion.paid_tier) / Number(conversion.ran_audit)) *
              100
            ).toFixed(1)
            : 0,
      },
      feature_adoption_30d: {
        competitor_tracking_users: Number(adoption.competitor_users || 0),
        citation_testing_users: Number(adoption.citation_users || 0),
        autofix_jobs: Number(adoption.autofix_jobs || 0),
        signal_audits: Number(adoption.signal_audits_30d || 0),
      },
      top_score_improvements: topScoresResult.rows.map((r: any) => ({
        domain: r.domain,
        before: r.score_before,
        after: r.score_after,
        delta: r.score_delta,
        date: r.created_at,
      })),
    });
  } catch (e: any) {
    console.error("[Admin] Pitch metrics failed:", e);
    return res.status(500).json({ error: "Failed to generate pitch metrics" });
  }
});

app.get("/api/admin/payments", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;

  const limitRaw = Number(req.query.limit || 25);
  const limit = Math.min(
    100,
    Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 25),
  );

  try {
    const pool = getPool();
    const [summaryResult, trialResult, rowsResult] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
           COUNT(*) FILTER (WHERE status = 'pending') AS pending_count,
           COUNT(*) FILTER (WHERE status = 'failed') AS failed_count,
           COUNT(*) FILTER (WHERE subscription_status = 'active') AS active_subscription_count,
           COALESCE(SUM(amount_cents) FILTER (WHERE status = 'completed'), 0) AS confirmed_revenue_cents
         FROM payments`,
      ),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE trial_ends_at IS NOT NULL AND trial_ends_at > NOW()) AS active_signal_trials,
           COUNT(*) FILTER (WHERE trial_used = TRUE) AS total_trials_started
         FROM users`,
      ),
      pool.query(
        `SELECT
           p.id,
           p.user_id,
           u.email,
           u.name,
           COALESCE(u.tier, 'observer') AS current_tier,
           p.tier AS purchased_tier,
           p.status,
           p.subscription_status,
           p.amount_cents,
           p.currency,
           p.completed_at,
           p.last_payment_at,
           p.created_at,
           p.updated_at,
           p.current_period_end,
           p.cancel_at_period_end,
           p.stripe_session_id,
           p.stripe_customer_id,
           p.stripe_subscription_id,
           p.stripe_price_id,
           p.last_invoice_id,
           p.failed_invoice_id,
           p.metadata,
           u.trial_ends_at,
           u.trial_used
         FROM payments p
         INNER JOIN users u ON u.id = p.user_id
         ORDER BY COALESCE(p.completed_at, p.last_payment_at, p.created_at) DESC
         LIMIT $1`,
        [limit],
      ),
    ]);

    const summaryRow = summaryResult.rows[0] || {};
    const trialRow = trialResult.rows[0] || {};

    return res.json({
      success: true,
      summary: {
        completedCount: Number(summaryRow.completed_count || 0),
        pendingCount: Number(summaryRow.pending_count || 0),
        failedCount: Number(summaryRow.failed_count || 0),
        activeSubscriptionCount: Number(
          summaryRow.active_subscription_count || 0,
        ),
        confirmedRevenueCents: Number(summaryRow.confirmed_revenue_cents || 0),
        activeSignalTrials: Number(trialRow.active_signal_trials || 0),
        totalTrialsStarted: Number(trialRow.total_trials_started || 0),
      },
      payments: rowsResult.rows.map((row: any) => ({
        id: row.id,
        userId: row.user_id,
        email: row.email,
        name: row.name,
        currentTier: row.current_tier,
        purchasedTier: row.purchased_tier,
        status: row.status,
        subscriptionStatus: row.subscription_status,
        amountCents: row.amount_cents,
        currency: row.currency,
        completedAt: row.completed_at,
        lastPaymentAt: row.last_payment_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        currentPeriodEnd: row.current_period_end,
        cancelAtPeriodEnd: row.cancel_at_period_end,
        stripeSessionId: row.stripe_session_id,
        stripeCustomerId: row.stripe_customer_id,
        stripeSubscriptionId: row.stripe_subscription_id,
        stripePriceId: row.stripe_price_id,
        lastInvoiceId: row.last_invoice_id,
        failedInvoiceId: row.failed_invoice_id,
        metadata: row.metadata || null,
        trialEndsAt: row.trial_ends_at,
        trialUsed: row.trial_used === true,
      })),
    });
  } catch (e: any) {
    console.error("[Admin] Payments list failed:", e);
    return res
      .status(500)
      .json({ error: e?.message || "Failed to fetch payment ledger" });
  }
});

// ─── Admin: deep health check - runtime + db status ───────────────────────────
app.get("/api/admin/health-deep", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const startedAt = new Date().getTime();

  try {
    const pool = getPool();
    const dbStartedAt = new Date().getTime();
    const schemaReadiness = await getSchemaReadiness();
    const dbResult = await pool.query(
      "SELECT NOW() AS now, current_database() AS database",
    );
    const dbLatencyMs = new Date().getTime() - dbStartedAt;
    const processUptimeSeconds = Math.max(0, Math.floor(process.uptime()));
    const memory = process.memoryUsage();

    // Firecrawl queue status
    const firecrawlStatus = await firecrawlHealthCheck();

    return res.json({
      success: true,
      status: "ok",
      checked_at: new Date().toISOString(),
      service: {
        uptime_seconds: processUptimeSeconds,
        node_version: process.version,
        pid: process.pid,
      },
      memory: {
        rss_bytes: memory.rss,
        heap_total_bytes: memory.heapTotal,
        heap_used_bytes: memory.heapUsed,
        external_bytes: memory.external,
      },
      database: {
        status: "ok",
        name: dbResult.rows[0]?.database || null,
        server_time: dbResult.rows[0]?.now || null,
        latency_ms: dbLatencyMs,
      },
      schema_readiness: schemaReadiness,
      firecrawl: firecrawlStatus,
      latency_ms: new Date().getTime() - startedAt,
    });
  } catch (e: any) {
    console.error("[Admin] Deep health check failed:", e);
    return res.status(503).json({
      success: false,
      status: "degraded",
      checked_at: new Date().toISOString(),
      error: e?.message || "Deep health check failed",
      latency_ms: new Date().getTime() - startedAt,
    });
  }
});

// ─── Admin: compact schema readiness report ─────────────────────────────────
app.get("/api/admin/schema-readiness", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    const schemaReadiness = await getSchemaReadiness();
    return res.status(schemaReadiness.ok ? 200 : 503).json({
      success: schemaReadiness.ok,
      checked_at: new Date().toISOString(),
      schema_readiness: schemaReadiness,
    });
  } catch (e: any) {
    console.error("[Admin] Schema readiness failed:", e);
    return res.status(503).json({
      success: false,
      checked_at: new Date().toISOString(),
      error: e?.message || "Schema readiness failed",
    });
  }
});

// ─── Admin: validate API keys (DeepSeek, urlscan.io) ───────────────────────
app.get("/api/admin/validate-keys", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const results: Record<
    string,
    { configured: boolean; valid?: boolean; error?: string; latencyMs?: number }
  > = {};

  // DeepSeek
  const dsKey = process.env.DEEPSEEK_API_KEY || "";
  results.deepseek = { configured: !!dsKey };
  if (dsKey) {
    const t0 = new Date().getTime();
    try {
      const r = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${dsKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "deepseek-chat",
          messages: [{ role: "user", content: "Reply with exactly: ok" }],
          max_tokens: 5,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await r.json()) as any;
      results.deepseek.valid = r.ok && !!body?.choices?.[0]?.message?.content;
      results.deepseek.latencyMs = new Date().getTime() - t0;
      if (!r.ok)
        results.deepseek.error = body?.error?.message || `HTTP ${r.status}`;
    } catch (e: any) {
      results.deepseek.valid = false;
      results.deepseek.error = e?.message || "Request failed";
      results.deepseek.latencyMs = new Date().getTime() - t0;
    }
  }

  // urlscan.io
  const usKey = process.env.URLSCAN_API_KEY || "";
  results.urlscan = { configured: !!usKey };
  if (usKey) {
    const t0 = new Date().getTime();
    try {
      // Lightweight test: search for a known domain (doesn't consume scan quota)
      const r = await fetch(
        "https://urlscan.io/api/v1/search/?q=domain:example.com&size=1",
        {
          headers: { "API-Key": usKey },
          signal: AbortSignal.timeout(10_000),
        },
      );
      const body = (await r.json()) as any;
      results.urlscan.valid = r.ok && Array.isArray(body?.results);
      results.urlscan.latencyMs = new Date().getTime() - t0;
      if (!r.ok) results.urlscan.error = body?.message || `HTTP ${r.status}`;
    } catch (e: any) {
      results.urlscan.valid = false;
      results.urlscan.error = e?.message || "Request failed";
      results.urlscan.latencyMs = new Date().getTime() - t0;
    }
  }

  return res.json({
    success: true,
    keys: results,
    timestamp: new Date().toISOString(),
  });
});

// ─── Admin: trigger DB cleanup immediately ──────────────────────────────────
app.post("/api/admin/db/cleanup", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  try {
    await runDbCleanupNow();
    return res.json({
      success: true,
      message: "Cleanup completed",
      timestamp: new Date().toISOString(),
    });
  } catch (e: any) {
    console.error("[Admin] DB cleanup failed:", e);
    return res.status(500).json({ error: "Cleanup failed" });
  }
});

// API domain root endpoints (crawler-friendly)
app.get("/", (_req, res) => {
  setAgentDiscoveryLinkHeaders(res);
  return res.status(200).json({
    service: "aivis-api",
    status: "ok",
    docs_hint: "/api/health",
  });
});

// /robots.txt is served as a static file from client/public/robots.txt, which is
// auto-generated from the route table by client/scripts/prerender-routes.mjs so it
// stays in sync with real routes (private/authenticated paths disallowed). The
// previous inline route here duplicated that file with a divergent, hand-curated
// list and is removed to keep a single source of truth.
app.get("/sitemap.xml", async (_req, res) => {
  res.type("application/xml");

  const resolveSitemapStaticPath = (fileName: string): string | null => {
    const candidates = [
      path.resolve(process.cwd(), "dist/client", fileName),
      path.resolve(process.cwd(), "client/dist", fileName),
      path.resolve(process.cwd(), "client/public", fileName),
      path.resolve(process.cwd(), "dist", fileName),
    ];

    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }

    return null;
  };

  // Prefer the fully-generated static sitemap produced by prerender-routes.mjs
  // (241 URLs) over the short hardcoded fallback (~50 URLs).
  const staticSitemap = resolveSitemapStaticPath("sitemap.xml");
  if (staticSitemap) {
    try {
      const xml = await readFile(staticSitemap, "utf8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch {
      // fall through to dynamic generation
    }
  }

  const siteUrl = String(
    process.env.FRONTEND_URL || "https://aivis.biz",
  ).replace(/\/+$/, "");
  const lastmod = "2026-05-19";
  const routes = [
    { path: "/", changefreq: "weekly", priority: "1.0" },
    { path: "/landing", changefreq: "weekly", priority: "0.9" },
    { path: "/pricing", changefreq: "weekly", priority: "0.9" },
    { path: "/analyze", changefreq: "weekly", priority: "0.9" },
    { path: "/api-docs", changefreq: "monthly", priority: "0.8" },
    { path: "/faq", changefreq: "monthly", priority: "0.8" },
    { path: "/guide", changefreq: "monthly", priority: "0.8" },
    { path: "/help", changefreq: "monthly", priority: "0.7" },
    { path: "/support", changefreq: "monthly", priority: "0.7" },
    { path: "/about", changefreq: "monthly", priority: "0.7" },
    { path: "/why-ai-visibility", changefreq: "monthly", priority: "0.8" },
    { path: "/blogs", changefreq: "weekly", priority: "0.8" },
    {
      path: "/blogs/why-i-built-aivis-when-i-realized-most-websites-are-invisible-to-ai",
      changefreq: "monthly",
      priority: "0.8",
    },
    {
      path: "/blogs/before-you-build-another-saas-run-this-30-second-reality-check",
      changefreq: "monthly",
      priority: "0.7",
    },
    {
      path: "/blogs/answer-engine-optimization-2026-why-citation-readiness-matters",
      changefreq: "monthly",
      priority: "0.85",
    },
    {
      path: "/blogs/why-traditional-seo-tactics-fail-for-ai-visibility",
      changefreq: "monthly",
      priority: "0.8",
    },
    {
      path: "/blogs/building-author-authority-for-citations-e-e-a-t-in-ai-era",
      changefreq: "monthly",
      priority: "0.8",
    },
    {
      path: "/blogs/how-llms-parse-your-content-technical-breakdown",
      changefreq: "monthly",
      priority: "0.85",
    },
    {
      path: "/blogs/geo-adaptive-ai-ranking-location-intelligence-shapes-answers",
      changefreq: "monthly",
      priority: "0.8",
    },
    {
      path: "/blogs/from-invisible-to-cited-case-study-brand-citation-growth",
      changefreq: "monthly",
      priority: "0.85",
    },
    {
      path: "/blogs/google-search-console-data-ai-visibility-monitoring",
      changefreq: "monthly",
      priority: "0.8",
    },
    {
      path: "/blogs/7-step-implementation-roadmap-audit-to-live-citations-30-days",
      changefreq: "monthly",
      priority: "0.85",
    },
    {
      path: "/blogs/google-search-console-2026-what-actually-matters-now",
      changefreq: "weekly",
      priority: "0.85",
    },
    {
      path: "/blogs/the-river-changed-direction-why-ai-answer-engines-rewrote-the-web",
      changefreq: "weekly",
      priority: "0.9",
    },
    {
      path: "/ai-search-visibility-2026",
      changefreq: "monthly",
      priority: "0.8",
    },
    { path: "/insights", changefreq: "weekly", priority: "0.9" },
    { path: "/aeo-playbook-2026", changefreq: "monthly", priority: "0.8" },
    { path: "/geo-ai-ranking-2026", changefreq: "monthly", priority: "0.8" },
    { path: "/compare", changefreq: "monthly", priority: "0.7" },
    {
      path: "/compare/aivis-vs-otterly",
      changefreq: "monthly",
      priority: "0.75",
    },
    {
      path: "/compare/aivis-vs-reaudit",
      changefreq: "monthly",
      priority: "0.7",
    },
    {
      path: "/compare/aivis-vs-profound",
      changefreq: "monthly",
      priority: "0.65",
    },
    { path: "/benchmarks", changefreq: "monthly", priority: "0.8" },
    { path: "/workflow", changefreq: "monthly", priority: "0.74" },
    { path: "/methodology", changefreq: "monthly", priority: "0.7" },
    { path: "/server-headers", changefreq: "monthly", priority: "0.77" },
    { path: "/tools/schema-validator", changefreq: "monthly", priority: "0.7" },
    { path: "/tools/robots-checker", changefreq: "monthly", priority: "0.8" },
    {
      path: "/tools/content-extractability",
      changefreq: "monthly",
      priority: "0.79",
    },
    { path: "/verify-license", changefreq: "monthly", priority: "0.5" },
    { path: "/compliance", changefreq: "monthly", priority: "0.6" },
    { path: "/integrations", changefreq: "monthly", priority: "0.7" },
    { path: "/competitive-landscape", changefreq: "monthly", priority: "0.88" },
    { path: "/changelog", changefreq: "weekly", priority: "0.7" },
    { path: "/glossary", changefreq: "monthly", priority: "0.8" },
    { path: "/press", changefreq: "monthly", priority: "0.8" },
    { path: "/privacy", changefreq: "monthly", priority: "0.5" },
    { path: "/terms", changefreq: "monthly", priority: "0.5" },
  ];

  const body = routes
    .map((route) =>
      [
        "  <url>",
        `    <loc>${siteUrl}${route.path}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        `    <changefreq>${route.changefreq}</changefreq>`,
        `    <priority>${route.priority}</priority>`,
        "  </url>",
      ].join("\n"),
    )
    .join("\n");

  return res.send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
  );
});

// ── Sitemap index (discovery root for 100-1000 page scale) ───────────────────
// Serves the pregenerated sitemap-index.xml from dist/client/ or falls back
// to a dynamic index that references all known sub-sitemaps.
app.get("/sitemap-index.xml", async (_req, res) => {
  res.type("application/xml");
  const resolveSitemapStaticPath = (fileName: string): string | null => {
    const candidates = [
      path.resolve(process.cwd(), "dist/client", fileName),
      path.resolve(process.cwd(), "client/dist", fileName),
      path.resolve(process.cwd(), "client/public", fileName),
      path.resolve(process.cwd(), "dist", fileName),
    ];

    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }

    return null;
  };

  const staticIndex = resolveSitemapStaticPath("sitemap-index.xml");
  if (staticIndex) {
    try {
      const xml = await readFile(staticIndex, "utf8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch {
      // fall through
    }
  }
  const siteUrl = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");
  const today = new Date().toISOString().slice(0, 10);
  const subMaps = [
    "sitemap-core.xml",
    "sitemap-blogs.xml",
    "sitemap-keywords.xml",
    "sitemap-public-audits.xml",
  ];
  const entries = subMaps
    .map(
      (s) =>
        `  <sitemap><loc>${siteUrl}/${s}</loc><lastmod>${today}</lastmod></sitemap>`,
    )
    .join("\n");
  return res.send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>\n`,
  );
});

// ── Themed sub-sitemap endpoints ─────────────────────────────────────────────
// Serve the pregenerated split sitemaps produced by prerender-routes.mjs.
// These are static files so they get a 1-hour cache. No dynamic fallback
// needed , the sitemap-index.xml fallback above covers bootstrapping.
for (const sub of ["sitemap-core.xml", "sitemap-blogs.xml", "sitemap-keywords.xml"]) {
  app.get(`/${sub}`, async (_req, res) => {
    res.type("application/xml");
    const candidates = [
      path.resolve(process.cwd(), "dist/client", sub),
      path.resolve(process.cwd(), "client/dist", sub),
      path.resolve(process.cwd(), "client/public", sub),
      path.resolve(process.cwd(), "dist", sub),
    ];
    const staticFile = candidates.find((candidate) => existsSync(candidate));
    if (staticFile) {
      try {
        const xml = await readFile(staticFile, "utf8");
        res.setHeader("Cache-Control", "public, max-age=3600");
        return res.send(xml);
      } catch {
        // fall through
      }
    }
    return res.status(404).type("text/plain").send("Sitemap not generated yet. Run build.");
  });
}
if (process.env.SENTRY_DSN) Sentry.setupExpressErrorHandler(app);

// ── Global error handler - catches unhandled errors from all routes ──────────
app.use((err: any, req: any, res: any, _next: any) => {
  const requestId =
    String(req?.headers?.["x-request-id"] || req?.headers?.["x-correlation-id"] || "").trim() ||
    `req_${randomUUID()}`;
  const route = `${req?.method || "UNKNOWN"} ${req?.originalUrl || req?.url || "unknown"}`;
  const userId = String(req?.user?.id || req?.auth?.userId || "anonymous");

  console.error("[GlobalErrorHandler]", {
    requestId,
    route,
    userId,
    status: err?.status || 500,
    code: err?.code || null,
    message: err?.message || String(err),
    stack: process.env.NODE_ENV === "production" ? undefined : err?.stack,
  });
  if (process.env.SENTRY_DSN) {
    Sentry.withScope((scope) => {
      scope.setTag("request_id", requestId);
      scope.setTag("route", route);
      scope.setUser(userId === "anonymous" ? null : { id: userId });
      Sentry.captureException(err);
    });
  }
  if (res.headersSent) {
    console.warn(
      "[GlobalErrorHandler] Headers already sent, error not delivered to client:",
      { requestId, route, userId, message: err?.message || String(err) },
    );
    return;
  }

  res.setHeader("X-Request-Id", requestId);

  const origin = String(req?.headers?.origin || "");
  if (
    origin &&
    (AUTH_CORS_ALLOWLIST.includes(normalizeOrigin(origin)) ||
      isAllowedCorsOrigin(origin) ||
      isTrustedAivisOrigin(origin))
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }

  res.status(err.status || 500).json({
    error: "Internal server error",
    code: "INTERNAL_ERROR",
    requestId,
  });
});

// Serve compiled frontend (single-service)
const clientDist = path.resolve(process.cwd(), "client/dist");
if (existsSync(clientDist)) {
  // Hashed assets get immutable cache; everything else gets short cache with revalidation
  app.use(
    "/assets",
    express.static(path.join(clientDist, "assets"), {
      maxAge: "365d",
      immutable: true,
      redirect: false,
    }),
    // If a hashed asset isn't on disk (stale deploy gap), return 404 rather than
    // falling through to the SPA catch-all which would serve index.html with
    // Content-Type: text/html — causing a fatal MIME type mismatch for ES modules.
    (_req: Request, res: Response) => {
      res.status(404).json({ error: "Asset not found — redeploy may be in progress" });
    },
  );
  app.use(
    express.static(clientDist, {
      maxAge: "24h",
      index: false,
      redirect: false,
      setHeaders: (res, servedPath) => {
        if (/\.html?$/i.test(servedPath)) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          res.setHeader("Pragma", "no-cache");
          res.setHeader("Expires", "0");
        } else if (/\.xml$/i.test(servedPath)) {
          // Explicit XML content-type + nosniff prevents browsers and extensions
          // from treating sitemaps as HTML (blocks rogue <div> injection from
          // browser extensions that scan every HTML response).
          res.setHeader("Content-Type", "application/xml; charset=utf-8");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
        } else if (/\.(png|jpe?g|webp|avif|gif|svg|ico)$/i.test(servedPath)) {
          // Non-hashed public images: 24h fresh + 7d stale-while-revalidate avoids mixed-version churn
          res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
        }
      },
    }),
  );
}

// ── Internal Worker API ───────────────────────────────────────────────────────
// These routes are called by stream workers via X-Worker-Secret header.
// Never exposed to the public , no authRequired middleware.
const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET ?? "";

function requireWorkerSecret(req: Request, res: Response): boolean {
  const headerSecret = String(req.headers["x-worker-secret"] || "").trim();
  const bearerSecret = String(req.get("authorization") || "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const provided = headerSecret || bearerSecret;

  if (!INTERNAL_API_SECRET || !provided || provided !== INTERNAL_API_SECRET) {
    res.status(403).json({ error: "Forbidden" });
    return false;
  }
  return true;
}

function extractJsonLdBlocks(rawContent: string): unknown[] {
  const content = String(rawContent || "").trim();
  if (!content) return [];

  const blocks: unknown[] = [];

  // Case 1: asset content is raw JSON object/array
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === "object") blocks.push(item);
      }
      if (blocks.length) return blocks;
    } else if (parsed && typeof parsed === "object") {
      return [parsed];
    }
  } catch {
    // Case 2 below: HTML/script wrapper
  }

  // Case 2: one or more <script type="application/ld+json"> blocks
  const scriptRegex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(content))) {
    const scriptBody = String(match[1] || "").trim();
    if (!scriptBody) continue;
    try {
      const parsed = JSON.parse(scriptBody);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") blocks.push(item);
        }
      } else if (parsed && typeof parsed === "object") {
        blocks.push(parsed);
      }
    } catch {
      // ignore malformed block
    }
  }

  return blocks;
}

app.get("/api/internal/fixpacks/active", async (req: Request, res: Response) => {
  if (!requireWorkerSecret(req, res)) return;

  const targetUrl = String(req.query.url || "").trim();
  if (!targetUrl) {
    return res.status(400).json({ error: "url query param required" });
  }

  try {
    const pool = getPool();

    const fixpackRows = await pool.query(
      `SELECT fp.id,
              fp.created_at,
              fp.status,
              COALESCE(json_agg(
                json_build_object(
                  'asset_type', fa.asset_type,
                  'content', fa.content
                )
              ) FILTER (WHERE fa.id IS NOT NULL), '[]'::json) AS assets
         FROM audits a
         JOIN fixpacks fp ON fp.audit_run_id = a.id
         LEFT JOIN fixpack_assets fa ON fa.fixpack_id = fp.id
        WHERE a.url = $1
          AND COALESCE(fp.status, 'pending') IN ('approved', 'done', 'completed', 'ready', 'edge_injectable')
        GROUP BY fp.id, fp.created_at, fp.status
        ORDER BY fp.created_at DESC
        LIMIT 1`,
      [targetUrl],
    );

    if (!fixpackRows.rows.length) {
      return res.json({ schemas: [] });
    }

    const row = fixpackRows.rows[0] as any;
    const assets: Array<{ asset_type?: string; content?: string }> = Array.isArray(row.assets)
      ? row.assets
      : [];

    const schemaAssetTypes = new Set([
      "schema_patch",
      "json_ld",
      "jsonld",
      "structured_data",
      "html_snippet",
    ]);

    const schemas: unknown[] = [];
    for (const asset of assets) {
      const assetType = String(asset?.asset_type || "").toLowerCase();
      if (!schemaAssetTypes.has(assetType)) continue;
      const blocks = extractJsonLdBlocks(String(asset?.content || ""));
      for (const block of blocks) {
        schemas.push(block);
      }
    }

    return res.json({ schemas });
  } catch (err: any) {
    console.error("[internal/fixpacks/active] failed:", err?.message || err);
    return res.status(500).json({ error: "Failed to load active fixpacks" });
  }
});

app.post("/api/internal/worker/publish-page", express.json({ limit: "64kb" }), async (req: Request, res: Response) => {
  if (!requireWorkerSecret(req, res)) return;
  const { scanId, userId, url, remediationPages } = req.body ?? {};
  if (!scanId || !userId || !url) {
    return res.status(400).json({ error: "scanId, userId, url required" });
  }
  try {
    const pool = getPool();
    // Persist each remediation page to citation_tests table
    const pages = Array.isArray(remediationPages) ? remediationPages : [];
    if (pages.length === 0) {
      console.warn(`[worker/publish-page] scanId=${scanId} received 0 pages , contract mismatch or empty worker output`);
    }
    for (const page of pages.slice(0, 20)) {
      await pool.query(
        `INSERT INTO citation_tests (scan_id, query, source, result, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT DO NOTHING`,
        [
          scanId,
          String(page.query ?? "").slice(0, 500),
          "worker:publish",
          JSON.stringify({ url, schema: page.schema, faqCount: page.faqCount }),
        ]
      );
    }
    return res.json({ success: true, stored: pages.length });
  } catch (e: any) {
    console.error("[worker/publish-page] DB write failed:", e?.message);
    return res.status(500).json({ error: "DB write failed" });
  }
});

app.post("/api/internal/worker/brand-mention", express.json({ limit: "16kb" }), async (req: Request, res: Response) => {
  if (!requireWorkerSecret(req, res)) return;
  const { scanId, userId, url, entityName } = req.body ?? {};
  if (!scanId || !userId) {
    return res.status(400).json({ error: "scanId, userId required" });
  }
  if (!entityName || String(entityName).trim() === "") {
    console.warn(`[worker/brand-mention] scanId=${scanId} received blank entityName , contract mismatch`);
  }
  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO brand_mentions (scan_id, entity_name, source_url, detected_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT DO NOTHING`,
      [scanId, String(entityName ?? "").slice(0, 200), String(url ?? "").slice(0, 500)]
    );
    return res.json({ success: true });
  } catch (e: any) {
    console.error("[worker/brand-mention] write failed:", e?.message);
    throw e;
  }
});

// Server-rendered META for shared public reports. The share URL is the SPA route
// /reports/public/:slug , without this, crawlers (GPTBot, ClaudeBot, PerplexityBot,
// Grok, Twitterbot, Slack/Discord/WhatsApp scrapers) only ever see the generic
// homepage shell, so the shared card shows no score and no custom message. We
// inject the real score, a custom share message, report JSON-LD, and a <noscript>
// summary into the shell so the report is readable WITHOUT executing JS, while the
// React app still mounts and renders the interactive page for human visitors.
app.get("/reports/public/:slug", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!existsSync(clientDist)) return next();
    const slug = String(req.params.slug || "").trim();
    if (!slug) return next();

    const resolved = await resolvePublicReportReference(slug).catch(() => null);
    if (!resolved?.auditId) return next();

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT a.id, a.url, a.visibility_score, a.result, a.created_at, COALESCE(u.tier,'observer') AS owner_tier
         FROM audits a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1 LIMIT 1`,
      [resolved.auditId],
    );
    const audit = rows[0];
    if (!audit) return next();

    const shared = buildPublicSharedResult(audit.result, audit.owner_tier || "observer");
    const result = isRecord(shared.result) ? (shared.result as Record<string, unknown>) : {};
    const score = Math.round(Number(audit.visibility_score ?? (result.visibility_score as number) ?? 0));
    let host = String(audit.url || "");
    try { host = new URL(host).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }

    const grades = Array.isArray(result.category_grades)
      ? (result.category_grades as Array<{ label?: string; grade?: string; score?: number }>)
      : [];
    const ranked = grades.filter((g) => typeof g.score === "number").sort((a, b) => (b.score as number) - (a.score as number));
    const strongest = ranked[0];
    const weakest = ranked[ranked.length - 1];
    const band = score >= 80 ? "Strong" : score >= 65 ? "Good" : score >= 50 ? "Moderate" : "Needs work";

    const title = `${host} , CITE LEDGER ${score}/100 · AI Citation Audit`;
    const parts = [`${host} scored ${score}/100 (${band}) on AiVIS Cite Ledger — AI citation readiness across ten scoring families (avs-v3).`];
    if (strongest?.label) parts.push(`Strongest: ${strongest.label} (${strongest.grade}).`);
    if (weakest?.label && weakest !== strongest) parts.push(`Weakest: ${weakest.label} (${weakest.grade}).`);
    parts.push("Evidence-backed, BRAG-linked findings.");
    const message = parts.join(" ");
    const canonical = `https://aivis.biz/reports/public/${encodeURIComponent(slug)}`;
    const ogImage = `https://aivis.biz/api/public/audits/og-image?token=${encodeURIComponent(slug)}`;

    // Pull real citation-ledger rows for this audit so the public page can show
    // actual evidence hashes , proving the immutable ledger is real, not marketing copy.
    const { rows: ledgerRows } = await pool.query<{
      id: string;
      evidence_hash: string | null;
      ledger_hash: string | null;
      source_type: string | null;
      model: string | null;
      cited: boolean | null;
      created_at: Date;
    }>(
      `SELECT cl.id, cl.evidence_hash, cl.ledger_hash, cl.source_type, cl.model, cl.cited, cl.created_at
         FROM citation_ledger cl
         JOIN scan_runs sr ON sr.id = cl.scan_id
        WHERE sr.audit_id = $1
        ORDER BY cl.created_at ASC
        LIMIT 5`,
      [resolved.auditId],
    ).catch(() => ({ rows: [] as Array<{ id: string; evidence_hash: string | null; ledger_hash: string | null; source_type: string | null; model: string | null; cited: boolean | null; created_at: Date }> }));

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "Report",
      name: title,
      headline: title,
      description: message,
      url: canonical,
      datePublished: new Date(audit.created_at || Date.now()).toISOString(),
      about: { "@type": "WebSite", url: String(audit.url || "") },
      author: { "@type": "Organization", name: "AiVIS Cite Ledger", url: "https://aivis.biz/" },
      publisher: { "@type": "Organization", name: "AiVIS Cite Ledger", url: "https://aivis.biz/" },
    };

    const esc = escapeHtmlInline;
    let html = await readFile(path.join(clientDist, "index.html"), "utf8");
    html = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`)
      .replace(/<link rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(canonical)}" />`)
      .replace(/(<meta name="description" content=")[^"]*(")/i, `$1${esc(message)}$2`)
      .replace(/(<meta property="og:title" content=")[^"]*(")/i, `$1${esc(title)}$2`)
      .replace(/(<meta property="og:description" content=")[^"]*(")/i, `$1${esc(message)}$2`)
      .replace(/(<meta property="og:url" content=")[^"]*(")/i, `$1${esc(canonical)}$2`)
      .replace(/(<meta property="og:image" content=")[^"]*(")/i, `$1${esc(ogImage)}$2`)
      .replace(/(<meta name="twitter:title" content=")[^"]*(")/i, `$1${esc(title)}$2`)
      .replace(/(<meta name="twitter:description" content=")[^"]*(")/i, `$1${esc(message)}$2`)
      .replace(/(<meta name="twitter:image" content=")[^"]*(")/i, `$1${esc(ogImage)}$2`);

    // Build the ledger-evidence panel shown to crawlers and no-JS visitors.
    // Real hash values prove the immutable ledger exists , not marketing copy.
    const ledgerPanel = ledgerRows.length > 0
      ? `<section id="cite-ledger-evidence" style="font-family:monospace;font-size:11px;color:#94a3b8;background:#05070f;border-top:1px solid rgba(255,255,255,0.07);padding:20px 24px;margin:0">` +
      `<p style="font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#6b7280;margin-bottom:10px">Cite Ledger · Immutable Evidence Records (${ledgerRows.length} entries)</p>` +
      `<table style="border-collapse:collapse;width:100%;font-size:10px">` +
      `<thead><tr style="color:#475569">` +
      `<th style="text-align:left;padding:3px 8px 3px 0">Evidence Hash</th>` +
      `<th style="text-align:left;padding:3px 8px">Ledger Hash</th>` +
      `<th style="text-align:left;padding:3px 8px">Source</th>` +
      `<th style="text-align:left;padding:3px 8px">Cited</th>` +
      `</tr></thead><tbody>` +
      ledgerRows.map((r) => {
        const evHash = esc(String(r.evidence_hash || "").slice(0, 16));
        const lgHash = esc(String(r.ledger_hash || "").slice(0, 16));
        const src = esc(String(r.source_type || r.model || "rule_engine"));
        const cited = r.cited ? "yes" : "no";
        return `<tr>` +
          `<td style="padding:3px 8px 3px 0;color:#22d3ee">${evHash}…</td>` +
          `<td style="padding:3px 8px;color:#6b7280">${lgHash ? lgHash + "…" : ","}</td>` +
          `<td style="padding:3px 8px;color:#94a3b8">${src}</td>` +
          `<td style="padding:3px 8px;color:${r.cited ? "#22ff6e" : "#6b7280"}">${cited}</td>` +
          `</tr>`;
      }).join("") +
      `</tbody></table>` +
      `<p style="margin-top:8px;color:#374151">Audit ID: ${esc(String(resolved.auditId))}</p>` +
      `</section>`
      : "";

    const noscript =
      `<noscript><h1>${esc(title)}</h1><p>${esc(message)}</p>` +
      (grades.length
        ? `<ul>${grades.map((g) => `<li>${esc(String(g.label || ""))}: ${esc(String(g.grade || ""))} (${Math.round(Number(g.score || 0))}/100)</li>`).join("")}</ul>`
        : "") +
      `<p><a href="${esc(canonical)}">View the full evidence-backed AI citation report</a></p></noscript>`;
    html = html
      .replace("</head>", `  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n</head>`)
      .replace(/<div id="root">/, `${noscript}<div id="root">`)
      .replace("</body>", `${ledgerPanel}</body>`);

    return res.type("text/html").send(html);
  } catch (err: any) {
    console.warn("[reports/public] meta injection failed (serving SPA shell):", err?.message || err);
    return next();
  }
});

// SSR meta for Cite Ledger /r/:domain/:findingSlug permanent share links.
// Bots get real OG tags + <noscript> summary; React SPA mounts for humans.
app.get("/r/:domain/:findingSlug", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!existsSync(clientDist)) return next();
    const domainParam = citeLedgerSlugify(decodeURIComponent(String(req.params.domain || "")));
    const findingSlugParam = citeLedgerSlugify(decodeURIComponent(String(req.params.findingSlug || "")));
    if (!domainParam || !findingSlugParam) return next();

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
         a.url,
         COALESCE(a.visibility_score, 0)::float8 AS nas_score,
         a.result,
         a.created_at
       FROM public_report_links pr
       INNER JOIN audits a ON a.id = pr.audit_id
       WHERE pr.is_active = TRUE
         AND LOWER(REGEXP_REPLACE(REGEXP_REPLACE(a.url, '^https?://(www\\.)?', ''), '[^a-z0-9]', '-', 'gi')) LIKE $1
       ORDER BY a.created_at DESC LIMIT 20`,
      [`${domainParam}%`],
    );

    let findingTitle = "";
    let description = "";
    let nasScore = 0;
    let priorityStr = "finding";

    for (const row of rows) {
      const result = isRecord(row.result) ? (row.result as Record<string, unknown>) : {};
      const recs: Array<Record<string, unknown>> = Array.isArray(result.recommendations)
        ? (result.recommendations as Array<Record<string, unknown>>)
        : [];
      const match = recs.find((r) => citeLedgerSlugify(String(r.title || r.label || "")) === findingSlugParam);
      if (!match) continue;
      findingTitle = String(match.title || match.label || "").trim();
      description = String(match.description || "").slice(0, 200);
      nasScore = Math.round(Number(row.nas_score || 0));
      const p = String(match.priority || match.severity || "").toLowerCase();
      priorityStr = p === "critical" || p === "high" ? "Critical finding"
        : p === "medium" ? "Priority finding"
          : p === "low" ? "High opportunity"
            : "Finding";
      break;
    }

    if (!findingTitle) return next();

    const htmlPath = path.join(clientDist, "index.html");
    if (!existsSync(htmlPath)) return next();
    let html = await readFile(htmlPath, "utf-8");

    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const title = `${domainParam} — ${findingTitle} | AiVIS Cite Ledger`;
    const ogDesc = `${priorityStr}: ${findingTitle}. NAS ${nasScore}/100 for ${domainParam}. Evidence-backed AI citation finding from AiVIS Cite Ledger.${description ? " " + description : ""}`;
    const canonical = `https://aivis.biz/r/${encodeURIComponent(domainParam)}/${encodeURIComponent(findingSlugParam)}`;
    const ogImage = `https://aivis.biz/api/public/audits/og-image?domain=${encodeURIComponent(domainParam)}&score=${nasScore}`;

    html = html
      .replace(/(<title>)[^<]*/i, `$1${esc(title)}`)
      .replace(/(<meta name="description" content=")[^"]*(")/i, `$1${esc(ogDesc)}$2`)
      .replace(/(<meta property="og:title" content=")[^"]*(")/i, `$1${esc(title)}$2`)
      .replace(/(<meta property="og:description" content=")[^"]*(")/i, `$1${esc(ogDesc)}$2`)
      .replace(/(<meta property="og:url" content=")[^"]*(")/i, `$1${esc(canonical)}$2`)
      .replace(/(<meta property="og:image" content=")[^"]*(")/i, `$1${esc(ogImage)}$2`)
      .replace(/(<meta name="twitter:title" content=")[^"]*(")/i, `$1${esc(title)}$2`)
      .replace(/(<meta name="twitter:description" content=")[^"]*(")/i, `$1${esc(ogDesc)}$2`);

    const noscript = `<noscript><article style="font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:24px;color:#e2e8f0;background:#0f1612;border-radius:12px;border:1px solid rgba(255,255,255,0.1)"><p style="font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#5dcaa5;margin-bottom:4px">AiVIS Cite Ledger · ${esc(domainParam)}</p><h1 style="font-size:1.4rem;font-weight:700;margin:0 0 12px">${esc(findingTitle)}</h1><p style="font-size:12px;color:#94a3b8;margin:0 0 8px">${esc(priorityStr)} · NAS ${nasScore}/100</p>${description ? `<p style="font-size:14px;color:#cbd5e1;line-height:1.6">${esc(description)}</p>` : ""}<a href="https://aivis.biz/r" style="color:#5dcaa5;font-size:12px">← All reports</a></article></noscript>`;
    html = html.replace("</body>", `${noscript}</body>`);

    return res.type("text/html").send(html);
  } catch (err: any) {
    console.warn("[/r/:domain/:findingSlug] meta injection failed:", err?.message || err);
    return next();
  }
});

// SPA fallback - serves HTML with CSP nonce injected into <script> tags
// NOTE: This must not swallow API or asset routes. Explicitly exclude
// known non-page paths so the fallback only handles navigational GETs.
app.use((req, res, next) => {
  // Fast-path: only consider GET requests that accept HTML
  if (req.method !== "GET" || !req.headers.accept || req.headers.accept.indexOf("text/html") === -1) {
    return next();
  }

  // Explicit exclusions: API, license endpoints, well-known metadata, asset roots,
  // and common static files that should never return the SPA shell.
  const excludedPrefixes = ["/api/", "/licenses", "/.well-known/", "/assets/", "/_next/", "/static/"];
  const excludedExact = ["/favicon.ico", "/robots.txt", "/sitemap.xml", "/sitemap-core.xml", "/sitemap-blogs.xml", "/sitemap-keywords.xml"];

  if (excludedPrefixes.some((p) => req.path.startsWith(p)) || excludedExact.includes(req.path)) {
    return next();
  }

  const userAgent = String(req.get("user-agent") || "").toLowerCase();
  const servePrerenderRoute =
    String(req.query.prerender || "") === "1" ||
    /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|linkedinbot|whatsapp|discordbot|slackbot|telegrambot|twitterbot|google-read-aloud|gptbot|chatgpt-user|claudebot|ccbot|perplexity/i.test(
      userAgent,
    );

  if (existsSync(clientDist)) {
    if (req.path === "/") {
      setAgentDiscoveryLinkHeaders(res);
    }
    if (servePrerenderRoute) {
      const normalizedPath = req.path.replace(/^\/+/, "").replace(/\/+$/, "");
      if (normalizedPath) {
        const routeIndexPath = path.resolve(clientDist, normalizedPath, "index.html");
        if (routeIndexPath.startsWith(path.resolve(clientDist)) && existsSync(routeIndexPath)) {
          return sendHtmlWithNonce(res, routeIndexPath, req);
        }
      }
    }
  }

  const rootIndex = path.join(clientDist, "index.html");
  if (existsSync(rootIndex)) return sendHtmlWithNonce(res, rootIndex, req);
  return next();
});

// Module-level ref so shutdown() can close the HTTP server before draining the pool.
let _httpServer: ReturnType<typeof app.listen> | null = null;

function ensureHttpServerStarted() {
  if (_httpServer) return _httpServer;
  return startHttpServer();
}

function startHttpServer() {
  const host = process.env.HOST || "0.0.0.0";
  const server = app.listen(HTTP_PORT, host, () => {
    console.log(`[startup] Server running on http://${host}:${HTTP_PORT} (${NODE_ENV})`);
    _httpServer = server;
    // Prevent MaxListenersExceededWarning from BullMQ + graceful-shutdown
    // attaching multiple 'close' listeners across restarts.
    server.setMaxListeners(0);

    // Validate Stripe configuration on startup
    import("./config/stripeConfig.js")
      .then(({ validateStripeConfig }) => {
        const validation = validateStripeConfig();
        if (!validation.isValid) {
          console.error(
            "[Stripe] Configuration invalid - missing prices:\n  " +
            validation.missingPrices.join("\n  "),
          );
        }
        if (validation.warnings.length) {
          console.warn(
            "[Stripe] Configuration warnings:\n  " +
            validation.warnings.join("\n  "),
          );
        }
        if (validation.isValid && validation.warnings.length === 0) {
          console.log("[Stripe] Configuration validated ✓");
        }
      })
      .catch((err) => {
        console.warn("[Stripe] Configuration validation failed (non-fatal):", err instanceof Error ? err.message : String(err));
      });

    if (NODE_ENV === "development") {
      import("./config/stripeConfig.js")
        .then(({ default: STRIPE_PRICING }) => {
          const driftErrors: string[] = [];
          const check = (label: string, actual: number, expected: number) => {
            if (actual !== expected)
              driftErrors.push(`${label}: got ${actual}, expected ${expected}`);
          };
          check(
            "alignment monthly cents",
            STRIPE_PRICING.alignment?.amountCents,
            PRICING.alignment.billing.monthly * 100,
          );
          check(
            "alignment yearly cents",
            STRIPE_PRICING.alignment?.yearlyAmountCents,
            PRICING.alignment.billing.yearly * 100,
          );
          check(
            "signal monthly cents",
            STRIPE_PRICING.signal?.amountCents,
            PRICING.signal.billing.monthly * 100,
          );
          check(
            "signal yearly cents",
            STRIPE_PRICING.signal?.yearlyAmountCents,
            PRICING.signal.billing.yearly * 100,
          );
          check(
            "scorefix monthly cents",
            STRIPE_PRICING.scorefix?.amountCents,
            PRICING.scorefix.billing.monthly * 100,
          );
          if (driftErrors.length) {
            console.error(
              "[Pricing Drift] Stripe config does not match PRICING contract:\n  " +
              driftErrors.join("\n  "),
            );
          } else {
            console.log("[Pricing] All Stripe amounts match PRICING contract ✓");
          }
        })
        .catch((err) => {
          console.warn("[Pricing] Pricing drift check failed (non-fatal):", err instanceof Error ? err.message : String(err));
        });
    }
  });

  // Render proxy compatibility
  // Global 5-minute hard wall: prevents zombie requests that bypass route-level timeouts.
  // Analyze routes override to 60s via PROXY_HARD_LIMIT_MS; SSE connections extend via keep-alive.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 121_000;
  server.requestTimeout = 300_000; // 5 min hard ceiling
  server.timeout = 300_000;

  console.log("[Startup] HTTP timeouts set for reverse proxy compatibility");

  return server;
}

// Graceful shutdown
async function shutdown(signal: string) {
  console.log(`[${signal}] Shutting down , stopping background loops`);
  // Scheduler must release its dedicated advisory-lock client before the
  // process exits. Await it so the lock + connection close cannot race
  // process.exit() below.
  try {
    await stopScheduler();
  } catch (err) {
    console.warn("[Shutdown] stopScheduler failed (non-fatal):", (err as Error)?.message || err);
  }
  // Requeue in-flight audits first so a redeploy doesn't leave scans locked.
  try {
    await stopAuditWorkerLoop(8_000);
  } catch (err) {
    console.warn("[Shutdown] stopAuditWorkerLoop failed (non-fatal):", (err as Error)?.message || err);
  }
  stopTrialExpiryLoop();
  stopRescanLoop();
  stopFrontierRecoveryLoop();
  stopFrontierConsumerWorker();
  stopCitationRevalidationLoop();
  stopScheduledPlatformNotificationLoop();
  stopAllAutoScoreFixLoops();
  stopCCPRLoop();
  stopMcpAuditLoop();
  stopMcpCreditDeductionRecoveryLoop();
  stopNewsletterLoop();
  stopMentionDigestLoop();
  void stopRescanQueueWorker();
  void stopExportQueueWorker();
  void stopCiteLedgerWorker();
  void stopGraphRagWorker();
  stopExtractionCacheCleanupLoop();
  stopProbeQueueWorker();
  GraphRAGTelemetry.stop();
  void GraphRAGTelemetry.flush();
  void AgentCrewOrchestrator.stop();
  await graphRAGTelemetryService.shutdown();

  // Close HTTP server first so no new connections are accepted while we drain.
  if (_httpServer) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        console.warn("[Shutdown] HTTP server did not close in 10s , forcing drain");
        resolve();
      }, 10_000);
      _httpServer!.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  await closePool();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

function isTransientDbDisconnect(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : String(err || "");
  return /EDBHANDLEREXITED|connection to database closed|Connection terminated unexpectedly|ECONNRESET|57P01|08P01/i.test(
    message,
  );
}

/**
 * Detect OCR worker errors from tesseract.js.
 * These occur when non-raster files (SVG, vector) are passed to the worker.
 * They are isolated to the OCR subsystem and must NOT crash the server.
 */
function isOcrWorkerError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err || "");
  const stack = err instanceof Error ? (err.stack || "") : "";
  return (
    /Error attempting to read image/i.test(message) ||
    /tesseract\.js.*createWorker/i.test(stack) ||
    (/tesseract/i.test(stack) && /worker/i.test(stack))
  );
}

/**
 * Detect recoverable client-socket errors. A client disconnecting from a
 * long-lived response (SSE progress streams, downloads) can produce a
 * write-after-end / broken-pipe / reset. These are scoped to a single dead
 * connection and must NEVER take down the whole API process , which is exactly
 * what happened when an audit-progress SSE write raced a disconnect.
 */
function isRecoverableSocketError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code || "";
  const message = err instanceof Error ? err.message : String(err || "");
  return (
    code === "ERR_STREAM_WRITE_AFTER_END" ||
    code === "EPIPE" ||
    code === "ECONNRESET" ||
    /write after end|ERR_STREAM_WRITE_AFTER_END|EPIPE|ECONNRESET|premature close/i.test(message)
  );
}

process.on("uncaughtException", (e) => {
  if (isTransientDbDisconnect(e)) {
    console.error(
      "[uncaughtException] Transient DB disconnect detected , resetting pool and continuing:",
      e,
    );
    resetPool();
    return;
  }
  if (isOcrWorkerError(e)) {
    console.warn(
      "[uncaughtException] OCR worker error (non-fatal, continuing):",
      (e instanceof Error ? e.message : String(e)),
    );
    return;
  }
  if (isRecoverableSocketError(e)) {
    console.warn(
      "[uncaughtException] Recoverable client-socket error (non-fatal, continuing):",
      (e instanceof Error ? e.message : String(e)),
    );
    return;
  }
  // Suppress ECONNREFUSED AggregateErrors from background health checks/retries
  // NOTE: AggregateError [ECONNREFUSED] has an empty .message — must check .stack too.
  const errorMsg = e instanceof Error ? e.message : String(e || "");
  const errorStack = e instanceof Error ? (e.stack || "") : "";
  if (
    e instanceof Error &&
    e.name === "AggregateError" &&
    (errorMsg.includes("ECONNREFUSED") || errorStack.includes("ECONNREFUSED"))
  ) {
    // Silently ignore these—they're expected when background workers probe unavailable services
    return;
  }
  console.error("[uncaughtException] Fatal - shutting down:", e);
  if (process.env.SENTRY_DSN) Sentry.captureException(e);
  shutdown("EXCEPTION");
});

process.on("unhandledRejection", (reason) => {
  if (isTransientDbDisconnect(reason)) {
    console.error(
      "[unhandledRejection] Transient DB disconnect detected , resetting pool and continuing:",
      reason,
    );
    resetPool();
    return;
  }
  // Mirror uncaughtException: OCR worker errors must never crash the server.
  if (isOcrWorkerError(reason)) {
    console.warn(
      "[unhandledRejection] OCR worker error (non-fatal, continuing):",
      reason instanceof Error ? reason.message : String(reason),
    );
    return;
  }
  // Puppeteer / browser-level errors (launch failure, browser crash, OOM) are
  // isolated to the scraper subsystem. Let the per-request catch handle them;
  // shutting down the server would drop all live SSE streams.
  const reasonMsg = reason instanceof Error ? reason.message : String(reason || "");
  // Treat x402 facilitator route configuration failures as non-fatal: these
  // indicate the remote facilitator does not support a requested scheme/network
  // for specific routes. We prefer to degrade paid/MCP routes rather than
  // crash the entire server when a facilitator capability mismatch occurs.
  if (
    reason instanceof Error &&
    (reason.name === 'RouteConfigurationError' || /facilitator does not support scheme|route configuration errors/i.test(reasonMsg))
  ) {
    console.warn('[unhandledRejection] x402 facilitator route configuration error (non-fatal):', reasonMsg.slice(0, 400));
    return;
  }
  const isBrowserError =
    /puppeteer|playwright|chromium|chrome|browser disconnected|target closed|page crashed|protocol error|session closed/i.test(
      reasonMsg,
    ) ||
    (reason instanceof Error &&
      /puppeteer|playwright|chromium|chrome|browser disconnected|target closed|page crashed|protocol error|session closed/i.test(
        reason.stack || "",
      ));
  if (isBrowserError) {
    console.warn(
      "[unhandledRejection] Playwright/browser error (non-fatal, continuing):",
      reasonMsg.slice(0, 200),
    );
    return;
  }
  if (isRecoverableSocketError(reason)) {
    console.warn(
      "[unhandledRejection] Recoverable client-socket error (non-fatal, continuing):",
      reasonMsg.slice(0, 200),
    );
    return;
  }
  // Suppress ECONNREFUSED AggregateErrors from background health checks/retries
  // (background tasks trying to reach unavailable services). These are non-fatal
  // and don't indicate a server issue—just log once and continue.
  // NOTE: AggregateError [ECONNREFUSED] has an empty .message — must check .stack too.
  const reasonStack = reason instanceof Error ? (reason.stack || "") : "";
  if (
    reason instanceof Error &&
    reason.name === "AggregateError" &&
    (reasonMsg.includes("ECONNREFUSED") || reasonStack.includes("ECONNREFUSED"))
  ) {
    // Silently ignore these—they're expected when background workers probe unavailable services
    return;
  }
  console.error(
    "[unhandledRejection] Unhandled promise rejection , initiating shutdown:",
    reason,
  );
  if (process.env.SENTRY_DSN)
    Sentry.captureException(
      reason instanceof Error ? reason : new Error(String(reason)),
    );
  shutdown("UNHANDLED_REJECTION");
});

// ─── Admin: Request logs (diagnostics & traffic analysis) ───────────────────
app.get("/api/admin/logs", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const { path, ip, statusCode, limit } = req.query;
  const logs = getRecentLogs({
    path: path ? String(path) : undefined,
    ip: ip ? String(ip) : undefined,
    statusCode: statusCode ? parseInt(statusCode as string, 10) : undefined,
    limit: limit ? parseInt(limit as string, 10) : 100,
  });
  res.json({ success: true, logs, count: logs.length });
});

// ─── Admin: Request statistics (traffic diagnostics) ───────────────────
app.get("/api/admin/logs/stats", adminLimiter, async (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const stats = getRequestStats();
  res.json({
    success: true,
    stats,
    generated_at: new Date().toISOString(),
    note: "Stats are based on recent requests kept in memory; restarting the server clears the buffer",
  });
});

// Start server
(async function start() {
  const startupBeginMs = new Date().getTime();
  startupObservedAt = new Date(startupBeginMs).toISOString();
  const runBackgroundLoopsRaw = String(
    process.env.RUN_BACKGROUND_LOOPS ?? process.env.RUN_WORKERS ?? "true",
  )
    .trim()
    .toLowerCase();
  const runBackgroundLoops = !["0", "false", "no", "off"].includes(
    runBackgroundLoopsRaw,
  );

  // ── Worker role gating ──────────────────────────────────────────────────
  // WORKER_ROLE controls which background processes this container starts.
  //   web        (default) , HTTP server + lightweight maintenance loops only
  //   api                 , legacy alias of web
  //   queue                , all Redis queue consumers + shared loops
  //   automation           , AI-driven background loops + shared loops
  //   fix                  , fix/PR workers + queue-core audit workers + shared loops
  // Enables clean role-splitting on Railway without multiple Dockerfiles.
  const rawWorkerRole = String(process.env.WORKER_ROLE || "web").trim().toLowerCase();
  const normalizedWorkerRole = rawWorkerRole === "api" ? "web" : rawWorkerRole;
  const VALID_WORKER_ROLES = new Set(["web", "api", "queue", "audit", "automation", "fix", "all"]);
  if (!VALID_WORKER_ROLES.has(normalizedWorkerRole)) {
    console.warn(`[Startup] Unknown WORKER_ROLE="${rawWorkerRole}"; treating as "web" (valid: web | api | queue | audit | automation | fix | all)`);
  }
  const workerRole = VALID_WORKER_ROLES.has(normalizedWorkerRole) ? normalizedWorkerRole : "web";
  const workerComponentsRaw = String(process.env.WORKER_COMPONENTS || "").trim().toLowerCase();
  const workerComponents = new Set(
    workerComponentsRaw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  );

  // WORKER_COMPONENTS can override role defaults for safer dynamic orchestration:
  // queue-core, fix-pr, automation
  const queueEnabledByEnv = ["1", "true", "yes", "on"].includes(String(process.env.ENABLE_QUEUE || "").trim().toLowerCase()) || ["1", "true", "yes", "on"].includes(String(process.env.ENABLE_AUDIT_WORKER || "").trim().toLowerCase());
  const runQueueWorkers = workerRole === "queue" || workerRole === "audit" || workerRole === "fix" || workerRole === "all" || queueEnabledByEnv || workerComponents.has("queue-core") || workerComponents.has("queue");
  const runAutomationLoops = workerRole === "automation" || workerRole === "all";
  const runFixPrWorkers =
    workerRole === "fix" || workerRole === "all" ||
    workerComponents.has("fix-pr") ||
    workerComponents.has("fix") ||
    workerComponents.has("pr");
  console.log(`[Startup] Worker role: ${workerRole} (queue=${runQueueWorkers} automation=${runAutomationLoops} fix=${runFixPrWorkers})`);
  if (NODE_ENV === "production" && !runQueueWorkers) {
    console.log(
      "[Startup][warn] Queue-core workers are disabled in production. Live /api/analyze audit queues may stall unless a queue worker container is running.",
    );
  }
  startupRoleSnapshot = {
    worker_role: workerRole,
    worker_components: workerComponentsRaw || "default",
    queue_workers_enabled: runQueueWorkers,
    automation_loops_enabled: runAutomationLoops,
    fix_pr_workers_enabled: runFixPrWorkers,
    background_loops_enabled: runBackgroundLoops,
  };

  if (NODE_ENV === "production") {
    const mockModeEnabled = [
      "ENABLE_MOCK_SCAN_MODE",
      "SCAN_MOCK_DATA",
      "ALLOW_SCAN_MOCK_DATA",
      "MOCK_SCAN_MODE",
    ].some((key) => ["1", "true", "yes", "on"].includes(String(process.env[key] || "").trim().toLowerCase()));

    if (mockModeEnabled) {
      console.error("[Startup] FATAL: mock scan mode flags are not allowed in production.");
      process.exit(1);
    }

    const redisUrl = String(process.env.REDIS_URL || "").trim();
    if (!redisUrl) {
      console.warn("[Startup] WARNING: REDIS_URL not configured. Disabling queue workers, automation loops, and fix workers.");
      console.warn("[Startup] API will continue to serve requests. Set REDIS_URL and restart to enable workers.");
      // Force API-only mode (web) when Redis is unavailable
      process.env.WORKER_ROLE = "web";
    }
  }

  // ── Fail-fast: reject startup if critical env vars are missing ──────────
  const missingVars: string[] = [];
  if (!process.env.DATABASE_URL) missingVars.push("DATABASE_URL");
  if (!process.env.JWT_SECRET) missingVars.push("JWT_SECRET");
  if (!(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY))
    missingVars.push("OPENROUTER_API_KEY (or OPEN_ROUTER_API_KEY)");
  if (missingVars.length && NODE_ENV === "production") {
    const missingText = missingVars.join(", ");
    if (STRICT_STARTUP_ENV_ENABLED) {
      console.error(
        `[Startup] FATAL: Missing required env vars: ${missingText}. Aborting.`,
      );
      process.exit(1);
    }
    console.warn(
      `[Startup] WARNING: Missing required env vars in production; continuing in degraded mode: ${missingText}`,
    );
  } else if (missingVars.length) {
    console.warn(
      `[Startup] WARNING: Missing env vars (non-fatal in ${NODE_ENV}): ${missingVars.join(", ")}`,
    );
  }

  if (NODE_ENV === "production" && ENABLE_DEPRECATED_INSTANT_AUDIT_V1) {
    console.error(
      "[Startup] FATAL: ENABLE_DEPRECATED_INSTANT_AUDIT_V1 cannot be enabled in production. Deprecated v1 instant-audit routes return 410/501 and violate public route contracts.",
    );
    process.exit(1);
  }

  const startupRequiredTierRaw = String(process.env.STARTUP_REQUIRED_FEATURE_TIER || "observer").trim();
  const startupRequiredTier = uiTierFromCanonical(startupRequiredTierRaw as CanonicalTier);
  const missingTierDependencies: string[] = [];

  if (meetsMinimumTier(startupRequiredTier, "starter")) {
    if (!process.env.DATAFORSEO_LOGIN || !process.env.DATAFORSEO_PASSWORD) {
      missingTierDependencies.push("DATAFORSEO_LOGIN+DATAFORSEO_PASSWORD (starter+ backlink authority)");
    }
  }
  if (meetsMinimumTier(startupRequiredTier, "alignment")) {
    if (!process.env.SERP_API_KEY) {
      missingTierDependencies.push("SERP_API_KEY (alignment+ SERP intelligence)");
    }
    if (!process.env.GOOGLE_KG_KEY) {
      missingTierDependencies.push("GOOGLE_KG_KEY (alignment+ entity linking)");
    }
  }

  if (missingTierDependencies.length > 0) {
    const dependencyText = missingTierDependencies.join(", ");
    if (NODE_ENV === "production") {
      console.error(
        `[Startup] FATAL: Missing tier-required integration keys for STARTUP_REQUIRED_FEATURE_TIER=${startupRequiredTier}: ${dependencyText}`,
      );
      process.exit(1);
    }
    console.warn(
      `[Startup] WARNING: Missing tier-required integration keys for STARTUP_REQUIRED_FEATURE_TIER=${startupRequiredTier}: ${dependencyText}`,
    );
  }
  const scoringEnvDiagnostics = (() => {
    const keyPresent = Boolean(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY);
    const model = String(
      process.env.SCORING_MODEL ||
      process.env.AI_SCORING_MODEL ||
      process.env.OPENROUTER_SCORING_MODEL ||
      process.env.OPENROUTER_MODEL ||
      process.env.LLM_MODEL ||
      process.env.PROVIDER_MODEL ||
      process.env.SIGNAL_AI1 ||
      process.env.ALIGNMENT_PRIMARY ||
      ""
    ).trim();
    const timeoutMs = Number(process.env.AI_PROVIDER_TIMEOUT_MS || 30000);
    const scoringEnabled = String(process.env.SCORING_ENABLED ?? "true").toLowerCase() !== "false";
    const fallbackMode = String(process.env.ALLOW_DETERMINISTIC_AUDIT_FALLBACK ?? "true").toLowerCase() === "true";
    const issues: string[] = [];
    if (!keyPresent) issues.push("missing_api_key");
    const configuredProvider = String(
      process.env.SCORING_PROVIDER ||
      process.env.AI_SCORING_PROVIDER ||
      process.env.PROVIDER ||
      ""
    ).trim().toLowerCase();
    const provider = configuredProvider || (model ? "openrouter" : "");
    if (scoringEnabled && !model) issues.push("missing_model");
    if (scoringEnabled && !provider) issues.push("missing_provider");
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) issues.push("invalid_timeout");
    if (!scoringEnabled) issues.push("scoring_disabled");
    const resolvedProvider = provider || (
      process.env.SIGNAL_AI1
        ? "signal_ai1"
        : process.env.ALIGNMENT_PRIMARY
          ? "alignment_primary"
          : model
            ? "openrouter"
            : "unset"
    );
    return { keyPresent, modelPresent: Boolean(model), model, provider: resolvedProvider, timeoutMs, scoringEnabled, fallbackMode, issues };
  })();
  if (scoringEnvDiagnostics.issues.length > 0) {
    console.log("[Startup][warn] Scoring provider health degraded", scoringEnvDiagnostics);
    console.warn(
      "[Startup] Configure SCORING_PROVIDER and SCORING_MODEL (or AI_SCORING_PROVIDER / AI_SCORING_MODEL). Example: SCORING_PROVIDER=openrouter, SCORING_MODEL=google/gemini-3.8-flash",
    );
  } else {
    console.log(`[Startup] Scoring model configured: ${scoringEnvDiagnostics.provider}/${scoringEnvDiagnostics.model}`);
    console.log("[Startup] Scoring provider config healthy", {
      modelPresent: scoringEnvDiagnostics.modelPresent,
      timeoutMs: scoringEnvDiagnostics.timeoutMs,
      scoringEnabled: scoringEnvDiagnostics.scoringEnabled,
      fallbackMode: scoringEnvDiagnostics.fallbackMode,
    });
  }

  // Validate FRONTEND_URL at startup , a missing or schemeless value causes malformed OAuth redirects
  const _frontendUrlVal = String(process.env.FRONTEND_URL || '').trim();
  if (NODE_ENV === 'production') {
    if (!_frontendUrlVal) {
      console.error('[Startup] CRITICAL: FRONTEND_URL env var is not set. GitHub OAuth redirects will be malformed. Set FRONTEND_URL=https://yourdomain.com');
    } else if (!/^https?:\/\//i.test(_frontendUrlVal)) {
      console.error(`[Startup] CRITICAL: FRONTEND_URL="${_frontendUrlVal}" is missing the https:// scheme prefix. GitHub OAuth redirects will be malformed. Set FRONTEND_URL=https://yourdomain.com`);
    }
  }

  // Bind HTTP early so platform health checks can pass while startup
  // migrations/gates continue in degraded mode.
  // Verify critical runtime contracts (shared-types + env) before binding HTTP.
  await measureStartupPhase("shared_types_verification", async () => {
    try {
      await verifyRequiredEnvVars();
    } catch (err: any) {
      console.error(err?.message || err);
      // Fail fast in production; otherwise continue so local dev isn't blocked.
      if (IS_PRODUCTION) process.exit(1);
    }
    try {
      await verifySharedTypesExports();
    } catch (err: any) {
      console.error(err?.message || err);
      if (IS_PRODUCTION) {
        console.error('[Startup] FATAL: shared-types contract verification failed. Refusing to start server.');
        process.exit(1);
      }
    }
    try {
      const capabilitySummary = await evaluateStartupCapabilities();
      STARTUP_CAPABILITY_SUMMARY = capabilitySummary;
      if (capabilitySummary.degraded) {
        console.warn('[Startup] Running in degraded mode due to missing required capabilities', {
          requiredFailures: capabilitySummary.requiredFailures,
        });
      }
      if (IS_PRODUCTION && String(process.env.REQUIRE_BROWSER_AUTOMATION ?? 'true').toLowerCase() !== 'false') {
        const browserReady = await prewarmBrowser();
        if (!browserReady) {
          throw new Error('BOOT FAILURE: Playwright Chromium is required but could not be launched');
        }
      }
    } catch (err: any) {
      console.warn('[Startup] capability matrix check failed (non-fatal)', err?.message || err);
    }

    const pythonConfig = getPythonEngineConfig();
    console.info(
      {
        runtimeBootVersion: RUNTIME_BOOT_VERSION,
        build: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_SHA || 'unknown',
        models: {
          ranking: RUNTIME_MODEL_PROFILE.ranking,
          simulation: RUNTIME_MODEL_PROFILE.simulation,
          presence: RUNTIME_MODEL_PROFILE.presence,
          reasoning: RUNTIME_MODEL_PROFILE.reasoning,
          extraction: RUNTIME_MODEL_PROFILE.extraction,
        },
        promptVersion: RUNTIME_MODEL_PROFILE.promptVersion,
        pythonUrl: pythonConfig.baseUrl,
      },
      'AiVIS runtime configuration',
    );
    return { ok: true };
  });

  await measureStartupPhase("http_bind", async () => {
    ensureHttpServerStarted();
  });

  // ── Initialize database during startup bootstrap ───────────────────────────
  // DETERMINISTIC STARTUP SEQUENCE: Load config → Connect DB → Run migrations → Verify schema → Start server
  let databaseReady = false;
  let schemaHealthy = false;
  let migrationStatus = 'failed';

  databaseReady = await measureStartupPhase(
    "database_init",
    async () => {
      let ready = false;
      try {
        await runMigrations();

        // Check if migrations actually succeeded
        if (!migrationsRan) {
          console.error("[Startup] FATAL: Migrations failed but server was not blocked");
          console.error("[Startup] migrationsRan = false - schema may be broken");

          // In production, fail fast on migration failure
          if (NODE_ENV === 'production' && envFlagEnabled(process.env.MIGRATION_FAIL_FAST || '')) {
            console.error("[Startup] MIGRATION_FAIL_FAST enabled - refusing to start with broken schema");
            process.exit(1);
          }
        } else {
          migrationStatus = 'complete';
          console.log("[Startup] Migrations completed successfully");
        }

        ready = await healthCheck();
        if (ready) {
          console.log("[Startup] Database ready");
        } else {
          const dbStatus = getDatabaseStatus();
          console.warn(
            "[Startup] Database unavailable; continuing in degraded mode:",
            dbStatus.lastError || "health check failed",
          );
        }
      } catch (err: any) {
        console.error("[Startup] Migration error:", err.message);
        // migrationsRan will remain false due to fix in postgresql.ts
      }
      return ready;
    },
    (ready) => `database_ready=${ready}`,
  );

  // ── Verify critical schema after migrations ─────────────────────────────
  if (databaseReady) {
    await measureStartupPhase(
      "schema_verification",
      async () => {
        try {
          const { healthy, missingColumns, missingTables } = await verifyCriticalSchema();
          schemaHealthy = healthy;

          if (!healthy) {
            console.error("[Startup] CRITICAL SCHEMA VERIFICATION FAILED:", { missingTables, missingColumns });

            // In production, block startup on critical schema failure
            if (NODE_ENV === 'production' && envFlagEnabled(process.env.SCHEMA_VERIFY_FAIL_FAST || '')) {
              console.error("[Startup] SCHEMA_VERIFY_FAIL_FAST enabled - refusing to start with missing schema elements");
              process.exit(1);
            }
          } else {
            console.log("[Startup] Schema verification passed");
          }
        } catch (err: any) {
          console.error("[Startup] Schema verification error:", err.message);
          schemaHealthy = false;
        }
      },
      (healthy) => `schema_healthy=${healthy}`,
    );
  }

  // ── Deployment identity logging ──────────────────────────────────────
  const deploymentIdentity = {
    commitSha: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_SHA || 'unknown',
    buildTimestamp: process.env.RAILWAY_DEPLOYMENT_CREATED_AT || process.env.BUILD_TIMESTAMP || 'unknown',
    environment: NODE_ENV || 'development',
    database: dbConfigured ? 'postgres' : 'not configured',
    migrationStatus,
    schemaStatus: schemaHealthy ? 'healthy' : 'degraded',
    runtime: RUNTIME_BOOT_VERSION,
    startupTime: new Date().toISOString(),
  };

  console.log("[Startup] Deployment Identity:", JSON.stringify(deploymentIdentity, null, 2));

  // Expose deployment identity for health endpoints
  (global as any).__deploymentIdentity = deploymentIdentity;

  await measureStartupPhase("determinism_gate", async () => {
    const startupGateRaw = String(process.env.DETERMINISM_STARTUP_GATE || "").trim();
    const startupGateEnabled = startupGateRaw
      ? envFlagEnabled(startupGateRaw)
      : NODE_ENV === "production";
    const startupGateHardFail = ["1", "true", "yes", "on"].includes(
      String(process.env.DETERMINISM_STARTUP_GATE_HARD_FAIL || "").trim().toLowerCase(),
    );

    if (startupGateEnabled) {
      const strictDeterminismRaw = String(
        process.env.DETERMINISM_STARTUP_GATE_STRICT || "",
      ).trim().toLowerCase();
      const strictDeterminismEnabled = ["1", "true", "yes", "on"].includes(
        strictDeterminismRaw,
      );
      const determinismHardFailEnabled = strictDeterminismEnabled || startupGateHardFail;
      try {
        const startupDeterminism = await runProductionHardChecks();
        if (!startupDeterminism.ok) {
          if (determinismHardFailEnabled) {
            console.error(
              "[Startup] FATAL: Determinism gate failed. Refusing to start server.",
            );
            console.error(
              "[Startup] Determinism report:",
              JSON.stringify(startupDeterminism.checks, null, 2),
            );
            process.exit(1);
          }
          console.error(
            "[Startup] Determinism gate failed; continuing in degraded mode (set DETERMINISM_STARTUP_GATE_STRICT=true to fail fast)",
          );
          console.error(
            "[Startup] Determinism report:",
            JSON.stringify(startupDeterminism.checks, null, 2),
          );
          return "degraded";
        }
        console.log("[Startup] Determinism gate passed");
        return "passed";
      } catch (err: any) {
        if (determinismHardFailEnabled) {
          console.error(
            "[Startup] FATAL: Determinism gate unavailable. Refusing to start server.",
            err?.message || err,
          );
          process.exit(1);
        }
        console.error(
          "[Startup] Determinism gate unavailable; continuing in degraded mode:",
          err?.message || err,
        );
        return "unavailable";
      }
    }

    console.log(
      "[Startup] Determinism startup gate disabled",
    );
    return "disabled";
  }, (status) => `status=${status}`);

  // Optional schema readiness gate
  let schemaReady = false;
  schemaReady = await measureStartupPhase(
    "schema_readiness_gate",
    async () => {
      const schemaGateRaw = String(process.env.SCHEMA_READINESS_GATE || "").trim();
      const schemaGateEnabled = schemaGateRaw
        ? envFlagEnabled(schemaGateRaw)
        : NODE_ENV === "production";
      const schemaGateHardFail = ["1", "true", "yes", "on"].includes(
        String(process.env.SCHEMA_READINESS_GATE_HARD_FAIL || "").trim().toLowerCase(),
      );

      if (schemaGateEnabled) {
        if (!databaseReady) {
          const msg =
            "[Startup] Schema readiness gate skipped because database is unavailable";
          if (schemaGateHardFail) {
            console.error(`${msg}; failing startup due to SCHEMA_READINESS_GATE_HARD_FAIL=true`);
            process.exit(1);
          }
          console.warn(msg);
          return false;
        }
        try {
          const schemaReadiness = await getSchemaReadiness();
          if (!schemaReadiness.ok) {
            const missing = schemaReadiness.missing.join(", ") || "unknown";
            const msg = `[Startup] Schema readiness failed; missing tables: ${missing}`;
            if (schemaGateHardFail) {
              console.error(`${msg}. Refusing to start server.`);
              process.exit(1);
            }
            console.error(`${msg}. Continuing in degraded mode.`);
            return false;
          }
          console.log(
            `[Startup] Schema readiness passed (${schemaReadiness.present}/${schemaReadiness.required})`,
          );
          return true;
        } catch (err: any) {
          const msg = err?.message || String(err);
          if (schemaGateHardFail) {
            console.error(
              "[Startup] Schema readiness gate errored; refusing to start server:",
              msg,
            );
            process.exit(1);
          }
          console.error(
            "[Startup] Schema readiness gate errored; continuing in degraded mode:",
            msg,
          );
          return false;
        }
      }

      console.log(
        "[Startup] Schema readiness gate disabled",
      );
      return databaseReady;
    },
    (ready) => `schema_ready=${ready}`,
  );

  if (!databaseReady) {
    console.warn("[Startup] SonarBenchmark source table: none (database unavailable)");
  } else {
    try {
      const sonarDiagnostics = await getSonarVisibilitySourceDiagnostics();
      if (sonarDiagnostics.sourceTable) {
        console.log(`[Startup] SonarBenchmark source table: ${sonarDiagnostics.sourceTable}`);
      } else {
        console.warn("[Startup] SonarBenchmark source table: none (visibility tables missing)");
      }
    } catch (err: any) {
      console.warn(
        "[Startup] SonarBenchmark source diagnostics failed:",
        err?.message || err,
      );
    }
  }

  // Seed validated citation-remediation fix patterns into the dataset evidence
  // registry. Idempotent , uses ON CONFLICT DO NOTHING so safe on every deploy.
  if (databaseReady) {
    void measureStartupPhase(
      "validated_fix_catalog_seed",
      async () => seedValidatedFixes(),
      (n) => `seeded=${n}`,
    )
      .then((n) => {
        if (n > 0) console.log(`[Startup] Seeded ${n} validated fix patterns into dataset registry`);
        else console.log('[Startup] Validated fix catalog already current , no new entries');
      })
      .catch((err: Error) => {
        console.warn('[Startup] Validated fix seeder error (non-fatal):', err.message);
      });
  }

  // Bootstrap scheduled citation ranking jobs from DB [automation role]
  if (databaseReady && runBackgroundLoops && runAutomationLoops) {
    bootstrapScheduler().catch((err: Error) => {
      console.warn(
        "[Startup] Citation scheduler bootstrap error (non-fatal):",
        err.message,
      );
    });
  } else if (!databaseReady) {
    console.warn(
      "[Startup] Citation scheduler bootstrap skipped because database is unavailable",
    );
  } else if (!runAutomationLoops) {
    console.log(`[Startup] Citation scheduler bootstrap skipped (role=${workerRole})`);
  } else {
    console.warn(
      "[Startup] Citation scheduler bootstrap skipped because RUN_BACKGROUND_LOOPS=false",
    );
  }

  // Resume AI Site Crawls a restart left mid-run. Their remaining pages are
  // still queued in site_crawl_pages, so workers continue where they stopped.
  if (databaseReady && runBackgroundLoops) {
    resumeInterruptedCrawls()
      .then((n) => {
        if (n > 0) console.log(`[Startup] Resumed ${n} interrupted site crawl(s)`);
      })
      .catch((err: Error) => {
        console.warn("[Startup] Site crawl resume error (non-fatal):", err.message);
      });
  }

  // Resume URL-list audits a restart left mid-run (each URL is charged once).
  if (databaseReady && runBackgroundLoops) {
    resumeInterruptedAuditLists()
      .then((n) => {
        if (n > 0) console.log(`[Startup] Resumed ${n} URL-list audit run(s)`);
      })
      .catch((err: Error) => {
        console.warn("[Startup] URL-list audit resume error (non-fatal):", err.message);
      });
  }

  // ── Export queue worker ─────────────────────────────────────────── [queue role]
  const exportRedisAvailable = Boolean(getRedis());
  if (exportRedisAvailable && runQueueWorkers && databaseReady) {
    startExportQueueWorker();
  } else if (!exportRedisAvailable) {
    console.warn("[Startup] Export queue worker skipped (Redis unavailable)");
  } else if (!databaseReady) {
    console.warn("[Startup] Export queue worker skipped (database unavailable)");
  } else {
    console.log(`[Startup] Export queue worker skipped (role=${workerRole})`);
  }

  // ── Extraction cache cleanup loop ────────────────────────────── [automation role]
  if (databaseReady && runBackgroundLoops && runAutomationLoops) {
    startExtractionCacheCleanupLoop();
  } else if (databaseReady && runBackgroundLoops && !runAutomationLoops) {
    console.log(`[Startup] Extraction cache cleanup skipped (role=${workerRole})`);
  } else {
    console.warn(
      "[Startup] Extraction cache cleanup skipped" +
      (!databaseReady ? " (database unavailable)" : " (RUN_BACKGROUND_LOOPS=false)"),
    );
  }

  // ── Memory consolidation scheduler ────────────────────────── [automation role]
  // Bounded working memory (0-72h) + archival recall. Compresses stale and
  // low-value active memories into searchable archives every 6 hours.
  if (databaseReady && runBackgroundLoops && runAutomationLoops) {
    startMemoryConsolidationScheduler();
    console.log("[Startup] Memory consolidation scheduler started");
  } else if (databaseReady && runBackgroundLoops && !runAutomationLoops) {
    console.log(`[Startup] Memory consolidation scheduler skipped (role=${workerRole})`);
  } else {
    console.warn(
      "[Startup] Memory consolidation scheduler skipped" +
      (!databaseReady ? " (database unavailable)" : " (RUN_BACKGROUND_LOOPS=false)"),
    );
  }

  // ── LAMs Supervisor bootstrap ─────────────────────────────────────────────
  if (databaseReady) {
    bootstrapSupervisor().catch((err: Error) => {
      console.warn("[Startup] Supervisor bootstrap error (non-fatal):", err.message);
    });
  } else {
    console.warn("[Startup] Supervisor bootstrap skipped (database unavailable)");
  }

  // ── Scheduled rescan loop ─────────────────────────────────────────────────
  // Internal analyze: reuses the scrape→AI pipeline for automated rescans.
  // Returns the audit ID on success, null on failure.
  const analyzeInternally = async (
    userId: string,
    workspaceId: string,
    url: string,
  ): Promise<string | null> => {
    try {
      const normalized = normalizePublicHttpUrl(url);
      if (!normalized.ok) {
        throw new Error(normalized.error);
      }

      const targetUrl = normalized.url;
      const user = await getUserById(userId);
      if (!user) {
        console.error(`[rescan-internal] user not found userId=${userId} url=${url}`);
        return null;
      }

      const tier = (user.tier || "observer") as CanonicalTier;
      const sd = await scrapeWebsite(targetUrl, { tier });
      if (!sd) {
        console.error(`[rescan-internal] scrape returned null url=${targetUrl}`);
        return null;
      }

      const decision = await supervisorIntercept({
        traceId: randomUUID(),
        userId,
        workspaceId,
        action: "scheduler:analyze-internal",
        source: "scheduler",
        payload: {
          url: targetUrl,
          rawLlmOutput: JSON.stringify(sd).slice(0, 4000),
          models: ["scheduled-analyzer"],
          crawledData: {
            pageText: String((sd as any)?.content || ''),
            metaDescription: String((sd as any)?.description || ''),
            entities: Array.isArray((sd as any)?.entities) ? (sd as any).entities : [],
            citations: [],
          },
        },
        metadata: { tier, workerId: "rescan_loop" },
      });
      if (!decision.approved) {
        console.warn(`[rescan-internal] Supervisor rejected internal analyze for ${targetUrl}`);
        return null;
      }

      // ── Deterministic-only scoring for background rescans ──
      // analyzeInternally uses a lightweight scrape-and-score path. The strict
      // CITE LEDGER schema validator requires 7 canonical dimensions that a simple
      // prompt cannot produce reliably — every AI attempt historically fell through
      // to this deterministic engine anyway (100% schema-rejection rate). Skipping
      // the AI loop eliminates 40s+ timeouts per URL and OpenRouter backoff churn
      // with no change in actual output quality. User-initiated audits go through
      // the full /analyze pipeline, not this path.
      const persistDeterministicFallback = async (
        fallbackMode: 'quick_check' | 'ai_unavailable' | 'ai_schema_invalid',
        detail?: string,
      ): Promise<string | null> => {
        try {
          const detRunId = randomUUID();
          const evidenceLedger = extractEvidenceFromScrapedData(detRunId, sd);
          const presentCount = evidenceLedger.items.filter((i) => i.status === 'present').length;
          if (presentCount === 0) {
            console.warn(
              `[rescan-internal] Deterministic fallback found 0 present evidence for ${targetUrl}; no record produced`,
            );
            return null;
          }
          const ruleResults = evaluateRules(evidenceLedger.items, evidenceLedger.contradictions);
          const ruleSnapshot = computeRuleScore(
            ruleResults,
            evidenceLedger.items,
            evidenceLedger.contradictions.length,
          );
          const detScore = clampScore(Math.round(ruleSnapshot.finalScore));
          const detResult: Record<string, unknown> = {
            visibility_score: detScore,
            // A quick check runs no AI model, so it reports no per-platform
            // scores rather than copying one number into every platform.
            summary: `Quick check of ${targetUrl}: a fresh crawl scored by the rule engine from on-page evidence. No AI models were run, so there are no per-platform AI scores. A full audit adds them.`,
            recommendations: [],
            evidence_count: evidenceLedger.items.length,
            analysis_integrity: {
              mode: 'deterministic-fallback',
              fallback_mode: fallbackMode,
              check_depth: 'quick',
              warnings: [
                detail
                  ? `Quick check: rule engine only, no AI models. ${detail}`
                  : 'Quick check: rule engine only, no AI models.',
              ],
              normalized_target_url: targetUrl,
            },
          };
          const detAuditId = await persistAuditRecord({
            userId,
            workspaceId,
            url: targetUrl,
            visibilityScore: detScore,
            result: detResult,
            tierAtAnalysis: tier,
          });
          return detAuditId || null;
        } catch (detErr: any) {
          console.error(
            `[rescan-internal] Deterministic fallback failed for ${targetUrl}: ${detErr?.message || detErr}`,
          );
          return null;
        }
      };

      const auditId = await persistDeterministicFallback('quick_check');

      if (auditId) {
        const { rows: _scoreRows } = await getPool().query(
          `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
          [auditId]
        );
        const detScore = Number(_scoreRows[0]?.visibility_score) || 0;

        dispatchWebhooks(userId, workspaceId, "audit.completed", {
          audit_id: auditId,
          url: targetUrl,
          visibility_score: detScore,
          source: "scheduled_rescan",
        }).catch(() => { });

        if (isGoogleMeasurementConfigured()) {
          sendMeasurementEvent({
            eventName: "audit_completed",
            clientId: `${userId}.${new Date().getTime()}`,
            userId,
            params: {
              source: "scheduled_rescan",
              workspace_id: workspaceId,
              visibility_score: detScore,
            },
          }).catch(() => { });
        }
      }

      return auditId || null;
    } catch (err: any) {
      console.error(`[rescan-internal] Failed for ${url}: ${err.message}`);
      return null;
    }
  };

  // Inject analyzer into MCP audit processor
  setMcpAnalyzer(analyzeInternally);

  if (databaseReady && runBackgroundLoops) {
    const backgroundRegistrationStartedAt = new Date();
    const backgroundRegistrationStartedMs = Date.now();
    // Hoist Redis availability so all role-gated sections can reference it.
    const redisAvailable = Boolean(getRedis());
    if (!redisAvailable) {
      console.warn(
        "[Startup] Redis unavailable - skipping Redis-backed queue workers to preserve API health",
      );
    }
    recordWorkerCapabilitySnapshot({
      worker: "queue_core_workers",
      role: workerRole,
      enabled: Boolean(redisAvailable && runQueueWorkers),
      capabilities: {
        db: databaseReady,
        redis: redisAvailable,
        schemaReady,
        queueAccess: Boolean(redisAvailable && runQueueWorkers),
      },
      metadata: {
        components: workerComponentsRaw || "default",
      },
    });
    recordWorkerCapabilitySnapshot({
      worker: "automation_loops",
      role: workerRole,
      enabled: runAutomationLoops,
      capabilities: {
        db: databaseReady,
        redis: redisAvailable,
        schemaReady,
        loopScheduling: runAutomationLoops,
      },
      metadata: {
        components: workerComponentsRaw || "default",
      },
    });
    recordWorkerCapabilitySnapshot({
      worker: "fix_pr_workers",
      role: workerRole,
      enabled: Boolean(redisAvailable && runFixPrWorkers),
      capabilities: {
        db: databaseReady,
        redis: redisAvailable,
        schemaReady,
        queueAccess: Boolean(redisAvailable && runFixPrWorkers),
        fixCatalogLoaded: databaseReady,
      },
      metadata: {
        components: workerComponentsRaw || "default",
      },
    });
    recordWorkerCapabilitySnapshot({
      worker: "shared_maintenance_loops",
      role: workerRole,
      enabled: true,
      capabilities: {
        db: databaseReady,
        redis: redisAvailable,
        schemaReady,
        loopScheduling: true,
      },
      metadata: {
        components: workerComponentsRaw || "default",
      },
    });

    // ── automation role: AI-driven background loops ─────────────────────────
    if (runAutomationLoops) {
      startRescanLoop(analyzeInternally, {
        onCompleted: async ({
          userId,
          workspaceId,
          url,
          scheduleId,
          auditId,
        }) => {
          // Finish any BIX "schedule audit" task waiting on this audit.
          if (auditId) try {
            const { rows: savedRows } = await getPool().query(
              `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
              [auditId],
            );
            const savedScore = Number(savedRows[0]?.visibility_score);
            await settleScheduledAuditTasks({
              userId,
              scheduleId,
              url,
              outcome: { kind: "completed", auditId, score: Number.isFinite(savedScore) ? savedScore : null },
            });
          } catch (settleErr: any) {
            console.warn(`[rescan] BIX task settle failed (non-fatal):`, settleErr?.message);
          }
          await dispatchWebhooks(userId, workspaceId, "rescan.completed", {
            schedule_id: scheduleId,
            audit_id: auditId,
            url,
            source: "scheduled_rescan",
          }).catch(() => { });
          await notifyMonitorEvent({
            userId,
            monitorType: "scheduled_rescan",
            eventType: "scheduled_rescan_completed",
            title: "Scheduled rescan completed",
            message: `Quick check finished for ${url}`,
            url,
            metadata: { workspaceId, scheduleId, auditId },
          });

          // ── Trend alert: detect score drops ──────────────────────────────
          try {
            const pool = getPool();
            const { rows: recentAudits } = await pool.query(
              `SELECT visibility_score FROM audits
           WHERE user_id = $1 AND LOWER(url) = LOWER($2) AND visibility_score IS NOT NULL
           ORDER BY created_at DESC LIMIT 2`,
              [userId, url],
            );
            if (recentAudits.length === 2) {
              const currentScore = recentAudits[0].visibility_score;
              const previousScore = recentAudits[1].visibility_score;
              const drop = previousScore - currentScore;
              if (drop >= 5) {
                const { sendScoreDropAlert } =
                  await import("./services/trendAlertEmails.js");
                await notifyMonitorEvent({
                  userId,
                  monitorType: "scheduled_rescan",
                  eventType: "scheduled_rescan_score_drop",
                  title: `Score dropped ${drop} points`,
                  message: `${url} went from ${previousScore} to ${currentScore} on its scheduled check.`,
                  url,
                  important: true,
                  metadata: { workspaceId, scheduleId, auditId, previousScore, currentScore, drop },
                  emailOverride: (to) =>
                    sendScoreDropAlert({ to, url, previousScore, currentScore, drop }),
                });
              }
            }
          } catch (trendErr: any) {
            console.warn(
              `[rescan] Trend alert failed (non-fatal):`,
              trendErr?.message,
            );
          }

          // ── Timeline record ───────────────────────────────────────────────
          if (auditId) {
            try {
              const pool = getPool();
              const { rows: scoreRow } = await pool.query(
                `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
                [auditId],
              );
              const score = Number(scoreRow[0]?.visibility_score);
              if (Number.isFinite(score)) {
                await recordTimelinePoint({
                  userId,
                  workspaceId: workspaceId ?? null,
                  url,
                  score,
                  auditId,
                  eventType: "scheduled_rescan",
                });
              }
            } catch (tlErr: any) {
              console.warn(
                `[rescan] timeline record failed (non-fatal):`,
                tlErr?.message,
              );
            }
          }
        },
        onFailed: async ({ userId, workspaceId, url, scheduleId, reason }) => {
          await settleScheduledAuditTasks({
            userId,
            scheduleId,
            url,
            outcome: { kind: "failed", reason: String(reason || "") },
          }).catch((settleErr: any) =>
            console.warn(`[rescan] BIX task settle failed (non-fatal):`, settleErr?.message),
          );
          await dispatchWebhooks(userId, workspaceId, "rescan.failed", {
            schedule_id: scheduleId,
            url,
            source: "scheduled_rescan",
            reason,
          }).catch(() => { });
          await notifyMonitorEvent({
            userId,
            monitorType: "scheduled_rescan",
            eventType: "scheduled_rescan_failed",
            title: "Scheduled rescan failed",
            message: `Scheduled check failed for ${url}: ${String(reason || "unknown reason").slice(0, 200)}`,
            url,
            important: true,
            metadata: { workspaceId, scheduleId, reason },
          });
        },
        onSkipped: async ({ userId, workspaceId, url, scheduleId, reason }) => {
          await settleScheduledAuditTasks({
            userId,
            scheduleId,
            url,
            outcome: { kind: "skipped", reason: String(reason || "") },
          }).catch((settleErr: any) =>
            console.warn(`[rescan] BIX task settle failed (non-fatal):`, settleErr?.message),
          );
          await dispatchWebhooks(userId, workspaceId, "rescan.failed", {
            schedule_id: scheduleId,
            url,
            source: "scheduled_rescan",
            reason: `skipped_no_substantial_change:${reason}`,
          }).catch(() => { });
          await notifyMonitorEvent({
            userId,
            monitorType: "scheduled_rescan",
            eventType: "scheduled_rescan_skipped",
            title: "Scheduled rescan skipped",
            message: `No substantial change detected for ${url}, so nothing was re-scored.`,
            url,
            metadata: { workspaceId, scheduleId, reason },
          });
        },
        onFullAuditQueued: async ({ userId, workspaceId, url, scheduleId, jobId, via }) => {
          await notifyMonitorEvent({
            userId,
            monitorType: "scheduled_rescan",
            eventType: "scheduled_rescan_full_audit_queued",
            title: "Scheduled full audit started",
            message: `A full audit of ${url} is running. It used ${via === "pack_credit" ? "one pack credit" : "one monthly audit"}. You will be told when it finishes.`,
            url,
            metadata: { workspaceId, scheduleId, jobId, via },
          });
        },
      });
      await bootstrapInfrastructureOrchestrator({ streamGroups: [] });
    } // end if (runAutomationLoops): rescan + orchestrator

    if (runAutomationLoops) {
      startCompetitorAutopilotLoop(analyzeInternally);
      startFrontierRecoveryLoop();
      if (redisAvailable) {
        startFrontierConsumerWorker();
      } else {
        console.warn(
          "[Startup] Frontier consumer worker skipped (Redis unavailable)",
        );
      }
    } // end if (runAutomationLoops): competitor/frontier

    startNewsletterLoop();
    startMentionDigestLoop();
    startTeamDigestLoop();

    if (runAutomationLoops) {
      startAutoScoreFixWorkerLoop();
      startAutoScoreFixExpiryLoop();
      startCCPRLoop();
      startBrandIntegrityLoop();
      startAutoScoreFixPostMergeLoop(analyzeInternally, {
        onScheduled: async ({ userId, workspaceId, jobId, url, runAt }) => {
          await createUserNotification({
            userId,
            eventType: "auto_score_fix_rescan_scheduled",
            title: "Post-fix verification scan scheduled",
            message: `AiVIS Cite Ledger scheduled a verification scan for ${url} (runs ~5 minutes after merge).`,
            metadata: {
              workspaceId,
              jobId,
              url,
              runAt,
              source: "auto_score_fix",
            },
          }).catch(() => { });

        },
        onCompleted: async ({
          userId,
          workspaceId,
          jobId,
          url,
          auditId,
          scoreBefore,
          scoreAfter,
          scoreDelta,
        }) => {
          await dispatchWebhooks(userId, workspaceId, "rescan.completed", {
            job_id: jobId,
            audit_id: auditId,
            url,
            source: "auto_score_fix",
            score_before: scoreBefore,
            score_after: scoreAfter,
            score_delta: scoreDelta,
          }).catch(() => { });

          // ── Fix learning + timeline ───────────────────────────────────────
          if (scoreAfter !== null && Number.isFinite(scoreAfter)) {
            recordFixOutcome({
              userId,
              fixType: "meta", // auto score fix jobs are primarily meta/schema changes
              expectedDelta: 5, // conservative default; job-level deltas are tracked separately
              actualDelta: scoreDelta ?? 0,
              url,
            }).catch(() => { });

            recordTimelinePoint({
              userId,
              workspaceId: workspaceId ?? null,
              url,
              score: scoreAfter,
              auditId: auditId ?? null,
              fixId: jobId ?? null,
              eventType: "fix_merged",
              eventLabel: `Auto fix merged (job ${jobId})`,
            }).catch(() => { });
          }

          await createUserNotification({
            userId,
            eventType: "auto_score_fix_rescan_completed",
            title: "Post-fix verification completed",
            message: `Verification scan finished for ${url}. Score ${scoreBefore} → ${scoreAfter} (${scoreDelta >= 0 ? "+" : ""}${scoreDelta}).`,
            metadata: {
              workspaceId,
              jobId,
              auditId,
              url,
              scoreBefore,
              scoreAfter,
              scoreDelta,
              source: "auto_score_fix",
            },
          }).catch(() => { });

        },
        onFailed: async ({ userId, workspaceId, jobId, url, reason }) => {
          await dispatchWebhooks(userId, workspaceId, "rescan.failed", {
            job_id: jobId,
            url,
            source: "auto_score_fix",
            reason,
          }).catch(() => { });

          await createUserNotification({
            userId,
            eventType: "auto_score_fix_rescan_failed",
            title: "Post-fix verification failed",
            message: `Post-fix verification failed for ${url}.`,
            metadata: {
              workspaceId,
              jobId,
              url,
              reason,
              source: "auto_score_fix",
            },
          }).catch(() => { });
        },
      });

      startDeployVerificationLoop(analyzeInternally, {
        onCompleted: async ({
          userId,
          workspaceId,
          jobId,
          url,
          auditId,
          scoreBefore,
          scoreAfter,
          scoreDelta,
        }) => {
          await dispatchWebhooks(userId, workspaceId, "rescan.completed", {
            deploy_verification_job_id: jobId,
            audit_id: auditId,
            url,
            source: "deploy_verification",
            score_before: scoreBefore,
            score_after: scoreAfter,
            score_delta: scoreDelta,
          }).catch(() => { });

          await createUserNotification({
            userId,
            eventType: "deploy_verification_completed",
            title: "Deploy verification completed",
            message: `Deploy verification finished for ${url}${scoreDelta === null ? "" : `. Score delta ${scoreDelta >= 0 ? "+" : ""}${scoreDelta}.`}`,
            metadata: {
              workspaceId,
              jobId,
              auditId,
              url,
              scoreBefore,
              scoreAfter,
              scoreDelta,
              source: "deploy_verification",
            },
          }).catch(() => { });
        },
        onFailed: async ({ userId, workspaceId, jobId, url, reason }) => {
          await dispatchWebhooks(userId, workspaceId, "rescan.failed", {
            deploy_verification_job_id: jobId,
            url,
            source: "deploy_verification",
            reason,
          }).catch(() => { });

          await createUserNotification({
            userId,
            eventType: "deploy_verification_failed",
            title: "Deploy verification failed",
            message: `Deploy verification failed for ${url}.`,
            metadata: {
              workspaceId,
              jobId,
              url,
              reason,
              source: "deploy_verification",
            },
          }).catch(() => { });
        },
      });
    } // end if (runAutomationLoops): autoScoreFix/brand/postMerge/deployVerification

    startTrialExpiryLoop();
    startScheduledPlatformNotificationLoop();
    startDbCleanupLoop();
    startMcpAuditLoop();
    startMcpCreditDeductionRecoveryLoop();
    startTaskWorker();
    startUserAgentWorker();
    initAnalytics();


    // workerRole, runQueueWorkers, runAutomationLoops, runFixPrWorkers resolved at startup.

    // Initialize worker progress tracking
    const progressTracker = getProgressTracker();
    if (redisAvailable && runQueueWorkers) {
      progressTracker.registerWorker('audit_worker', { transport: 'queue' });
      progressTracker.registerWorker('tracking_worker', { transport: 'queue' });
      progressTracker.registerWorker('citation_worker', { transport: 'queue' });
      progressTracker.registerWorker('raw_document_worker', { transport: 'queue' });
      progressTracker.registerWorker('analyze_compiler_worker', { transport: 'queue' });
      progressTracker.registerWorker('dataset_visibility_worker', { transport: 'queue' });
      progressTracker.registerWorker('graphrag_worker', { transport: 'queue' });
      progressTracker.registerWorker('cite_ledger_worker', { transport: 'queue' });
    }
    if (redisAvailable && runAutomationLoops) {
      progressTracker.registerWorker('frontier_consumer_worker', { transport: 'queue' });
    }
    progressTracker.registerWorker('mcp_audit_loop', { transport: 'loop' });
    if (runAutomationLoops) {
      progressTracker.registerWorker('rescan_loop', { transport: 'loop' });
      progressTracker.registerWorker('competitor_autopilot_loop', { transport: 'loop' });
      progressTracker.registerWorker('citation_revalidation_loop', { transport: 'loop' });
    }
    if (runFixPrWorkers && redisAvailable) {
      progressTracker.registerWorker('fix_worker', { transport: 'queue' });
      progressTracker.registerWorker('pr_worker', { transport: 'queue' });
    }

    // ── queue role: Redis queue consumers ────────────────────────────────────
    if (redisAvailable && runQueueWorkers) {
      startAuditWorkerLoop();
      startTrackingWorker();
      startCompetitorFixWorker();
      startRawDocumentWorker();
      startAnalyzeCompilerWorker();
      startDatasetVisibilityWorker();
      startGraphRagWorker();
      startCiteLedgerWorker();
      startCitationWorker();
      try {
        const { startCitationVerificationWorker } = await import('./workers/citationVerificationWorker.js');
        startCitationVerificationWorker();
      } catch (err: any) {
        console.warn('[Workers] citation verification worker failed to start (non-fatal):', err?.message || err);
      }
      startGscPullWorker();
      startRescanQueueWorker(analyzeInternally);
      startDomainAuditWorker();
      startEventOutboxPublisher();
      console.log('[Workers] Queue workers started (audit/tracking/competitor-fix/raw/compiler/dataset/graphrag/citation/cite-ledger/rescan/domain-audit/event-outbox)');
      console.log("[AuditQueue] Redis queue worker loop started");
    } else if (!redisAvailable) {
      console.warn('[Workers] Redis queue workers disabled (Redis unavailable)');
    } else {
      console.log(`[Workers] Queue-core workers skipped (role=${workerRole}, components=${workerComponentsRaw || 'default'})`);
    }

    if (redisAvailable && runFixPrWorkers) {
      startFixWorker();
      startPRWorker();
      console.log('[Workers] Fix/PR workers started');
    } else if (!redisAvailable && runFixPrWorkers) {
      console.warn('[Workers] Fix/PR workers requested but Redis unavailable');
    } else if (redisAvailable) {
      console.log(`[Workers] Fix/PR workers skipped (role=${workerRole}, components=${workerComponentsRaw || 'default'})`);
    }

    progressTracker.startSync(5000); // Sync metrics every 5 seconds
    console.log('[WorkerProgress] Tracker initialized and syncing');

    // ── Graph RAG Telemetry ─────────────────────────────────────────────────
    await GraphRAGTelemetry.init();

    // Agent Crew Orchestrator is not started: it registers no agents and nothing
    // enqueues to it. The live runtime is userAgentService (team worker, started below).

    // ── Perplexity Probe Queue Worker ────────────────────────────────────────
    if (redisAvailable && runQueueWorkers) {
      startProbeQueueWorker();
    } else if (!redisAvailable) {
      console.warn('[Workers] Probe queue worker disabled (Redis unavailable)');
    } else {
      console.log(`[Workers] Probe queue worker skipped (role=${workerRole})`);
    }

    // ── GraphRAG Telemetry Service ───────────────────────────────────────────
    if (databaseReady) {
      await graphRAGTelemetryService.init();
      console.log('[GraphRAGTelemetry] Service initialized');
    } else {
      console.warn('[GraphRAGTelemetry] Service init skipped (database unavailable)');
    }

    // ── Model catalog check (non-blocking, read-only) ────────────────────────
    // Logs any configured OpenRouter model ID that is no longer listed, so a
    // retired model shows up in deploy logs instead of as silent fallbacks.
    if (process.env.NODE_ENV !== 'test' && process.env.MODEL_CATALOG_CHECK !== 'false') {
      void import('./services/modelCatalogCheck.js')
        .then((m) => m.checkConfiguredModelsAgainstCatalog())
        .catch(() => undefined);
    }

    // Start public metrics publisher: periodically broadcast sanitized snapshot to SSE clients
    try {
      const { PublicMetricsService } = await import('./services/publicMetricsService.js');
      const { pushToAll } = await import('./services/sseHub.js');
      setInterval(async () => {
        try {
          const snapshot = await PublicMetricsService.getSnapshot();
          const delta = {
            type: 'public_snapshot',
            capturedAt: snapshot.capturedAt,
            agents: snapshot.agents,
            processing: snapshot.processing,
            scans: snapshot.scans,
          };
          pushToAll('agent_update', delta);
        } catch (e) {
          // ignore individual publish errors
        }
      }, 5_000).unref();
    } catch (e) {
      console.warn('[PublicMetrics] publisher initialization failed:', (e as Error).message || e);
    }

    if (runAutomationLoops) {
      // startScheduler() is async (advisory-lock acquisition + cron registration).
      // Fire-and-forget here is intentional: startup must not block on the lock,
      // and the scheduler's own re-entry guard prevents duplicate registration.
      void startScheduler();
      startSelfHealingLoop();
      bootstrapAgencyAutomation();
      startCitationRevalidationLoop();
      // §4 monetization-leakage reconciliation (entitlement ↔ billing, 6h poll)
      startBillingReconciliationLoop();
      // §2 token-anomaly detection (z-score vs 7-day baseline + absolute cap, hourly)
      const __tokenAnomalyEvery = Math.max(15 * 60 * 1000, Number(process.env.MODEL_TOKEN_ANOMALY_INTERVAL_MS || 60 * 60 * 1000));
      const __tokenAnomalyTimer = setInterval(() => {
        void detectTokenAnomalies().then((anoms) => {
          if (anoms.length > 0) {
            console.error('[ModelTelemetry] TOKEN ANOMALIES DETECTED', { count: anoms.length, anomalies: anoms.slice(0, 10) });
          }
        }).catch(() => undefined);
      }, __tokenAnomalyEvery);
      __tokenAnomalyTimer.unref?.();
    }
    startupPhaseTimings.push({
      phase: "background_registration",
      started_at: backgroundRegistrationStartedAt.toISOString(),
      duration_ms: Date.now() - backgroundRegistrationStartedMs,
      status: "completed",
      detail: `redis=${redisAvailable}; queue=${runQueueWorkers}; automation=${runAutomationLoops}; fix=${runFixPrWorkers}`,
    });
  } else if (!databaseReady) {
    console.warn(
      "[Startup] Skipping DB-backed worker loops because database is unavailable",
    );
  } else {
    console.warn(
      "[Startup] Background worker loops disabled via RUN_BACKGROUND_LOOPS/RUN_WORKERS",
    );
  }

  if (!databaseReady || !runBackgroundLoops) {
    recordWorkerCapabilitySnapshot({
      worker: "background_runtime",
      role: workerRole,
      enabled: false,
      capabilities: {
        db: databaseReady,
        redis: Boolean(getRedis()),
        schemaReady,
        loopScheduling: false,
      },
      metadata: {
        reason: !databaseReady ? "database_unavailable" : "background_loops_disabled",
        components: workerComponentsRaw || "default",
      },
    });
  }

  startupCompletedAt = new Date().toISOString();
  startupTotalDurationMs = new Date().getTime() - startupBeginMs;
  console.log(
    `[StartupObservability] Phase timings: ${JSON.stringify(startupPhaseTimings)}`,
  );
  console.log(
    `[WorkerCapabilities] Snapshot: ${JSON.stringify(Array.from(workerCapabilitySnapshots.values()))}`,
  );
  console.log(`[Startup] Bootstrap complete in ${startupTotalDurationMs}ms , background initialization complete`);

  // Self-heal: if we booted with the database unavailable (e.g. a DB restart or
  // an ECONNRESET during migrations), keep probing and restart into a clean boot
  // once it recovers , instead of staying degraded until a manual redeploy.
  startDatabaseSelfHealLoop();
})();

export default app;
