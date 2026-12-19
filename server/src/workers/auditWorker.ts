import { computeGoogleSchemaComplianceFromResult } from '../services/schemaComplianceService.js';
import { structuredDataCount } from './structuredDataCount.js';
import { createHash } from 'crypto';
import { scrapeWebsite, prewarmBrowser } from '../services/scraper.js';
import { runContentForensics } from '../services/contentForensics.js';
import { getPool } from '../services/postgresql.js';
import httpFetch from '../lib/httpClient.js';
import { publishAuditCompleted } from '../services/agencyAutomationService.js';
import { createUserNotification } from '../services/notificationService.js';
import { autoSeedScheduledRescans } from '../services/scheduledRescanService.js';
import {
  discoverHighIntentMonitoringUrlsFromCandidates,
  discoverHighIntentMonitoringUrlsFromScrape,
} from '../services/monitoringUrlDiscoveryService.js';
import { captureInterpretationDriftSnapshot } from '../services/interpretationDriftService.js';
import { trackEvent } from '../lib/analytics.js';
import { emitAuditInitiated, emitAuditComplete } from '../services/bixMobileService.js';
import {
  claimNextAuditJob,
  completeAuditJob,
  failAuditJob,
  requeueAuditJob,
  updateAuditJobProgress,
  recoverStuckAuditJobs,
  drainAuditThroughput,
  getAuditQueueDepth,
} from '../infra/queues/auditQueue.js';
import { markQueueHeartbeat, observeQueueDepth } from '../services/queueObservability.js';
import { extractEvidenceFromScrapedData, type EvidenceItem } from '../services/audit/evidenceLedger.js';
import { extractEvidenceFromScrape } from '../services/evidenceExtractor.js';
import { attachGroundedAuditToResult } from '../services/audit/grounding/index.js';
import { buildBrandAuthorityEvidenceRecord } from '../services/brandAuthorityEvidence.js';
import { parseGFHTML, mergeEvidenceWithGF, injectGFOnlyItems } from '../services/audit/evidenceMerger.js';
import { fetchGeekflareHTMLForCrossRef, fetchGeekflareMetaSignals, fetchScreenshot, isGeekflareAvailable } from '../services/geekflareService.js';
import { persistRemoteScreenshot } from '../services/screenshotArtifactStore.js';
import { evaluateRules, computeScore, persistRuleResults, persistScoreSnapshot, FAMILY_WEIGHT } from '../services/audit/ruleEngine.js';
import { canonicalLabelsForFamilies } from '../services/scoring/avsV3Registry.js';
import { evaluateSampleReportEligibility } from '../services/sampleReportEligibility.js';
import type { RuleResult, ScoreSnapshot } from '../services/audit/ruleEngine.js';
import {
  assertScoreIntegrity,
  gradeFromScore,
  hashScoreSnapshot,
  weightedMean,
  type AuditScoreSnapshot,
  type DimensionResult,
  type FinalGrade,
} from '../services/audit/scoreIntegrity.js';
import { computeGapDiagnostic, computeCitationCoverage } from '../services/audit/gapDiagnostic.js';
import { runBragValidationGate, persistBragTrail, persistCiteLedger } from '../services/bragGate.js';
import { runBragFramework, persistBragFrameworkResult } from '../services/brag/index.js';
import { createAuditEvidenceEntry, runCiteLedgerPipeline } from '../services/citeLedgerService.js';
import { buildAuditProvenance } from '../services/audit/forensicProvenance.js';
import { buildInterpretationModel } from '../services/interpretationEngine.js';
import { normalizeTrackedUrl } from '../utils/normalizeUrl.js';
import {
  startIngestionJob,
  markFetched as markIngestionFetched,
  markParsed as markIngestionParsed,
  markAnalyzed as markIngestionAnalyzed,
  markCompleted as markIngestionCompleted,
  markFailed as markIngestionFailed,
} from '../services/ingestionPipelineService.js';
import {
  broadcastStageUpdate,
  broadcastPartialResults,
  broadcastAnalysisComplete,
  broadcastAnalysisError,
} from '../services/pipelineStatebroadcaster.js';
import { runProductionHardChecks } from '../services/deterministicContractService.js';
import { TIER_LIMITS } from '@aivis/shared-types/server';
import type { CanonicalTier, CompetitorDisplacementAnalysis } from '@aivis/shared-types';
import type { ScanEvent } from '@aivis/shared-types';
import { emitScanTimelineEvent } from '../services/scanEventStream.js';
import { runAnswerPresenceAnalysis } from '../services/answerPresenceService.js';
import { deriveAuditLifecycle, toAuditStorageStatus } from '../services/auditLifecycle.js';
import { computeCitationDivergence, computeBlendedAIVisibilityScore } from '../services/scoringEngine.js';
import {
  claimWorkerExecution,
  completeWorkerExecution,
  failWorkerExecution,
  computeDeterministicHash,
} from '../services/controlPlane.js';
import { supervisorIntercept } from '../services/executionContract.js';
import {
  auditModelChain,
  callAIProvider,
  callSignalTripleCheck,
  normalizeAiProvider,
} from '../services/aiProviders.js';
import { getDomainLearnedPriors, type DomainLearnedPriors } from '../services/registryLearningService.js';
import { synthesizeResults } from '../services/synthesis.js';
import { ingestEntityGraph, type CiteLedgerRow } from '../services/graphIngestionService.js';
import { loadMeasuredPlatformScores, loadEvidenceMetrics, triggerLiveCitationMeasurement, persistAuditCitationMeasurement, markAuditCitationMeasurementStatus, isMeasurementEligible, loadRecentAuditMeasurement } from '../services/auditCitationMeasurement.js';
import { buildEntityDiscoveryReport, type EntityDiscoveryResult } from '../services/entityDiscoveryService.js';
import { buildSiteEntityProfile, type SiteEntityProfile } from '../services/siteEntityProfile.js';
import { buildContentHighlightsFromEvidence, buildEvidenceRecords } from '../services/audit/contentHighlights.js';
import { patchAuditResult } from '../services/auditLatePatch.js';
import { detectCmsProfile, type CmsDetectionResult } from '../services/cmsDetectorService.js';


async function ensureCitationLedgerRowsForAudit(
  auditRunId: string,
  url: string,
  evidenceItems: EvidenceItem[],
): Promise<{ scanId: string; citeRows: CiteLedgerRow[] }> {
  for (const item of evidenceItems) {
    const rawEvidence = [
      item.label,
      item.key,
      item.status,
      typeof item.value === 'string' ? item.value : JSON.stringify(item.value ?? ''),
      ...(item.notes || []),
    ]
      .filter((part) => String(part || '').trim().length > 0)
      .join(' | ');

    await createAuditEvidenceEntry(null, {
      audit_id: auditRunId,
      url,
      source_type: 'rule_engine',
      source_metadata: {
        query: `Audit evidence: ${item.key}`,
        query_type: 'audit_evidence',
        source_type: 'rule_engine',
        evidence_id: item.evidence_id,
        evidence_key: item.key,
        category: item.category,
        status: item.status,
        cited: item.status === 'present' || item.status === 'partial',
        mentioned: true,
      },
      raw_evidence: rawEvidence || `${item.key}:${item.status}`,
      extracted_signal: String(item.key),
      confidence_score: item.confidence,
      confidence_basis: item.notes.join('; ') || `Deterministic audit evidence status: ${item.status}`,
      interpretation: `${item.label}: ${item.status}`,
      entity_refs: [],
      related_findings: [],
      tags: [item.category, item.status],
    });
  }

  const { rows } = await getPool().query<CiteLedgerRow>(
    `SELECT cl.*
       FROM citation_ledger cl
       JOIN scan_runs sr ON sr.id = cl.scan_id
      WHERE sr.audit_id = $1 OR sr.id = $1
      ORDER BY cl.created_at ASC`,
    [auditRunId],
  );

  if (rows.length === 0) {
    throw new Error(`[graphIngestion] No citation_ledger rows available for graph ingestion (audit ${auditRunId})`);
  }

  return { scanId: rows[0].scan_id, citeRows: rows };
}

function collectSuccessfulScrapeMethods(scraped: Awaited<ReturnType<typeof scrapeWebsite>>): string[] {
  const pipeline = Array.isArray(scraped?.bragInfo?.pipeline)
    ? scraped.bragInfo.pipeline
    : [];
  const successful = pipeline
    .filter((step) => step && step.success)
    .map((step) => String(step.method || '').trim())
    .filter((method) => method.length > 0);
  return Array.from(new Set(successful));
}

function collectAttemptedScrapeMethods(scraped: Awaited<ReturnType<typeof scrapeWebsite>>): string[] {
  const pipeline = Array.isArray(scraped?.bragInfo?.pipeline)
    ? scraped.bragInfo.pipeline
    : [];
  const attempted = pipeline
    .filter((step) => step && step.attempted)
    .map((step) => String(step.method || '').trim())
    .filter((method) => method.length > 0);
  return Array.from(new Set(attempted));
}

type ExtractionConfidenceDecision = 'PASS' | 'WARN' | 'FAIL';

type ExtractionConfidenceReport = {
  decision: ExtractionConfidenceDecision;
  confidence_score: number;
  score_commit_allowed: boolean;
  preliminary_only: boolean;
  reasons: string[];
  missing_requirements: string[];
  policy: {
    tier: CanonicalTier;
    required_confidence_score: number;
    required_successful_sources: number;
    required_renderer_count: number;
  };
  components: {
    scrape_health: number;
    renderer_agreement: number;
    evidence_confidence: number;
  };
  signals: {
    successful_sources: number;
    attempted_sources: number;
    successful_methods: string[];
    attempted_methods: string[];
    renderer_count: number;
    renderers: string[];
  };
};

function toPercent(value: number): number {
  return Math.round(clamp01(value) * 100);
}

function normalizeConfidenceUnit(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  if (numeric <= 0) return 0;
  if (numeric <= 1) return clamp01(numeric);
  if (numeric <= 100) return clamp01(numeric / 100);
  return 0;
}

function rendererForMethod(method: string): string {
  const normalized = String(method || '').trim().toLowerCase();
  if (normalized === 'http_fetch') return 'http';
  if (normalized === 'playwright') return 'browser_playwright';
  if (normalized === 'browser_worker' || normalized === 'cf_browser_run') return 'browser_runtime';
  if (normalized === 'geekflare_scrape' || normalized === 'firecrawl') return 'third_party_fetcher';
  return normalized || 'unknown';
}

function computeExtractionConfidence(input: {
  tier: CanonicalTier;
  scraped: Awaited<ReturnType<typeof scrapeWebsite>>;
  evidence: ReturnType<typeof extractEvidenceFromScrapedData>;
  successfulMethods: string[];
  attemptedMethods: string[];
}): ExtractionConfidenceReport {
  const data = input.scraped?.data || {};
  const successfulMethods = Array.from(new Set(input.successfulMethods));
  const attemptedMethods = Array.from(new Set(input.attemptedMethods));
  const renderers = Array.from(new Set(successfulMethods.map(rendererForMethod)));
  const successfulCount = successfulMethods.length;
  const attemptedCount = attemptedMethods.length;
  const rendererCount = renderers.length;
  const tier = input.tier;
  const strictThreeSourceTier = tier === 'agency' || tier === 'scorefix';
  const paidTier = tier !== 'observer';
  const requiredConfidence = paidTier ? 80 : 0;
  const requiredSources = paidTier ? (strictThreeSourceTier ? 3 : 2) : 1;
  const requiredRenderers = paidTier ? 2 : 1;

  const methodSuccessRatio = attemptedCount > 0 ? successfulCount / attemptedCount : 0;
  const contentSignals = [
    Number(data?.wordCount || 0) >= 200,
    String(data?.title || '').trim().length >= 10,
    String(data?.meta?.description || '').trim().length >= 40,
    Number(data?.structuredData?.jsonLdCount || 0) > 0,
    Boolean(data?.robots?.fetched || data?.llmsTxt?.present || data?.sitemap?.present),
    Number(data?.headings?.h1?.length || 0) + Number(data?.headings?.h2?.length || 0) >= 2,
  ];
  const contentSignalRatio = contentSignals.filter(Boolean).length / contentSignals.length;
  const scrapeHealth = toPercent(methodSuccessRatio * 0.6 + contentSignalRatio * 0.4);

  const rendererAgreementRaw = successfulCount === 0
    ? 0
    : rendererCount === 1
      ? 0.55
      : rendererCount === 2
        ? 0.85
        : 0.95;
  const rendererAgreement = toPercent(rendererAgreementRaw);

  const weightedEvidence = input.evidence.items.map((item) => {
    const base = normalizeConfidenceUnit(item.confidence);
    const statusWeight = item.status === 'present'
      ? 1
      : item.status === 'partial'
        ? 0.8
        : item.status === 'absent'
          ? 0.6
          : 0.7;
    return { base, weight: statusWeight };
  });
  const evidenceConfidenceRaw = weightedEvidence.length > 0
    ? weightedEvidence.reduce((acc, item) => acc + (item.base * item.weight), 0) /
    weightedEvidence.reduce((acc, item) => acc + item.weight, 0)
    : 0;
  const evidenceConfidence = toPercent(evidenceConfidenceRaw);

  const confidenceScore = Math.round(
    scrapeHealth * 0.35 + rendererAgreement * 0.20 + evidenceConfidence * 0.45,
  );

  const hasRequiredSources = successfulCount >= requiredSources;
  const hasRequiredRenderers = rendererCount >= requiredRenderers;
  const hasRequiredConfidence = confidenceScore >= requiredConfidence;

  let decision: ExtractionConfidenceDecision;
  if (!paidTier) {
    decision = confidenceScore >= 65 && hasRequiredSources ? 'PASS' : 'WARN';
  } else if (hasRequiredSources && hasRequiredRenderers && hasRequiredConfidence) {
    decision = 'PASS';
  } else {
    const nearConfidence = confidenceScore >= 70;
    const nearSources = successfulCount === requiredSources - 1;
    decision = nearConfidence || nearSources ? 'WARN' : 'FAIL';
  }

  const missingRequirements: string[] = [];
  if (paidTier && !hasRequiredConfidence) {
    missingRequirements.push(`confidence_score>=${requiredConfidence}`);
  }
  if (!hasRequiredSources) {
    missingRequirements.push(`successful_sources>=${requiredSources}`);
  }
  if (paidTier && !hasRequiredRenderers) {
    missingRequirements.push(`renderer_count>=${requiredRenderers}`);
  }

  const reasons: string[] = [];
  reasons.push(`scrape_health=${scrapeHealth}`);
  reasons.push(`renderer_agreement=${rendererAgreement}`);
  reasons.push(`evidence_confidence=${evidenceConfidence}`);
  if (strictThreeSourceTier) {
    reasons.push('three_source_agreement_required=true');
  }

  const scoreCommitAllowed = paidTier ? decision === 'PASS' : false;
  const preliminaryOnly = !scoreCommitAllowed;

  return {
    decision,
    confidence_score: confidenceScore,
    score_commit_allowed: scoreCommitAllowed,
    preliminary_only: preliminaryOnly,
    reasons,
    missing_requirements: missingRequirements,
    policy: {
      tier,
      required_confidence_score: requiredConfidence,
      required_successful_sources: requiredSources,
      required_renderer_count: requiredRenderers,
    },
    components: {
      scrape_health: scrapeHealth,
      renderer_agreement: rendererAgreement,
      evidence_confidence: evidenceConfidence,
    },
    signals: {
      successful_sources: successfulCount,
      attempted_sources: attemptedCount,
      successful_methods: successfulMethods,
      attempted_methods: attemptedMethods,
      renderer_count: rendererCount,
      renderers,
    },
  };
}

function buildSignalProvenance(input: {
  scraped: Awaited<ReturnType<typeof scrapeWebsite>>;
  evidence: ReturnType<typeof extractEvidenceFromScrapedData>;
  successfulMethods: string[];
}): Record<string, unknown> {
  const generatedAt = new Date().toISOString();
  const data = input.scraped?.data || {};
  const methodProvenance = input.successfulMethods.map((method) => ({
    source: method,
    renderer: rendererForMethod(method),
    timestamp: generatedAt,
  }));

  return {
    title: {
      source: 'scrape_page_title',
      renderer: methodProvenance[0]?.renderer || 'unknown',
      timestamp: generatedAt,
      confidence: String(data?.title || '').trim().length > 0 ? 0.95 : 0.2,
    },
    meta_description: {
      source: 'scrape_meta_description',
      renderer: methodProvenance[0]?.renderer || 'unknown',
      timestamp: generatedAt,
      confidence: String(data?.meta?.description || '').trim().length > 0 ? 0.9 : 0.2,
    },
    structured_data: {
      source: 'scrape_json_ld',
      renderer: methodProvenance[0]?.renderer || 'unknown',
      timestamp: generatedAt,
      confidence: Number(data?.structuredData?.jsonLdCount || 0) > 0 ? 0.93 : 0.25,
    },
    robots_and_discovery_files: {
      source: 'robots_llms_sitemap',
      renderer: methodProvenance[0]?.renderer || 'unknown',
      timestamp: generatedAt,
      confidence: (data?.robots?.fetched || data?.llmsTxt?.present || data?.sitemap?.present) ? 0.92 : 0.25,
    },
    evidence_ledger: {
      source: 'extractEvidenceFromScrapedData',
      renderer: methodProvenance.map((entry) => entry.renderer),
      timestamp: generatedAt,
      confidence: input.evidence.items.length > 0 ? 0.94 : 0.2,
      item_count: input.evidence.items.length,
    },
    extraction_methods: methodProvenance,
  };
}

async function ensureAuditRunRecordForLedger(input: {
  auditRunId: string;
  userId: string;
  workspaceId?: string | null;
  url: string;
}): Promise<void> {
  const lineage = await resolveAuditLineage(input.userId, input.url, input.workspaceId || undefined, input.auditRunId);
  await getPool().query(
    `INSERT INTO audits (
       id, user_id, workspace_id, url, normalized_url, run_group_id, prior_run_id,
       snapshot_kind, status, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, gen_random_uuid()), $7, $8, 'running', NOW(), NOW())
     ON CONFLICT (id)
     DO UPDATE SET user_id = COALESCE(audits.user_id, EXCLUDED.user_id),
                   workspace_id = COALESCE(audits.workspace_id, EXCLUDED.workspace_id),
                   url = EXCLUDED.url,
                   normalized_url = EXCLUDED.normalized_url,
                   run_group_id = COALESCE(audits.run_group_id, EXCLUDED.run_group_id, gen_random_uuid()),
                   prior_run_id = COALESCE(audits.prior_run_id, EXCLUDED.prior_run_id),
                   snapshot_kind = COALESCE(audits.snapshot_kind, EXCLUDED.snapshot_kind),
                   status = CASE WHEN audits.status = 'completed' THEN audits.status ELSE 'running' END,
                   updated_at = NOW()`,
    [
      input.auditRunId,
      input.userId,
      input.workspaceId || null,
      input.url,
      lineage.normalizedUrl,
      lineage.runGroupId,
      lineage.priorRunId,
      lineage.snapshotKind,
    ],
  );
}

async function appendForensicScanEvent(
  scanId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await getPool().query(
    `INSERT INTO scan_events (scan_id, event_type, payload) VALUES ($1, $2, $3::jsonb)`,
    [scanId, eventType, JSON.stringify(payload)],
  );
}

const AUDIT_SCRAPE_CACHE = String(process.env.AUDIT_SCRAPE_CACHE || '').trim().toLowerCase() === 'true';
const JOB_TIMEOUT_MS = 55_000;
// A claim older than the queue's stuck-lock threshold belongs to an attempt
// the queue has already given up on (recoverStuckAuditJobs uses the same
// value), e.g. a container killed by a redeploy mid-scan.
const AUDIT_CLAIM_STALE_MS = Math.max(
  30_000,
  Number(process.env.AUDIT_QUEUE_STUCK_LOCK_MS || 3.5 * 60 * 1000),
);

// Jobs this process has claimed and not finished, so shutdown can hand them
// back to the queue instead of leaving them locked until stale recovery.
const inFlightAuditJobs = new Map<string, string>();
const SHUTDOWN_REQUEUE_DELAY_MS = 10_000;
const FAST_FETCH_TIMEOUT_MS = 6_500;
const PROGRESS_UPDATE_TIMEOUT_MS = Math.max(
  800,
  Number(process.env.AUDIT_PROGRESS_UPDATE_TIMEOUT_MS || 2_000),
);
const CORE_PATHS = ['/', '/about', '/pricing', '/product', '/services', '/contact'];
const DISCOVERY_PATHS = [
  '/faq',
  '/blog',
  '/docs',
  '/guides',
  '/resources',
  '/features',
  '/integrations',
  '/methodology',
  '/security',
  '/privacy',
  '/terms',
];
const SOCIAL_PATHS = [
  '/social',
  '/socials',
  '/linkedin',
  '/twitter',
  '/x',
  '/youtube',
  '/github',
  '/instagram',
  '/facebook',
];
let workerInterval: ReturnType<typeof setInterval> | null = null;
let recoveryInterval: ReturnType<typeof setInterval> | null = null;
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let active = 0;

const AUDIT_MODELS = auditModelChain.slice(0, 3);

type ModelAuditResponse = {
  score: number;
  raw: string;
};

type ModelResult = {
  model: string;
  score: number;
  elapsedMs: number;
  rawResponse: string;
};

type TripleCheckSnapshot = {
  consensusScore: number;
  divergenceIndex: number;
  agreementLabel: 'strong' | 'moderate' | 'weak' | 'contested';
  perModel: ModelResult[];
};

