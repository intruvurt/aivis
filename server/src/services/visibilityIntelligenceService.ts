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

export async function ingestExtractionPayload(params: {
  trace_id: string;
  domain: string;
  brand: string;
  cluster: string;
  extraction: unknown;
  actorUserId?: string;
  /** Optional technical gate failure detected upstream before ingest */
  technicalGateFailureFlag?: TechnicalGateFlag;
  /** Optional spam flags detected upstream before ingest */
  spamFlagsTriggered?: SpamFlagKey[];
  /** Optional pass/fail map for weighted signals — derived from extraction if omitted */
  signalPassMap?: Partial<Record<string, boolean>>;
}): Promise<{
  trace_id: string;
  query_id: string;
  persisted: boolean;
  rubric: ReturnType<typeof evaluateRubric>;
}> {
  const contract = validateExtractionContractOrThrow(params.extraction);
  const domain = normalizeDomain(params.domain);
  const brand = normalizeText(params.brand || domain.split('.')[0] || 'brand');

  // Derive signal pass map from contract if not provided by caller.
  // These are heuristic approximations — callers with richer context should provide explicit maps.
  const signalPassMap = params.signalPassMap ?? {
    query_language_alignment: contract.entities.length >= 2,
    structured_data_present: false, // requires HTML parse context; default pessimistic
    descriptive_metadata: false,    // requires HTML parse context; default pessimistic
    content_depth:
      contract.coverage_density >= 0.30 &&
      contract.entities.length >= 3,
    crawlable_link_graph: false,    // requires HTML parse context; default pessimistic
    alt_text_coverage: false,       // requires HTML parse context; default pessimistic
  };

  const rubric = evaluateRubric({
    entityName: brand,
    technicalGateFailureFlag: params.technicalGateFailureFlag,
    spamFlagsTriggered: params.spamFlagsTriggered ?? [],
    signalPassMap,
    currentConfidence: contract.confidence,
    coverageDensity: contract.coverage_density,
  });

  // Merge rubric missing_data_flags into the extraction contract's existing flags.
  const allMissingFlags = Array.from(
    new Set([...contract.missing_data_flags, ...rubric.missingDataFlags])
  );

  await appendEvent(params.trace_id, EXTRACTION_EVENT_TYPE, {
    trace_id: params.trace_id,
    query_id: contract.query_id,
    domain,
    brand,
    cluster: params.cluster,
    actor_user_id: params.actorUserId || null,
    mentioned: contract.citations.some((row) => row.brand.toLowerCase() === brand.toLowerCase()),
    confidence: contract.confidence,
    extraction_contract: contract,
    rubric_evaluation: rubric,
    missing_data_flags: allMissingFlags,
  });

  await appendEvent(params.trace_id, EVIDENCE_EVENT_TYPE, {
    trace_id: params.trace_id,
    query_id: contract.query_id,
    domain,
    brand,
    evidence: {
      extraction_contract: contract,
      linked_sources: [],
      search_identifiers: [contract.engine],
    },
  });

  // Use rubric-adjusted score for the ScoreEvent when rubric produced a lower cap.
  const rubricAdjustedScore = rubric.hardRejected
    ? 0
    : Math.min(contract.visibility_score, rubric.finalVisibilityScore);

  await appendEvent(params.trace_id, SCORE_EVENT_TYPE, {
    trace_id: params.trace_id,
    query_id: contract.query_id,
    domain,
    brand,
    timestamp: contract.timestamp,
    confidence_score: contract.confidence,
    confidence_classification:
      contract.confidence >= 0.8 ? 'direct' : contract.confidence >= 0.55 ? 'paraphrased' : 'implied',
    share_of_answer: rubricAdjustedScore,
    coverage_density: contract.coverage_density,
    valid_citation_count: contract.valid_citations.length,
    rejected_entity_count: contract.rejected.length,
    citation_eligible: rubric.citationEligible,
    evidence_strength_cap: rubric.evidenceStrengthCap,
    entity_clarity_boost: rubric.entityClarityBoost,
    authority_score_boost: rubric.authorityScoreBoost,
    corrective_actions: rubric.correctiveActions,
  });

  return {
    trace_id: params.trace_id,
    query_id: contract.query_id,
    persisted: true,
    rubric,
  };
}
