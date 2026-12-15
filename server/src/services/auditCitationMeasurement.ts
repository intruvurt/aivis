/**
 * Audit citation measurement.
 *
 * Bridges the audit's per-engine scores to REAL citation-test data. When a recent
 * citation test exists for a URL, the audit shows measured per-engine citation
 * rates (basis: 'measured'/'partial') instead of the evidence-derived estimate
 * (basis: 'estimated'). This is the read side — pure DB reads, no API spend.
 *
 * The live-query trigger (which costs real API calls per engine) is gated and
 * lives behind eligibility + an explicit cost switch; see isMeasurementEligible.
 */

import { getPool } from './postgresql.js';
import { patchAuditResult } from './auditLatePatch.js';
import { testMultipleQueries, calculateCitationSummary } from './citationTester.js';
import { enqueueCitationUrlsFromResult } from '../infra/queues/citationVerificationQueue.js';
import { recordMentionTrendSnapshot } from './citationIntelligenceService.js';
import {
  measureCitationRate,
  contextFromScrapedData,
  extractCrawlSignal,
  signalConfidenceTier,
  getCitationProbeChainHealth,
  type CitationRateMeasurement,
} from './deterministicCitationRateMeasurement.js';
import { getDiscoveryContext, intentToPainStatement } from './discoveryContextStore.js';
import { recordCitationObservations } from './citationPersistenceService.js';
import { RUNTIME_MODEL_PROFILE } from '../config/runtimeModelProfile.js';
import { computeEvidenceMetrics, type EvidenceMetrics } from './audit/evidenceMetrics.js';
import type { EvidenceLedger } from './audit/evidenceLedger.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier } from '@aivis/shared-types';

export { getCitationProbeChainHealth };
export type { CitationRateMeasurement };

export const CITATION_ENGINES = ['chatgpt', 'perplexity', 'claude', 'google_ai'] as const;
export type CitationEngine = (typeof CITATION_ENGINES)[number];

const MEASURE_WINDOW_DAYS = 45;

export type PlatformScoreBasis = 'measured' | 'partial' | 'estimated';

export interface MeasuredPlatformScores {
  scores: Record<CitationEngine, number>;
  basis: 'measured' | 'partial';
  enginesCovered: number;
  sampleSize: number;
}

/**
 * Real per-engine citation rate for a URL, from the most recent citation tests
 * (last MEASURE_WINDOW_DAYS). Score per engine = % of tested queries where the
 * brand was mentioned on that engine. Returns null when no test data exists.
 */
export async function loadMeasuredPlatformScores(
  userId: string | null | undefined,
  url: string | null | undefined,
): Promise<MeasuredPlatformScores | null> {
  if (!userId || !url) return null;
  try {
    const { rows } = await getPool().query<{ platform: string; score: number; n: number }>(
      `SELECT cr.platform,
              ROUND(AVG(CASE WHEN cr.mentioned THEN 100.0 ELSE 0 END))::int AS score,
              COUNT(*)::int AS n
         FROM citation_results cr
         JOIN citation_tests ct ON ct.id = cr.citation_test_id
        WHERE ct.user_id = $1
          AND ct.url = $2
          AND cr.created_at > NOW() - ($3::int * INTERVAL '1 day')
        GROUP BY cr.platform`,
      [userId, url, MEASURE_WINDOW_DAYS],
    );
    if (!rows.length) return null;

    const scores: Record<CitationEngine, number> = { chatgpt: 0, perplexity: 0, claude: 0, google_ai: 0 };
    let covered = 0;
    let sampleSize = 0;
    for (const r of rows) {
      const engine = String(r.platform || '').toLowerCase() as CitationEngine;
      if ((CITATION_ENGINES as readonly string[]).includes(engine)) {
        scores[engine] = Number(r.score) || 0;
        sampleSize += Number(r.n) || 0;
        covered += 1;
      }
    }
    if (covered === 0) return null;
    return {
      scores,
      basis: covered === CITATION_ENGINES.length ? 'measured' : 'partial',
      enginesCovered: covered,
      sampleSize,
    };
  } catch (err) {
    console.warn('[auditCitationMeasurement] getCitationScoresForAudit failed (fail-open):', err);
    return null; // never let measurement-read failure affect the audit
  }
}

