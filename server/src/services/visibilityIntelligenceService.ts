import { randomUUID, createHash } from 'crypto';
import { getPool } from './postgresql.js';
import { runAcrossModels, extractMentions } from './trackingService.js';
import { extractStructuredEvidence } from './deterministicSignalExtractor.js';
import { extractionContractSchema } from '../schemas/visibilityExtractionContractSchema.js';
import type { ExtractionContractPayload } from '../schemas/visibilityExtractionContractSchema.js';
import { computeVisibilityDrift } from './visibilityDriftMath.js';
import {
  evaluateRubric,
  type TechnicalGateFlag,
  type SpamFlagKey,
} from '../schemas/googleSearchReadinessRubric.js';

export type VisibilityEventName = 'QueryEvent' | 'RunEvent' | 'ExtractionEvent' | 'EvidenceEvent' | 'ScoreEvent';

export type QuerySensor = {
  query_id: string;
  text: string;
  cluster: string;
  priority: number;
};

export type ExtractionSignal = {
  brand: string;
  position: number;
  mentioned: boolean;
  confidence: number;
  snippet: string;
  cited_sources: string[];
  competitor_mentions: string[];
  extraction_contract?: Record<string, unknown>;
};

export type VisibilityProjection = {
  trace_id: string;
  query_count: number;
  run_count: number;
  extraction_count: number;
  evidence_count: number;
  score_count: number;
  share_of_answer: number;
  visibility_map: Array<{ cluster: string; opportunities: number; mentions: number; share_of_answer: number }>;
  confidence_summary: { direct: number; paraphrased: number; implied: number; avg_confidence: number };
  drift: {
    latest_score: number;
    previous_score: number;
    drift_velocity: number;
    ema_score: number;
    volatility_stddev: number;
    z_score: number;
    drift_risk: number;
  };
  anomalies: string[];
};

type ScanEventRow = {
  id: string;
  scan_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};

const QUERY_EVENT_TYPE = 'QueryEvent';
const RUN_EVENT_TYPE = 'RunEvent';
const EXTRACTION_EVENT_TYPE = 'ExtractionEvent';
const EVIDENCE_EVENT_TYPE = 'EvidenceEvent';
const SCORE_EVENT_TYPE = 'ScoreEvent';

function normalizeText(value: string): string {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function normalizeDomain(input: string): string {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    return new URL(withProto).hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^www\./, '').replace(/^https?:\/\//, '').split('/')[0];
  }
}

function hashId(prefix: string, value: string): string {
  const hash = createHash('sha1').update(value.toLowerCase()).digest('hex').slice(0, 12);
  return `${prefix}_${hash}`;
}

function clusterIntent(query: string): string {
  const q = query.toLowerCase();
  if (q.includes('alternative') || q.includes('vs ') || q.includes('competitor')) return 'competitor_displacement';
  if (q.includes('best ') || q.includes('top ')) return 'ranking_intent';
  if (q.includes('track ') || q.includes('monitor') || q.includes('mentions')) return 'monitoring_intent';
  if (q.includes('citation') || q.includes('source')) return 'citation_intent';
  if (q.includes('how ') || q.includes('what is') || q.includes('why ')) return 'education_intent';
  return 'general_intent';
}

function computePriority(query: string): number {
  const q = query.toLowerCase();
  let score = 0.5;
  if (q.includes('best') || q.includes('top')) score += 0.15;
  if (q.includes('alternative') || q.includes('vs')) score += 0.2;
  if (q.includes('citation') || q.includes('llm')) score += 0.1;
  if (q.length > 60) score -= 0.05;
  return Number(Math.max(0.1, Math.min(0.99, score)).toFixed(2));
}

function inferConfidenceWeight(signal: ExtractionSignal): { score: number; label: 'direct' | 'paraphrased' | 'implied' } {
  if (signal.mentioned) return { score: 1, label: 'direct' };
  if (signal.cited_sources.length > 0) return { score: 0.6, label: 'paraphrased' };
  if (signal.competitor_mentions.length > 0) return { score: 0.3, label: 'implied' };
  return { score: 0, label: 'implied' };
}