async function safeUpdateAuditJobProgress(
  id: string,
  stage: string,
  progress: number,
  hints?: string[],
  artifacts?: any,
): Promise<void> {
  try {
    await Promise.race([
      updateAuditJobProgress(id, stage, progress, hints, artifacts),
      new Promise<void>((resolve) => setTimeout(resolve, PROGRESS_UPDATE_TIMEOUT_MS)),
    ]);
  } catch (err: any) {
    console.warn(
      `[audit-worker] non-fatal: progress update failed for ${id} stage=${stage}: ${err?.message || err}`,
    );
  }
}

function computeTripleCheck(modelResults: ModelResult[]): TripleCheckSnapshot {
  const synthesis = synthesizeResults(modelResults);
  return {
    consensusScore: synthesis.consensusScore,
    divergenceIndex: synthesis.divergenceIndex,
    agreementLabel: synthesis.agreementLabel,
    perModel: synthesis.weightedResults,
  };
}

function normalizeAuditJobUrl(input: string): string {
  const trimmed = String(input || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Invalid URL: ${input}`);
  }
  return parsed.href.replace(/\/$/, '');
}

function extractAuditScore(raw: string): number {
  const text = String(raw || '').trim();
  if (!text) throw new Error('Model audit response was empty');

  const parseCandidate = (value: unknown): number | null => {
    const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) return null;
    if (numeric >= 0 && numeric <= 1) return numeric;
    if (numeric > 1 && numeric <= 100) return numeric / 100;
    return null;
  };

  try {
    const parsed = JSON.parse(text) as { score?: unknown };
    const score = parseCandidate(parsed?.score);
    if (score !== null) return score;
  } catch {
    // Fall through to tolerant text extraction for providers that wrap JSON.
  }

  const jsonScoreMatch = /["']score["']\s*:\s*([0-9]+(?:\.[0-9]+)?)/i.exec(text);
  const labelledScoreMatch = /score\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i.exec(text);
  const outOfOneHundredMatch = /([0-9]+(?:\.[0-9]+)?)\s*\/\s*100/i.exec(text);
  const bareScoreMatch = /^([0-9]+(?:\.[0-9]+)?)$/m.exec(text);
  const candidate = jsonScoreMatch?.[1] || labelledScoreMatch?.[1] || outOfOneHundredMatch?.[1] || bareScoreMatch?.[1];
  const score = parseCandidate(candidate);
  if (score !== null) return score;

  throw new Error('Model audit response did not include a valid score');
}

async function runModelAudit(model: string, auditPayload: string): Promise<ModelAuditResponse> {
  const providerInput = normalizeAiProvider(model);
  const raw = await callAIProvider({
    providerInput,
    prompt: auditPayload,
    apiKey: process.env.OPEN_ROUTER_API_KEY || '',
    opts: {
      systemPrompt:
        'You are an AI visibility scoring assistant. Given page evidence and deterministic rule scoring, return strict JSON only: {"score": number}. The score must be a real decimal from 0 to 1 representing AI citation readiness. Do not include prose.',
      temperature: 0.1,
      max_tokens: 500,
      timeoutMs: 14_000,
      retryOnTimeout: false,
    },
  });

  return {
    score: extractAuditScore(raw),
    raw: raw.slice(0, 2048),
  };
}

async function persistTripleCheckSnapshot(
  scanId: string,
  tripleCheck: ReturnType<typeof computeTripleCheck>,
): Promise<void> {
  await getPool().query(
    `UPDATE audit_score_snapshots
        SET consensus_score = $2,
            divergence_index = $3,
            agreement_label = $4,
            per_model_scores = $5::jsonb,
            scored_at = $6
      WHERE audit_id = $1`,
    [
      scanId,
      tripleCheck.consensusScore,
      tripleCheck.divergenceIndex,
      tripleCheck.agreementLabel,
      JSON.stringify(tripleCheck.perModel),
      new Date(),
    ],
  );
}

function normalizeAuditTier(tierRaw?: string): CanonicalTier {
  const tier = String(tierRaw || '').trim().toLowerCase();
  if (tier === 'free' || tier === 'observer') return 'observer';
  if (tier === 'starter') return 'starter';
  if (tier === 'core' || tier === 'alignment') return 'alignment';
  if (tier === 'premium' || tier === 'signal' || tier === 'enterprise' || tier === 'pro') return 'signal';
  if (tier === 'agency') return 'agency';
  if (tier === 'scorefix') return 'scorefix';
  return 'observer';
}

async function resolveUserTier(userId: string, fallback?: string): Promise<CanonicalTier> {
  const fromPayload = normalizeAuditTier(fallback);
  if (fallback && fromPayload !== 'observer') return fromPayload;
  try {
    const { rows } = await getPool().query(`SELECT tier FROM users WHERE id = $1 LIMIT 1`, [userId]);
    return normalizeAuditTier(rows[0]?.tier);
  } catch {
    return fromPayload;
  }
}

function resolveMultipageBudget(tier: CanonicalTier, explicitPages?: number): number {
  const envCapRaw = String(process.env.AUDIT_MULTIPAGE_MAX || '').trim().toLowerCase();
  const envCap =
    envCapRaw === '' || envCapRaw === 'off' || envCapRaw === 'none' || envCapRaw === 'unlimited'
      ? Number.POSITIVE_INFINITY
      : Math.max(3, Number(envCapRaw));
  const tierLimit = TIER_LIMITS[tier]?.pagesPerScan ?? TIER_LIMITS.observer.pagesPerScan;
  const requested = explicitPages && Number.isFinite(explicitPages) ? explicitPages : tierLimit;
  const boundedRequested = Math.max(1, Math.floor(requested));
  if (!Number.isFinite(envCap)) return boundedRequested;
  return Math.max(1, Math.min(envCap, boundedRequested));
}

type DiscoverySource = 'core' | 'discovery' | 'sitemap';

type DiscoveredTarget = {
  path: string;
  url: string;
  source: DiscoverySource;
  priority: number;
};

type DiscoverySelection = {
  selectedPaths: string[];
  selectedTargets: DiscoveredTarget[];
  discoveredTargetCount: number;
  selectedTargetCount: number;
  auditSamplingCap: number;
  sitemapCandidateCount: number;
  sitemapSelectedCount: number;
  sitemapDocumentsVisited: number;
  sitemapIndexDocumentsVisited: number;
};

function normalizePathname(inputPath: string): string {
  const clean = inputPath.trim();
  if (!clean) return '/';
  if (clean === '/') return '/';
  return `/${clean.replace(/^\/+/, '').replace(/\/+$/, '')}`;
}

function scorePathPriority(path: string): number {
  const p = path.toLowerCase();
  if (p === '/') return 1000;
  if (p === '/about') return 980;
  if (p.includes('/product') || p.includes('/service')) return 960;
  if (p.includes('/pricing') || p.includes('/plan')) return 940;
  if (p.includes('/contact')) return 920;
  if (p.includes('/methodology')) return 900;
  if (p.includes('/faq')) return 880;
  if (
    p.includes('/social') ||
    p.includes('/linkedin') ||
    p.includes('/twitter') ||
    p.includes('/github') ||
    p.includes('/youtube') ||
    p.includes('/instagram') ||
    p.includes('/facebook')
  ) {
    return 860;
  }
  if (p.includes('/blog') || p.includes('/docs') || p.includes('/guides') || p.includes('/resources')) {
    return 820;
  }

  const depth = p.split('/').filter(Boolean).length;
  return Math.max(300, 800 - depth * 15);
}

type SitemapTraversalResult = {
  paths: string[];
  sitemapDocumentsVisited: number;
  sitemapIndexDocumentsVisited: number;
};

function parseSitemapLocs(xml: string): string[] {
  const locs: string[] = [];
  const locRegex = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let match: RegExpExecArray | null = null;
  while ((match = locRegex.exec(xml)) != null) {
    const raw = String(match[1] || '').trim();
    if (raw) locs.push(raw);
  }
  return locs;
}

async function fetchSitemapPaths(targetUrl: string): Promise<SitemapTraversalResult> {
  try {
    const origin = new URL(targetUrl);
    const maxSitemapDocuments = Math.max(1, Number(process.env.AUDIT_SITEMAP_MAX_DOCUMENTS || '25'));
    const maxSitemapDepth = Math.max(0, Number(process.env.AUDIT_SITEMAP_MAX_DEPTH || '4'));
    const maxSitemapUrls = Math.max(1, Number(process.env.AUDIT_SITEMAP_MAX_URLS || '10000'));

    const queue: Array<{ url: string; depth: number }> = [
      { url: `${origin.protocol}//${origin.host}/sitemap.xml`, depth: 0 },
    ];
    const visited = new Set<string>();
    const discoveredPaths = new Set<string>();
    let sitemapDocumentsVisited = 0;
    let sitemapIndexDocumentsVisited = 0;

    while (queue.length > 0 && visited.size < maxSitemapDocuments && discoveredPaths.size < maxSitemapUrls) {
      const next = queue.shift();
      if (!next) break;
      const sitemapUrl = next.url;
      if (visited.has(sitemapUrl)) continue;
      visited.add(sitemapUrl);

      const response = await httpFetch(sitemapUrl, {
        headers: {
          'user-agent': 'AiVIS Cite Ledger-AuditWorker/1.0',
          accept: 'application/xml,text/xml,text/plain,*/*',
        },
        redirect: 'follow',
        timeoutMs: 8_000,
        attempts: 2,
      } as any);
      if (!response || !response.ok) continue;

      const xml = await response.text();
      if (!xml) continue;

      sitemapDocumentsVisited += 1;
      const looksLikeIndex = /<sitemapindex\b/i.test(xml);
      const looksLikeUrlset = /<urlset\b/i.test(xml);
      const locs = parseSitemapLocs(xml);

      if (looksLikeIndex) {
        sitemapIndexDocumentsVisited += 1;
        if (next.depth >= maxSitemapDepth) continue;
        for (const raw of locs) {
          try {
            const parsed = new URL(raw);
            if (parsed.hostname.toLowerCase() !== origin.hostname.toLowerCase()) continue;
            queue.push({ url: parsed.toString(), depth: next.depth + 1 });
          } catch {
            // Ignore malformed <loc> entries.
          }
        }
        continue;
      }

      if (looksLikeUrlset || !looksLikeIndex) {
        for (const raw of locs) {
          try {
            const parsed = new URL(raw);
            if (parsed.hostname.toLowerCase() !== origin.hostname.toLowerCase()) continue;
            discoveredPaths.add(normalizePathname(parsed.pathname || '/'));
            if (discoveredPaths.size >= maxSitemapUrls) break;
          } catch {
            // Ignore malformed <loc> entries.
          }
        }
      }
    }

    return {
      paths: Array.from(discoveredPaths),
      sitemapDocumentsVisited,
      sitemapIndexDocumentsVisited,
    };
  } catch {
    return {
      paths: [],
      sitemapDocumentsVisited: 0,
      sitemapIndexDocumentsVisited: 0,
    };
  }
}

