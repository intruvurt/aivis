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

export async function getUserVisibilityDashboard(workspaceId: string, userId: string): Promise<any> {
  const pool = getPool();
  
  // Get user dashboard summary
  const summaryQuery = {
    text: `SELECT 
      COALESCE(AVG((payload->>'share_of_answer')::numeric), 0) as citation_rate,
      COUNT(DISTINCT CASE WHEN payload->>'domain' IS NOT NULL THEN 1 END) as total_queries,
      COUNT(DISTINCT CASE WHEN payload->>'domain' IS NOT NULL THEN 1 END) as total_audits,
      MAX(COALESCE((payload->>'share_of_answer')::numeric, 0)) as max_score,
      MIN(COALESCE((payload->>'share_of_answer')::numeric, 0)) as min_score,
      COUNT(DISTINCT payload->>'domain') as unique_domains
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND (payload->>'actor_user_id') = $1
      AND (payload->>'domain') IN (
        SELECT DISTINCT payload->>'domain' 
        FROM scan_events 
        WHERE payload->>'actor_user_id' = $1
        LIMIT 100
      )`,
    cluster: 'dashboard_summary',
    priority: 0.8,
  };
  
  const summaryResult = await runAcrossModels(summaryQuery.text, 'dashboard');
  const summary = summaryResult[0] || {};
  
  // Get recent score history
  const historyQuery = {
    text: `SELECT 
      id as audit_id,
      COALESCE((payload->>'share_of_answer')::numeric, 0) as citation_rate,
      created_at as recorded_at
    FROM scan_events 
    WHERE payload->>'actor_user_id' = $1
      AND payload->>'domain' IS NOT NULL
    ORDER BY created_at DESC
    LIMIT 50`,
    cluster: 'score_history',
    priority: 0.7,
  };
  
  const historyResult = await runAcrossModels(historyQuery.text, 'history');
  const scoreHistory = historyResult.map(row => ({
    auditId: row.id,
    citationRate: Number(row.citation_rate || 0),
    recordedAt: row.recorded_at,
  }));
  
  // Get recent URLs with citation rates
  const urlsQuery = {
    text: `SELECT 
      DISTINCT payload->>'domain' as url,
      COALESCE((payload->>'share_of_answer')::numeric, 0) as citation_rate,
      MAX(created_at) as last_seen_at
    FROM scan_events 
    WHERE payload->>'actor_user_id' = $1
      AND payload->>'domain' IS NOT NULL
    GROUP BY payload->>'domain', COALESCE((payload->>'share_of_answer')::numeric, 0)
    ORDER BY last_seen_at DESC
    LIMIT 20`,
    cluster: 'urls_list',
    priority: 0.6,
  };
  
  const urlsResult = await runAcrossModels(urlsQuery.text, 'urls');
  const urls = urlsResult.map(row => ({
    url: row.url,
    citationRate: Number(row.citation_rate || 0),
    lastSeenAt: row.last_seen_at,
  }));
  
  return {
    ownerType: 'USER',
    workspaceId,
    userId,
    summary: {
      citationRate: Number(summary.citation_rate || 0),
      totalQueriesTracked: Number(summary.total_queries || 0),
      totalAuditsRun: Number(summary.total_audits || 0),
      lastAuditAt: scoreHistory[0]?.recordedAt || null,
    },
    scoreHistory,
    urls,
  };
}

export async function getUserQueryBenchmarks(
  workspaceId: string, 
  userId: string, 
  page: number, 
  pageSize: number
): Promise<any> {
  const pool = getPool();
  const offset = (page - 1) * pageSize;
  
  // Get user's query benchmarks with pagination
  const benchmarksQuery = {
    text: `SELECT 
      id,
      payload->>'domain' as query_text,
      payload->>'actor_user_id' as actor_user_id,
      COALESCE((payload->>'share_of_answer')::numeric, 0) as citation_rate,
      JSONB_ARRAY_ELEMENTS_TEXT(payload->'extraction_contract'->'citations') as models_cited,
      created_at as last_run_at
    FROM scan_events 
    WHERE payload->>'actor_user_id' = $1
      AND payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'ExtractionEvent'
    ORDER BY created_at DESC
    LIMIT $2 OFFSET $3`,
    cluster: 'query_benchmarks',
    priority: 0.9,
  };
  
  const benchmarksResult = await runAcrossModels(benchmarksQuery.text, 'benchmarks', {
    actorUserId: userId,
    limit: pageSize,
    offset: offset,
  });
  
  // Get total count for pagination
  const countQuery = {
    text: `SELECT COUNT(DISTINCT id) as total
    FROM scan_events 
    WHERE payload->>'actor_user_id' = $1
      AND payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'ExtractionEvent'`,
    cluster: 'count_query',
    priority: 0.5,
  };
  
  const countResult = await runAcrossModels(countQuery.text, 'count', { actorUserId: userId });
  const total = countResult[0]?.total || 0;
  
  const queries = benchmarksResult.map(row => ({
    id: row.id,
    queryText: row.query_text,
    sourceType: row.actor_user_id === userId ? 'USER_PROVIDED' : 'AI_GENERATED',
    citationRate: Number(row.citation_rate || 0),
    modelsCited: row.models_cited || [],
    lastRunAt: row.last_run_at,
  }));
  
  return {
    ownerType: 'USER',
    queries,
    pagination: {
      page,
      pageSize,
      total,
    },
  };
}

