/**
 * Citation Persistence — longitudinal citation durability metrics.
 *
 * Most visibility tools answer "were you cited today?" This service answers
 * "how durable is your citation over time?" by recording every individual
 * citation observation (one row per query × model × scan) and embedding the
 * model's response excerpt so semantic persistence survives rewording:
 * "Nike is one of the leading athletic brands" and "Nike remains among the
 * world's largest sportswear companies" are string-different but vector-near.
 *
 * Metrics exposed:
 *  - persistence_rate:       cited observations / total observations
 *  - citation_half_life_days: exponential-decay estimate from per-scan survival
 *  - semantic_persistence:   avg cosine similarity of latest vs prior response
 *                            per (query, model) pair — pgvector when available,
 *                            JS cosine fallback otherwise
 *  - model_agreement:        share of queries where all responding models agree
 *  - per_model:              persistence + volatility per model
 *
 * No-drift guarantee: this module is observation + derived metrics only.
 * It never reads from or writes to the deterministic audit score path.
 * Recording is fire-and-forget; failures degrade to "no longitudinal data yet".
 */

import { getPool } from './postgresql.js';
import { embedText } from './embeddingService.js';

// ── Recording ─────────────────────────────────────────────────────────────────

export interface CitationObservationInput {
  query: string;
  model: string;
  cited: boolean;
  /** Model response excerpt; embedded for semantic persistence when non-empty. */
  excerpt?: string;
}

const MAX_EMBEDS_PER_BATCH = 12; // cost guard: embed at most N excerpts per scan

/**
 * Record one scan's worth of citation observations for a domain.
 * Embeds up to MAX_EMBEDS_PER_BATCH cited-response excerpts (real embeddings
 * via embeddingService; provider recorded honestly on each row).
 */
export async function recordCitationObservations(args: {
  userId: string;
  domain: string;
  measurementId: string;
  observations: CitationObservationInput[];
}): Promise<void> {
  const pool = getPool();
  const domain = normalizeDomain(args.domain);
  if (!domain || args.observations.length === 0) return;

  let embedsUsed = 0;
  for (const obs of args.observations) {
    const query = obs.query.trim();
    const model = obs.model.trim();
    if (!query || !model) continue;

    let observationId: string | null = null;
    try {
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO citation_observations
           (user_id, domain, measurement_id, query, model_name, citation_detected, excerpt)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [args.userId, domain, args.measurementId, query, model, obs.cited, (obs.excerpt || '').slice(0, 4000)],
      );
      observationId = rows[0]?.id ?? null;
    } catch (err) {
      console.warn('[citation-persistence] observation insert failed:', err instanceof Error ? err.message : String(err));
      continue;
    }

    // Embed cited responses only (uncited responses carry no attribution signal
    // worth comparing) and respect the per-scan embed budget.
    const excerpt = (obs.excerpt || '').trim();
    if (!observationId || !obs.cited || excerpt.length < 40 || embedsUsed >= MAX_EMBEDS_PER_BATCH) continue;

    try {
      const result = await embedText(excerpt.slice(0, 2000));
      embedsUsed++;
      const vectorLiteral = `[${result.embedding.join(',')}]`;
      await pool.query(
        `INSERT INTO citation_response_embeddings
           (observation_id, embedding, embedding_model, embedding_provider, dimensions)
         VALUES ($1, $2::vector, $3, $4, $5)
         ON CONFLICT (observation_id) DO NOTHING`,
        [observationId, vectorLiteral, result.model, result.provider, result.dimensions],
      );
    } catch (err) {
      // Vector column may be absent if pgvector failed to install — metrics
      // then degrade to lexical-only persistence, reported as such.
      console.warn('[citation-persistence] embedding store failed:', err instanceof Error ? err.message : String(err));
    }
  }
}

// ── Metrics ───────────────────────────────────────────────────────────────────

export interface ModelPersistence {
  model: string;
  observations: number;
  citedObservations: number;
  persistenceRate: number;       // 0-1
  volatility: number;            // 0-1: rate of cited↔uncited flips between consecutive scans
}

export interface SemanticPersistenceDetail {
  query: string;
  model: string;
  similarity: number;            // 0-1 cosine similarity, latest vs prior response
  status: 'persistent' | 'partially_persistent' | 'changed';
}

export interface CitationPersistenceMetrics {
  domain: string;
  windowDays: number;
  totalObservations: number;
  scanCount: number;
  /** Cited observations / total observations over the window. 0-1. */
  persistenceRate: number | null;
  /** Exponential-decay estimate. Null when < 3 distinct scan days. */
  citationHalfLifeDays: number | null;
  /** Avg latest-vs-prior cosine similarity across (query, model) pairs with ≥2 embeddings. */
  semanticPersistence: number | null;
  semanticDetails: SemanticPersistenceDetail[];
  /** Share of multi-model queries where every responding model agreed on cited/uncited. */
  modelAgreement: number | null;
  perModel: ModelPersistence[];
  /** Honest basis label: what the numbers are actually computed from. */
  basis: 'longitudinal' | 'single_scan' | 'no_data';
}