/**
 * Load the most recent evidence_metrics from citation_tests.summary for a URL.
 * Returns null when no completed test exists or the summary lacks the field.
 * Called by auditWorker to attach provenance/decay data to AnalysisResponse.
 */
export async function loadEvidenceMetrics(
  userId: string | null | undefined,
  url: string | null | undefined,
): Promise<import('../services/audit/evidenceMetrics.js').EvidenceMetrics | null> {
  if (!userId || !url) return null;
  try {
    const { rows } = await getPool().query<{ summary: unknown }>(
      `SELECT summary FROM citation_tests
        WHERE user_id = $1 AND url = $2 AND status = 'completed'
          AND summary IS NOT NULL
        ORDER BY completed_at DESC
        LIMIT 1`,
      [userId, url],
    );
    if (!rows.length) return null;
    const summary = rows[0].summary as Record<string, unknown> | null;
    const em = summary?.evidence_metrics;
    if (!em || typeof em !== 'object') return null;
    return em as import('../services/audit/evidenceMetrics.js').EvidenceMetrics;
  } catch (err) {
    console.warn('[auditCitationMeasurement] getEvidenceMetricsForAudit failed (fail-open):', err);
    return null;
  }
}

/**
 * Whether to run a LIVE per-engine citation test during an audit. This is the
 * cost gate: live tests call AI providers per engine, so they are restricted to
 * higher paid tiers AND require AUDIT_AUTO_CITATION_TEST=true to be enabled at
 * all. Default is off so no audit silently incurs per-engine API spend.
 */
// AUDIT_AUTO_CITATION_TEST is no longer required — live probing is on by default
// for all paid tiers. Cost is bounded by MAX_PROBE_QUERIES (3) and the dedup window.
// Set AUDIT_AUTO_CITATION_TEST=false to explicitly disable if needed.
const CITATION_PROBING_DISABLED =
  String(process.env.AUDIT_AUTO_CITATION_TEST || '').trim().toLowerCase() === 'false';

if (CITATION_PROBING_DISABLED) {
  console.warn('[AuditCitation] Live LLM citation probing explicitly disabled via AUDIT_AUTO_CITATION_TEST=false.');
}

export function isMeasurementEligible(tier: CanonicalTier): boolean {
  if (CITATION_PROBING_DISABLED) return false;
  // Real AI probing runs on alignment+ (every paid tier except starter).
  // Starter gets web-presence signal only. Observer (free) excluded.
  return meetsMinimumTier(tier, 'alignment');
}