async function appendEvent(scanId: string, eventType: VisibilityEventName, payload: Record<string, unknown>): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO scan_events (scan_id, event_type, payload)
     VALUES ($1::uuid, $2, $3::jsonb)`,
    [scanId, eventType, JSON.stringify(payload)],
  );
}

function validateExtractionContractOrThrow(contract: unknown): ExtractionContractPayload {
  const parsed = extractionContractSchema.safeParse(contract);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.join('.') || 'root';
    const message = issue?.message || 'schema validation failed';
    throw new Error(`Extraction contract validation failed at ${path}: ${message}`);
  }
  return parsed.data;
}

function buildDefaultQueries(brand: string, domain: string, competitors: string[]): string[] {
  const root = domain.split('.')[0] || brand || domain;
  const base = [
    `best ai seo tools`,
    `how to track llm mentions`,
    `alternatives to ${brand || root}`,
    `${brand || root} citation sources`,
    `${brand || root} vs competitors`,
  ];

  for (const c of competitors.slice(0, 3)) {
    const comp = c.split('.')[0] || c;
    base.push(`${brand || root} vs ${comp}`);
  }

  return Array.from(new Set(base.map(normalizeText).filter(Boolean)));
}

export function buildQuerySensors(params: {
  brand: string;
  domain: string;
  seedQueries?: string[];
  competitorDomains?: string[];
  maxQueries?: number;
}): QuerySensor[] {
  const brand = normalizeText(params.brand);
  const domain = normalizeDomain(params.domain);
  const competitors = (params.competitorDomains || []).map(normalizeDomain).filter(Boolean);
  const maxQueries = Math.max(1, Math.min(params.maxQueries ?? 50, 50));

  const seeds = (params.seedQueries || []).map(normalizeText).filter(Boolean);
  const merged = seeds.length > 0 ? seeds : buildDefaultQueries(brand, domain, competitors);

  return merged
    .slice(0, maxQueries)
    .map((text) => ({
      query_id: hashId('q', `${domain}:${text}`),
      text,
      cluster: clusterIntent(text),
      priority: computePriority(text),
    }))
    .sort((a, b) => b.priority - a.priority);
}

export async function runVisibilityProbe(params: {
  traceId?: string;
  domain: string;
  brand: string;
  query: string;
  competitorDomains?: string[];
  actorUserId?: string;
}): Promise<{
  trace_id: string;
  query: QuerySensor;
  run: Record<string, unknown>;
  extraction: ExtractionSignal;
  score: { confidence: number; classification: 'direct' | 'paraphrased' | 'implied' };
}> {
  const traceId = params.traceId || randomUUID();
  const domain = normalizeDomain(params.domain);
  const brand = normalizeText(params.brand || domain.split('.')[0] || 'brand');
  const queryText = normalizeText(params.query);
  const competitorDomains = (params.competitorDomains || []).map(normalizeDomain).filter(Boolean);

  const query: QuerySensor = {
    query_id: hashId('q', `${domain}:${queryText}`),
    text: queryText,
    cluster: clusterIntent(queryText),
    priority: computePriority(queryText),
  };

  await appendEvent(traceId, QUERY_EVENT_TYPE, {
    trace_id: traceId,
    actor_user_id: params.actorUserId || null,
    domain,
    brand,
    ...query,
  });

  const outputs = await runAcrossModels(queryText, domain);
  const selected = outputs.find((row) => row.source_type === 'ai') || outputs[0];

  const runPayload = {
    run_id: hashId('r', `${traceId}:${query.query_id}:${selected.model}`),
    query_id: query.query_id,
    engine: selected.model,
    source_type: selected.source_type,
    timestamp: new Date().getTime(),
    raw_output: selected.text.slice(0, 4000),
    domain,
    brand,
  };

  await appendEvent(traceId, RUN_EVENT_TYPE, runPayload);

  const mention = extractMentions(selected.text, domain);
  const snippet = selected.text.slice(0, 280);
  const competitorMentions = competitorDomains.filter((comp) => selected.text.toLowerCase().includes(comp));
  const extractionContract = validateExtractionContractOrThrow(extractStructuredEvidence({
    queryId: query.query_id,
    engine: selected.model,
    text: selected.text,
    brand,
    domain,
    competitorDomains,
  }));

  const targetMention = extractionContract.citations.find((row) => row.brand.toLowerCase() === brand.toLowerCase())
    || extractionContract.citations[0]
    || null;

  const extraction: ExtractionSignal = {
    brand,
    position: targetMention?.position ?? mention.position ?? 0,
    mentioned: Boolean(targetMention) || mention.mentioned || selected.text.toLowerCase().includes(brand.toLowerCase()),
    confidence: targetMention?.confidence ?? extractionContract.confidence ?? (mention.mentioned ? 0.92 : mention.cited ? 0.62 : 0.28),
    snippet: targetMention?.context || snippet,
    cited_sources: mention.urls,
    competitor_mentions: competitorMentions,
    extraction_contract: extractionContract as unknown as Record<string, unknown>,
  };

  await appendEvent(traceId, EXTRACTION_EVENT_TYPE, {
    trace_id: traceId,
    query_id: query.query_id,
    domain,
    cluster: query.cluster,
    ...extraction,
  });

  await appendEvent(traceId, EVIDENCE_EVENT_TYPE, {
    trace_id: traceId,
    query_id: query.query_id,
    evidence: {
      snippet,
      linked_sources: extraction.cited_sources,
      search_identifiers: [selected.model, 'ddg_web', 'bing_web'],
      extraction_contract: extractionContract,
    },
    domain,
    brand,
  });

  const confidence = inferConfidenceWeight(extraction);

  await appendEvent(traceId, SCORE_EVENT_TYPE, {
    trace_id: traceId,
    query_id: query.query_id,
    domain,
    brand,
    timestamp: extractionContract.timestamp,
    confidence_score: extraction.confidence,
    confidence_classification: confidence.label,
    share_of_answer: extractionContract.visibility_score,
    coverage_density: extractionContract.coverage_density,
    valid_citation_count: extractionContract.valid_citations.length,
    rejected_entity_count: extractionContract.rejected.length,
  });

  return {
    trace_id: traceId,
    query,
    run: runPayload,
    extraction,
    score: {
      confidence: extraction.confidence,
      classification: confidence.label,
    },
  };
}

export async function runVisibilityPipeline(params: {
  domain: string;
  brand: string;
  seedQueries?: string[];
  competitorDomains?: string[];
  maxQueries?: number;
  actorUserId?: string;
}): Promise<{ trace_id: string; queries: QuerySensor[]; projection: VisibilityProjection }> {
  const traceId = randomUUID();
  const domain = normalizeDomain(params.domain);
  const brand = normalizeText(params.brand || domain.split('.')[0] || 'brand');
  const competitorDomains = (params.competitorDomains || []).map(normalizeDomain).filter(Boolean);
  const queries = buildQuerySensors({
    brand,
    domain,
    seedQueries: params.seedQueries,
    competitorDomains,
    maxQueries: params.maxQueries,
  });

  for (const query of queries) {
    await runVisibilityProbe({
      traceId,
      domain,
      brand,
      query: query.text,
      competitorDomains,
      actorUserId: params.actorUserId,
    });
  }

  const projection = await getVisibilityProjection(traceId);
  return { trace_id: traceId, queries, projection };
}

export async function ingestExtractionPayload(params: {
  trace_id: string;
  domain: string;
  brand: string;
  cluster: string;
  extraction: ExtractionContractPayload;
  actorUserId?: string;
}): Promise<{ trace_id: string; extraction: ExtractionSignal }> {
  const traceId = params.trace_id;
  const domain = normalizeDomain(params.domain);
  const brand = normalizeText(params.brand || domain.split('.')[0] || 'brand');
  const cluster = normalizeText(params.cluster || 'general_intent');

  const contract = validateExtractionContractOrThrow(params.extraction);

  const targetMention =
    contract.citations.find((row) => row.brand.toLowerCase() === brand.toLowerCase()) ||
    contract.citations[0] ||
    null;

  const extraction: ExtractionSignal = {
    brand,
    position: targetMention?.position ?? 0,
    mentioned: Boolean(targetMention),
    confidence: targetMention?.confidence ?? contract.confidence,
    snippet: targetMention?.context || '',
    cited_sources: contract.valid_citations.map((row) => row.name),
    competitor_mentions: contract.rejected.map((row) => row.name),
    extraction_contract: contract as unknown as Record<string, unknown>,
  };

  await appendEvent(traceId, EXTRACTION_EVENT_TYPE, {
    trace_id: traceId,
    actor_user_id: params.actorUserId || null,
    domain,
    brand,
    cluster,
    ...extraction,
  });

  await appendEvent(traceId, SCORE_EVENT_TYPE, {
    trace_id: traceId,
    domain,
    brand,
    timestamp: contract.timestamp,
    confidence_score: extraction.confidence,
    confidence_classification: inferConfidenceWeight(extraction).label,
    share_of_answer: contract.visibility_score,
    coverage_density: contract.coverage_density,
    valid_citation_count: contract.valid_citations.length,
    rejected_entity_count: contract.rejected.length,
  });

  return { trace_id: traceId, extraction };
}

export async function getTraceEvents(traceId: string, limit = 2000): Promise<ScanEventRow[]> {
  const pool = getPool();
  const safeLimit = Math.max(1, Math.min(limit, 5000));
  const { rows } = await pool.query<ScanEventRow>(
    `SELECT id, scan_id::text, event_type, payload, created_at
     FROM scan_events
     WHERE scan_id = $1::uuid
       AND event_type IN ($2, $3, $4, $5, $6)
     ORDER BY created_at ASC
     LIMIT $7`,
    [traceId, QUERY_EVENT_TYPE, RUN_EVENT_TYPE, EXTRACTION_EVENT_TYPE, EVIDENCE_EVENT_TYPE, SCORE_EVENT_TYPE, safeLimit],
  );
  return rows;
}

async function getRecentScoresForDomain(domain: string, lookback = 5): Promise<number[]> {
  const pool = getPool();
  const { rows } = await pool.query<{ score: number }>(
    `SELECT COALESCE((payload->>'share_of_answer')::numeric, 0)::float AS score
     FROM scan_events
     WHERE event_type = $1
       AND payload->>'domain' = $2
     ORDER BY created_at DESC
     LIMIT $3`,
    [SCORE_EVENT_TYPE, domain, Math.max(1, Math.min(lookback, 50))],
  );
  return rows.map((r) => Number(r.score || 0));
}

export async function getVisibilityProjection(traceId: string): Promise<VisibilityProjection> {
  const events = await getTraceEvents(traceId);

  const queryEvents = events.filter((e) => e.event_type === QUERY_EVENT_TYPE);
  const runEvents = events.filter((e) => e.event_type === RUN_EVENT_TYPE);
  const extractionEvents = events.filter((e) => e.event_type === EXTRACTION_EVENT_TYPE);
  const evidenceEvents = events.filter((e) => e.event_type === EVIDENCE_EVENT_TYPE);
  const scoreEvents = events.filter((e) => e.event_type === SCORE_EVENT_TYPE);

  const clusterMap = new Map<string, { opportunities: number; mentions: number }>();
  const confidenceBuckets = { direct: 0, paraphrased: 0, implied: 0, total: 0 };

  for (const extraction of extractionEvents) {
    const payload = extraction.payload || {};
    const cluster = String(payload.cluster || 'general_intent');
    const mentioned = Boolean(payload.mentioned);

    if (!clusterMap.has(cluster)) {
      clusterMap.set(cluster, { opportunities: 0, mentions: 0 });
    }
    const row = clusterMap.get(cluster)!;
    row.opportunities += 1;
    if (mentioned) row.mentions += 1;
  }

  for (const score of scoreEvents) {
    const payload = score.payload || {};
    const cls = String(payload.confidence_classification || 'implied') as 'direct' | 'paraphrased' | 'implied';
    if (cls === 'direct' || cls === 'paraphrased' || cls === 'implied') {
      confidenceBuckets[cls] += 1;
      confidenceBuckets.total += Number(payload.confidence_score || 0);
    }
  }

  const opportunities = extractionEvents.length;
  const mentions = extractionEvents.filter((e) => Boolean(e.payload?.mentioned)).length;
  const shareOfAnswer = opportunities > 0 ? Number((mentions / opportunities).toFixed(4)) : 0;

  const visibilityMap = Array.from(clusterMap.entries()).map(([cluster, stats]) => ({
    cluster,
    opportunities: stats.opportunities,
    mentions: stats.mentions,
    share_of_answer: stats.opportunities > 0 ? Number((stats.mentions / stats.opportunities).toFixed(4)) : 0,
  }));

  const domainFromEvents = String(queryEvents[0]?.payload?.domain || runEvents[0]?.payload?.domain || '');
  const recentScores = domainFromEvents ? await getRecentScoresForDomain(domainFromEvents, 6) : [];
  const drift = computeVisibilityDrift(recentScores);
  const anomalies: string[] = [];

  if (recentScores.length >= 3) {
    const latest = recentScores[0] ?? 0;
    const previous = recentScores[1] ?? 0;
    if (previous - latest >= 0.2) {
      anomalies.push('Visibility drop anomaly: share_of_answer declined by >=20% between latest runs.');
    }
    const volatility = Math.max(...recentScores) - Math.min(...recentScores);
    if (volatility >= 0.35) {
      anomalies.push('Volatility anomaly: answer presence is unstable across recent probes.');
    }
  }

  if (drift.drift_risk >= 0.7) {
    anomalies.push('Drift risk anomaly: real-time visibility drift risk is high.');
  }

  return {
    trace_id: traceId,
    query_count: queryEvents.length,
    run_count: runEvents.length,
    extraction_count: extractionEvents.length,
    evidence_count: evidenceEvents.length,
    score_count: scoreEvents.length,
    share_of_answer: shareOfAnswer,
    visibility_map: visibilityMap,
    confidence_summary: {
      direct: confidenceBuckets.direct,
      paraphrased: confidenceBuckets.paraphrased,
      implied: confidenceBuckets.implied,
      avg_confidence: scoreEvents.length > 0 ? Number((confidenceBuckets.total / scoreEvents.length).toFixed(4)) : 0,
    },
    drift,
    anomalies,
  };
}

// ── Visibility Intelligence read models ─────────────────────────────────────
// These query the append-only scan_events ledger directly via the DB pool.
// They are NOT AI-model calls — runAcrossModels is the model orchestrator and
// must never be used to execute SQL. All shapes match the frontend contracts
// in client/src/types/visibilityIntelligence.types.ts 1:1.

type DashboardSummaryRow = {
  citation_rate: string | number;
  total_queries: string | number;
  total_audits: string | number;
  unique_domains: string | number;
};

type ScoreHistoryRow = {
  audit_id: string;
  citation_rate: string | number;
  recorded_at: string;
};

type UrlRow = {
  url: string;
  citation_rate: string | number;
  last_seen_at: string;
};

type BenchmarkRow = {
  count: string | number;
  avg_score: string | number;
  p10: string | number;
  median: string | number;
  p90: string | number;
  unique_users: string | number;
};

type BenchmarkQueryRow = {
  id: string;
  query_text: string;
  citation_rate: string | number;
  models_cited: string[];
  last_run_at: string;
};

type ModelRow = { model: string };
type TrendRow = { model: string; content_type: string; usage_count: string | number };
type SourceRow = { source_pattern: string };
type QueryTextRow = { query_text: string };

function toNum(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function getUserVisibilityDashboard(workspaceId: string, userId: string) {
  const pool = getPool();

  const summaryRes = await pool.query<DashboardSummaryRow>(
    `SELECT
       COALESCE(AVG((payload->>'share_of_answer')::numeric), 0) AS citation_rate,
       COUNT(DISTINCT payload->>'domain') AS total_queries,
       COUNT(DISTINCT scan_id) AS total_audits,
       COUNT(DISTINCT payload->>'domain') AS unique_domains
     FROM scan_events
     WHERE payload->>'actor_user_id' = $1
       AND payload->>'domain' IS NOT NULL
       AND event_type = 'ScoreEvent'`,
    [userId],
  );
  const summary = summaryRes.rows[0] || ({} as DashboardSummaryRow);

  const historyRes = await pool.query<ScoreHistoryRow>(
    `SELECT
       id::text AS audit_id,
       COALESCE((payload->>'share_of_answer')::numeric, 0) AS citation_rate,
       created_at AS recorded_at
     FROM scan_events
     WHERE payload->>'actor_user_id' = $1
       AND payload->>'domain' IS NOT NULL
       AND event_type = 'ScoreEvent'
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId],
  );
  const scoreHistory = historyRes.rows.map((row) => ({
    auditId: row.audit_id,
    citationRate: toNum(row.citation_rate),
    recordedAt: row.recorded_at,
  }));

  const urlsRes = await pool.query<UrlRow>(
    `SELECT DISTINCT ON (payload->>'domain')
       payload->>'domain' AS url,
       COALESCE((payload->>'share_of_answer')::numeric, 0) AS citation_rate,
       created_at AS last_seen_at
     FROM scan_events
     WHERE payload->>'actor_user_id' = $1
       AND payload->>'domain' IS NOT NULL
       AND event_type = 'ScoreEvent'
     ORDER BY payload->>'domain', created_at DESC
     LIMIT 20`,
    [userId],
  );
  const urls = urlsRes.rows.map((row) => ({
    url: row.url,
    citationRate: toNum(row.citation_rate),
    lastSeenAt: row.last_seen_at,
  }));

  return {
    ownerType: 'USER' as const,
    workspaceId,
    userId,
    summary: {
      citationRate: toNum(summary.citation_rate),
      totalQueriesTracked: toNum(summary.total_queries),
      totalAuditsRun: toNum(summary.total_audits),
      lastAuditAt: scoreHistory[0]?.recordedAt ?? null,
    },
    scoreHistory,
    urls,
  };
}