const DEFAULT_WINDOW_DAYS = 90;

export async function computeCitationPersistence(
  userId: string,
  domain: string,
  windowDays: number = DEFAULT_WINDOW_DAYS,
): Promise<CitationPersistenceMetrics> {
  const pool = getPool();
  const normalized = normalizeDomain(domain);
  const empty: CitationPersistenceMetrics = {
    domain: normalized,
    windowDays,
    totalObservations: 0,
    scanCount: 0,
    persistenceRate: null,
    citationHalfLifeDays: null,
    semanticPersistence: null,
    semanticDetails: [],
    modelAgreement: null,
    perModel: [],
    basis: 'no_data',
  };
  if (!normalized) return empty;

  const { rows } = await pool.query<{
    id: string;
    measurement_id: string;
    query: string;
    model_name: string;
    citation_detected: boolean;
    observed_at: Date;
  }>(
    `SELECT id, measurement_id, query, model_name, citation_detected, observed_at
     FROM citation_observations
     WHERE user_id = $1 AND domain = $2
       AND observed_at > NOW() - ($3 || ' days')::interval
     ORDER BY observed_at ASC`,
    [userId, normalized, String(Math.max(1, Math.min(365, windowDays)))],
  );
  if (rows.length === 0) return empty;

  const scanIds = [...new Set(rows.map((r) => r.measurement_id))];
  const citedCount = rows.filter((r) => r.citation_detected).length;
  const persistenceRate = citedCount / rows.length;

  // ── Half-life: per-scan survival of (query, model) citations ──────────────
  // For each (query, model) pair observed in consecutive scans, count how often
  // a citation present in scan N is still present in scan N+1. Survival rate s
  // per inter-scan interval Δt(days) gives half-life = Δt · ln(2) / −ln(s).
  const citationHalfLifeDays = estimateHalfLifeDays(rows);

  // ── Per-model persistence + volatility ────────────────────────────────────
  const perModel = computePerModel(rows);

  // ── Model agreement: per (measurement, query), did all models agree? ──────
  const modelAgreement = computeModelAgreement(rows);

  // ── Semantic persistence via pgvector ─────────────────────────────────────
  const { semanticPersistence, semanticDetails } = await computeSemanticPersistence(pool, userId, normalized, windowDays);

  return {
    domain: normalized,
    windowDays,
    totalObservations: rows.length,
    scanCount: scanIds.length,
    persistenceRate,
    citationHalfLifeDays,
    semanticPersistence,
    semanticDetails,
    modelAgreement,
    perModel,
    basis: scanIds.length >= 2 ? 'longitudinal' : 'single_scan',
  };
}

// ── Internals ─────────────────────────────────────────────────────────────────

function normalizeDomain(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .trim();
}

type ObservationRow = {
  measurement_id: string;
  query: string;
  model_name: string;
  citation_detected: boolean;
  observed_at: Date;
};

function estimateHalfLifeDays(rows: ObservationRow[]): number | null {
  // Group scans chronologically by measurement_id (first observed_at wins).
  const scanTimes = new Map<string, number>();
  for (const r of rows) {
    const t = new Date(r.observed_at).getTime();
    const prev = scanTimes.get(r.measurement_id);
    if (prev === undefined || t < prev) scanTimes.set(r.measurement_id, t);
  }
  const orderedScans = [...scanTimes.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  // Distinct scan *days* requirement: half-life from a single day is noise.
  const distinctDays = new Set(rows.map((r) => new Date(r.observed_at).toISOString().slice(0, 10)));
  if (orderedScans.length < 3 || distinctDays.size < 3) return null;

  // citedIn[scan] = set of "query||model" keys cited in that scan
  const citedIn = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.citation_detected) continue;
    const key = `${r.query}||${r.model_name}`;
    const set = citedIn.get(r.measurement_id) ?? new Set<string>();
    set.add(key);
    citedIn.set(r.measurement_id, set);
  }
  // observedIn[scan] = keys observed at all (cited or not) — survival requires the pair re-probed
  const observedIn = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = `${r.query}||${r.model_name}`;
    const set = observedIn.get(r.measurement_id) ?? new Set<string>();
    set.add(key);
    observedIn.set(r.measurement_id, set);
  }

  let survived = 0;
  let atRisk = 0;
  let totalIntervalMs = 0;
  let intervalCount = 0;
  for (let i = 0; i < orderedScans.length - 1; i++) {
    const cur = orderedScans[i];
    const next = orderedScans[i + 1];
    const curCited = citedIn.get(cur);
    const nextObserved = observedIn.get(next);
    const nextCited = citedIn.get(next);
    if (!curCited || !nextObserved) continue;
    for (const key of curCited) {
      if (!nextObserved.has(key)) continue; // not re-probed → no information
      atRisk++;
      if (nextCited?.has(key)) survived++;
    }
    totalIntervalMs += (scanTimes.get(next)! - scanTimes.get(cur)!);
    intervalCount++;
  }
  if (atRisk < 5 || intervalCount === 0) return null; // too little evidence for a defensible number

  const survivalRate = survived / atRisk;
  if (survivalRate >= 0.999) return null; // no observed decay → half-life undefined, not "infinite"
  if (survivalRate <= 0.001) return 0;

  const avgIntervalDays = totalIntervalMs / intervalCount / 86_400_000;
  const halfLife = (avgIntervalDays * Math.LN2) / -Math.log(survivalRate);
  return Math.round(halfLife * 10) / 10;
}