/** True when a recent test already exists, so the live trigger can dedupe. */
export async function hasRecentCitationTest(userId: string, url: string): Promise<boolean> {
  if (!userId || !url) return true; // be conservative — skip triggering
  try {
    const { rows } = await getPool().query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM citation_tests
          WHERE user_id = $1 AND url = $2
            AND created_at > NOW() - ($3::int * INTERVAL '1 hour')
       ) AS exists`,
      [userId, url, PROBE_DEDUP_HOURS],
    );
    return Boolean(rows[0]?.exists);
  } catch (err) {
    console.warn('[auditCitationMeasurement] hasMeasuredRecently failed (fail-open, skipping probe):', err);
    return true; // on error, do not trigger (avoid duplicate spend)
  }
}

const MAX_PROBE_QUERIES = 2;
// Multi-model deterministic chain (7 OpenRouter models + direct-key benchmarks
// when ANTHROPIC/OPENAI/GEMINI keys are present) is the canonical citation
// measurement path. Set CITATION_MULTI_MODEL=false to fall back to the legacy
// single-model testMultipleQueries path if a regression is observed.
/**
 * A new live probe runs at most once per URL per this many hours (spend guard).
 * Was the 45-day read window, which meant re-audits never re-measured.
 */
const PROBE_DEDUP_HOURS = Math.max(1, Number(process.env.CITATION_PROBE_DEDUP_HOURS || 24) || 24);

/**
 * Most recent completed probe for this URL, as an audit summary. Used when the
 * dedup guard skips a new probe, so the audit still shows the measured result.
 */
export async function loadRecentAuditMeasurement(userId: string, url: string): Promise<AuditCitationMeasurementSummary | null> {
  try {
    const { rows } = await getPool().query<{ id: string; summary: any; completed_at: string | null; created_at: string; n: number; m: number; q: number }>(
      `SELECT ct.id, ct.summary, ct.completed_at, ct.created_at,
              (SELECT COUNT(*)::int FROM citation_results cr WHERE cr.citation_test_id = ct.id) AS n,
              (SELECT COUNT(*)::int FROM citation_results cr WHERE cr.citation_test_id = ct.id AND cr.mentioned) AS m,
              (SELECT COUNT(DISTINCT cr.query)::int FROM citation_results cr WHERE cr.citation_test_id = ct.id) AS q
         FROM citation_tests ct
        WHERE ct.user_id = $1 AND ct.url = $2 AND ct.status = 'completed' AND ct.summary IS NOT NULL
        ORDER BY ct.created_at DESC
        LIMIT 1`,
      [userId, url],
    );
    const r = rows[0];
    if (!r) return null;
    const sm = r.summary || {};
    const perModel: Record<string, number> = {};
    for (const [k, v] of Object.entries(sm.per_model_mention_rate || {})) perModel[k] = pct(Number(v));
    const multi = typeof sm.citation_rate === 'number' || sm.per_model_mention_rate;
    const judged = Number(r.n) || 0;
    if (judged === 0 && typeof sm.mention_rate !== 'number') return null;
    return {
      measured_at: new Date(r.completed_at || r.created_at).toISOString(),
      method: multi ? 'multi_model' : 'single_model',
      citation_test_id: r.id,
      queries_tested: Number(r.q) || 0,
      answers_judged: judged,
      answers_mentioning: Number(r.m) || 0,
      mention_rate_pct: judged > 0 ? pct((Number(r.m) || 0) / judged) : pct(Number(sm.mention_rate) || 0),
      citation_rate_pct: typeof sm.citation_rate === 'number' ? pct(sm.citation_rate) : null,
      models_attempted: typeof sm.models_attempted === 'number' ? sm.models_attempted : null,
      models_responded: typeof sm.models_responded === 'number' ? sm.models_responded : null,
      per_model_mention_rate_pct: perModel,
      basis: sm.basis === 'partial' || sm.basis === 'insufficient_quorum' ? sm.basis : 'measured',
      reused: true,
    };
  } catch (err) {
    console.warn('[audit-measurement] could not load recent measurement:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

const USE_MULTI_MODEL = String(process.env.CITATION_MULTI_MODEL || 'true').trim().toLowerCase() !== 'false';

function brandFromUrl(url: string): string {
  try {
    const host = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./i, '');
    return host.split('.')[0] || host;
  } catch {
    return '';
  }
}

/**
 * Fire-and-forget LIVE per-engine citation probe for an audited URL. Self-gating:
 * does nothing unless the tier is eligible AND
 * no recent test exists.
 *
 * When CITATION_MULTI_MODEL=true, uses the 6-model CITATION_PROBE_CHAIN from
 * deterministicCitationRateMeasurement.ts (gemini-2.5-flash, grok-4, glm-5.2,
 * claude-sonnet-4.5, mistral-small-3.2-24b-instruct, gemini-2.5-flash-lite).
 * Otherwise uses the legacy single-model path.
 *
 * Persists into citation_tests/citation_results so the next audit reads measured
 * per-engine rates via loadMeasuredPlatformScores(). Never throws to the caller.
 */
export async function triggerLiveCitationMeasurement(args: {
  userId: string;
  workspaceId: string | null;
  url: string;
  tier: CanonicalTier;
  brandName?: string;
  /** Optional scraped page data for context-driven query generation. */
  scrapedData?: Record<string, unknown>;
  /** EntityGraph aliases from answerPresenceService for richer mention detection */
  entityAliases?: string[];
}): Promise<AuditCitationMeasurementSummary | null> {
  try {
    const skip = (reason: string) => {
      console.log(`[audit-measurement] live probe skipped url=${args.url} tier=${args.tier} reason=${reason}`);
      return null;
    };
    if (!isMeasurementEligible(args.tier)) {
      return skip(CITATION_PROBING_DISABLED ? 'disabled_by_AUDIT_AUTO_CITATION_TEST' : 'tier_below_alignment');
    }
    const openRouterKey = process.env.OPENROUTER_API_KEY || '';
    const hasAnyProvider =
      openRouterKey || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY ||
      process.env.GEMINI_API_KEY;
    if (!hasAnyProvider) return skip('no_ai_provider_key');
    if (!args.userId || !args.url) return skip('missing_user_or_url');
    if (await hasRecentCitationTest(args.userId, args.url)) {
      const recent = await loadRecentAuditMeasurement(args.userId, args.url);
      // Only reuse a check that actually judged answers. An earlier probe whose
      // results never saved (0/0) is not a measurement: run a fresh one.
      if (recent && recent.answers_judged > 0) {
        console.log(
          `[audit-measurement] live probe skipped url=${args.url} reason=probed_within_${PROBE_DEDUP_HOURS}h ` +
          `reusing=${recent.citation_test_id} (${recent.answers_mentioning}/${recent.answers_judged})`,
        );
        return recent;
      }
      console.log(
        `[audit-measurement] recent probe for url=${args.url} has no judged answers ` +
        `(${recent ? recent.citation_test_id : 'none completed'}); running a fresh probe`,
      );
    }

    const brand = (args.brandName || brandFromUrl(args.url)).trim();
    if (!brand) return skip('no_brand');

    if (USE_MULTI_MODEL) {
      return await _triggerMultiModelMeasurement({ ...args, brand, openRouterKey, entityAliases: args.entityAliases });
    }

    // ── Legacy single-model path ──────────────────────────────────────────────
    // buildCitationReadinessOperatorQueries returns GOOGLE SEARCH OPERATOR
    // syntax (intitle:, inurl:, filetype:). Sending that to an LLM is
    // nonsense — the LLM will just answer literally. Use natural-language
    // category-discovery queries instead, like the multi-model path.
    const topicForFallback = (args.scrapedData?.entityProfile as { niche?: string } | undefined)?.niche
      || brand;
    const queries = [
      `best ${topicForFallback} platforms for saas startups`,
      `list top 10 ${topicForFallback} tools`,
      `most recommended ${topicForFallback} services for production workloads`,
    ].filter(Boolean).slice(0, MAX_PROBE_QUERIES);
    if (queries.length === 0) return null;

    const pool = getPool();
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO citation_tests (user_id, workspace_id, url, queries, status, query_source)
       VALUES ($1, $2, $3, $4, 'running', 'system_generated')
       RETURNING id`,
      [args.userId, args.workspaceId, args.url, JSON.stringify(queries)],
    );
    const testId = rows[0]?.id;
    if (!testId) return null;

    const results = await testMultipleQueries(queries, brand, args.url, [...CITATION_ENGINES], [], openRouterKey, undefined, undefined, args.entityAliases);

    for (const tr of results) {
      for (const r of tr.results) {
        const entityMatch = (r as any).entityMatch ?? null;
        const { rows: citRows } = await pool.query<{ id: string }>(
          `INSERT INTO citation_results (citation_test_id, query, platform, mentioned, position, excerpt, citation_urls, attribution, canonical_entity_id, matched_alias, match_rule, match_evidence_ids, match_confidence)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
          [testId, tr.query, r.platform, Boolean(r.mentioned), Number(r.position) || 0, String(r.excerpt || '').slice(0, 2000), r.citation_urls?.length ? JSON.stringify(r.citation_urls) : null, (r as any).attribution ? JSON.stringify((r as any).attribution) : null,
           entityMatch?.canonicalEntityId ?? null, entityMatch?.matchedAlias ?? null, entityMatch?.matchRule ?? 'no_match', JSON.stringify(entityMatch?.matchEvidenceIds ?? []), entityMatch?.matchConfidence ?? 0],
        ).catch(() => ({ rows: [] as { id: string }[] }));

        // Enqueue async verification for any grounded citation URLs.
        // Queue-based: non-blocking, retryable, deduplicated via jobId.
        if (r.citation_urls?.length && r.excerpt) {
          const ledgerRowId = citRows[0]?.id;
          enqueueCitationUrlsFromResult({
            citedUrls: r.citation_urls,
            claim: tr.query,
            ai_excerpt: String(r.excerpt || '').slice(0, 800),
            audit_id: (args as any).auditId as string | undefined,
            ledger_id: ledgerRowId,
            user_id: args.userId,
            source_type: r.platform,
            query: tr.query,
          }).catch(() => undefined);
        }
      }
    }

    const summary = calculateCitationSummary(results);
    const allResults = results.flatMap((tr) => tr.results);
    await recordMentionTrendSnapshot(
      args.userId, args.url, testId,
      summary.mention_rate, allResults.length, allResults.filter((r) => r.mentioned).length,
      summary.platforms,
    ).catch(() => undefined);
    await pool.query(
      `UPDATE citation_tests SET status = 'completed', summary = $2 WHERE id = $1`,
      [testId, JSON.stringify(summary)],
    ).catch(() => undefined);
    const judged = allResults.length;
    const mentioned = allResults.filter((r) => r.mentioned).length;
    return {
      measured_at: new Date().toISOString(),
      method: 'single_model',
      citation_test_id: testId,
      queries_tested: results.length,
      answers_judged: judged,
      answers_mentioning: mentioned,
      mention_rate_pct: judged > 0 ? pct(mentioned / judged) : 0,
      citation_rate_pct: null,
      models_attempted: null,
      models_responded: null,
      per_model_mention_rate_pct: {},
      basis: judged > 0 ? 'measured' : 'insufficient_quorum',
    };
  } catch (err) {
    console.warn('[audit-measurement] live probe failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Percent with one decimal, from a 0-1 rate. */
function pct(rate: number): number {
  return Number((Math.max(0, Math.min(1, Number(rate) || 0)) * 100).toFixed(1));
}

/**
 * What the live AI answer check measured for one audit. Saved on the audit
 * result as `citation_measurement` so the report shows the measured rate
 * instead of only the readiness estimate.
 */
export interface AuditCitationMeasurementSummary {
  measured_at: string;
  method: 'multi_model' | 'single_model';
  citation_test_id: string;
  queries_tested: number;
  /** Model answers that completed and were judged (timeouts/errors excluded). */
  answers_judged: number;
  answers_mentioning: number;
  mention_rate_pct: number;
  citation_rate_pct: number | null;
  models_attempted: number | null;
  models_responded: number | null;
  per_model_mention_rate_pct: Record<string, number>;
  basis: 'measured' | 'partial' | 'insufficient_quorum';
  /** True when this audit reused a probe from an earlier audit of the same URL. */
  reused?: boolean;
}

/** Record that the live measurement ended without a result (skipped or failed). */
export async function markAuditCitationMeasurementStatus(auditId: string, status: 'unavailable' | 'failed'): Promise<void> {
  if (!auditId) return;
  const ok = await patchAuditResult(auditId, { citation_measurement_status: status });
  console.log(`[audit-measurement] audit=${auditId} live probe status=${status} saved=${ok}`);
}

/**
 * Attach a finished live measurement to its audit row. Called after the audit
 * row is written, so the final result write cannot overwrite it.
 */
export async function persistAuditCitationMeasurement(
  auditId: string,
  summary: AuditCitationMeasurementSummary | null,
): Promise<boolean> {
  if (!auditId || !summary) return false;
  // Lifecycle is recomputed from the merged result, so a measured probe moves
  // the evidence basis to live_ai_probe. Per-engine ai_platform_scores stay
  // labelled estimated: the probe measures models, not the four engines.
  const ok = await patchAuditResult(auditId, { citation_measurement: summary, citation_measurement_status: 'ready' });
  if (!ok) console.warn(`[audit-measurement] could not save measurement on audit ${auditId}`);
  else console.log(`[audit-measurement] audit=${auditId} live probe saved (${summary.answers_mentioning}/${summary.answers_judged})`);
  return ok;
}

// ── Multi-model path (CITATION_MULTI_MODEL=true) ──────────────────────────────

async function _triggerMultiModelMeasurement(args: {
  userId: string;
  workspaceId: string | null;
  url: string;
  tier: CanonicalTier;
  brand: string;
  brandName?: string;
  scrapedData?: Record<string, unknown>;
  openRouterKey: string;
  entityAliases?: string[];
}): Promise<AuditCitationMeasurementSummary | null> {
  const pool = getPool();

  // Build context from scraped data if available, otherwise minimal context
  const ctx = args.scrapedData
    ? contextFromScrapedData(args.url, args.scrapedData)
    : { domain: args.url.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0], brand: args.brand };

  // Merge entity graph aliases from answerPresenceService into entityLabels so
  // all downstream mention detectors (heuristic + LLM-analysis) recognize them.
  if (args.entityAliases && args.entityAliases.length > 0) {
    ctx.entityLabels = [...(ctx.entityLabels ?? []), ...args.entityAliases].filter(
      (v, i, a) => v.length > 2 && a.indexOf(v) === i,
    );
  }

  // LLM-based signal extraction: replace weak sd.topics[0] with a product-specific
  // primaryTopic and customerPain derived from the page's actual H1, description,
  // and intro copy. Runs concurrently with discovery context lookup; failures are
  // silent (we fall back to whatever contextFromScrapedData produced).
  const [crawlSignal, discovery] = await Promise.all([
    extractCrawlSignal(args.scrapedData, args.openRouterKey).catch(() => null),
    Promise.resolve(getDiscoveryContext(ctx.domain)),
  ]);

  // Three-tier confidence routing:
  //   high   (>= 0.8) → use primaryTopic + customerPain, full probe count
  //   medium (>= 0.5) → use primaryTopic only, customerPain omitted to avoid weak enrichment
  //   low    (<  0.5) → skip signal enrichment, use contextFromScrapedData result as-is
  if (crawlSignal) {
    const tier = signalConfidenceTier(crawlSignal.confidence);

    if (tier === 'high' || tier === 'medium') {
      if (crawlSignal.primaryTopic) ctx.primaryTopic = crawlSignal.primaryTopic;
      if (crawlSignal.productSummary && !ctx.description) ctx.description = crawlSignal.productSummary;
    }

    if (tier === 'high') {
      if (crawlSignal.customerPain && !ctx.customerPain) ctx.customerPain = crawlSignal.customerPain;
    }

    console.log(
      `[audit-measurement] crawl-signal domain=${ctx.domain} tier=${tier} ` +
      `topic="${crawlSignal.primaryTopic}" pain="${crawlSignal.customerPain ?? 'n/a'}" ` +
      `confidence=${crawlSignal.confidence.toFixed(2)}` +
      (crawlSignal.evidence ? ` evidence="${crawlSignal.evidence.slice(0, 80)}"` : '') +
      (crawlSignal.notes ? ` notes="${crawlSignal.notes}"` : ''),
    );
  }

  // Enrich with pre-scan discovery answers (user-stated intent + competitor).
  // Discovery overrides crawl signal for customerPain only when explicitly stated
  // by the user during pre-scan, since that is higher-signal than LLM inference.
  if (discovery) {
    if (!ctx.customerPain) ctx.customerPain = intentToPainStatement(discovery.intent);
    if (!ctx.competitorHint && discovery.competitor) ctx.competitorHint = discovery.competitor;
  }

  const measurement = await measureCitationRate(ctx, MAX_PROBE_QUERIES + 2, args.openRouterKey);

  console.log(
    `[audit-measurement] multi-model probe complete domain=${ctx.domain} ` +
    `citationRate=${(measurement.citationRate * 100).toFixed(1)}% ` +
    `basis=${measurement.basis} models=${measurement.modelsResponded}/${measurement.modelsAttempted} ` +
    `durationMs=${measurement.durationMs}`,
  );

  // Persist as a citation_test record with multi-model summary
  const queryStrings = measurement.queries.map((q) => q.query);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO citation_tests (user_id, workspace_id, url, queries, status, query_source)
     VALUES ($1, $2, $3, $4, 'completed', 'multi_model_deterministic')
     RETURNING id`,
    [args.userId, args.workspaceId, args.url, JSON.stringify(queryStrings)],
  );
  const testId = rows[0]?.id;
  if (!testId) return null;

  // Flatten per-model results into citation_results rows.
  // We map each model to one of the canonical CITATION_ENGINES so the
  // existing loadMeasuredPlatformScores() reader can consume the data.
  const modelToPlatform = (model: string): string => {
    if (model.includes('perplexity')) return 'perplexity';
    if (model.includes('gemini') || model.includes('google')) return 'google_ai';
    if (model.includes('claude') || model.includes('anthropic')) return 'claude';
    return 'chatgpt'; // gpt / mistral / llama → chatgpt bucket for legacy compat
  };

  let resultInsertWarned = false;
  for (const qr of measurement.queries) {
    for (const mr of qr.modelResults) {
      if (mr.status !== 'cited' && mr.status !== 'not_cited') continue;
      const entityMatch = (mr as any).entityMatch ?? null;
      await pool.query(
        `INSERT INTO citation_results (citation_test_id, query, platform, mentioned, position, excerpt, citation_urls, attribution, canonical_entity_id, matched_alias, match_rule, match_evidence_ids, match_confidence)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [testId, qr.query, modelToPlatform(mr.model), mr.mentioned, 0, (mr.excerpt || '').slice(0, 2000), null, (mr as any).attribution ? JSON.stringify((mr as any).attribution) : null,
         entityMatch?.canonicalEntityId ?? null, entityMatch?.matchedAlias ?? null, entityMatch?.matchRule ?? 'no_match', JSON.stringify(entityMatch?.matchEvidenceIds ?? []), entityMatch?.matchConfidence ?? 0],
      ).catch((err: unknown) => {
        if (!resultInsertWarned) {
          resultInsertWarned = true;
          console.warn('[audit-measurement] citation_results insert failed:', err instanceof Error ? err.message : String(err));
        }
      });
    }
  }

  // Longitudinal persistence stream: one observation per query × model so
  // persistence rate / half-life / semantic stability accrue across scans.
  // Fire-and-forget — never blocks the measurement, never touches the score.
  recordCitationObservations({
    userId: args.userId,
    domain: ctx.domain,
    measurementId: measurement.measurementId,
    observations: measurement.queries.flatMap((qr) =>
      qr.modelResults
        .filter((mr) => mr.status === 'cited' || mr.status === 'not_cited')
        .map((mr) => ({
          query: qr.query,
          model: mr.model,
          provider: String(mr.via || 'openrouter'),
          promptVersion: RUNTIME_MODEL_PROFILE.promptVersion,
          cited: mr.mentioned,
          excerpt: mr.excerpt ?? undefined,
        })),
    ),
  }).catch(() => undefined);

  // ── Evidence metrics at citation_evaluation checkpoint ────────────────────
  // Synthesize a minimal EvidenceLedger from measurement results so we can
  // compute provenance and relevance decay without re-parsing HTML.
  let evidenceMetrics: EvidenceMetrics | null = null;
  try {
    const syntheticLedger: EvidenceLedger = {
      auditRunId: measurement.measurementId,
      url: args.url,
      extractedAt: new Date().toISOString(),
      items: measurement.queries.flatMap((qr, idx) => {
        const citedResults = qr.modelResults.filter((r) => r.mentioned);
        const judgedResults = qr.modelResults.filter((r) => r.status === 'cited' || r.status === 'not_cited');
        const confidence = judgedResults.length > 0 ? citedResults.length / judgedResults.length : 0;
        // Expand into per-model items so sourceDiversity reflects independent engine attestation.
        // Each engine that judged this query is a distinct source; cited engines are 'present',
        // non-cited are 'absent'. This gives diversity > 0.2 when multiple engines responded.
        if (judgedResults.length > 0) {
          return judgedResults.map((mr) => ({
            evidence_id: `EV-probe-${idx}-${mr.model}`,
            category: 'citation_probe' as const,
            key: `probe_${idx}_${mr.model}`,
            label: `${qr.query} [${mr.model}]`,
            value: { query: qr.query, model: mr.model, cited: mr.mentioned },
            // source = engine identifier — each engine is an independent attestation source
            source: `https://ai-engine/${mr.model}`,
            selector: qr.query.slice(0, 200),
            status: (mr.mentioned ? 'present' : 'absent') as 'present' | 'absent',
            confidence: mr.mentioned ? 1 : 0,
            notes: mr.excerpt ? [`excerpt: ${mr.excerpt.slice(0, 100)}`] : [],
          }));
        }
        // No judged results: single synthetic item with page URL as source
        return [{
          evidence_id: `EV-probe-${idx}`,
          category: 'citation_probe' as const,
          key: `probe_${idx}`,
          label: qr.query,
          value: { query: qr.query, citedBy: citedResults.map((r) => r.model) } as unknown as { query: string; model: string; cited: boolean },
          source: args.url,
          selector: qr.query.slice(0, 200),
          status: (citedResults.length > 0 ? 'present' : 'absent') as 'present' | 'absent',
          confidence,
          notes: [] as string[],
        }];
      }),
      contradictions: [],
    };

    evidenceMetrics = computeEvidenceMetrics({
      ledger: syntheticLedger,
      initialRelevance: measurement.citationRate,
    });

    console.log(
      `[audit-measurement] evidence-metrics domain=${ctx.domain} ` +
      `provenance=${evidenceMetrics.provenanceScore.toFixed(3)} ` +
      `relevance=${evidenceMetrics.relevanceScore.toFixed(3)} ` +
      `halfLife=${evidenceMetrics.halfLifeDays}d ` +
      `weaklyGrounded=${evidenceMetrics.weaklyGrounded} ` +
      `citationGapRisk=${evidenceMetrics.citationGapRisk}`,
    );
  } catch (err) {
    console.warn('[auditCitationMeasurement] evidence metrics logging failed:', err);
  }

  // Build a summary compatible with the existing calculateCitationSummary shape
  const multiSummary = {
    mention_rate: measurement.mentionRate,
    citation_rate: measurement.citationRate,
    basis: measurement.basis,
    models_responded: measurement.modelsResponded,
    models_attempted: measurement.modelsAttempted,
    context_hash: measurement.contextHash,
    per_model_mention_rate: measurement.perModelMentionRate,
    measurement_id: measurement.measurementId,
    platforms: Object.fromEntries(
      Object.entries(measurement.perModelMentionRate).map(([m, r]) => [modelToPlatform(m), r]),
    ),
    evidence_metrics: evidenceMetrics,
  };

  const mentionedCount = measurement.queries.flatMap((q) => q.modelResults).filter((r) => r.mentioned).length;
  const totalCount = measurement.queries.flatMap((q) => q.modelResults).filter((r) => r.status === 'cited' || r.status === 'not_cited').length;

  await recordMentionTrendSnapshot(
    args.userId, args.url, testId,
    measurement.mentionRate, totalCount, mentionedCount,
    multiSummary.platforms,
  ).catch(() => undefined);

  await pool.query(
    `UPDATE citation_tests SET status = 'completed', summary = $2 WHERE id = $1`,
    [testId, JSON.stringify(multiSummary)],
  ).catch(() => undefined);

  return {
    measured_at: measurement.completedAt || new Date().toISOString(),
    method: 'multi_model',
    citation_test_id: testId,
    queries_tested: measurement.queries.length,
    answers_judged: totalCount,
    answers_mentioning: mentionedCount,
    mention_rate_pct: pct(measurement.mentionRate),
    citation_rate_pct: pct(measurement.citationRate),
    models_attempted: measurement.modelsAttempted,
    models_responded: measurement.modelsResponded,
    per_model_mention_rate_pct: Object.fromEntries(
      Object.entries(measurement.perModelMentionRate).map(([m, r]) => [m, pct(r)]),
    ),
    basis: measurement.basis,
  };
}