async function resolveTierTargets(
  targetUrl: string,
  pageBudget: number,
  tier: CanonicalTier,
): Promise<DiscoverySelection> {
  const origin = new URL(targetUrl);
  const discovered = new Map<string, DiscoveredTarget>();

  const upsertTarget = (path: string, source: DiscoverySource) => {
    const normalizedPath = normalizePathname(path);
    const next: DiscoveredTarget = {
      path: normalizedPath,
      url: new URL(normalizedPath, `${origin.protocol}//${origin.host}`).toString(),
      source,
      priority: scorePathPriority(normalizedPath),
    };

    const existing = discovered.get(normalizedPath);
    if (!existing || next.priority > existing.priority) {
      discovered.set(normalizedPath, next);
      return;
    }
    if (existing.source === 'sitemap' && source !== 'sitemap') {
      discovered.set(normalizedPath, { ...existing, source });
    }
  };

  for (const path of CORE_PATHS) upsertTarget(path, 'core');
  for (const path of DISCOVERY_PATHS) upsertTarget(path, 'discovery');
  for (const path of SOCIAL_PATHS) upsertTarget(path, 'discovery');

  const canUseSitemapDiscovery = tier !== 'observer';
  const sitemapTraversal = canUseSitemapDiscovery
    ? await fetchSitemapPaths(targetUrl)
    : { paths: [], sitemapDocumentsVisited: 0, sitemapIndexDocumentsVisited: 0 };
  const sitemapPaths = sitemapTraversal.paths;
  for (const path of sitemapPaths) upsertTarget(path, 'sitemap');

  const discoveredTargetCount = discovered.size;

  const selectedTargets = Array.from(discovered.values())
    .sort((left, right) => {
      if (right.priority !== left.priority) return right.priority - left.priority;
      return left.path.localeCompare(right.path);
    })
    .slice(0, Math.max(1, pageBudget));

  const sitemapSelectedCount = selectedTargets.filter((target) => target.source === 'sitemap').length;
  return {
    selectedPaths: selectedTargets.map((target) => target.path),
    selectedTargets,
    discoveredTargetCount,
    selectedTargetCount: selectedTargets.length,
    auditSamplingCap: Math.max(1, pageBudget),
    sitemapCandidateCount: sitemapPaths.length,
    sitemapSelectedCount,
    sitemapDocumentsVisited: sitemapTraversal.sitemapDocumentsVisited,
    sitemapIndexDocumentsVisited: sitemapTraversal.sitemapIndexDocumentsVisited,
  };
}

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function hashUrlShard(url: string): number {
  const digest = createHash('md5').update(url).digest('hex');
  return parseInt(digest.slice(0, 6), 16);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function buildRetrievalStateModel(input: {
  evidence?: ReturnType<typeof extractEvidenceFromScrapedData>;
  scraped?: any;
  bragCoverageRatio?: number;
  finalScore?: number;
}) {
  const evidenceItems = input.evidence?.items || [];
  const contradictions = input.evidence?.contradictions?.length || 0;
  const totalEvidence = Math.max(1, evidenceItems.length);
  const presentEvidence = evidenceItems.filter((item) => item.status === 'present').length;
  const avgConfidence =
    evidenceItems.length > 0
      ? evidenceItems.reduce((sum, item) => sum + Number(item.confidence || 0), 0) / evidenceItems.length
      : 0;

  const robotsPresent = !!input.scraped?.data?.robots?.present;
  const llmsPresent = !!input.scraped?.data?.llmsTxt?.present;
  const sitemapPresent = !!input.scraped?.data?.sitemap?.present;
  const schemaCount = structuredDataCount(input.scraped?.data?.structuredData);

  const discovery = clamp01((Number(robotsPresent) + Number(sitemapPresent) + Number(llmsPresent)) / 3);
  const extraction = clamp01(presentEvidence / totalEvidence);
  const trust = clamp01(avgConfidence);
  const entity = clamp01(schemaCount > 0 ? Math.min(1, schemaCount / 8) : 0);

  // ── Citation Authority ───────────────────────────────────────────────────────
  // Previously this was wired to bragCoverageRatio , the fraction of our OWN BRAG
  // findings that passed internal validation. That is a pipeline-integrity metric
  // (~1.0 whenever findings validate) and has nothing to do with the page's actual
  // citation authority, so it reported 100 even when canonical/schema/meta were all
  // missing. Recompute from the real, individually-verifiable on-page signals an AI
  // engine needs to attribute and cite a source. This can never be 100 while those
  // signals are failing.
  const sdata = input.scraped?.data || {};
  const hasCanonical =
    typeof sdata.canonical === 'string' && sdata.canonical.trim().length > 0;
  const metaDescLen = String(sdata.meta?.description || '').trim().length;
  const hasCitableSnippet = metaDescLen >= 25 && metaDescLen <= 320;
  const hasSchemaIdentity = schemaCount > 0;
  const externalLinks =
    Number(sdata.links?.external || 0);
  const hasExternalAuthority = externalLinks > 0;
  const hasTitle = typeof sdata.title === 'string' && sdata.title.trim().length > 0;
  const citation = clamp01(
    Number(hasCanonical) * 0.30 +        // attribution anchor , the URL an engine cites to
    Number(hasSchemaIdentity) * 0.30 +   // machine-readable entity identity
    Number(hasCitableSnippet) * 0.20 +   // the snippet text an engine quotes
    Number(hasExternalAuthority) * 0.10 +// outbound authority/reference signals
    Number(hasTitle) * 0.10,             // titled, attributable document
  );

  const conflict = clamp01(1 - contradictions / totalEvidence);
  const crawlerAccessibility = clamp01((Number(robotsPresent) + Number(sitemapPresent)) / 2);
  const llmInterpretability = clamp01((Number(llmsPresent) + entity + extraction) / 3);

  const citationProbability = clamp01(
    discovery * 0.18 +
    extraction * 0.2 +
    trust * 0.14 +
    entity * 0.14 +
    citation * 0.14 +
    conflict * 0.08 +
    crawlerAccessibility * 0.06 +
    llmInterpretability * 0.06,
  );

  return {
    discovery,
    extraction,
    trust,
    entity,
    citation,
    conflict,
    crawlerAccessibility,
    llmInterpretability,
    citationProbability,
  };
}

function buildArtifactReceiptEvents(input: {
  scraped?: any;
  evidence?: ReturnType<typeof extractEvidenceFromScrapedData>;
  retrievalState?: ReturnType<typeof buildRetrievalStateModel>;
}) {
  const scraped = input.scraped;
  const source = scraped?.url || '';
  const robots = scraped?.data?.robots;
  const llms = scraped?.data?.llmsTxt;
  const sitemap = scraped?.data?.sitemap;
  const sd = scraped?.data?.structuredData;
  const evidence = input.evidence;
  const retrieval = input.retrievalState;

  // Extract origin safely , source may be empty or a relative path during
  // early pipeline stages when the scrape has not yet completed.
  let sourceOrigin = '';
  try {
    if (source) sourceOrigin = new URL(source).origin;
  } catch {
    // source is not yet a valid absolute URL; leave origin empty
  }

  return [
    {
      artifact: 'meta_description',
      value: String(scraped?.data?.meta?.description || 'missing'),
      source: source || 'unknown',
      confidence: scraped?.data?.meta?.description ? 0.99 : 0.1,
      assessment: scraped?.data?.meta?.description ? 'clear semantic alignment' : 'missing description signal',
    },
    {
      // RobotsInfo has no `present` field , `fetched` is true only when
      // robots.txt actually returned content (404/error => fetched:false).
      artifact: 'robots_txt',
      value: robots?.fetched ? 'present' : 'missing',
      source: sourceOrigin ? `${sourceOrigin}/robots.txt` : 'unknown',
      confidence: robots?.fetched ? 0.98 : 0.35,
      assessment: robots?.fetched ? 'crawler policy available' : 'crawler policy unavailable',
    },
    {
      artifact: 'sitemap_xml',
      value: sitemap?.present ? `present (${Number(sitemap?.urlCount || 0)} urls)` : 'missing',
      // The sitemap actually read (may come from a robots.txt Sitemap: line).
      source: (sitemap as { url?: string } | undefined)?.url || (sourceOrigin ? `${sourceOrigin}/sitemap.xml` : 'unknown'),
      confidence: sitemap?.fetched ? 0.95 : 0.3,
      assessment: sitemap?.present ? 'discovery graph available' : 'discovery graph unavailable',
    },
    {
      artifact: 'llms_txt',
      value: llms?.present ? `present (${Number(llms?.parsed?.sectionCount || 0)} sections)` : 'missing',
      source: sourceOrigin ? `${sourceOrigin}/llms.txt` : 'unknown',
      confidence: llms?.fetched ? 0.96 : 0.28,
      assessment: llms?.present ? 'model-facing context available' : 'model-facing context missing',
    },
    {
      artifact: 'structured_data',
      value: `schemas ${structuredDataCount(sd)}`,
      source,
      confidence: structuredDataCount(sd) > 0 ? 0.97 : 0.2,
      assessment: structuredDataCount(sd) > 0 ? 'entity structure detected' : 'entity structure weak',
    },
    {
      artifact: 'evidence_ledger',
      value: `${evidence?.items.length || 0} items, ${evidence?.contradictions.length || 0} contradictions`,
      source,
      confidence: evidence?.items.length ? 0.94 : 0.2,
      assessment: evidence?.items.length ? 'receipts accumulated' : 'evidence accumulation limited',
    },
    {
      artifact: 'citation_probability',
      value: retrieval ? `${Math.round(retrieval.citationProbability * 100)}%` : 'pending',
      source,
      confidence: retrieval ? 0.91 : 0.2,
      assessment: retrieval ? 'retrievability state synthesized' : 'retrievability state pending',
    },
  ];
}

function buildAuditArtifactSnapshot(input: {
  stage: string;
  scraped?: any;
  entityDiscovery?: EntityDiscoveryResult;
  cmsDetection?: CmsDetectionResult;
  discoverySelection?: DiscoverySelection;
  diff?: { pageChecks?: Array<Record<string, unknown>> };
  evidence?: ReturnType<typeof extractEvidenceFromScrapedData>;
  gateReport?: { ok: boolean; checks: Record<string, unknown> };
  evidenceHealth?: ExtractionConfidenceReport;
  finalScore?: number;
  scoring_status?: 'pending' | 'partial' | 'completed';
  bragValidation?: { findings?: Array<{ brag_id: string; title: string; severity: string; confidence: number }>; rejected_count?: number; root_hash?: string; gate_version?: string };
  bragCoverageRatio?: number;
}) {
  const scraped = input.scraped;
  const data = scraped?.data || {};
  const robots = data.robots || {};
  const llmsTxt = data.llmsTxt || {};
  const sitemap = data.sitemap || {};
  const structuredData = data.structuredData || {};
  const evidenceItems = input.evidence?.items || [];
  const entityDiscovery = input.entityDiscovery;
  const cmsDetection = input.cmsDetection;
  const retrievalState = buildRetrievalStateModel({
    evidence: input.evidence,
    scraped,
    bragCoverageRatio: input.bragCoverageRatio,
    finalScore: input.finalScore,
  });
  const artifactEvents = buildArtifactReceiptEvents({
    scraped,
    evidence: input.evidence,
    retrievalState,
  });

  return {
    stage: input.stage,
    sourceUrl: scraped?.url || undefined,
    title: data.title || undefined,
    metaDescription: data.meta?.description || null,
    canonical: data.canonical || null,
    lang: data.lang || null,
    // RobotsInfo (scraper.ts) has fetched/raw/allows/rules/sitemapDirectives — NOT
    // present/userAgents/disallow/etc. Reading the wrong fields rendered the
    // ROBOTS card as "Missing" with empty rules for every site ever audited.
    robots: {
      fetched: !!robots.fetched,
      present: !!robots.fetched && typeof robots.raw === 'string' && robots.raw.trim().length > 0,
      userAgents: robots.rules ? Object.keys(robots.rules).slice(0, 12) : [],
      disallow: Array.isArray(robots.rules?.['*']?.disallow) ? robots.rules['*'].disallow.slice(0, 12) : [],
      allow: Array.isArray(robots.rules?.['*']?.allow) ? robots.rules['*'].allow.slice(0, 12) : [],
      sitemapUrls: Array.isArray(robots.sitemapDirectives) ? robots.sitemapDirectives.slice(0, 12) : [],
      aiBotsAllowed: robots.allows
        ? Object.entries(robots.allows as Record<string, boolean>)
          .filter(([agent, allowed]) => allowed && agent !== '*')
          .map(([agent]) => agent)
          .slice(0, 12)
        : [],
    },
    sitemap: {
      fetched: !!sitemap.fetched,
      present: !!sitemap.present,
      candidateCount: Number(input.discoverySelection?.sitemapCandidateCount || sitemap.urlCount || 0),
      selectedCount: Number(input.discoverySelection?.sitemapSelectedCount || 0),
      documentsVisited: Number(input.discoverySelection?.sitemapDocumentsVisited || 0),
      indexDocumentsVisited: Number(input.discoverySelection?.sitemapIndexDocumentsVisited || 0),
      selectedPaths: Array.isArray(input.discoverySelection?.selectedPaths)
        ? input.discoverySelection.selectedPaths.slice(0, 20)
        : Array.isArray(sitemap.sitemapUrls)
          ? sitemap.sitemapUrls.slice(0, 20)
          : [],
    },
    llmsTxt: {
      fetched: !!llmsTxt.fetched,
      present: !!llmsTxt.present,
      title: llmsTxt.parsed?.title || undefined,
      description: llmsTxt.parsed?.description || undefined,
      sectionCount: Number(llmsTxt.parsed?.sectionCount || 0),
      hasEntityInfo: !!llmsTxt.parsed?.hasEntityInfo,
      hasCanonicalPages: !!llmsTxt.parsed?.hasCanonicalPages,
      hasQA: !!llmsTxt.parsed?.hasQA,
      sections: Array.isArray(llmsTxt.parsed?.sections) ? llmsTxt.parsed.sections.slice(0, 12) : [],
    },
    // StructuredData (scraper.ts) has jsonLdCount/uniqueTypes/hasFAQ — NOT items.
    // Reading the nonexistent items array rendered SCHEMAS as 0 for every site.
    structuredData: (() => {
      const uniqueTypes: string[] = Array.isArray(structuredData?.uniqueTypes)
        ? structuredData.uniqueTypes.map((t: unknown) => String(t)).filter(Boolean)
        : [];
      const lowerTypes = uniqueTypes.map((t) => t.toLowerCase());
      return {
        itemCount: Number(structuredData?.jsonLdCount || 0),
        schemaTypes: uniqueTypes.slice(0, 20),
        hasOrganization: lowerTypes.some((t) => t.includes('organization')),
        hasWebSite: lowerTypes.some((t) => t.includes('website')),
        hasWebPage: lowerTypes.some((t) => t.includes('webpage')),
        hasFAQPage: !!structuredData?.hasFAQ || lowerTypes.some((t) => t.includes('faq')),
      };
    })(),
    evidence: input.evidence
      ? {
        count: evidenceItems.length,
        contradictions: input.evidence.contradictions.length,
        topItems: evidenceItems.slice(0, 6).map((item) => ({
          key: item.key,
          label: item.label,
          status: item.status,
          confidence: item.confidence,
        })),
      }
      : undefined,
    pageChecks: Array.isArray(input.diff?.pageChecks)
      ? input.diff.pageChecks.slice(0, 20).map((check) => ({
        path: String(check.path || check.url || ''),
        status: String(check.status || (check.changed ? 'changed' : check.reachable ? 'reachable' : 'unknown')),
        score: typeof check.score === 'number' ? check.score : undefined,
        reason: typeof check.reason === 'string' ? check.reason : undefined,
      }))
      : undefined,
    selectedTargets: Array.isArray(input.discoverySelection?.selectedTargets)
      ? input.discoverySelection.selectedTargets.slice(0, 20).map((target) => ({
        path: target.path,
        source: target.source,
        priority: target.priority,
      }))
      : undefined,
    discoveryTelemetry: input.discoverySelection
      ? {
        discoveredTargetCount: Number(input.discoverySelection.discoveredTargetCount || 0),
        selectedTargetCount: Number(input.discoverySelection.selectedTargetCount || 0),
        auditSamplingCap: Number(input.discoverySelection.auditSamplingCap || 0),
      }
      : undefined,
    security: input.gateReport
      ? {
        ok: input.gateReport.ok,
        checks: input.gateReport.checks,
      }
      : undefined,
    score: typeof input.finalScore === 'number' ? input.finalScore : undefined,
    scoring_status: input.scoring_status,
    evidenceHealth: input.evidenceHealth
      ? {
        decision: input.evidenceHealth.decision,
        confidence_score: input.evidenceHealth.confidence_score,
        score_commit_allowed: input.evidenceHealth.score_commit_allowed,
        preliminary_only: input.evidenceHealth.preliminary_only,
        missing_requirements: input.evidenceHealth.missing_requirements,
        components: input.evidenceHealth.components,
      }
      : undefined,
    entityDiscovery,
    cmsDetection,
    artifactEvents,
    retrievalState,
    summary: [
      `Title: ${data.title || 'missing'}`,
      `Meta description: ${data.meta?.description ? 'present' : 'missing'}`,
      `Robots: ${robots.present ? 'present' : 'missing'}`,
      `Discovery total URLs: ${Number(input.discoverySelection?.discoveredTargetCount || 0)}`,
      `Audit sampling cap: ${Number(input.discoverySelection?.auditSamplingCap || 0)}`,
      `Audit selected URLs: ${Number(input.discoverySelection?.selectedTargetCount || 0)}`,
      `Sitemap URLs: ${Number(input.discoverySelection?.sitemapCandidateCount || sitemap.urlCount || 0)}`,
      `Sitemap docs visited: ${Number(input.discoverySelection?.sitemapDocumentsVisited || 0)} (indexes: ${Number(input.discoverySelection?.sitemapIndexDocumentsVisited || 0)})`,
      `LLMs: ${llmsTxt.present ? 'present' : 'missing'}`,
      `Structured data items: ${structuredDataCount(structuredData)}`,
      entityDiscovery
        ? `Entity discovery: ${entityDiscovery.profile.detectedEntity} (${entityDiscovery.profile.entityConfidence}%)`
        : 'Entity discovery: pending',
      cmsDetection
        ? `Platform: ${cmsDetection.cms} (${cmsDetection.confidence}%)`
        : 'Platform: pending',
      `Evidence items: ${evidenceItems.length}`,
      input.gateReport ? `Hard checks: ${input.gateReport.ok ? 'pass' : 'fail'}` : 'Hard checks: unavailable',
      typeof input.finalScore === 'number' ? `Score: ${input.finalScore}` : 'Score: pending',
      input.bragValidation?.findings?.length ? `BRAG findings: ${input.bragValidation.findings.length}` : 'BRAG findings: none',
      typeof input.bragCoverageRatio === 'number' ? `BRAG coverage: ${Math.round(input.bragCoverageRatio * 100)}%` : 'BRAG coverage: pending',
      `Citation probability: ${Math.round(retrievalState.citationProbability * 100)}%`,
    ],
  };
}

function toAbsoluteTarget(baseUrl: URL, path: string): string {
  return new URL(path, `${baseUrl.protocol}//${baseUrl.host}`).toString();
}

async function fetchFastHtml(target: string): Promise<string | null> {
  try {
    const response = await httpFetch(target, {
      headers: {
        'user-agent': 'AiVIS Cite Ledger-FastAudit/1.0',
        accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      timeoutMs: FAST_FETCH_TIMEOUT_MS,
      attempts: 2,
    } as any);
    if (!response || !response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) return null;
    const html = await response.text();
    if (!html || html.length < 120) return null;
    return html;
  } catch {
    return null;
  }
}

async function readStoredHashes(domain: string): Promise<Map<string, string>> {
  const { rows } = await getPool().query(
    `SELECT path, content_hash
       FROM audit_page_hashes
      WHERE domain = $1`,
    [domain]
  );
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(String(row.path), String(row.content_hash));
  }
  return map;
}

async function upsertPageHash(domain: string, path: string, contentHash: string, changed: boolean): Promise<void> {
  await getPool().query(
    `INSERT INTO audit_page_hashes (domain, path, content_hash, last_checked_at, last_changed_at, change_count)
     VALUES ($1, $2, $3, NOW(), CASE WHEN $4 THEN NOW() ELSE NULL END, CASE WHEN $4 THEN 1 ELSE 0 END)
     ON CONFLICT (domain, path)
     DO UPDATE SET
       content_hash = EXCLUDED.content_hash,
       last_checked_at = NOW(),
       last_changed_at = CASE
         WHEN audit_page_hashes.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN NOW()
         ELSE audit_page_hashes.last_changed_at
       END,
       change_count = CASE
         WHEN audit_page_hashes.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN audit_page_hashes.change_count + 1
         ELSE audit_page_hashes.change_count
       END`,
    [domain, path, contentHash, changed]
  );
}

async function getLatestAuditForDomain(userId: string, url: string, workspaceId?: string): Promise<any | null> {
  const { rows } = await getPool().query(
    `SELECT visibility_score, result
       FROM audits
      WHERE user_id = $1
        AND workspace_id IS NOT DISTINCT FROM $3
        AND url = $2
        AND status = 'completed'
      ORDER BY created_at DESC
      LIMIT 1`,
    [userId, url, workspaceId || null]
  );
  return rows[0] || null;
}

async function resolveAuditLineage(userId: string, url: string, workspaceId?: string, excludeAuditId?: string) {
  const normalizedUrl = normalizeTrackedUrl(url);
  const params: Array<string | null> = [userId, workspaceId || null, normalizedUrl];
  let exclusionSql = '';
  if (excludeAuditId) {
    params.push(excludeAuditId);
    exclusionSql = ` AND id <> $4`;
  }

  const { rows } = await getPool().query(
    `SELECT id, run_group_id
       FROM audits
      WHERE user_id = $1
        AND workspace_id IS NOT DISTINCT FROM $2
        AND COALESCE(normalized_url, url) = $3${exclusionSql}
      ORDER BY created_at DESC
      LIMIT 1`,
    params,
  );

  return {
    normalizedUrl,
    priorRunId: rows[0]?.id ? String(rows[0].id) : null,
    runGroupId: rows[0]?.run_group_id ? String(rows[0].run_group_id) : null,
    snapshotKind: rows[0]?.id ? 'delta' : 'snapshot',
  };
}

async function runIncrementalDiff(targetUrl: string, paths: string[]) {
  const parsed = new URL(targetUrl);
  const domain = parsed.hostname.toLowerCase();
  const storedHashes = await readStoredHashes(domain);
  const selectedPaths = Array.from(new Set(paths.length ? paths : CORE_PATHS));

  const tasks = selectedPaths.map(async (path) => {
    const fullUrl = toAbsoluteTarget(parsed, path);
    const html = await fetchFastHtml(fullUrl);
    if (!html) return { path, url: fullUrl, changed: true, hash: '', reachable: false };
    const contentHash = hashContent(html);
    const oldHash = storedHashes.get(path);
    const changed = !oldHash || oldHash !== contentHash;
    await upsertPageHash(domain, path, contentHash, changed);
    return { path, url: fullUrl, changed, hash: contentHash, reachable: true };
  });

  const rows = await Promise.all(tasks);
  const reachable = rows.filter((r) => r.reachable);
  const changedPages = reachable.filter((r) => r.changed).map((r) => r.path);

  return {
    domain,
    checked: reachable.length,
    changedPages,
    changedUrls: changedPages.map((path) => toAbsoluteTarget(parsed, path)),
    unchanged: Math.max(0, reachable.length - changedPages.length),
    totalTargets: selectedPaths.length,
    checkedPaths: selectedPaths,
    checkedUrls: selectedPaths.map((path) => toAbsoluteTarget(parsed, path)),
    pageChecks: rows.map((row) => ({
      path: row.path,
      url: row.url,
      reachable: row.reachable,
      changed: row.changed,
      content_hash: row.hash || null,
    })),
  };
}

async function runSingleJob() {
  const job = await claimNextAuditJob();
  if (!job) return;
  const traceId = String(job.payload.traceId || job.id);

  // Law 6 — bind trace context for the rest of this job's lifetime so every
  // downstream call (scraper, scorer, runCiteLedgerPipeline, etc.) inherits
  // trace_id, span_id, audit_id, tenant_id, worker_id automatically.
  const { runWithTraceContext } = await import('../services/traceContext.js');
  return runWithTraceContext(
    {
      trace_id: traceId,
      span_id: `${traceId}.${Date.now().toString(36)}`,
      audit_id: String((job as any).payload?.auditRunId || job.id),
      tenant_id: (job as any).payload?.userId ?? null,
      worker_id: 'audit-worker',
      started_at: new Date().toISOString(),
    },
    async () => {
      try {
        return await runSingleJobInner(job, traceId);
      } finally {
        inFlightAuditJobs.delete(String(job.id));
      }
    },
  );
}

async function runSingleJobInner(
  job: NonNullable<Awaited<ReturnType<typeof claimNextAuditJob>>>,
  traceId: string,
) {

  // Best-effort cite-event taxonomy emitter. Streams cite:add / score:update /
  // issue:add / scan:progress frames to the client timeline via the shared scan
  // event stream (keyed by the session id the client is subscribed to). Never
  // throws into the audit pipeline.
  const emitTimeline = (event: ScanEvent): void => {
    void emitScanTimelineEvent(traceId, event).catch((e: unknown) => {
      const msg = (e as Error)?.message || String(e);
      console.warn(`[AuditWorker] non-fatal: failed to emit timeline event: ${msg}`);
    });
  };

  if (!job.payload.quotaVerifiedAt || !job.payload.quotaSource) {
    await failAuditJob(job.id, 'Missing quota verification metadata in queued job', { retriable: false });
    console.error(`[audit-worker] trace=${traceId} rejected job ${job.id}: missing quota metadata`);
    return;
  }

  try {
    job.payload.url = normalizeAuditJobUrl(job.payload.url);
  } catch (urlErr: any) {
    await failAuditJob(job.id, urlErr?.message || `Invalid URL: ${job.payload.url}`, { retriable: false });
    console.error(`[audit-worker] trace=${traceId} rejected job ${job.id}: ${urlErr?.message || urlErr}`);
    return;
  }

  const dedupeKey = String(job.payload.idempotencyKey || `${job.payload.userId}:${job.payload.url}`);

  let workerClaimed = false;
  try {
    const claim = await claimWorkerExecution({
      workerName: 'audit-worker',
      jobType: 'audit',
      jobId: String(job.id),
      dedupeKey,
      traceId,
      costUnits: 1,
      // An attempt can't legitimately hold its claim past the global deadline
      // (plus slack for persistence), so anything older was abandoned.
      staleAfterMs: AUDIT_CLAIM_STALE_MS,
    });

    if (claim.status !== 'claimed') {
      // Never mark a duplicate as a successful audit with an empty payload:
      // that overwrote the job result and the UI rendered a fabricated 0/100.
      const existingResult = job.result as Record<string, unknown> | undefined;
      if (claim.status === 'already_completed' && existingResult && typeof existingResult.score === 'number') {
        // Result already delivered by the earlier attempt; keep it as is.
        await completeAuditJob(job.id, existingResult);
      } else if (claim.status === 'in_progress') {
        // Another attempt is still running; check back after it should be done.
        await failAuditJob(job.id, 'Another attempt of this audit is still running', { retriable: true });
      } else {
        await failAuditJob(
          job.id,
          'Audit result unavailable: a duplicate attempt found no stored result. Please run the audit again.',
          { retriable: false },
        );
      }
      console.log(`[audit-worker] trace=${traceId} skipped duplicate execution for job ${job.id} (${claim.status})`);
      return;
    }
    workerClaimed = true;
    inFlightAuditJobs.set(String(job.id), dedupeKey);
    // BIX mobile seam — dormant unless BIX_MOBILE_EVENTS_ENABLED=true. Never throws.
    void emitAuditInitiated({
      userId: String(job.payload.userId || ''),
      auditId: String(job.id),
      url: String(job.payload.url || ''),
    });
  } catch (claimErr: any) {
    await failAuditJob(job.id, claimErr?.message || 'Worker claim failed', { retriable: true });
    console.error(`[audit-worker] trace=${traceId} failed to claim job ${job.id}: ${claimErr?.message || claimErr}`);
    return;
  }

  let ingestionJobId = '';
  let ingestionUrlHash = '';
  const shardCount = Math.max(1, Number(process.env.AUDIT_WORKER_SHARD_TOTAL || '1'));
  const shardIndex = Math.max(0, Number(process.env.AUDIT_WORKER_SHARD_INDEX || '0'));
  if (shardCount > 1) {
    const ownerShard = hashUrlShard(job.payload.url) % shardCount;
    if (ownerShard !== shardIndex) {
      if (workerClaimed) {
        await failWorkerExecution({ jobType: 'audit', jobId: String(job.id), dedupeKey });
      }
      await requeueAuditJob(job.id);
      return;
    }
  }

  const startedAt = new Date().getTime();
  let evidence: ReturnType<typeof extractEvidenceFromScrapedData> | null = null;

  // Immutable per-audit execution trace. One structured line per pipeline stage
  // with byte/evidence/citation counts + failure/fallback/suppression reasons,
  // so a blank or degraded audit shows exactly where determinism collapsed.
  const auditTrace = (stage: string, fields: Record<string, unknown> = {}): void => {
    const elapsedMs = new Date().getTime() - startedAt;
    console.log(
      '[audit-trace]',
      JSON.stringify({ stage, traceId, jobId: String(job.id), url: job.payload.url, elapsedMs, ...fields }),
    );
    // Append to the queryable execution-trace table. Fire-and-forget and
    // non-fatal , observability must never block or fail the audit pipeline.
    void getPool()
      .query(
        `INSERT INTO audit_execution_trace (trace_id, job_id, url, stage, elapsed_ms, fields)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [traceId, String(job.id), job.payload.url, stage, elapsedMs, JSON.stringify(fields)],
      )
      .catch((e: unknown) => {
        const msg = (e as Error)?.message || String(e);
        console.warn(`[AuditWorker] non-fatal: failed to write audit trace: ${msg}`);
      });
  };

  // Global deadline: fail the job if the entire pipeline exceeds this limit.
  // The scrape step has its own 55s timeout; this covers post-scrape hangs
  // (BRAG validation, DB writes, ledger commits) that previously left jobs
  // frozen at 48% until the 5-minute stuck-job recovery kicked in.
  const GLOBAL_JOB_DEADLINE_MS = Number(process.env.AUDIT_GLOBAL_DEADLINE_MS || 3 * 60 * 1000);
  let deadlineTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    console.error(
      `[audit-worker] trace=${traceId} GLOBAL DEADLINE exceeded (${GLOBAL_JOB_DEADLINE_MS}ms) for job ${job.id} — forcing fail`,
    );
    void failAuditJob(job.id, `Audit exceeded global deadline of ${GLOBAL_JOB_DEADLINE_MS}ms`, { retriable: true });
    if (workerClaimed) {
      void failWorkerExecution({ jobType: 'audit', jobId: String(job.id), dedupeKey });
    }
  }, GLOBAL_JOB_DEADLINE_MS);
  const clearDeadline = () => {
    if (deadlineTimer) {
      clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
  };

  let ruleResults: RuleResult[] = [];
  let scoreSnapshot: ScoreSnapshot | undefined;

  try {
    console.log(`[audit-worker] trace=${traceId} starting job ${job.id} for ${job.payload.url}`);
    trackEvent(
      'audit_started',
      {
        auditId: String(job.id),
        url: job.payload.url,
        workspaceId: job.payload.workspaceId || null,
      },
      job.payload.userId,
    );
    const auditTier = await resolveUserTier(job.payload.userId, job.payload.tier);
    const pageBudget = resolveMultipageBudget(auditTier, job.payload.pagesPerScan);
    const discoverySelection = await resolveTierTargets(job.payload.url, pageBudget, auditTier);

    const gateReport = await runProductionHardChecks();
    if (!gateReport.ok) {
      clearDeadline();
      await failAuditJob(job.id, 'Determinism gate failed before job execution', { retriable: true });
      if (workerClaimed) {
        await failWorkerExecution({ jobType: 'audit', jobId: String(job.id), dedupeKey });
      }
      return;
    }

    try {
      const ingestion = await startIngestionJob(job.payload.url);
      ingestionJobId = ingestion.id;
      ingestionUrlHash = ingestion.url_hash;
    } catch (ingestionStartErr: any) {
      console.warn(`[audit-worker] ingestion start skipped: ${ingestionStartErr?.message || ingestionStartErr}`);
    }

    await safeUpdateAuditJobProgress(job.id, 'incremental_diff', 12, [
      'Discovering domain pages (core + sitemap)',
      `Discovered ${discoverySelection.discoveredTargetCount} URLs, sampling up to ${pageBudget} URLs for real changes`,
    ], buildAuditArtifactSnapshot({
      stage: 'incremental_diff',
      discoverySelection,
    }));
    const diff = await runIncrementalDiff(job.payload.url, discoverySelection.selectedPaths);

    if (diff.checked > 0 && diff.changedPages.length === 0) {
      await safeUpdateAuditJobProgress(job.id, 'instant_mode', 70, ['No major changes detected', 'Reusing previous audit result'], buildAuditArtifactSnapshot({
        stage: 'instant_mode',
        discoverySelection,
        diff: { pageChecks: diff.pageChecks },
      }));
      const cached = await getLatestAuditForDomain(job.payload.userId, job.payload.url, job.payload.workspaceId);
      // CRITICAL: only reuse a HEALTHY prior audit. A previous blank/degraded
      // result (score 0, success:false, or zero evidence) must NOT be re-served ,
      // doing so short-circuits the scrape, fail-fast, scoring, and deterministic
      // fallback below, perpetuating the blank. If the cache is unhealthy, fall
      // through to a full fresh audit.
      const cachedResult = (cached?.result || null) as Record<string, unknown> | null;
      const cachedScore = Number(cached?.visibility_score || 0);
      const cachedHealthy =
        !!cachedResult &&
        cachedResult.success !== false &&
        cachedScore > 0 &&
        Number(cachedResult.evidence_count || 0) > 0;
      if (cached?.result && !cachedHealthy) {
        auditTrace('INSTANT_MODE_CACHE_REJECTED', {
          reason: 'unhealthy_cached_audit',
          cachedScore,
          cachedSuccess: cachedResult?.success !== false,
          cachedEvidence: Number(cachedResult?.evidence_count || 0),
        });
      }
      if (cached?.result && cachedHealthy) {
        const lineage = await resolveAuditLineage(job.payload.userId, job.payload.url, job.payload.workspaceId);
        await getPool().query(
          `INSERT INTO audits (
             id, user_id, workspace_id, url, normalized_url, run_group_id, prior_run_id,
             snapshot_kind, visibility_score, result, status, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, COALESCE($6, gen_random_uuid()), $7, $8, $9, $10::jsonb, 'completed', NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
             visibility_score = EXCLUDED.visibility_score,
             result = EXCLUDED.result,
             status = 'completed',
             updated_at = NOW()`,
          [
            job.id,
            job.payload.userId,
            job.payload.workspaceId || null,
            job.payload.url,
            lineage.normalizedUrl,
            lineage.runGroupId,
            lineage.priorRunId,
            lineage.snapshotKind,
            Number(cached.visibility_score || 0),
            JSON.stringify(cached.result),
          ]
        );
        if (ingestionJobId && ingestionUrlHash) {
          await markIngestionAnalyzed(ingestionJobId, ingestionUrlHash, cached.result, Number(cached.visibility_score || 0));
          await markIngestionCompleted(ingestionJobId, ingestionUrlHash, cached.result, Number(cached.visibility_score || 0));
        }
        try {
          if (job.payload.workspaceId) {
            const reuseCandidates = discoverHighIntentMonitoringUrlsFromCandidates(
              discoverySelection.selectedTargets.map((target) => target.url),
              job.payload.url,
            );
            if (reuseCandidates.length > 0) {
              await autoSeedScheduledRescans({
                userId: String(job.payload.userId),
                workspaceId: String(job.payload.workspaceId),
                tier: auditTier,
                urls: reuseCandidates,
                preferredFrequency: 'weekly',
              });
            }
          }
        } catch (autoSeedErr: any) {
          console.warn(`[audit-worker] async auto-seed skipped (reused result, non-fatal): ${autoSeedErr?.message || autoSeedErr}`);
        }

        let interpretationSnapshot: Awaited<ReturnType<typeof captureInterpretationDriftSnapshot>> | null = null;
        try {
          interpretationSnapshot = await captureInterpretationDriftSnapshot({
            userId: String(job.payload.userId),
            workspaceId: job.payload.workspaceId ? String(job.payload.workspaceId) : null,
            auditId: String(job.id),
            url: String(job.payload.url || ''),
            tier: auditTier,
            currentScore: Number(cached.visibility_score || 0),
            currentResult:
              cached.result && typeof cached.result === 'object'
                ? (cached.result as Record<string, unknown>)
                : {},
            trigger: 'audit_complete',
          });
        } catch (interpretErr: any) {
          console.warn(
            `[audit-worker] interpretation drift snapshot skipped (reused result, non-fatal): ${interpretErr?.message || interpretErr}`,
          );
        }

        await completeAuditJob(job.id, {
          success: true,
          reused: true,
          audit_id: String(job.id),
          url: String(job.payload.url || ''),
          score: Number(cached.visibility_score || 0),
          // Deliver the cached analysis so the UI renders (and can share) a
          // reused result instead of a blank payload with no id.
          analysis_result:
            cached.result && typeof cached.result === 'object'
              ? { ...(cached.result as Record<string, unknown>), audit_id: String(job.id) }
              : undefined,
          changedPages: [],
          checkedPages: diff.checked,
          runtimeMs: new Date().getTime() - startedAt,
          interpretation_drift: interpretationSnapshot
            ? {
              inserted: interpretationSnapshot.inserted,
              skipped_reason: interpretationSnapshot.skippedReason,
              level: interpretationSnapshot.driftLevel,
              metrics: interpretationSnapshot.metrics,
              remediation_verify: interpretationSnapshot.verify,
              policy: interpretationSnapshot.policy,
            }
            : undefined,
        });

        await publishAuditCompleted({
          userId: job.payload.userId,
          workspaceId: job.payload.workspaceId,
          domain: job.payload.url,
          score: Number(cached.visibility_score || 0),
        });
        if (workerClaimed) {
          await completeWorkerExecution({
            jobType: 'audit',
            jobId: String(job.id),
            dedupeKey,
            resultHash: computeDeterministicHash({
              reused: true,
              score: Number(cached.visibility_score || 0),
              url: job.payload.url,
              traceId,
            }),
          });
        }
        clearDeadline();
        return;
      }
    }

    await safeUpdateAuditJobProgress(job.id, 'crawl', 20, ['Running deep crawl', `Changed pages: ${diff.changedPages.length}/${diff.totalTargets}`], buildAuditArtifactSnapshot({
      stage: 'crawl',
      discoverySelection,
      diff: { pageChecks: diff.pageChecks },
    }));
    // Fire GF cross-reference scrapes in parallel with Playwright — non-blocking.
    // Both promises run during Playwright execution (longest part of the pipeline).
    // If either times out or errors, degrade gracefully — never fail the audit over them.
    const gfCrossRefPromise: Promise<string | null> = isGeekflareAvailable()
      ? fetchGeekflareHTMLForCrossRef(job.payload.url).catch(() => null)
      : Promise.resolve(null);
    const gfMetaPromise = isGeekflareAvailable()
      ? fetchGeekflareMetaSignals(job.payload.url).catch(() => null)
      : Promise.resolve(null);

    // Screenshot: Signal+ tier only, 1 shot per audit, non-blocking.
    const isSignalPlusTier = auditTier === 'signal' || auditTier === 'agency' || auditTier === 'scorefix';
    const screenshotPromise: Promise<string | null> = isSignalPlusTier && isGeekflareAvailable()
      ? fetchScreenshot(job.payload.url)
        .then(async (shot) => {
          if (!shot?.screenshot_url) return null;
          const stored = await persistRemoteScreenshot({
            jobId: job.id,
            remoteUrl: shot.screenshot_url,
            stage: 'before',
            targetUrl: job.payload.url,
          }).catch(() => null);
          return stored?.url ?? null;
        })
        .catch(() => null)
      : Promise.resolve(null);

    // Emit an intermediate progress update before the potentially long-running
    // scrape so the client doesn't stay stuck at 20% while Playwright/HTTP runs.
    await safeUpdateAuditJobProgress(job.id, 'crawl:fetch', 30, ['Fetching and rendering page (this may take a few seconds)']);
    const scrapeStart = Date.now();
    // Start a lightweight heartbeat that refreshes the progress hint every 5s
    // while the scraper runs so the UI doesn't appear stalled.
    let fetchHeartbeat: ReturnType<typeof setInterval> | null = null;
    try {
      fetchHeartbeat = setInterval(() => {
        try {
          void safeUpdateAuditJobProgress(job.id, 'crawl:fetch', 30, [`Fetching and rendering page (this may take a few seconds)`, `elapsed_ms:${Date.now() - scrapeStart}`]);
        } catch (e) {
          /* non-fatal: best-effort heartbeat */
        }
      }, 5000);
    } catch {
      fetchHeartbeat = null;
    }
    let scraped: Awaited<ReturnType<typeof scrapeWebsite>>;
    try {
      scraped = await Promise.race([
        // Audits capture the page fresh. The 24h extraction cache stores one
        // capture method only, so a cache hit can never meet the two-method
        // confidence gate and every re-audit came out "preliminary" (nike.com).
        // AUDIT_SCRAPE_CACHE=true restores cache reuse for audits.
        scrapeWebsite(job.payload.url, { tier: auditTier, ignoreCache: !AUDIT_SCRAPE_CACHE }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Audit worker timeout')), JOB_TIMEOUT_MS)),
      ]);
      const scrapeMs = Date.now() - scrapeStart;
      console.log(`[audit-worker] scrape completed for ${job.id} in ${scrapeMs}ms`);
      // Clear heartbeat and small bump on success to indicate progress beyond fetch
      if (fetchHeartbeat) {
        clearInterval(fetchHeartbeat);
        fetchHeartbeat = null;
      }
      await safeUpdateAuditJobProgress(job.id, 'crawl:rendered', 40, [`Page fetched and rendered in ${scrapeMs}ms`]);
    } catch (scrapeErr: any) {
      const scrapeMs = Date.now() - scrapeStart;
      console.warn(`[audit-worker] scrape failed/timeout for ${job.id} after ${scrapeMs}ms:`, scrapeErr?.message || scrapeErr);
      if (fetchHeartbeat) {
        clearInterval(fetchHeartbeat);
        fetchHeartbeat = null;
      }
      throw scrapeErr;
    }

    // ── Fail fast: no blank results ──────────────────────────────────────────
    // If the scrape produced nothing usable (page blocked to crawlers, JS-only
    // render with no SSR HTML, or an upstream error), there is no evidence to
    // score. Throw a clear error instead of persisting a success:false / score:0
    // report that propagates as a blank audit to the UI.
    {
      const sd: any = scraped?.data || {};
      const htmlLen = String(sd.html || '').length;
      const bodyLen = String(sd.body || '').trim().length;
      const wordCount = Number(sd.wordCount || 0);
      // structuredData has no `items`; jsonLdCount is the parsed JSON-LD entity count.
      const schemaItemCount = Number(sd.structuredData?.jsonLdCount ?? 0);
      const headingCount =
        (sd.headings?.h1?.length || 0) + (sd.headings?.h2?.length || 0) + (sd.headings?.h3?.length || 0);
      // Machine-readable / public-file signals an AI crawler relies on. A
      // client-rendered SPA can have an empty body yet still expose robots.txt,
      // llms.txt, sitemap.xml, JSON-LD, title and meta , all real, scorable
      // evidence. Count them so we never discard a site that genuinely has an
      // AI-discoverable surface.
      const titleLen = String(sd.title || '').trim().length;
      const metaLen = String(sd.meta?.description || '').trim().length;
      const linkCount = Number(sd.links?.internal || 0) + Number(sd.links?.external || 0);
      // robots.txt has no `present` flag , `fetched` is true only when the file
      // actually returned content (404/error => fetched:false). llms.txt and
      // sitemap.xml expose an explicit `present` boolean.
      const hasRobots = Boolean(sd.robots?.fetched);
      const hasLlmsTxt = Boolean(sd.llmsTxt?.present);
      const hasSitemap = Boolean(sd.sitemap?.present);
      auditTrace('SCRAPE_COMPLETED', {
        htmlBytes: htmlLen,
        textBytes: bodyLen,
        wordCount,
        schemaItems: schemaItemCount,
        headings: headingCount,
        title: String(sd.title || '').slice(0, 80),
        robots: hasRobots,
        llmsTxt: hasLlmsTxt,
        sitemap: hasSitemap,
        metaDescription: metaLen > 0,
        links: linkCount,
      });
      // Usable = ANY auditable signal exists. Only abort when the fetch produced
      // genuinely nothing (blocked, dead, or a bare empty document).
      const hasUsableContent =
        wordCount >= 20 ||
        bodyLen >= 120 ||
        schemaItemCount > 0 ||
        titleLen > 0 ||
        metaLen > 0 ||
        linkCount > 0 ||
        hasRobots ||
        hasLlmsTxt ||
        hasSitemap;
      if (!hasUsableContent) {
        auditTrace('AUDIT_ABORT', {
          reason: 'no_extractable_content',
          htmlBytes: htmlLen,
          textBytes: bodyLen,
          wordCount,
          schemaItems: schemaItemCount,
          robots: hasRobots,
          llmsTxt: hasLlmsTxt,
          sitemap: hasSitemap,
        });
        throw new Error(
          `No extractable content or public signals from ${job.payload.url} (no body text, schema, title, meta, links, robots.txt, llms.txt, or sitemap.xml). The page may be blocking crawlers or returning an error. Confirm it is publicly reachable and try again.`
        );
      }
    }

    const successfulScrapeMethods = collectSuccessfulScrapeMethods(scraped);
    const attemptedScrapeMethods = collectAttemptedScrapeMethods(scraped);

    // Diagnostic logging: trace what methods ran and succeeded
    auditTrace('AUDIT_SCRAPER_RESULTS', {
      tier: auditTier,
      successfulMethods: successfulScrapeMethods,
      successfulCount: successfulScrapeMethods.length,
      attemptedMethods: attemptedScrapeMethods,
      attemptedCount: attemptedScrapeMethods.length,
      scraperDiagnostic: scraped?.bragInfo,
    });

    // Enforce minimum extraction quality:
    // - Observer: 1 method OK (permissive)
    // - Starter+: At least 1 successful method required
    // - Signal+: Prefer 2+ methods, but degrade gracefully if only 1 available
    const minSuccessfulMethods = auditTier === 'observer' ? 1 : 1;
    const preferredSuccessfulMethods = auditTier === 'signal' || auditTier === 'agency' || auditTier === 'scorefix' ? 2 : 1;

    if (successfulScrapeMethods.length < minSuccessfulMethods) {
      auditTrace('AUDIT_ABORT', {
        reason: 'no_successful_extraction_methods',
        tier: auditTier,
        successfulMethods: successfulScrapeMethods,
        attemptedMethods: attemptedScrapeMethods,
      });
      throw new Error(
        `Audit requires at least one successful extraction method. Successful: ${successfulScrapeMethods.length}; attempted: ${attemptedScrapeMethods.join(', ') || 'none'}.`
      );
    }

    // Log degradation warning if we got fewer methods than preferred
    if (successfulScrapeMethods.length < preferredSuccessfulMethods) {
      console.warn(
        `[audit-worker] Degraded extraction quality: ${auditTier} tier prefers ${preferredSuccessfulMethods} methods but got ${successfulScrapeMethods.length} (${successfulScrapeMethods.join(', ')}). Proceeding with reduced confidence.`
      );
      auditTrace('AUDIT_DEGRADED_QUALITY', {
        tier: auditTier,
        expectedMethods: preferredSuccessfulMethods,
        actualMethods: successfulScrapeMethods.length,
        methods: successfulScrapeMethods,
      });
    }

    let ingestionSnapshotId: string | null = null;
    if (ingestionJobId && ingestionUrlHash) {
      ingestionSnapshotId = await markIngestionFetched(ingestionJobId, ingestionUrlHash, scraped);
      await markIngestionParsed(ingestionJobId, ingestionUrlHash, scraped, ingestionSnapshotId);
    }

    // Broadcast fetch + parse stages to realtime subscribers
    if (ingestionJobId) {
      try {
        const fetchDuration = new Date().getTime() - startedAt;
        await broadcastStageUpdate(ingestionJobId, 'fetched', fetchDuration);
        await broadcastStageUpdate(ingestionJobId, 'parsed', fetchDuration);
      } catch (err: any) {
        console.warn(`[audit-worker] Broadcast fetch/parse error (non-fatal): ${err?.message || err}`);
      }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Execute full audit pipeline
    // ─────────────────────────────────────────────────────────────────────────────
    const auditRunId = job.id;
    const pipelineStartMs = Date.now();
    let finalScore = 0;
    let finalResult: Record<string, unknown> = {};
    let entityDiscoveryReport: EntityDiscoveryResult | null = null;
    // Entity profile fetches About + legal pages; started early, awaited before forensics.
    let siteEntityProfilePromise: Promise<SiteEntityProfile | null> = Promise.resolve(null);
    let cmsProfile: CmsDetectionResult | null = null;
    let extractionConfidence: ExtractionConfidenceReport | null = null;
    let signalProvenance: Record<string, unknown> | null = null;
    let scoringStatus: 'pending' | 'completed' | 'partial' = 'pending';
    // Hoisted so the degraded catch block can reference real measured platform
    // scores (if any were read) instead of inventing per-platform numbers.
    let _measuredPlatformScores: Awaited<ReturnType<typeof loadMeasuredPlatformScores>> | null = null;
    // Hoisted so the degraded catch block can still emit category_grades and
    // recommendations when the pipeline partially succeeds. Without these the
    // frontend AuditReportCard returns null and the user sees an empty report.
    let _categoryGrades: unknown[] = [];
    let _recommendations: unknown[] = [];
    let tripleCheckMeta: Record<string, unknown> | null = null;
    let bragFrameworkResult: Awaited<ReturnType<typeof runBragFramework>> | null = null;
    let bragFrameworkInput: Parameters<typeof runBragFramework>[0] | null = null;

    try {
      await safeUpdateAuditJobProgress(job.id, 'entity_discovery', 44, [
        'Building Entity Discovery Profile',
        'Determining entity identity, audience, and platform signals',
      ], buildAuditArtifactSnapshot({
        stage: 'entity_discovery',
        scraped,
        discoverySelection,
        diff: { pageChecks: diff.pageChecks },
      }));

      siteEntityProfilePromise = buildSiteEntityProfile(auditRunId, scraped).catch((err: any) => {
        console.warn(`[audit-worker] entity profile failed (non-fatal): ${err?.message || err}`);
        return null;
      });
      entityDiscoveryReport = await buildEntityDiscoveryReport(scraped);
      cmsProfile = detectCmsProfile(scraped);
      auditTrace('ENTITY_DISCOVERY_COMPLETED', {
        entity: entityDiscoveryReport.profile.detectedEntity,
        confidence: entityDiscoveryReport.profile.entityConfidence,
        niche: entityDiscoveryReport.profile.primaryNiche,
        cms: cmsProfile.cms,
        cmsConfidence: cmsProfile.confidence,
      });

      // 1. Extract evidence from scraped data (Playwright primary)
      const extractHeartbeatStart = Date.now();
      let extractHeartbeat: ReturnType<typeof setInterval> | null = null;
      try {
        extractHeartbeat = setInterval(() => {
          const elapsedMs = Date.now() - extractHeartbeatStart;
          const virtualPct = Math.min(55, 48 + Math.floor(elapsedMs / 8_000));
          void safeUpdateAuditJobProgress(
            job.id,
            'extract:evidence',
            virtualPct,
            ['Extracting page signals', `evidence_elapsed_ms:${elapsedMs}`],
          );
        }, 4_000);
      } catch {
        extractHeartbeat = null;
      }

      evidence = extractEvidenceFromScrapedData(auditRunId, scraped);

      // 1b. Cross-reference with GeekFlare independent render to reduce false positives.
      // GF fetch was fired in parallel above; settle it here with a short additional
      // wait (it's already been running while Playwright + extraction happened).
      try {
        // Settle both GF promises (they've been running since before Playwright).
        const [gfHTML, gfMeta] = await Promise.all([
          Promise.race([gfCrossRefPromise, new Promise<null>((r) => setTimeout(() => r(null), 4_000))]),
          Promise.race([gfMetaPromise, new Promise<null>((r) => setTimeout(() => r(null), 4_000))]),
        ]);

        const hasHTML = !!gfHTML && gfHTML.length > 500;
        const hasMeta = !!gfMeta;

        if (hasHTML || hasMeta) {
          const gfSignals = hasHTML ? parseGFHTML(gfHTML!) : {
            h1s: [], h2s: [], h3s: [], jsonLdTypes: [], jsonLdCount: 0,
            title: null, metaDescription: null, canonical: null,
            ogTitle: null, ogDescription: null, ogImage: null,
            twitterCard: null, lang: null, wordCount: 0,
            hasOrganizationSchema: false, hasFAQSchema: false,
          };
          const mergedItems = mergeEvidenceWithGF(evidence.items, gfSignals, gfMeta);
          const withInjected = injectGFOnlyItems(mergedItems, gfSignals, auditRunId);
          evidence = { ...evidence, items: withInjected };
          auditTrace('GF_CROSSREF_MERGED', {
            hasHTML,
            hasMeta,
            gfHTMLBytes: gfHTML?.length ?? 0,
            gfH1Count: gfSignals.h1s.length,
            gfSchemaCount: gfSignals.jsonLdCount,
            gfMetaTitle: !!gfMeta?.title,
            gfMetaOG: !!gfMeta?.ogTitle,
            disputeItems: withInjected.filter((i) => i.source?.includes('dispute')).length,
            confirmedAbsent: withInjected.filter((i) => i.source?.includes('confirmed-absent')).length,
          });
        }
      } catch {
        // GF cross-ref is best-effort — never fail the audit over it
      } finally {
        if (extractHeartbeat) {
          clearInterval(extractHeartbeat);
          extractHeartbeat = null;
        }
      }

      auditTrace('EXTRACTION_COMPLETED', {
        evidenceItems: evidence.items.length,
        presentItems: evidence.items.filter((i) => i.status === 'present').length,
        contradictions: evidence.contradictions.length,
      });

      // ── Stream cite:add for each extracted evidence item (capped) ──
      emitTimeline({ type: 'scan:progress', step: 'extract', percent: 48, stage: 'chunking', timestamp: new Date().getTime() });
      for (const item of evidence.items.slice(0, 60)) {
        emitTimeline({
          type: 'cite:add',
          cite: {
            id: String(item.evidence_id),
            raw_evidence:
              typeof item.value === 'string' ? item.value : JSON.stringify(item.value ?? ''),
            extracted_signal: String(item.label || item.key),
            evidence_key: String(item.key),
            timestamp: new Date().getTime(),
            reliability_score: Number(item.confidence || 0),
            citation_handle: null,
            source_html_hash: '',
          },
        });
      }

      extractionConfidence = computeExtractionConfidence({
        tier: auditTier,
        scraped,
        evidence,
        successfulMethods: successfulScrapeMethods,
        attemptedMethods: attemptedScrapeMethods,
      });
      signalProvenance = buildSignalProvenance({
        scraped,
        evidence,
        successfulMethods: successfulScrapeMethods,
      });
      auditTrace('EXTRACTION_CONFIDENCE_EVALUATED', {
        tier: auditTier,
        decision: extractionConfidence.decision,
        confidenceScore: extractionConfidence.confidence_score,
        scoreCommitAllowed: extractionConfidence.score_commit_allowed,
        preliminaryOnly: extractionConfidence.preliminary_only,
        missingRequirements: extractionConfidence.missing_requirements,
        components: extractionConfidence.components,
        signals: extractionConfidence.signals,
      });

      await safeUpdateAuditJobProgress(job.id, 'evidence', 56, [
        'Extracted evidence ledger entries',
        `${evidence.items.length} evidence items tracked`,
      ], buildAuditArtifactSnapshot({
        stage: 'evidence',
        scraped,
        entityDiscovery: entityDiscoveryReport || undefined,
        cmsDetection: cmsProfile || undefined,
        discoverySelection,
        diff: { pageChecks: diff.pageChecks },
        evidence,
        evidenceHealth: extractionConfidence,
      }));

      // 2. Evaluate rules against evidence
      ruleResults = evaluateRules(evidence.items, evidence.contradictions);

      // 3. Compute visibility score from rule results
      scoreSnapshot = computeScore(ruleResults, evidence.items, evidence.contradictions.length);
      finalScore = Math.round(scoreSnapshot.finalScore);
      auditTrace('SCORE_COMPUTED', {
        finalScore,
        scoreCap: scoreSnapshot.scoreCap ?? null,
        hardBlockers: scoreSnapshot.hardBlockerCount,
        ruleCount: ruleResults.length,
      });

      // ── Stream score:update per layer, cite-backed by evidence IDs ──
      {
        const scoreCiteRefs = evidence.items.slice(0, 40).map((it) => String(it.evidence_id));
        const fsLayers = scoreSnapshot.familyScores as unknown as Record<string, number>;
        const layerMap: Array<{ layer: 'crawl' | 'semantic' | 'authority' | 'interpretation'; key: string }> = [
          { layer: 'crawl', key: 'crawlability' },
          { layer: 'semantic', key: 'entity' },
          { layer: 'authority', key: 'citation' },
          { layer: 'interpretation', key: 'content' },
        ];
        for (const { layer, key } of layerMap) {
          emitTimeline({
            type: 'score:update',
            layer,
            value: Math.round(Number(fsLayers?.[key] ?? 0)),
            citeRefs: scoreCiteRefs,
            refs: {
              crawl: layer === 'crawl' ? scoreCiteRefs : [],
              semantic: layer === 'semantic' ? scoreCiteRefs : [],
              authority: layer === 'authority' ? scoreCiteRefs : [],
              interpretation: layer === 'interpretation' ? scoreCiteRefs : [],
            },
          });
        }
        emitTimeline({ type: 'scan:progress', step: 'score', percent: 64, stage: 'scoring', timestamp: new Date().getTime() });
      }

      await safeUpdateAuditJobProgress(job.id, 'score', 64, [
        'Scoring page readiness',
        extractionConfidence?.score_commit_allowed === false
          ? `Computed preliminary score ${finalScore}/100 (commit held by confidence gate)`
          : `Computed score ${finalScore}/100 from real evidence`,
      ], buildAuditArtifactSnapshot({
        stage: 'score',
        scraped,
        entityDiscovery: entityDiscoveryReport || undefined,
        cmsDetection: cmsProfile || undefined,
        discoverySelection,
        diff: { pageChecks: diff.pageChecks },
        evidence,
        evidenceHealth: extractionConfidence || undefined,
        finalScore,
      }));

      // Registry learning: load cross-scan priors for this domain (known
      // authorities + proven fix patterns). ADDITIVE CONTEXT ONLY , never folded
      // into the deterministic rule score, so identical evidence → identical
      // score (no drift). Used to steer the signal model + surfaced on the result.
      let learnedPriors: DomainLearnedPriors | null = null;
      try {
        learnedPriors = await getDomainLearnedPriors(scraped.url, { excludeScanId: auditRunId });
        if (learnedPriors?.hasHistory) {
          auditTrace('registry_learning', {
            priorScans: learnedPriors.priorScans,
            authorities: learnedPriors.authorities.length,
            fixPatterns: learnedPriors.fixPatterns.length,
          });
        }
      } catch (priorErr: any) {
        console.warn(`[audit-worker] registry priors skipped (non-fatal): ${priorErr?.message || priorErr}`);
      }

      // 4. Signal scoring enhancement (non-blocking for deterministic pipeline)
      let tripleCheckSnapshot: ReturnType<typeof computeTripleCheck> | null = null;
      if (auditTier === 'signal' || auditTier === 'agency' || auditTier === 'scorefix') {
        console.log(`[audit-worker] Triple-Check ENABLED for tier: ${auditTier}`);
        try {
          const auditPayload =
            `URL: ${scraped.url}\n` +
            `Rule-based score: ${finalScore}/100\n` +
            `Evidence items: ${evidence.items.length}\n` +
            `Page word count: ${(scraped.data as any)?.wordCount ?? 'unknown'}\n` +
            `Has JSON-LD: ${Boolean((scraped.data as any)?.jsonLd)}\n` +
            `Has FAQ: ${Boolean((scraped.data as any)?.faq)}\n` +
            `Title: ${String((scraped.data as any)?.title ?? '').slice(0, 500)}\n` +
            (learnedPriors?.hasHistory
              ? `Learned context from prior scans (reference only, do not fabricate): ${learnedPriors.digest}\n`
              : '') +
            'Return only JSON with a real 0-1 score derived from this evidence.';

          const settledModelResults = await Promise.allSettled(
            AUDIT_MODELS.map(async (model): Promise<ModelResult> => {
              const start = Date.now();
              const response = await runModelAudit(model, auditPayload);
              return {
                model,
                score: response.score,
                elapsedMs: Date.now() - start,
                rawResponse: response.raw,
              };
            }),
          );

          const modelResults = settledModelResults
            .filter((result): result is PromiseFulfilledResult<ModelResult> => result.status === 'fulfilled')
            .map((result) => result.value);
          const failedModelResults = settledModelResults.flatMap((result, index) =>
            result.status === 'rejected'
              ? [{
                model: AUDIT_MODELS[index] || `model_${index + 1}`,
                error: String(result.reason?.message || result.reason || 'model scoring failed').slice(0, 256),
              }]
              : [],
          );

          if (modelResults.length === 0) {
            throw new Error('tripleCheck produced no usable model scores');
          }

          const tripleCheck = computeTripleCheck(modelResults);
          tripleCheckSnapshot = tripleCheck;
          tripleCheckMeta = {
            scoring_status: failedModelResults.length > 0 ? 'partial' : 'completed',
            triple_check_enabled: true,
            consensus_score: tripleCheck.consensusScore,
            divergence_index: tripleCheck.divergenceIndex,
            agreement_label: tripleCheck.agreementLabel,
            models_succeeded: tripleCheck.perModel.length,
            total_elapsed_ms: tripleCheck.perModel.reduce((sum, result) => sum + result.elapsedMs, 0),
            per_model_scores: tripleCheck.perModel,
            ...(failedModelResults.length > 0 ? { model_errors: failedModelResults } : {}),
          };
          scoringStatus = failedModelResults.length > 0 ? 'partial' : 'completed';
          console.log(`[audit-worker] Triple-Check COMPLETED for tier=${auditTier}:`, {
            consensus: tripleCheck.consensusScore,
            divergence: tripleCheck.divergenceIndex,
            agreement: tripleCheck.agreementLabel,
            models: tripleCheck.perModel.length,
            status: scoringStatus,
            elapsed: tripleCheck.perModel.reduce((sum, result) => sum + result.elapsedMs, 0),
          });
        } catch (tcErr: any) {
          scoringStatus = 'partial';
          tripleCheckMeta = {
            scoring_status: 'partial',
            error: String(tcErr?.message || 'signal scoring unavailable').slice(0, 256),
            retry_available: true,
          };
          console.warn(`[audit-worker] Triple-check ERROR for tier=${auditTier}: ${tcErr?.message}`);
        }
      } else {
        console.log(`[audit-worker] Triple-Check SKIPPED: tier=${auditTier} is not Signal/Agency/Scorefix`);
      }

      // 4b. Detect competitor displacement (Signal/Agency tier only, non-blocking)
      let competitorDisplacement: CompetitorDisplacementAnalysis | null = null;
      if (auditTier === 'signal' || auditTier === 'agency') {
        try {
          const { detectCompetitorDisplacement } = await import('../services/competitorDisplacementService.js');
          const displacement = await detectCompetitorDisplacement({
            userId: job.payload.userId,
            url: scraped.url,
            lookbackDays: 7,
          });
          if (displacement?.detected && displacement.finding_count > 0) {
            competitorDisplacement = displacement;
            console.log(`[audit-worker] Competitor displacement detected for tier=${auditTier}:`, {
              competitors: displacement.finding_count,
              threat: displacement.threat_level,
            });
          }
        } catch (cdErr: any) {
          console.warn(
            `[audit-worker] Competitor displacement detection failed (non-fatal) for tier=${auditTier}: ${cdErr?.message}`,
          );
        }
      }

      // 5. Run BRAG validation gate to issue evidence-backed finding IDs.
      // NON-FATAL: a BRAG failure must not discard the computed score. Fall back
      // to an empty (but well-shaped) validation result so the audit still ships.
      let bragValidation: Awaited<ReturnType<typeof runBragValidationGate>>;
      try {
        bragValidation = await runBragValidationGate({
          auditId: auditRunId,
          url: scraped.url,
          evidenceItems: evidence.items,
          ruleResults: ruleResults,
          aiRecommendations: [],
          // The BRAG gates read snake_case keys (word_count, meta_description,
          // json_ld_blocks). Passing scraped.data (camelCase wordCount) made the
          // Python gate read word_count=0 and add "Critically thin content
          // detected" (critical) to every audit, e.g. aivis.biz with 4,003 words.
          scrapeSummary: {
            word_count: scraped.data?.wordCount,
            title: scraped.data?.title,
            meta_description: scraped.data?.meta?.description,
            json_ld_blocks: scraped.data?.structuredData?.raw,
          },
        });
      } catch (bragErr: any) {
        console.error(
          `[audit-worker] trace=${traceId} BRAG validation FAILED (non-fatal , score ${finalScore} still delivered): ${bragErr?.message || bragErr}`,
        );
        bragValidation = {
          audit_id: auditRunId,
          url: scraped.url,
          validated_at: new Date().toISOString(),
          findings: [],
          rejected_count: 0,
          cite_ledger: [],
          derived_score: finalScore,
          finding_count: 0,
          root_hash: '',
          gate_version: 'degraded',
        };
      }

      // ── Stream issue:add for each evidence-backed BRAG finding (capped) ──
      for (const finding of (bragValidation.findings || []).slice(0, 40)) {
        const f = finding as unknown as Record<string, unknown>;
        const sevRaw = String(f.severity || 'medium').toLowerCase();
        const severity = (['critical', 'high', 'medium', 'low'].includes(sevRaw)
          ? sevRaw
          : 'medium') as 'critical' | 'high' | 'medium' | 'low';
        emitTimeline({
          type: 'issue:add',
          issue: {
            id: String(f.brag_id || ''),
            fingerprint: String(f.brag_id || ''),
            citeRefs: Array.isArray(f.evidence_keys)
              ? (f.evidence_keys as unknown[]).map((k) => String(k))
              : [],
            severity,
            category: String(f.category || f.dimension || 'audit'),
          },
        });
      }

      await safeUpdateAuditJobProgress(job.id, 'validate', 70, ['Validating findings against collected evidence']);

      // ── BRAG Framework (four-gate orchestration) ─────────────────────────
      // Runs the richer BASED/RETRIEVAL/AUDITABLE/GRADING framework over the
      // same evidence. NON-FATAL: a framework failure must not discard the audit.
      try {
        bragFrameworkInput = (
          {
            auditId: auditRunId,
            url: scraped.url,
            entityName: String(scraped.data?.title || scraped.url),
            evidenceItems: evidence.items,
            ruleResults: ruleResults,
            aiRecommendations: [],
            scrapeSummary: {
              word_count: scraped.data?.wordCount,
              title: scraped.data?.title,
              meta_description: scraped.data?.meta?.description,
              json_ld_blocks: scraped.data?.structuredData?.raw,
              canonical: scraped.data?.canonical,
              headings: scraped.data?.headings,
            },
          }
        );
        bragFrameworkResult = await runBragFramework(
          bragFrameworkInput,
          // Writes wait until the audits row exists (snapshot FK -> audits.id).
          { userId: job.payload.userId, workspaceId: job.payload.workspaceId ?? null, persist: true, deferWrites: true },
        );
      } catch (bragFrameworkErr: any) {
        console.warn(
          `[audit-worker] trace=${traceId} BRAG framework FAILED (non-fatal): ${bragFrameworkErr?.message || bragFrameworkErr}`,
        );
      }

      // Broadcast entity extraction + score to realtime subscribers.
      if (ingestionJobId) {
        try {
          const stageDuration = new Date().getTime() - startedAt;
          await broadcastStageUpdate(ingestionJobId, 'analyzed', stageDuration);
          await broadcastPartialResults(ingestionJobId, {
            score: finalScore,
            visibility: finalScore,
            selected_targets: discoverySelection.selectedTargets,
            collected_artifacts: buildAuditArtifactSnapshot({
              stage: 'analyzed',
              scraped,
              entityDiscovery: entityDiscoveryReport || undefined,
              cmsDetection: cmsProfile || undefined,
              discoverySelection,
              diff: { pageChecks: diff.pageChecks },
              evidence,
              evidenceHealth: extractionConfidence || undefined,
              finalScore,
              scoring_status: scoringStatus,
            }),
          });
        } catch (err: any) {
          console.warn(`[audit-worker] Broadcast analyze error (non-fatal): ${err?.message || err}`);
        }
      }

      // 5. SUPERVISOR ENFORCEMENT GATE , fail-closed
      // Before persisting audit results, verify tier, quota, and policy compliance
      const decision = await supervisorIntercept({
        traceId,
        userId: job.payload.userId,
        action: 'worker:audit-persist',
        source: 'worker',
        payload: {
          url: scraped.url,
          rawLlmOutput: JSON.stringify({ score: finalScore, evidenceCount: evidence.items.length }),
          models: [],
          crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
        },
        metadata: {
          workerId: 'audit_worker',
          jobId: String(job.id),
          tier: await resolveUserTier(job.payload.userId, job.payload.tier),
          scoreValue: finalScore,
          evidenceItemCount: evidence.items.length,
        },
      });

      if (!decision.approved) {
        clearDeadline();
        await failAuditJob(job.id, `Audit persistence rejected by supervisor: policy/quota violation (traceId: ${decision.traceId})`, { retriable: false });
        if (workerClaimed) {
          await failWorkerExecution({ jobType: 'audit', jobId: String(job.id), dedupeKey });
        }
        console.warn(`[audit-worker] trace=${traceId} rejected by supervisor (decision: ${decision.traceId})`);
        return;
      }

      const urlObj = new URL(scraped.url);
      let scanId = auditRunId;
      let citeRows: CiteLedgerRow[] = [];
      await safeUpdateAuditJobProgress(job.id, 'ledger', 76, ['Committing evidence to the citation ledger']);

      // 6. Commit canonical citation_ledger rows before any derived score/graph
      // projections. createAuditEvidenceEntry resolves scan_runs through the
      // audits row, so the audit record must exist before ledger writes begin.
      // Otherwise scan_runs.audit_id is NULL, score snapshots cannot find
      // citations, and downstream graph ingestion receives an empty row set.
      try {
        await ensureAuditRunRecordForLedger({
          auditRunId,
          userId: job.payload.userId,
          workspaceId: job.payload.workspaceId || null,
          url: scraped.url,
        });
        const ledgerRows = await ensureCitationLedgerRowsForAudit(auditRunId, scraped.url, evidence.items);
        scanId = ledgerRows.scanId || auditRunId;
        citeRows = ledgerRows.citeRows;
        auditTrace('CITATION_LEDGER_COMMITTED', {
          auditId: auditRunId,
          scanId,
          citeRows: citeRows.length,
        });
      } catch (ledgerErr: any) {
        console.error(
          `[audit-worker] trace=${traceId} canonical citation_ledger persistence FAILED (non-fatal , score ${finalScore} still delivered): ${ledgerErr?.message || ledgerErr}`,
        );
        auditTrace('CITATION_LEDGER_DEGRADED', {
          reason: String(ledgerErr?.message || ledgerErr).slice(0, 200),
          auditId: auditRunId,
          finalScore,
        });
      }

      // 7-8. Persist rule results, derived score snapshot, triple-check, and BRAG
      // trail. These projections intentionally run after canonical citation_ledger
      // commit so score lineage can reference immutable citation rows.
      // ── NON-FATAL: these are SECONDARY persistence side-effects. The score is
      // already computed above; a failed write here (missing table/column, RLS,
      // transient DB error) must NEVER reset the score to 0 and blank the result ,
      // which is exactly what the outer catch did before (SCORE_COMPUTED:50 → UI:0).
      try {
        await persistRuleResults(auditRunId, ruleResults, job.payload.userId);
        await persistScoreSnapshot(
          auditRunId,
          job.payload.userId,
          scraped.url,
          scoreSnapshot,
          undefined,
        );
        if (tripleCheckSnapshot) {
          await persistTripleCheckSnapshot(auditRunId, tripleCheckSnapshot);
        }
        if (bragValidation.findings && bragValidation.findings.length > 0) {
          const pool = getPool();
          // ensure execution gate allows writes (raises if in simulation mode)
          await persistBragTrail(pool, auditRunId, bragValidation);
          if (bragValidation.cite_ledger && bragValidation.cite_ledger.length > 0) {
            await persistCiteLedger(pool, auditRunId, bragValidation.cite_ledger);
          }
        }
      } catch (persistErr: any) {
        console.error(
          `[audit-worker] trace=${traceId} secondary persistence FAILED (non-fatal , score ${finalScore} still delivered): ${persistErr?.message || persistErr}`,
        );
        auditTrace('SECONDARY_PERSIST_DEGRADED', {
          reason: String(persistErr?.message || persistErr).slice(0, 200),
          auditId: auditRunId,
          finalScore,
        });
      }

      // 9. Run cite-ledger entity anchoring, then graph ingestion from committed
      // canonical citation_ledger rows.
      // ── NON-FATAL: this is SECONDARY (graph/cite-ledger) storage. The audit has
      // already been fully scored above. A failure here (e.g. a missing scans/
      // claims/cluster_members table, or a transient graph error) must NEVER blank
      // the user's scored result , it previously threw and aborted the whole audit
      // via failAuditJob. Degrade gracefully and still deliver the real score.
      try {
        await runCiteLedgerPipeline({
          auditRunId,
          userId: job.payload.userId,
          url: scraped.url,
          domain: urlObj.hostname || "",
          score: finalScore,
          evidenceCount: evidence.items.length,
          scoreSource: "audit",
        });

        if (citeRows.length === 0) {
          throw new Error(`[graphIngestion] No committed citation_ledger rows available for graph ingestion (audit ${auditRunId})`);
        }

        const graphResult = await ingestEntityGraph(scanId, citeRows);
        await appendForensicScanEvent(scanId, 'graph:complete', { ...graphResult });
        await appendForensicScanEvent(scanId, 'scan:complete', { scanId, auditRunId });
      } catch (graphErr: any) {
        console.error(
          `[audit-worker] trace=${traceId} graph/cite-ledger persistence FAILED (non-fatal , score still delivered): ${graphErr?.message || graphErr}`,
        );
        auditTrace('GRAPH_PERSIST_DEGRADED', {
          reason: String(graphErr?.message || graphErr).slice(0, 200),
          auditId: auditRunId,
        });
      }

      // ── GraphRAG indexing ──
      // Not run here any more (product decision 15 Dec 2026): the knowledge
      // graph is a separate Alignment+ feature that the user builds on demand
      // via POST /api/graph/audit/:auditId/index. The audit still writes the
      // citation_ledger rows the graph is built from.

      const bragFindingsCount = bragValidation.findings?.length ?? 0;
      const bragRejectedCount = bragValidation.rejected_count ?? 0;
      const bragEvidenceTotal = bragFindingsCount + bragRejectedCount;
      const bragCoverageRatio =
        bragEvidenceTotal > 0
          ? Number((bragFindingsCount / bragEvidenceTotal).toFixed(4))
          : 1;
      const bragTruthState =
        evidence.items.length > 0 && (bragFindingsCount > 0 || bragRejectedCount > 0)
          ? 'evidence_backed'
          : 'insufficient_evidence';
      const topFindings = Array.isArray(bragValidation.findings)
        ? bragValidation.findings
          .slice(0, 5)
          .map((finding) => ({
            id: finding.brag_id,
            title: finding.title,
            severity: finding.severity,
            confidence: finding.confidence,
          }))
        : [];
      const javascriptDetection =
        (scraped?.data as any)?.javascriptDetection ||
        (scraped?.data as any)?.javascript_detection ||
        null;

      // Build result payload
      const _retrievalState = buildRetrievalStateModel({ evidence, scraped, bragCoverageRatio, finalScore });

      // Per-engine ESTIMATE, grounded in the real measured retrieval dimensions
      // (not arbitrary coefficients). Each engine is weighted by the signals it
      // demonstrably prioritizes. This is an evidence-derived estimate of citation
      // READINESS per engine — NOT a live citation measurement. Real per-engine
      // citation rates come from the citation-test pipeline (citationTester) and
      // are surfaced separately; basis is labelled so the two are never conflated.
      const _rs = _retrievalState;
      const _clamp01to100 = (v: number) => Math.round(Math.max(0, Math.min(100, v * 100)));
      const _blend = (w: Record<string, number>) => {
        let acc = 0;
        let wsum = 0;
        for (const [k, weight] of Object.entries(w)) {
          const val = (_rs as Record<string, number>)[k];
          if (typeof val === 'number' && typeof weight === 'number') { acc += val * weight; wsum += weight; }
        }
        return wsum > 0 ? acc / wsum : 0;
      };
      const _platformReadinessWeights: Record<'chatgpt' | 'perplexity' | 'google_ai' | 'claude', Record<string, number>> = {
        // ChatGPT: content extraction + entity identity, with interpretability.
        chatgpt: { extraction: 0.35, entity: 0.30, llmInterpretability: 0.20, citation: 0.15 },
        // Perplexity: citation/sourcing-led, then extractable content.
        perplexity: { citation: 0.40, extraction: 0.30, crawlerAccessibility: 0.15, entity: 0.15 },
        // Google AI Overviews: index/schema + crawlability.
        google_ai: { entity: 0.35, crawlerAccessibility: 0.25, extraction: 0.20, llmInterpretability: 0.20 },
        // Claude: interpretability + entity trust, attribution-cautious.
        claude: { llmInterpretability: 0.35, entity: 0.30, citation: 0.20, extraction: 0.15 },
      };
      const _estimatedPlatformScores = {
        chatgpt: _clamp01to100(_blend(_platformReadinessWeights.chatgpt)),
        perplexity: _clamp01to100(_blend(_platformReadinessWeights.perplexity)),
        google_ai: _clamp01to100(_blend(_platformReadinessWeights.google_ai)),
        claude: _clamp01to100(_blend(_platformReadinessWeights.claude)),
      };
      // Stated derivation for 'estimated' scores: which on-page retrieval signals
      // (0-1, from retrieval_state) were weighted for each engine. No engine was
      // queried; measured citation rates replace these when a citation test exists.
      const _platformScoresDerivation = {
        method: 'readiness_model',
        // Was "no AI engine was queried", which contradicted the live answer checks
        // that run for the same audit (aivis.biz 15 Dec: 9 queries, 5 models).
        summary: 'These per-engine scores are estimated from on-page retrieval signals, not from AI answers. Live AI answer checks, where they ran, are reported separately.',
        inputs: Object.fromEntries(
          ['extraction', 'entity', 'llmInterpretability', 'citation', 'crawlerAccessibility'].map((k) => [
            k,
            typeof (_rs as Record<string, unknown>)[k] === 'number' ? (_rs as Record<string, number>)[k] : null,
          ]),
        ),
        weights: _platformReadinessWeights,
      };

      // Prefer REAL measured per-engine citation rates when a recent citation test
      // exists for this URL; otherwise fall back to the evidence-derived estimate.
      // 'measured'/'partial' = live citation data; 'estimated' = readiness model.
      const [_loadedPlatformScores, _loadedEvidenceMetrics] = await Promise.all([
        loadMeasuredPlatformScores(job.payload.userId, scraped.url),
        loadEvidenceMetrics(job.payload.userId, scraped.url),
      ]);
      _measuredPlatformScores = _loadedPlatformScores;
      if (_loadedEvidenceMetrics) {
        (finalResult as Record<string, unknown>).evidence_metrics = _loadedEvidenceMetrics;
      }
      const _platformScores = _measuredPlatformScores?.scores ?? _estimatedPlatformScores;
      const _platformScoresBasis: 'measured' | 'partial' | 'estimated' =
        _measuredPlatformScores?.basis ?? 'estimated';

      // Citation measurement fires after answer presence (see below) so entity
      // aliases are available. The condition is serialised into finalResult as
      // ai_platform_basis = 'estimated' and checked there to avoid scope issues.

      // Canonical 10-family breakdown, mapped from the REAL deterministic rule
      // family scores (scoreSnapshot.familyScores, 0–100). This is the single
      // platform-wide dimension model — the previous 5-dim "retrieval" view is
      // collapsed into it. Grade bands are canonical (A85/B70/C50/D30).
      const _gradeFromScore = (s: number) => s >= 85 ? 'A' : s >= 70 ? 'B' : s >= 50 ? 'C' : s >= 30 ? 'D' : 'F';
      const _mkGrade100 = (s: number) => { const v = Math.round(Math.max(0, Math.min(100, s))); return { score: v, grade: _gradeFromScore(v) }; };
      // familyScores are points out of each family's FAMILY_WEIGHT (schema max 18,
      // trust max 6, ...), not 0-100. Normalize before grading, or every
      // dimension reads as F under a D/C headline.
      const _fsRaw = scoreSnapshot.familyScores;
      const _famMax: Record<string, number> = FAMILY_WEIGHT;
      const _fs = Object.fromEntries(
        Object.entries(_fsRaw).map(([k, v]) => [k, _famMax[k] ? (Number(v) / _famMax[k]) * 100 : Number(v)]),
      ) as unknown as typeof _fsRaw;
      const _avgFs = (...ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0);
      // Ten canonical scoring families (avs-v3), labels from CANONICAL_DIMENSION_LABELS.
      _categoryGrades = [
        { label: 'Schema & Structured Data', ..._mkGrade100(_fs.schema) },
        { label: 'Entity & Heading Signals', ..._mkGrade100(_fs.entity) },
        { label: 'Authority & E-E-A-T', ..._mkGrade100(_fs.authority) },
        { label: 'Meta Tags & Open Graph', ..._mkGrade100(_fs.metadata) },
        { label: 'Content Depth', ..._mkGrade100(_fs.content) },
        { label: 'Crawlability & Bot Access', ..._mkGrade100(_fs.crawlability) },
        { label: 'Renderability & Page Speed', ..._mkGrade100(_fs.renderability) },
        { label: 'Citation Signal Quality', ..._mkGrade100(_fs.citation) },
        { label: 'Indexability & Link Graph', ..._mkGrade100(_fs.indexability) },
        { label: 'Security & Trust Signals', ..._mkGrade100(_fs.trust) },
      ];

      // ── Finalized score snapshot (single source of truth) ──────────────────
      // Build the AuditScoreSnapshot from the SAME familyScores that produced
      // _categoryGrades, so the headline score and the rendered dimensions can
      // never diverge. Every dimension is `measured` here because the rule
      // engine always produces a family score from observed evidence.
      // Weights mirror FAMILY_WEIGHT (sums to 100) so the weighted mean of the
      // measured dimensions reproduces the raw finalScore.
      const _scoringVersion = scoreSnapshot.scoreVersion || '2026.07';
      const _familyWeights: Record<string, number> = {
        crawlability: 8, indexability: 6, renderability: 8, metadata: 10,
        schema: 18, entity: 14, content: 10, citation: 8, trust: 6, authority: 12,
      };
      const _familyLabels: Record<string, string> = {
        crawlability: 'Crawlability & Bot Access',
        indexability: 'Indexability & Link Graph',
        renderability: 'Renderability & Page Speed',
        metadata: 'Meta Tags & Open Graph',
        schema: 'Schema & Structured Data',
        entity: 'Entity & Heading Signals',
        content: 'Content Depth',
        citation: 'Citation Signal Quality',
        trust: 'Security & Trust Signals',
        authority: 'Authority & E-E-A-T',
      };
      const _dimensions: DimensionResult[] = Object.keys(_familyWeights)
        .filter((k) => _familyWeights[k] > 0)
        .map((k) => {
          const raw = _fsRaw[k as keyof typeof _fsRaw] ?? 0;
          const normalized = Math.round(Math.max(0, Math.min(100, (raw / _familyWeights[k]) * 100)));
          return {
            key: _familyLabels[k] ?? k,
            status: 'measured' as const,
            rawScore: Math.round(raw * 100) / 100,
            normalizedScore: normalized,
            grade: gradeFromScore(normalized),
            weight: _familyWeights[k] / 100,
            // Evidence items tagged with the family, plus the evidence behind the
            // rules that scored it (renderability has no tagged items of its own).
            evidenceIds: [...new Set([
              ...(evidence?.items ?? [])
                .filter((e) => e.category === k || e.key === k)
                .map((e) => e.evidence_id),
              ...ruleResults.filter((r) => r.family === k).flatMap((r) => r.evidenceIds ?? []),
            ].filter(Boolean))],
            engine: 'rule_engine',
            scorerVersion: _scoringVersion,
          };
        });
      const _scoreSnapshot: AuditScoreSnapshot = {
        auditId: auditRunId,
        scoringVersion: _scoringVersion,
        finalScore: Math.round(finalScore * 100) / 100,
        rawScore: Math.round(weightedMean(_dimensions.map((d) => ({ score: d.normalizedScore as number, weight: d.weight }))) * 100) / 100,
        finalGrade: finalScore > 0 ? (gradeFromScore(finalScore) as FinalGrade) : 'Incomplete',
        dimensions: _dimensions,
        calculationHash: '',
        createdAt: new Date().toISOString(),
      };
      _scoreSnapshot.calculationHash = hashScoreSnapshot(_scoreSnapshot);
      // Enforce integrity: throws if the score doesn't match the dimensions.
      assertScoreIntegrity(_scoreSnapshot);
      (finalResult as Record<string, unknown>).score_snapshot = _scoreSnapshot;

      // Derive recommendations from failed rule results (severity-mapped priority).
      // CI03 (TL;DR at top) also fails when there is no TL;DR at all, which
      // CT03 already reports on the same evidence: peerpush.net (15 Dec 2026)
      // listed one missing summary block as two gaps. Keep one recommendation.
      const ct03Failed = ruleResults.some((r) => r.ruleId === 'CT03' && !r.passed);
      _recommendations = ruleResults
        .filter((r) => !r.passed)
        .filter((r) => !(r.ruleId === 'CI03' && ct03Failed))
        .sort((a, b) => {
          const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
          return (order[a.severity] ?? 2) - (order[b.severity] ?? 2);
        })
        .slice(0, 20)
        .map((r) => ({
          id: r.ruleId,
          priority: (r.severity === 'critical' || r.severity === 'high' ? 'high' : r.severity === 'medium' ? 'medium' : 'low') as 'high' | 'medium' | 'low',
          category: r.family,
          title: r.gapTitle ?? r.title,
          description: r.description || r.title,
          impact: `+${Math.abs(r.scoreImpact)} score points`,
          difficulty: (r.hardBlocker ? 'hard' : Math.abs(r.scoreImpact) >= 8 ? 'medium' : 'easy') as 'easy' | 'medium' | 'hard',
          implementation: r.remediationKey || '',
          // The evidence the failing rule evaluated (EV-hash ids in the ledger).
          evidence_ids: [...new Set(r.evidenceIds ?? [])],
        }));

      // Settle screenshot (Signal+ tier only; has been running in parallel since before Playwright).
      const auditScreenshotUrl: string | null = await Promise.race([
        screenshotPromise,
        new Promise<null>((r) => setTimeout(() => r(null), 3_000)),
      ]);

      finalResult = {
        success: true,
        audit_id: auditRunId,
        url: scraped.url,
        analyzed_at: new Date().toISOString(),
        extraction_diversity: {
          strict_policy_active: false,
          successful_method_count: successfulScrapeMethods.length,
          successful_methods: successfulScrapeMethods,
          attempted_methods: attemptedScrapeMethods,
        },
        report_narrative:
          'Before asking whether AI recommends you, we first determine whether AI understands what you are.',
        report_sections: [
          'evidence_health',
          'entity_discovery',
          'niche_classification',
          'platform_intelligence',
          'ai_readiness',
          'llm_visibility',
          'competitive_gap',
          'fix_roadmap',
        ],
        entity_discovery: entityDiscoveryReport,
        niche_classification: entityDiscoveryReport?.identityGraph
          ? {
            industry: entityDiscoveryReport.identityGraph.industry,
            niche: entityDiscoveryReport.identityGraph.niche,
            service_categories: entityDiscoveryReport.identityGraph.serviceCategories,
          }
          : null,
        platform_detection: cmsProfile
          ? {
            cms: cmsProfile.cms,
            confidence: cmsProfile.confidence,
            theme: cmsProfile.theme,
            plugins: cmsProfile.plugins,
            risk: cmsProfile.risk,
            signals: cmsProfile.signals,
            adapter: cmsProfile.adapter,
            seo_signals: cmsProfile.seoSignals,
            ai_readiness_signals: cmsProfile.aiReadinessSignals,
            findings: cmsProfile.findings,
          }
          : null,
        platform_intelligence: cmsProfile
          ? {
            cms: cmsProfile.cms,
            adapter: cmsProfile.adapter,
            risk: cmsProfile.risk,
            findings: cmsProfile.findings,
          }
          : null,
        wordpress_ai_readiness: cmsProfile?.wordpressReadiness || null,
        ai_understanding_score: entityDiscoveryReport?.aiUnderstandingScore || null,
        entity_health_score: entityDiscoveryReport?.entityHealthScore || null,
        ai_entity_confusion: entityDiscoveryReport?.confusion || null,
        evidence_health: extractionConfidence,
        signal_provenance: signalProvenance,
        visibility_score: finalScore,
        canonical_visibility_score: (extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer')) ? finalScore : null,
        visibility_score_preliminary: finalScore,
        visibility_score_is_preliminary: !(extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer')),
        score_commit: {
          allowed: extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer'),
          decision: extractionConfidence?.decision ?? 'PASS',
          tier: auditTier,
          reasons: extractionConfidence?.reasons || [],
          missing_requirements: extractionConfidence?.missing_requirements || [],
        },
        scoring_status: auditTier === 'observer' ? 'completed' : (extractionConfidence?.score_commit_allowed ? scoringStatus : 'partial'),
        ...(auditTier !== 'observer' && !extractionConfidence?.score_commit_allowed ? { degraded: true, missingStages: ['score_commitment'] } : {}),
        ...(auditScreenshotUrl ? { screenshot_url: auditScreenshotUrl } : {}),
        // Law 1: forensic provenance built from the real audit bundle. If any
        // required component is absent the stamp becomes NON_FORENSIC and is
        // flagged not-suitable-for-scoring. Additive/informational here;
        // ledger/scoring writers honor provenance.included_in_ledger downstream.
        provenance: buildAuditProvenance({
          scoreSource: 'evidence',
          bundle: {
            audit_id: auditRunId,
            evidence_bundle: evidence?.items,
            raw_capture: scraped?.data,
            model_output: _recommendations,
            brag_chain: bragValidation,
            hash: bragValidation?.root_hash,
          },
        }),
        ai_platform_scores: _platformScores,
        ai_platform_basis: _platformScoresBasis,
        ...(_platformScoresBasis === 'estimated' ? { ai_platform_derivation: _platformScoresDerivation } : {}),
        category_grades: _categoryGrades,
        recommendations: _recommendations,
        retrieval_state: _retrievalState,
        artifact_summary: buildAuditArtifactSnapshot({
          stage: 'finalized',
          scraped,
          entityDiscovery: entityDiscoveryReport || undefined,
          cmsDetection: cmsProfile || undefined,
          discoverySelection,
          diff: { pageChecks: diff.pageChecks },
          evidence: evidence || undefined,
          gateReport,
          evidenceHealth: extractionConfidence || undefined,
          finalScore,
          bragValidation,
          bragCoverageRatio,
        }),
        javascript_detection: javascriptDetection || undefined,
        scrape: {
          ...scraped.data,
          javascript_detection:
            (scraped?.data as any)?.javascript_detection || javascriptDetection || undefined,
        },
        multipage_audit: {
          tier: auditTier,
          page_budget: pageBudget,
          audit_sampling_cap: discoverySelection.auditSamplingCap,
          site_discovery_count: discoverySelection.discoveredTargetCount,
          selected_target_count: discoverySelection.selectedTargetCount,
          pages_checked: diff.checked,
          total_targets: diff.totalTargets,
          changed_pages: diff.changedPages,
          changed_urls: diff.changedUrls,
          checked_paths: diff.checkedPaths,
          checked_urls: diff.checkedUrls,
          page_checks: diff.pageChecks,
          selected_targets: discoverySelection.selectedTargets,
          sitemap_candidate_count: discoverySelection.sitemapCandidateCount,
          sitemap_selected_count: discoverySelection.sitemapSelectedCount,
          sitemap_documents_visited: discoverySelection.sitemapDocumentsVisited,
          sitemap_index_documents_visited: discoverySelection.sitemapIndexDocumentsVisited,
          non_landing_paths_checked: diff.checkedPaths.filter((p: string) => p !== '/').length,
        },
        evidence_count: evidence.items.length,
        rule_count: ruleResults.length,
        brag_findings_count: bragFindingsCount,
        brag_validation: {
          truth_state: bragTruthState,
          finding_count: bragFindingsCount,
          rejected_count: bragRejectedCount,
          cite_ledger_count: bragValidation.cite_ledger?.length ?? 0,
          coverage_ratio: bragCoverageRatio,
          root_hash: bragValidation.root_hash,
          gate_version: bragValidation.gate_version,
          derived_score: bragValidation.derived_score,
          findings: topFindings,
        },
        truth_packet: {
          state: bragTruthState,
          verified_at: new Date().toISOString(),
          score_source: 'evidence',
          verifiable: evidence.items.length > 0,
          evidence_count: evidence.items.length,
          brag: {
            finding_count: bragFindingsCount,
            rejected_count: bragRejectedCount,
            coverage_ratio: bragCoverageRatio,
            root_hash: bragValidation.root_hash,
            gate_version: bragValidation.gate_version,
            top_findings: topFindings,
          },
        },
        ...(tripleCheckMeta ? { triple_check: tripleCheckMeta } : {}),
        ...(competitorDisplacement ? { competitor_displacement: competitorDisplacement } : {}),
        ...(learnedPriors?.hasHistory
          ? {
            learned_priors: {
              domain: learnedPriors.domain,
              prior_scans: learnedPriors.priorScans,
              authorities: learnedPriors.authorities,
              fix_patterns: learnedPriors.fixPatterns,
              digest: learnedPriors.digest,
            },
          }
          : {}),
        // ── Frontend contract fields ──────────────────────────────────────
        // AuditReportCard reads these directly. Without them the card returns
        // null (grades.length === 0 && highlights.length === 0) and the user
        // sees an empty report even though the audit produced real evidence.
        content_highlights: buildContentHighlightsFromEvidence(evidence?.items || []),
        evidence_records: buildEvidenceRecords(evidence?.items || []),
        audit_version: {
          version: '1.0',
          timestamp: new Date().toISOString(),
          models: auditModelChain,
          audit_id: auditRunId,
        },
        scrape_info: {
          url: scraped.url,
          status_code: (scraped?.data as any)?.status_code || 200,
          content_type: (scraped?.data as any)?.content_type || 'text/html',
          bytes: (scraped?.data as any)?.html?.length || (scraped?.data as any)?.body?.length || 0,
          scraped_at: (scraped?.data as any)?.scraped_at || new Date().toISOString(),
          methods_used: successfulScrapeMethods,
        },
        processing_time_ms: Date.now() - pipelineStartMs,
        // Frontend reads `triple_check_summary`; worker emits `triple_check`.
        // Emit both names so the contract holds regardless of which the
        // frontend version expects.
        ...(tripleCheckMeta ? { triple_check_summary: tripleCheckMeta } : {}),
      };
    } catch (pipelineErr: any) {
      console.error(`[audit-worker] Pipeline execution error: ${pipelineErr?.message || pipelineErr}`);
      if (String(pipelineErr?.message || pipelineErr).includes('[graphIngestion]')) {
        throw pipelineErr;
      }
      // Fail fast: if no evidence was extracted, do NOT persist a blank
      // success:false / score:0 record that would propagate as an empty audit.
      // Re-throw so the job is marked failed and the client surfaces a real error.
      const evidenceItemCount = evidence?.items?.length ?? 0;
      if (evidenceItemCount === 0) {
        throw new Error(
          `Audit produced no evidence for ${job.payload.url}: ${pipelineErr?.message || 'pipeline execution failed'}`
        );
      }
      // Partial degradation is only allowed when we DID capture real evidence.
      // CRITICAL: preserve a score that was already computed. Zeroing it here is
      // what turned a real SCORE_COMPUTED:50 into a UI 0/100 , a secondary failure
      // (persist/BRAG/graph) must never erase the user's actual result.
      const hadComputedScore = Number(finalScore) > 0;
      if (!hadComputedScore) {
        finalScore = 0;
      }
      finalResult = {
        success: hadComputedScore,
        degraded: true,
        audit_id: auditRunId,
        extraction_diversity: {
          strict_policy_active: false,
          successful_method_count: successfulScrapeMethods.length,
          successful_methods: successfulScrapeMethods,
          attempted_methods: attemptedScrapeMethods,
        },
        report_narrative:
          'Before asking whether AI recommends you, we first determine whether AI understands what you are.',
        report_sections: [
          'evidence_health',
          'entity_discovery',
          'niche_classification',
          'platform_intelligence',
          'ai_readiness',
          'llm_visibility',
          'competitive_gap',
          'fix_roadmap',
        ],
        entity_discovery: entityDiscoveryReport,
        niche_classification: entityDiscoveryReport?.identityGraph
          ? {
            industry: entityDiscoveryReport.identityGraph.industry,
            niche: entityDiscoveryReport.identityGraph.niche,
            service_categories: entityDiscoveryReport.identityGraph.serviceCategories,
          }
          : null,
        platform_detection: cmsProfile
          ? {
            cms: cmsProfile.cms,
            confidence: cmsProfile.confidence,
            theme: cmsProfile.theme,
            plugins: cmsProfile.plugins,
            risk: cmsProfile.risk,
            signals: cmsProfile.signals,
            adapter: cmsProfile.adapter,
            seo_signals: cmsProfile.seoSignals,
            ai_readiness_signals: cmsProfile.aiReadinessSignals,
            findings: cmsProfile.findings,
          }
          : null,
        platform_intelligence: cmsProfile
          ? {
            cms: cmsProfile.cms,
            adapter: cmsProfile.adapter,
            risk: cmsProfile.risk,
            findings: cmsProfile.findings,
          }
          : null,
        wordpress_ai_readiness: cmsProfile?.wordpressReadiness || null,
        ai_understanding_score: entityDiscoveryReport?.aiUnderstandingScore || null,
        entity_health_score: entityDiscoveryReport?.entityHealthScore || null,
        ai_entity_confusion: entityDiscoveryReport?.confusion || null,
        evidence_health: extractionConfidence,
        signal_provenance: signalProvenance,
        visibility_score: finalScore,
        canonical_visibility_score: (extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer')) ? finalScore : null,
        visibility_score_preliminary: finalScore,
        visibility_score_is_preliminary: !(extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer')),
        score_commit: {
          allowed: extractionConfidence?.score_commit_allowed ?? (auditTier !== 'observer'),
          decision: extractionConfidence?.decision ?? 'PASS',
          tier: auditTier,
          reasons: extractionConfidence?.reasons || [],
          missing_requirements: extractionConfidence?.missing_requirements || [],
        },
        scoring_status:
          auditTier === 'observer'
            ? 'completed'
            : extractionConfidence?.score_commit_allowed
              ? scoringStatus
              : 'partial',
        missingStages:
          auditTier !== 'observer' && extractionConfidence?.score_commit_allowed === false
            ? ['score_commitment']
            : undefined,
        // Degraded fallback must not invent per-platform numbers. Prefer the
        // real measured scores if any were read; otherwise mark explicitly
        // unavailable so the UI can show the gap rather than a fake breakdown.
        ai_platform_scores: _measuredPlatformScores?.scores ?? null,
        ai_platform_basis: _measuredPlatformScores?.basis ?? 'unavailable',
        scrape: scraped.data,
        // ── Frontend contract fields (degraded path) ──────────────────────
        // The success path emits these; the degraded path must too, otherwise
        // AuditReportCard returns null and the user sees an empty report.
        // Use empty arrays (not undefined) so the frontend's null-guard
        // `grades.length === 0 && highlights.length === 0` still passes when
        // evidence exists but grading failed.
        category_grades: _categoryGrades || [],
        recommendations: _recommendations || [],
        content_highlights: buildContentHighlightsFromEvidence(evidence?.items || []),
        evidence_records: buildEvidenceRecords(evidence?.items || []),
        audit_version: {
          version: '1.0',
          timestamp: new Date().toISOString(),
          models: auditModelChain,
          audit_id: auditRunId,
        },
        scrape_info: {
          url: scraped.url,
          status_code: (scraped?.data as any)?.status_code || 200,
          content_type: (scraped?.data as any)?.content_type || 'text/html',
          bytes: (scraped?.data as any)?.html?.length || (scraped?.data as any)?.body?.length || 0,
          scraped_at: (scraped?.data as any)?.scraped_at || new Date().toISOString(),
          methods_used: successfulScrapeMethods,
        },
        processing_time_ms: Date.now() - pipelineStartMs,
        ...(tripleCheckMeta ? { triple_check: tripleCheckMeta, triple_check_summary: tripleCheckMeta } : {}),
      };
    }

    // ── Entity profile (About page, legal docs, title/description) ──────────
    await safeUpdateAuditJobProgress(job.id, 'entity_profile', 80, ['Reading About and legal pages', 'Writing the entity profile']);
    try {
      const entityProfile = await Promise.race([
        siteEntityProfilePromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000)),
      ]);
      (finalResult as Record<string, unknown>).entity_profile = entityProfile;
      (finalResult as Record<string, unknown>).entity_profile_status = entityProfile ? 'ready' : 'unavailable';
    } catch {
      (finalResult as Record<string, unknown>).entity_profile_status = 'unavailable';
    }

    // ── Content forensics (deterministic deep-read of the scraped copy) ─────
    // Depth, readability, promise-match, echo-lines, stuffing, title-thread.
    // Pure function of the scrape (no AI, no clock in verdicts), so it rides
    // the persisted result and replays byte-identically. Non-fatal.
    try {
      const forensics = runContentForensics(scraped);
      (finalResult as Record<string, unknown>).content_forensics = forensics;
      (finalResult as Record<string, unknown>).content_forensics_status = 'complete';
      console.log(
        `[audit-worker] trace=${traceId} content_forensics: ${forensics.summary.clear} clear / ${forensics.summary.caution} caution / ${forensics.summary.flag} flag`,
      );
    } catch (forensicsErr: any) {
      console.warn(
        `[audit-worker] trace=${traceId} content_forensics failed (non-fatal): ${forensicsErr?.message || forensicsErr}`,
      );
      (finalResult as Record<string, unknown>).content_forensics_status = 'failed';
    }

    await safeUpdateAuditJobProgress(job.id, 'answer_presence', 84, ['Checking whether AI answers mention the site']);
    let _lateAnswerPresence: Promise<Awaited<ReturnType<typeof runAnswerPresenceAnalysis>> | null> | null = null;
    // ── Answer presence (deterministic, DuckDuckGo-based , zero AI dependency) ──
    // Previously only the synchronous analyze path produced answer_presence, so
    // queued (default) scans never got off-page citation evidence or citation
    // divergence. Wire it into the worker here. Bounded + non-fatal so it never
    // blocks completion, and gated to successful (evidence-bearing) results.
    try {
      const apHtml = String((scraped?.data as any)?.html || (scraped?.data as any)?.body || '');
      if (apHtml && (finalResult as Record<string, unknown>).success !== false) {
        // A domain that redirects elsewhere (peerpush.net -> peerpush.com) is
        // probed under the site that actually serves the page; the domain
        // probe was "site:peerpush.net", a domain with no pages of its own.
        const apDomain = (() => {
          try {
            const siteOrigin = (scraped?.data as Record<string, unknown> | undefined)?.siteFilesOrigin;
            if (typeof siteOrigin === 'string' && siteOrigin) return new URL(siteOrigin).hostname;
            return new URL(scraped.url).hostname;
          } catch {
            return scraped.url;
          }
        })();
        const _apRun = runAnswerPresenceAnalysis({
            url: scraped.url,
            domain: apDomain,
            html: apHtml,
            scrapeResult: scraped,
            // Entity discovery already resolved the brand (e.g. "Nike", 0.94);
            // re-deriving it from the title produced "Nike com" and a crash.
            brandName:
              entityDiscoveryReport && entityDiscoveryReport.profile.entityConfidence >= 60
                ? entityDiscoveryReport.profile.detectedEntity
                : undefined,
            tier: auditTier as 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix',
            apiKey: (process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '').trim() || undefined,
            auditId: auditRunId,
          });
        const answerPresence = await Promise.race([
          _apRun,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 18_000)),
        ]);
        if (!answerPresence) {
          // Keep the run going and save its result once the audit row exists,
          // instead of leaving the report "pending" forever (nike.com finished
          // 3s after the cutoff and the result was thrown away).
          _lateAnswerPresence = Promise.race([
            _apRun,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 90_000)),
          ]).catch(() => null);
        }
        if (answerPresence) {
          (finalResult as Record<string, unknown>).answer_presence = answerPresence;
          (finalResult as Record<string, unknown>).answer_presence_status = 'ready';
          (finalResult as Record<string, unknown>).audit_lifecycle = {
            ...deriveAuditLifecycle(finalResult),
            status: 'ready',
          };
          if (answerPresence.spa_visibility_report) {
            (finalResult as Record<string, unknown>).spa_visibility_report =
              answerPresence.spa_visibility_report;
          }
          try {
            const divergence = computeCitationDivergence(finalScore, answerPresence);
            (finalResult as Record<string, unknown>).citation_divergence = divergence;

            // Compute the blended (on-page + off-page citation reality) score, but
            // DO NOT overwrite the headline visibility_score with it. The headline
            // must stay the on-page structural score so it always matches the
            // rendered dimensions (score card and "where score comes from" agree).
            // The blended value is exposed as a separate, clearly-labeled field.
            const blend = computeBlendedAIVisibilityScore(finalScore, divergence);
            (finalResult as Record<string, unknown>).score_composition = blend;
            (finalResult as Record<string, unknown>).citation_blended_score =
              blend.blend_applied ? blend.blended_score : null;
            // technical_readiness_score uses structural_score (page-only) not finalScore
            // (which includes authority/ecosystem). This is the correct structural baseline.
            (finalResult as Record<string, unknown>).technical_readiness_score =
              scoreSnapshot?.structural_score ?? finalScore;
          } catch {
            /* non-fatal */
          }

          console.log(
            `[audit-worker] trace=${traceId} answer_presence: ${answerPresence.mentions_found}/${answerPresence.queries_tested} queries mentioned`,
          );
        } else {
          (finalResult as Record<string, unknown>).answer_presence_status = 'pending';
          (finalResult as Record<string, unknown>).audit_lifecycle = deriveAuditLifecycle(finalResult);
          console.warn(`[audit-worker] trace=${traceId} answer presence timed out (18s); marked pending`);
        }
      }
    } catch (apErr: any) {
      (finalResult as Record<string, unknown>).answer_presence_status = 'failed';
      (finalResult as Record<string, unknown>).audit_lifecycle = {
        ...deriveAuditLifecycle(finalResult),
        status: 'failed',
      };
      const apErrorMessage = apErr?.message || String(apErr);
      console.warn(`[audit-worker] Answer presence failed (non-fatal): ${apErrorMessage}`);
      // Structured diagnostic: capture why citation testing failed so we can
      // distinguish timeout vs entity-normalization vs probe-execution failures.
      auditTrace('ANSWER_PRESENCE_FAILED', {
        errorClass: apErr?.constructor?.name || typeof apErr,
        errorMessage: apErrorMessage.slice(0, 300),
        pipelinePresent: Array.isArray(scraped?.bragInfo?.pipeline),
        pipelineLength: scraped?.bragInfo?.pipeline?.length ?? 0,
        successfulMethods: collectSuccessfulScrapeMethods(scraped),
        attemptedMethods: collectAttemptedScrapeMethods(scraped),
        htmlLength: String((scraped?.data as any)?.html || '').length,
        bodyLength: String((scraped?.data as any)?.body || '').length,
        wordCount: Number((scraped?.data as any)?.wordCount || 0),
        tier: auditTier,
      });
    }

    // Fire citation measurement now that we have entity aliases from answer presence.
    // Self-gates on tier + AUDIT_AUTO_CITATION_TEST + dedup; never blocks this audit.
    // 'estimated' means no real measured data existed → probe is warranted.
    let _liveMeasurementPromise: ReturnType<typeof triggerLiveCitationMeasurement> | null = null;
    if ((finalResult as any).ai_platform_basis === 'estimated') {
      const _apResult = (finalResult as any).answer_presence;
      const _entityAliases: string[] | undefined =
        Array.isArray(_apResult?.identity_debug?.entity_graph?.aliases) &&
          (_apResult.identity_debug.entity_graph.aliases as string[]).length > 0
          ? (_apResult.identity_debug.entity_graph.aliases as string[])
          : undefined;
      const _probeBrand = typeof _apResult?.primary_entity === 'string' && _apResult.primary_entity.trim().length >= 2
        ? _apResult.primary_entity.trim()
        : undefined;
      // Tiers without the probe get 'not_run' so reports don't show a running
      // or failed check that was never started.
      const _probeEligible = isMeasurementEligible(auditTier);
      (finalResult as Record<string, unknown>).citation_measurement_status = _probeEligible ? 'running' : 'not_run';
      if (!_probeEligible) {
        console.log(`[audit-measurement] live probe not run url=${scraped.url} tier=${auditTier} reason=tier_or_disabled`);
      }
      _liveMeasurementPromise = !_probeEligible ? null : triggerLiveCitationMeasurement({
        userId: job.payload.userId,
        workspaceId: job.payload.workspaceId ?? null,
        url: scraped.url,
        tier: auditTier,
        brandName: _probeBrand,
        scrapedData: scraped as unknown as Record<string, unknown>,
        entityAliases: _entityAliases,
      });
    } else if (
      ((finalResult as any).ai_platform_basis === 'measured' || (finalResult as any).ai_platform_basis === 'partial') &&
      isMeasurementEligible(auditTier)
    ) {
      // Platform scores came from an earlier probe of this URL, so no new probe
      // runs. Attach that probe as this audit's live check instead of leaving
      // citation_measurement empty (aivis.biz 15:24 UTC 15 Dec 2026: basis
      // "partial", no probe, no live-check section in the report).
      //
      // The lookup is one indexed query, so it is awaited and written with the
      // audit row itself. It used to be a late background patch, and the
      // aivis.biz run at 15:49 UTC 15 Dec 2026 kept "running" with no log line
      // saying whether the earlier probe was found or the patch failed.
      const recent = await loadRecentAuditMeasurement(job.payload.userId, scraped.url);
      if (recent && recent.answers_judged > 0) {
        (finalResult as Record<string, unknown>).citation_measurement = { ...recent, reused: true };
        (finalResult as Record<string, unknown>).citation_measurement_status = 'ready';
        console.log(
          `[audit-measurement] attached earlier probe url=${scraped.url} test=${recent.citation_test_id} ` +
          `(${recent.answers_mentioning}/${recent.answers_judged}) basis=${(finalResult as any).ai_platform_basis}`,
        );
      } else {
        (finalResult as Record<string, unknown>).citation_measurement_status = 'unavailable';
        console.log(
          `[audit-measurement] no earlier probe with judged answers url=${scraped.url} ` +
          `basis=${(finalResult as any).ai_platform_basis}; live probe section unavailable`,
        );
      }
    }

    await safeUpdateAuditJobProgress(job.id, 'gap_diagnostic', 88, ['Comparing readiness with measured citations']);
    // ── Gap diagnostic ─────────────────────────────────────────────────────────
    // Runs unconditionally so structural_score and citation_gap are always present
    // on finalResult regardless of whether answer presence succeeded or timed out.
    try {
      const structuralForGap = scoreSnapshot?.structural_score ?? finalScore;
      const citationBasis = (finalResult as any).ai_platform_basis ?? 'unavailable';
      const citationCoverage = computeCitationCoverage(
        (finalResult as any).ai_platform_scores,
        citationBasis,
      );
      const citationGap = computeGapDiagnostic({
        structural_score: structuralForGap,
        citation_coverage: citationCoverage,
        citation_basis: citationBasis as 'measured' | 'partial' | 'estimated' | 'unavailable',
        evidence: evidence?.items ?? [],
        ruleResults: ruleResults ?? [],
      });
      (finalResult as Record<string, unknown>).structural_score = structuralForGap;
      (finalResult as Record<string, unknown>).authority_score = scoreSnapshot?.authority_score ?? null;
      // Publication eligibility for /sample-reports, recorded with the policy version.
      (finalResult as Record<string, unknown>).sample_report_eligibility = evaluateSampleReportEligibility(
        finalResult as Record<string, unknown>,
        (finalResult as Record<string, unknown>).visibility_score ?? scoreSnapshot?.finalScore,
      );
      // Coverage travels with the score so the UI can show how much was checked.
      (finalResult as Record<string, unknown>).scoring_coverage = scoreSnapshot?.scoring_coverage
        ? {
          ...scoreSnapshot.scoring_coverage,
          unverified_dimensions: canonicalLabelsForFamilies(scoreSnapshot.scoring_coverage.unverified_families),
        }
        : null;
      (finalResult as Record<string, unknown>).citation_gap = citationGap;
    } catch {
      /* non-fatal */
    }

    // Build InterpretationModel — single canonical derivation, stored in JSONB.
    // Frontend renders this verbatim; no re-derivation happens client-side.
    try {
      const interpretationModel = buildInterpretationModel(
        auditRunId,
        scraped.url,
        finalResult as Record<string, unknown>,
        scoreSnapshot,
      );
      (finalResult as Record<string, unknown>).interpretation_model = interpretationModel;
    } catch (err: unknown) {
      console.warn(`[audit-worker] interpretation model build failed (non-fatal): ${(err as Error)?.message}`);
    }

    if (ingestionJobId && ingestionUrlHash) {
      (finalResult as Record<string, unknown>).google_schema_compliance =
        computeGoogleSchemaComplianceFromResult(finalResult as Record<string, unknown>);
      await markIngestionAnalyzed(ingestionJobId, ingestionUrlHash, finalResult, finalScore);
      await markIngestionCompleted(ingestionJobId, ingestionUrlHash, finalResult, finalScore);
    }

    await safeUpdateAuditJobProgress(job.id, 'persist', 92, ['Saving audit record', 'Finalizing status']);
    await safeUpdateAuditJobProgress(job.id, 'persist', 92, ['Saving audit record', 'Finalizing status'], buildAuditArtifactSnapshot({
      stage: 'persist',
      scraped,
      entityDiscovery: entityDiscoveryReport || undefined,
      cmsDetection: cmsProfile || undefined,
      discoverySelection,
      diff: { pageChecks: diff.pageChecks },
      evidence: evidence || undefined,
      gateReport,
      evidenceHealth: extractionConfidence || undefined,
      finalScore,
    }));
    // Broadcast completion to realtime subscribers
    if (ingestionJobId) {
      try {
        const totalDuration = new Date().getTime() - startedAt;
        if (finalResult.success) {
          await broadcastStageUpdate(ingestionJobId, 'completed', totalDuration);
          await broadcastAnalysisComplete(ingestionJobId, finalResult);
        } else {
          await broadcastAnalysisError(ingestionJobId, finalResult?.error as string || 'Unknown error');
        }
      } catch (err: any) {
        console.warn(`[audit-worker] Broadcast completion error (non-fatal): ${err?.message || err}`);
      }
    }

    try {
      if (job.payload.workspaceId) {
        const autoSeedCandidates = discoverHighIntentMonitoringUrlsFromScrape(scraped.data as any, scraped.url);
        if (autoSeedCandidates.length > 0) {
          const autoSeedOutcome = await autoSeedScheduledRescans({
            userId: String(job.payload.userId),
            workspaceId: String(job.payload.workspaceId),
            tier: auditTier,
            urls: autoSeedCandidates,
            preferredFrequency: 'weekly',
          });

          finalResult = {
            ...finalResult,
            monitoring_automation: {
              auto_seed_attempted: autoSeedOutcome.attempted,
              auto_seed_inserted: autoSeedOutcome.inserted,
              auto_seed_skipped: autoSeedOutcome.skipped,
              scheduled_urls: autoSeedOutcome.scheduledUrls,
              reason: autoSeedOutcome.reason,
            },
          };
        }
      }
    } catch (autoSeedErr: any) {
      console.warn(`[audit-worker] async auto-seed skipped (non-fatal): ${autoSeedErr?.message || autoSeedErr}`);
    }

    try {
      const interpretationSnapshot = await captureInterpretationDriftSnapshot({
        userId: String(job.payload.userId),
        workspaceId: job.payload.workspaceId ? String(job.payload.workspaceId) : null,
        auditId: String(job.id),
        url: String(scraped.url || job.payload.url || ''),
        tier: auditTier,
        currentScore: Number(finalScore || 0),
        currentResult: finalResult,
        trigger: 'audit_complete',
      });

      finalResult = {
        ...finalResult,
        interpretation_drift: {
          inserted: interpretationSnapshot.inserted,
          skipped_reason: interpretationSnapshot.skippedReason,
          level: interpretationSnapshot.driftLevel,
          comparison: interpretationSnapshot.comparison,
          metrics: interpretationSnapshot.metrics,
          remediation_verify: interpretationSnapshot.verify,
          policy: interpretationSnapshot.policy,
        },
      };
    } catch (interpretErr: any) {
      console.warn(`[audit-worker] interpretation drift snapshot skipped (non-fatal): ${interpretErr?.message || interpretErr}`);
    }

    // ── Stage 2a: attach grounded audit intelligence to result before persistence ──
    // Re-runs SSFR evidence extraction from the same scrape so the canonical
    // `domain_intelligence.grounded_findings` / `grounded_summary` / etc. block
    // lands in audits.result JSONB. Non-throwing; helper no-ops if scrape-derived
    // evidence is unavailable. See services/audit/grounding/index.ts for contract.
    try {
      const ssfrEvidence = extractEvidenceFromScrape(scraped);
      attachGroundedAuditToResult(finalResult, scraped.url, ssfrEvidence);

      // Stage 5A: Brand Authority evidence record (deterministic, no fabrication).
      // Evidence-first rule: only fields the worker can actually evidence from the
      // scrape result are populated. Everything else falls back to the service's
      // strict `??` defaults, which preserve distinct evidence states
      // (not_checked | absent | missing | misattributed | conflict_found | etc.).
      // No live engine checks are run in Stage 5A, so legal/AI/semantic domains
      // are intentionally left at their evidence-empty defaults.
      try {
        const sd = (scraped?.data || {}) as Record<string, any>;
        const structuredData = (sd.structuredData || {}) as Record<string, any>;
        const uniqueTypes: string[] = Array.isArray(structuredData?.uniqueTypes)
          ? (structuredData.uniqueTypes as unknown[]).map((t) => String(t)).filter((t) => t.length > 0)
          : [];
        const lowerTypes = uniqueTypes.map((t) => t.toLowerCase());
        const hasOrganization = lowerTypes.some((t) => t.includes('organization'));
        const hasFAQPage = Boolean(structuredData?.hasFAQ) || lowerTypes.some((t) => t.includes('faqpage'));
        const hasWebSite = lowerTypes.some((t) => t.includes('website'));
        const hasBreadcrumb = lowerTypes.some((t) => t.includes('breadcrumb'));

        const profile = (entityDiscoveryReport?.profile || {}) as Record<string, any>;
        const detectedEntity = String(profile?.detectedEntity || '').trim();
        const primaryNiche = String(profile?.primaryNiche || '').trim();
        const entityString = [detectedEntity, primaryNiche].filter((s) => s.length > 0).join(' | ');

        const title = String(sd?.title || '').trim();
        const description = String(sd?.meta?.description || '').trim().slice(0, 320);

        const brandAuthorityEvidence = buildBrandAuthorityEvidenceRecord({
          auditId: auditRunId,
          targetUrl: scraped.url,
          auditDate: new Date().toISOString(),
          // Brand identity: derived directly from the scrape (verified at scrape-time).
          brandIdentity: {
            brandName: title,
            primaryUrl: scraped.url,
            nicheVertical: primaryNiche,
            entityString: entityString,
            description: description,
            primaryDifferentiator: '',
          },
          // Entity profiles: only schema-presence observations are evidenced from scrape.
          // All other fields fall back to the service's strict `not_checked` defaults.
          entityProfiles: {
            schemaTypeImplemented: hasOrganization
              ? 'Organization'
              : hasFAQPage
                ? 'WebPage'
                : 'not_implemented',
            sameAsArrayStatus: 'Missing',
            speakableSchema: 'Missing',
            dateModifiedInJsonLd: 'Missing',
            checklistStatus: {
              organizationSchema: hasOrganization ? 'verified' : 'missing',
              sameAsPopulated: 'missing',
              speakableSchema: 'missing',
              webPageSchema: hasWebSite ? 'verified' : 'missing',
              faqPageSchema: hasFAQPage ? 'verified' : 'missing',
              canonicalTag: 'not_checked',
              openGraphComplete: 'not_checked',
              twitterCardComplete: 'not_checked',
              sameAsProfilesMatch: 'not_checked',
              wikidataVerified: 'not_checked',
            },
          },
        });

        (finalResult as Record<string, unknown>).brand_authority_evidence = brandAuthorityEvidence;
        auditTrace('BRAND_AUTHORITY_ATTACHED', {
          auditId: auditRunId,
          targetUrl: scraped.url,
          hasOrganization,
          hasFAQPage,
          hasWebSite,
          hasBreadcrumb,
          detectedEntity: detectedEntity || null,
          primaryNiche: primaryNiche || null,
        });
      } catch (baeErr: any) {
        console.warn(`[audit-worker] non-fatal: brand authority record failed: ${baeErr?.message || String(baeErr)}`);
        auditTrace('BRAND_AUTHORITY_ATTACH_FAILED', {
          auditId: auditRunId,
          error: baeErr?.message || String(baeErr),
        });
      }
    } catch (groundedErr: any) {
      console.warn(
        `[audit-worker] grounded audit attach failed (non-fatal): ${groundedErr?.message || groundedErr}`,
      );
    }

    // Update audit record with real score and result
    (finalResult as Record<string, unknown>).audit_lifecycle = deriveAuditLifecycle(finalResult);
    const pool = getPool();
    const auditResult = await pool.query(
      `SELECT id FROM audits WHERE id = $1 LIMIT 1`,
      [auditRunId]
    );

    if (auditResult.rows.length > 0) {
      // Update existing audit record
      const lineage = await resolveAuditLineage(job.payload.userId, scraped.url, job.payload.workspaceId, auditRunId);
      await pool.query(
        `UPDATE audits SET normalized_url = $2,
                           run_group_id = COALESCE($3, run_group_id, gen_random_uuid()),
                           prior_run_id = $4,
                           snapshot_kind = $5,
                           visibility_score = $6,
                           result = $7::jsonb,
                           status = $8,
                           updated_at = NOW()
         WHERE id = $1`,
        [
          auditRunId,
          lineage.normalizedUrl,
          lineage.runGroupId,
          lineage.priorRunId,
          lineage.snapshotKind,
          finalScore,
          JSON.stringify(finalResult),
          toAuditStorageStatus(deriveAuditLifecycle(finalResult)),
        ]
      );
    } else {
      // Create new audit record (fallback)
      const lineage = await resolveAuditLineage(job.payload.userId, scraped.url, job.payload.workspaceId);
      await pool.query(
        `INSERT INTO audits (
           id, user_id, workspace_id, url, normalized_url, run_group_id, prior_run_id,
           snapshot_kind, visibility_score, result, status, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, COALESCE($6, gen_random_uuid()), $7, $8, $9, $10::jsonb, $11, NOW(), NOW())`,
        [
          auditRunId,
          job.payload.userId,
          job.payload.workspaceId || null,
          scraped.url,
          lineage.normalizedUrl,
          lineage.runGroupId,
          lineage.priorRunId,
          lineage.snapshotKind,
          finalScore,
          JSON.stringify(finalResult),
          toAuditStorageStatus(deriveAuditLifecycle(finalResult)),
        ]
      );
    }

    // The live AI answer check runs in the background; attach its measured
    // result once it finishes. Chained after the row write above, so the final
    // result write can never overwrite it.
    if (_lateAnswerPresence) {
      void _lateAnswerPresence
        .then(async (late) => {
          if (!late) {
            console.warn(`[audit-worker] trace=${traceId} answer presence did not finish within 90s; marked failed`);
            await patchAuditResult(
              auditRunId,
              { answer_presence_status: 'failed' },
              (cur) => cur.answer_presence_status === 'pending',
            );
            return;
          }
          const { spa_visibility_report: _spa, ...lateResult } = late;
          const savedOk = await patchAuditResult(
            auditRunId,
            { answer_presence: lateResult, answer_presence_status: 'ready' },
            (cur) => cur.answer_presence_status === 'pending',
          );
          const saved = { rowCount: savedOk ? 1 : 0 };
          console.log(
            `[audit-worker] trace=${traceId} late answer_presence saved=${(saved.rowCount ?? 0) > 0}: ${late.mentions_found}/${late.queries_tested} queries mentioned`,
          );
        })
        .catch((err: unknown) => {
          console.warn(`[audit-worker] trace=${traceId} late answer presence save failed: ${(err as Error)?.message || err}`);
        });
    }

    if (_liveMeasurementPromise) {
      void _liveMeasurementPromise
        .then(async (summary) => {
          if (summary) {
            await persistAuditCitationMeasurement(auditRunId, summary);
          } else {
            // Skipped (tier, no key) or failed: say so instead of "running" forever.
            await markAuditCitationMeasurementStatus(auditRunId, 'unavailable');
          }
        })
        .catch((err: unknown) => {
          console.warn(`[audit-measurement] live probe chain failed audit=${auditRunId}: ${(err as Error)?.message || err}`);
          return markAuditCitationMeasurementStatus(auditRunId, 'failed');
        });
    }

    // BRAG snapshot + trail now that the audits row exists.
    if (bragFrameworkInput && bragFrameworkResult) {
      await persistBragFrameworkResult(bragFrameworkInput, bragFrameworkResult, {
        userId: job.payload.userId,
        workspaceId: job.payload.workspaceId ?? null,
        visibilityScore: finalScore,
      }).catch((err: unknown) => {
        console.warn(`[audit-worker] BRAG persistence failed (non-fatal): ${(err as Error)?.message || err}`);
      });
    }

    await completeAuditJob(job.id, {
      success: true,
      audit_id: auditRunId,
      url: scraped.url,
      score: finalScore,
      reused: false,
      changedPages: diff.changedPages,
      checkedPages: diff.checked,
      runtimeMs: new Date().getTime() - startedAt,
      analysis_result: {
        ...finalResult,
        url:
          typeof (finalResult as any)?.url === 'string' &&
            String((finalResult as any).url).trim().length > 0
            ? String((finalResult as any).url)
            : scraped.url,
        timeline_scan_id: traceId,
      },
    });

    // Persist score trend snapshot (feeds trend charts and decay forecasting)
    Promise.all([
      import('../services/scoreTrendingService.js'),
      import('../services/entityService.js'),
    ]).then(async ([{ persistScoreTrends }, { resolveEntity }]) => {
      // score_trends.entity_id references entities(id), not audits.
      const trendHost = (() => { try { return new URL(scraped.url).hostname; } catch { return ''; } })();
      if (!trendHost) return;
      const trendEntityId = await resolveEntity(job.payload.userId || null, trendHost);
      const categoryScores: Record<string, number> = {};
      if (Array.isArray((finalResult as any).categories)) {
        for (const cat of (finalResult as any).categories as Array<{ id?: string; name?: string; score?: number }>) {
          const key = cat.id ?? cat.name;
          if (key && typeof cat.score === 'number') categoryScores[key] = cat.score;
        }
      }
      persistScoreTrends([{
        id: '',
        entity_id: trendEntityId,
        date: new Date().toISOString().slice(0, 10),
        score_0_100: finalScore,
        category_scores: categoryScores,
        trend_basis: 'audit',
        created_at: new Date().toISOString(),
      }]).catch((err: unknown) => {
        console.warn(`[audit-worker] persistScoreTrends failed (non-fatal): ${(err as Error)?.message || err}`);
      });
    }).catch((err: unknown) => {
      console.warn(`[audit-worker] score trend entity resolve failed (non-fatal): ${(err as Error)?.message || err}`);
    });

    // Queue real platform tests for Signal+ tier (async, non-blocking)
    // These will run after audit completes and merge results back into DB
    setImmediate(() => {
      const signalPlusTiers = ['signal', 'agency', 'scorefix'];
      if (signalPlusTiers.includes(auditTier) && (process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY)) {
        import('../services/realPlatformTests.js').then(({ runAllRealTests }) => {
          runAllRealTests(auditRunId, scraped.url, scraped.data.html).then(testResults => {
            // Merge real test results into audit record
            if (testResults && testResults.some((r) => !r.error)) {
              const realScores: Record<string, number> = {};
              testResults.forEach(result => {
                // A failed probe is missing evidence, not a measured zero.
                if (result.error) return;
                if (result.platform === 'claude') realScores.claude = result.score;
                if (result.platform === 'perplexity') realScores.perplexity = result.score;
              });
              // Update audit record with real test results
              // Note: getPool() is used in auditQueue.ts for DB access
              import('../services/postgresql.js').then(async ({ getPool }) => {
                try {
                  const pool = getPool();
                  await pool.query(
                    // Only the probed engines are stored here. ai_platform_basis
                    // stays as it was: the headline ai_platform_scores are still
                    // the readiness estimate, so calling them "real" mislabels them.
                    `UPDATE audits
                     SET result = jsonb_set(result, '{ai_platform_scores_real}'::text[], $1::jsonb)
                     WHERE id = $2`,
                    [JSON.stringify(realScores), auditRunId]
                  );
                } catch (err: unknown) {
                  console.warn(`[audit-worker] Failed to save real test results: ${(err as Error)?.message || err}`);
                }
              }).catch(() => {
                // Import failed, non-fatal
              });
            }
          }).catch((err: unknown) => {
            console.warn(`[audit-worker] realPlatformTests failed (non-fatal): ${(err as Error)?.message || err}`);
          });
        }).catch(() => { /* module not found or other error */ });
      }
    });

    // Track successful audit completion
    trackEvent(
      'audit_completed',
      {
        auditId: String(job.id),
        score: finalScore,
        url: scraped.url,
        evidenceCount: finalResult.evidence_count || 0,
        ruleCount: finalResult.rule_count || 0,
        bragFindingsCount: finalResult.brag_findings_count || 0,
      },
      job.payload.userId,
    );

    await publishAuditCompleted({
      userId: job.payload.userId,
      workspaceId: job.payload.workspaceId,
      domain: scraped.url,
      score: finalScore,
    });

    // BIX mobile seam — dormant unless BIX_MOBILE_EVENTS_ENABLED=true. Never throws.
    void emitAuditComplete({
      userId: String(job.payload.userId || ''),
      auditId: String(job.id),
      url: scraped.url,
      score: finalScore,
      issuesCount: Number(finalResult.brag_findings_count || 0),
    });

    // User-facing completion notification (bell) , so users who ran the audit in
    // the background, or navigated away, learn it finished and can open the report.
    {
      let notifHost = String(scraped.url || '');
      try { notifHost = new URL(notifHost).hostname.replace(/^www\./, ''); } catch { /* keep raw */ }
      void createUserNotification({
        userId: job.payload.userId,
        eventType: 'audit_completed',
        title: `Audit complete , ${notifHost} scored ${finalScore}/100`,
        message: `Your AI citation readiness audit finished with ${finalResult.brag_findings_count || 0} evidence-backed findings. Open the report to review.`,
        metadata: { audit_id: auditRunId, url: scraped.url, score: finalScore },
      }).catch((e: unknown) => {
        const msg = (e as Error)?.message || String(e);
        console.warn(`[AuditWorker] non-fatal: failed to send completion notification: ${msg}`);
      });
    }
    auditTrace('AUDIT_PERSISTED', {
      finalScore,
      success: (finalResult as Record<string, unknown>).success !== false,
      evidenceCount: (finalResult as Record<string, unknown>).evidence_count ?? evidence?.items?.length ?? 0,
      bragFindings: (finalResult as Record<string, unknown>).brag_findings_count ?? 0,
      answerPresence: (finalResult as Record<string, unknown>).answer_presence_status ?? 'n/a',
      runtimeMs: new Date().getTime() - startedAt,
    });
    clearDeadline();
    console.log(`[audit-worker] trace=${traceId} completed job ${job.id} score=${finalScore}`);

    if (workerClaimed) {
      await completeWorkerExecution({
        jobType: 'audit',
        jobId: String(job.id),
        dedupeKey,
        resultHash: computeDeterministicHash({
          score: finalScore,
          url: scraped.url,
          changed: diff.changedPages,
          traceId,
        }),
      });
    }
  } catch (err: any) {
    clearDeadline();
    auditTrace('AUDIT_ABORT', {
      reason: String(err?.message || err || 'unknown').slice(0, 300),
      evidenceCount: evidence?.items?.length ?? 0,
    });
    console.error(`[audit-worker] trace=${traceId} failed job ${job.id}: ${err?.message || err}`);
    trackEvent(
      'audit_failed',
      {
        auditId: String(job.id),
        url: job.payload.url,
        error: err?.message || 'Audit failed',
      },
      job.payload.userId,
    );
    if (ingestionJobId && ingestionUrlHash) {
      await markIngestionFailed(ingestionJobId, ingestionUrlHash, err?.message || 'Audit failed');
    }
    const msg = String(err?.message || err || 'Audit failed').toLowerCase();
    const retriable =
      msg.includes('timeout') ||
      msg.includes('deadline') ||
      msg.includes('econnreset') ||
      msg.includes('socket') ||
      msg.includes('temporarily unavailable') ||
      msg.includes('503') ||
      msg.includes('502') ||
      msg.includes('429') ||
      msg.includes('fetch failed') ||
      msg.includes('network');
    await failAuditJob(job.id, err?.message || 'Audit failed', { retriable });
    if (workerClaimed) {
      await failWorkerExecution({ jobType: 'audit', jobId: String(job.id), dedupeKey });
    }
  }
}

export function startAuditWorkerLoop() {
  if (workerInterval) return;
  const concurrency = Math.max(1, Number(process.env.AUDIT_WORKER_CONCURRENCY || 3));
  const obsWorkerId = process.env.WORKER_ID || `pid:${process.pid}`;
  // Eagerly warm chromium so the first audit after a deploy renders SPAs instead
  // of timing out into a thin/blank scrape. Also proves binary health in logs.
  void prewarmBrowser().catch((e: unknown) => {
    const msg = (e as Error)?.message || String(e);
    console.warn(`[AuditWorker] non-fatal: browser prewarming failed: ${msg}`);
  });
  workerInterval = setInterval(async () => {
    // Continuous liveness proof for the audit-queue gate + user-facing activity
    // surface , emitted every tick whether or not jobs are available.
    markQueueHeartbeat('audit-queue', obsWorkerId);
    while (active < concurrency) {
      active += 1;
      runSingleJob()
        .catch((err: unknown) => {
          // runSingleJob has its own try/catch; this catches only unexpected throws
          // that escaped the inner handler (e.g. pool exhaustion during failAuditJob).
          console.error('[AuditWorker] Unexpected job loop error:', (err as any)?.message || err);
        })
        .finally(() => {
          active = Math.max(0, active - 1);
        });
    }
  }, 800);

  if (!recoveryInterval) {
    const recoveryEveryMs = Math.max(15_000, Number(process.env.AUDIT_QUEUE_RECOVERY_INTERVAL_MS || 60_000));
    recoveryInterval = setInterval(() => {
      recoverStuckAuditJobs().catch((err: any) => {
        console.error('[AuditWorker] Stuck-job recovery failed:', err?.message || err);
      });
    }, recoveryEveryMs);
  }

  // ── Per-minute throughput heartbeat ──
  // Proves the worker is actually consuming, not just registered. Emits
  // claimed/completed/failed counts, avg execution time, and live queue depth.
  // Also prunes the execution-trace table to a bounded retention window.
  if (!heartbeatInterval) {
    const traceRetentionDays = Math.max(1, Number(process.env.AUDIT_TRACE_RETENTION_DAYS || 7));
    heartbeatInterval = setInterval(() => {
      void (async () => {
        try {
          const t = drainAuditThroughput();
          const queueDepth = await getAuditQueueDepth();
          observeQueueDepth('audit-queue', { waiting: queueDepth, active }, true);
          console.log(
            '[AuditHeartbeat]',
            JSON.stringify({
              claimedPerMin: t.claimed,
              completedPerMin: t.completed,
              failedPerMin: t.failed,
              avgExecutionMs: t.avgExecutionMs,
              queueDepth,
              activeInFlight: active,
            }),
          );
          // Bounded retention for the trace table (cheap with the created_at index).
          await getPool()
            .query(
              `DELETE FROM audit_execution_trace WHERE created_at < NOW() - ($1 || ' days')::interval`,
              [String(traceRetentionDays)],
            )
            .catch((e: unknown) => {
              const msg = (e as Error)?.message || String(e);
              console.warn(`[AuditWorker] non-fatal: failed to cleanup audit traces: ${msg}`);
            });
        } catch (err: any) {
          console.warn('[AuditHeartbeat] failed (non-fatal):', err?.message || err);
        }
      })();
    }, 60_000);
    heartbeatInterval.unref?.();
  }
}

export async function stopAuditWorkerLoop(drainTimeoutMs = 30_000): Promise<void> {
  if (workerInterval) { clearInterval(workerInterval); workerInterval = null; }
  if (recoveryInterval) { clearInterval(recoveryInterval); recoveryInterval = null; }
  if (heartbeatInterval) { clearInterval(heartbeatInterval); heartbeatInterval = null; }

  // Hand in-flight jobs back to the queue right away. The platform may kill
  // this container before the drain below finishes; without this, the job
  // stays locked until stale recovery (~3.5 min) and the user sees a stall.
  // A job that still finishes during the drain wins: completeAuditJob marks
  // it completed and the queue will not claim it again.
  const releases = Array.from(inFlightAuditJobs.entries()).map(async ([jobId, dedupeKey]) => {
    try {
      await failWorkerExecution({ jobType: 'audit', jobId, dedupeKey });
      await requeueAuditJob(jobId, SHUTDOWN_REQUEUE_DELAY_MS);
      console.warn(`[AuditWorker] Shutdown: requeued in-flight job ${jobId}`);
    } catch (err: any) {
      console.warn(`[AuditWorker] Shutdown: failed to requeue job ${jobId}:`, err?.message || err);
    }
  });
  await Promise.all(releases);

  // Wait for in-flight jobs to finish, up to drainTimeoutMs.
  const deadline = Date.now() + drainTimeoutMs;
  while (active > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
  }
  if (active > 0) {
    console.warn(`[AuditWorker] Shutdown timeout — ${active} job(s) still in flight, exiting anyway`);
  } else {
    console.log('[AuditWorker] All in-flight jobs drained. Shutting down.');
  }
}