export async function getPlatformBenchmarks(industry: string | null): Promise<any> {
  const pool = getPool();
  
  // Get platform-wide citation benchmarks
  const benchmarksQuery = {
    text: `SELECT 
      COALESCE((payload->>'share_of_answer')::numeric, 0) as citation_rate,
      COUNT(*) as count,
      AVG(COALESCE((payload->>'share_of_answer')::numeric, 0)) as avg_score,
      PERCENTILE_CONT(0.10) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) as p10,
      PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) as median,
      PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY COALESCE((payload->>'share_of_answer')::numeric, 0)) as p90,
      COUNT(DISTINCT payload->>'domain') as unique_domains,
      COUNT(DISTINCT payload->>'actor_user_id') as unique_users
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'ScoreEvent'
      AND (payload->>'share_of_answer')::numeric > 0`,
    cluster: 'platform_benchmarks',
    priority: 0.8,
  };
  
  const benchmarksResult = await runAcrossModels(benchmarksQuery.text, 'platform_benchmarks');
  const benchmark = benchmarksResult[0] || {};
  
  // Get models that have been tested
  const modelsQuery = {
    text: `SELECT DISTINCT payload->>'engine' as model
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'RunEvent'
    ORDER BY model
    LIMIT 20`,
    cluster: 'models_list',
    priority: 0.6,
  };
  
  const modelsResult = await runAcrossModels(modelsQuery.text, 'models');
  const modelsTested = modelsResult.map(row => row.model);
  
  return {
    ownerType: 'PLATFORM',
    aggregationLevel: industry ? 'industry' : 'global',
    industry,
    queriesAnalyzed: Number(benchmark.count || 0),
    modelsTested,
    averageCitationRate: Number(benchmark.avg_score || 0),
    percentileBands: {
      p10: Number(benchmark.p10 || 0),
      median: Number(benchmark.median || 0),
      p90: Number(benchmark.p90 || 0),
    },
    sampleSizeSufficient: (benchmark.unique_users || 0) >= 10,
    updatedAt: new Date().toISOString(),
  };
}

export async function getPlatformIndustryInsights(industry: string): Promise<any> {
  const pool = getPool();
  
  // Get model trends for the industry
  const trendsQuery = {
    text: `SELECT 
      payload->>'engine' as model,
      payload->>'content_type' as content_type,
      COUNT(*) as usage_count,
      AVG(COALESCE((payload->>'share_of_answer')::numeric, 0)) as avg_citation_rate
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'RunEvent'
      AND payload->>'engine' IS NOT NULL
    GROUP BY payload->>'engine', payload->>'content_type'
    ORDER BY usage_count DESC
    LIMIT 50`,
    cluster: 'model_trends',
    priority: 0.9,
  };
  
  const trendsResult = await runAcrossModels(trendsQuery.text, 'trends');
  const modelTrends = trendsResult.map(row => ({
    model: row.model,
    contentType: row.content_type,
    preferenceRate: Number(row.usage_count || 0),
  }));
  
  // Get citation source patterns
  const sourcesQuery = {
    text: `SELECT DISTINCT payload->>'search_identifier' as source_pattern
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'EvidenceEvent'
      AND payload->>'search_identifier' IS NOT NULL
    ORDER BY source_pattern
    LIMIT 20`,
    cluster: 'source_patterns',
    priority: 0.7,
  };
  
  const sourcesResult = await runAcrossModels(sourcesQuery.text, 'sources');
  const citationSourcePatterns = sourcesResult.map(row => row.source_pattern);
  
  // Get common queries
  const queriesQuery = {
    text: `SELECT DISTINCT payload->>'domain' as query_text
    FROM scan_events 
    WHERE payload->>'domain' IS NOT NULL
      AND payload->>'event_type' = 'QueryEvent'
    ORDER BY COUNT(*) DESC
    LIMIT 20`,
    cluster: 'common_queries',
    priority: 0.6,
  };
  
  const queriesResult = await runAcrossModels(queriesQuery.text, 'queries');
  const commonQueries = queriesResult.map(row => row.query_text);
  
  return {
    ownerType: 'PLATFORM',
    aggregationLevel: 'industry',
    modelTrends,
    citationSourcePatterns,
    commonQueries,
    updatedAt: new Date().toISOString(),
  };
}