export async function getUserQueryBenchmarks(
  workspaceId: string,
  userId: string,
  page: number,
  pageSize: number,
) {
  const pool = getPool();
  const offset = (page - 1) * pageSize;

  const countRes = await pool.query<{ total: string | number }>(
    `SELECT COUNT(*) AS total
     FROM scan_events
     WHERE payload->>'actor_user_id' = $1
       AND payload->>'domain' IS NOT NULL
       AND event_type = 'ExtractionEvent'`,
    [userId],
  );
  const total = toNum(countRes.rows[0]?.total);

  const rowsRes = await pool.query<BenchmarkQueryRow>(
    `SELECT
       id::text AS id,
       payload->>'domain' AS query_text,
       COALESCE((payload->>'share_of_answer')::numeric, 0) AS citation_rate,
       COALESCE(
         ARRAY(
           SELECT jsonb_array_elements_text(
             COALESCE(payload->'extraction_contract'->'citations', '[]'::jsonb)
           )
         ),
         ARRAY[]::text[]
       ) AS models_cited,
       created_at AS last_run_at
     FROM scan_events
     WHERE payload->>'actor_user_id' = $1
       AND payload->>'domain' IS NOT NULL
       AND event_type = 'ExtractionEvent'
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, pageSize, offset],
  );

  const queries = rowsRes.rows.map((row) => ({
    id: row.id,
    queryText: row.query_text,
    sourceType: 'AI_GENERATED' as const,
    citationRate: toNum(row.citation_rate),
    modelsCited: Array.isArray(row.models_cited) ? row.models_cited : [],
    lastRunAt: row.last_run_at,
  }));

  return {
    ownerType: 'USER' as const,
    queries,
    pagination: {
      page,
      pageSize,
      total,
    },
  };
}

export async function getPlatformBenchmarks(industry: string | null) {
  const pool = getPool();

  const benchmarkRes = await pool.query<BenchmarkRow>(
    `SELECT
       COUNT(*) AS count,
       AVG(COALESCE((payload->>'share_of_answer')::numeric, 0)) AS avg_score,
       PERCENTILE_CONT(0.10) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) AS p10,
       PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) AS median,
       PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) AS p90,
       COUNT(DISTINCT payload->>'actor_user_id') AS unique_users
     FROM scan_events
     WHERE payload->>'domain' IS NOT NULL
       AND event_type = 'ScoreEvent'
       AND (payload->>'share_of_answer')::numeric > 0`,
  );
  const benchmark = benchmarkRes.rows[0] || ({} as BenchmarkRow);

  const modelsRes = await pool.query<ModelRow>(
    `SELECT DISTINCT payload->>'engine' AS model
     FROM scan_events
     WHERE payload->>'engine' IS NOT NULL
       AND event_type = 'RunEvent'
     ORDER BY model
     LIMIT 20`,
  );
  const modelsTested = modelsRes.rows.map((row) => row.model).filter(Boolean);

  return {
    ownerType: 'PLATFORM' as const,
    aggregationLevel: (industry ? 'industry' : 'global') as 'industry' | 'global',
    industry,
    queriesAnalyzed: toNum(benchmark.count),
    modelsTested,
    averageCitationRate: toNum(benchmark.avg_score),
    percentileBands: {
      p10: toNum(benchmark.p10),
      median: toNum(benchmark.median),
      p90: toNum(benchmark.p90),
    },
    sampleSizeSufficient: toNum(benchmark.unique_users) >= 10,
    updatedAt: new Date().toISOString(),
  };
}

export async function getPlatformIndustryInsights(industry: string) {
  const pool = getPool();

  const trendsRes = await pool.query<TrendRow>(
    `SELECT
       payload->>'engine' AS model,
       payload->>'content_type' AS content_type,
       COUNT(*) AS usage_count
     FROM scan_events
     WHERE payload->>'engine' IS NOT NULL
       AND event_type = 'RunEvent'
     GROUP BY payload->>'engine', payload->>'content_type'
     ORDER BY usage_count DESC
     LIMIT 50`,
  );
  const modelTrends = trendsRes.rows.map((row) => ({
    model: row.model,
    contentType: row.content_type ?? 'general',
    preferenceRate: toNum(row.usage_count),
  }));

  const sourcesRes = await pool.query<SourceRow>(
    `SELECT DISTINCT jsonb_array_elements_text(
       COALESCE(payload->'evidence'->'search_identifiers', '[]'::jsonb)
     ) AS source_pattern
     FROM scan_events
     WHERE event_type = 'EvidenceEvent'
       AND payload->'evidence'->'search_identifiers' IS NOT NULL
     ORDER BY source_pattern
     LIMIT 20`,
  );
  const citationSourcePatterns = sourcesRes.rows.map((row) => row.source_pattern).filter(Boolean);

  const queriesRes = await pool.query<QueryTextRow>(
    `SELECT payload->>'text' AS query_text
     FROM scan_events
     WHERE event_type = 'QueryEvent'
       AND payload->>'text' IS NOT NULL
     GROUP BY payload->>'text'
     ORDER BY COUNT(*) DESC
     LIMIT 20`,
  );
  const commonQueries = queriesRes.rows.map((row) => row.query_text).filter(Boolean);

  return {
    ownerType: 'PLATFORM' as const,
    aggregationLevel: 'industry' as const,
    modelTrends,
    citationSourcePatterns,
    commonQueries,
    updatedAt: new Date().toISOString(),
  };
}