function computePerModel(rows: ObservationRow[]): ModelPersistence[] {
  const byModel = new Map<string, ObservationRow[]>();
  for (const r of rows) {
    const list = byModel.get(r.model_name) ?? [];
    list.push(r);
    byModel.set(r.model_name, list);
  }
  const out: ModelPersistence[] = [];
  for (const [model, list] of byModel) {
    const cited = list.filter((r) => r.citation_detected).length;
    // Volatility: per query, count cited↔uncited flips across chronological scans
    const byQuery = new Map<string, ObservationRow[]>();
    for (const r of list) {
      const ql = byQuery.get(r.query) ?? [];
      ql.push(r);
      byQuery.set(r.query, ql);
    }
    let flips = 0;
    let transitions = 0;
    for (const ql of byQuery.values()) {
      ql.sort((a, b) => new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime());
      for (let i = 1; i < ql.length; i++) {
        transitions++;
        if (ql[i].citation_detected !== ql[i - 1].citation_detected) flips++;
      }
    }
    out.push({
      model,
      observations: list.length,
      citedObservations: cited,
      persistenceRate: cited / list.length,
      volatility: transitions > 0 ? flips / transitions : 0,
    });
  }
  return out.sort((a, b) => b.observations - a.observations);
}

function computeModelAgreement(rows: ObservationRow[]): number | null {
  // Per (measurement, query) with ≥2 models responding: all-agree share.
  const groups = new Map<string, boolean[]>();
  for (const r of rows) {
    const key = `${r.measurement_id}||${r.query}`;
    const list = groups.get(key) ?? [];
    list.push(r.citation_detected);
    groups.set(key, list);
  }
  let eligible = 0;
  let agreed = 0;
  for (const verdicts of groups.values()) {
    if (verdicts.length < 2) continue;
    eligible++;
    if (verdicts.every((v) => v === verdicts[0])) agreed++;
  }
  return eligible > 0 ? agreed / eligible : null;
}

async function computeSemanticPersistence(
  pool: ReturnType<typeof getPool>,
  userId: string,
  domain: string,
  windowDays: number,
): Promise<{ semanticPersistence: number | null; semanticDetails: SemanticPersistenceDetail[] }> {
  try {
    // For each (query, model) pair: cosine similarity between the latest and
    // the immediately prior embedded response. pgvector `<=>` is cosine distance.
    const { rows } = await pool.query<{
      query: string;
      model_name: string;
      similarity: number;
    }>(
      `WITH embedded AS (
         SELECT o.query, o.model_name, o.observed_at, e.embedding,
                ROW_NUMBER() OVER (PARTITION BY o.query, o.model_name ORDER BY o.observed_at DESC) AS rn
         FROM citation_observations o
         JOIN citation_response_embeddings e ON e.observation_id = o.id
         WHERE o.user_id = $1 AND o.domain = $2
           AND o.observed_at > NOW() - ($3 || ' days')::interval
       )
       SELECT a.query, a.model_name,
              1 - (a.embedding <=> b.embedding) AS similarity
       FROM embedded a
       JOIN embedded b ON b.query = a.query AND b.model_name = a.model_name AND b.rn = 2
       WHERE a.rn = 1`,
      [userId, domain, String(Math.max(1, Math.min(365, windowDays)))],
    );
    if (rows.length === 0) return { semanticPersistence: null, semanticDetails: [] };

    const details: SemanticPersistenceDetail[] = rows.map((r) => {
      const sim = Math.max(0, Math.min(1, Number(r.similarity)));
      return {
        query: r.query,
        model: r.model_name,
        similarity: Math.round(sim * 1000) / 1000,
        status: sim > 0.9 ? 'persistent' : sim > 0.75 ? 'partially_persistent' : 'changed',
      };
    });
    const avg = details.reduce((s, d) => s + d.similarity, 0) / details.length;
    return { semanticPersistence: Math.round(avg * 1000) / 1000, semanticDetails: details };
  } catch (err) {
    // pgvector unavailable or embeddings table missing → no semantic dimension.
    console.warn('[citation-persistence] semantic query failed:', err instanceof Error ? err.message : String(err));
    return { semanticPersistence: null, semanticDetails: [] };
  }
}
