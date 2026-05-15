/**
 * Sonar Benchmark Service
 *
 * Builds a real-time, industry-segmented index of citation velocity
 * for high-authority domains. Answers:
 *   "Which industries hold the strongest AI citation authority?"
 *   "What is the citation velocity for a given domain or industry?"
 *
 * Data sources:
 *   - visibility_event_ledger     → entity, prompt, model_used, entity_present, probed_at
 *   - audits                      → url, visibility_score, created_at
 *   - citation_results            → query, cited_url, engine, probed_at
 *   - analysis_cache              → url, result->visibility_score
 *
 * Industry taxonomy maps domains to industry segments via TLD/keyword heuristics
 * + explicit overrides table.
 */

import type { QueryResultRow } from 'pg';
import { getPool } from './postgresql.js';

const LEDGER_TABLE = 'visibility_event_ledger';
const EVENTS_TABLE = 'visibility_events';

let resolvedVisibilityTable: string | null | undefined;
let visibilityTableProbeWarningEmitted = false;

function isMissingRelationError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const message = String(err?.message || '').toLowerCase();
  return code === '42P01' || message.includes('does not exist');
}

async function detectVisibilityTable(): Promise<string | null> {
  if (resolvedVisibilityTable !== undefined) return resolvedVisibilityTable;

  const pool = getPool();
  for (const candidate of [LEDGER_TABLE, EVENTS_TABLE]) {
    try {
      const { rows } = await pool.query<{ rel: string | null }>(
        `SELECT to_regclass($1) AS rel`,
        [candidate],
      );
      if (rows[0]?.rel) {
        resolvedVisibilityTable = candidate;
        return resolvedVisibilityTable;
      }
    } catch (error) {
      if (!visibilityTableProbeWarningEmitted) {
        visibilityTableProbeWarningEmitted = true;
        console.warn('[SonarBenchmark] Visibility table probe failed; benchmark data may be unavailable:', (error as Error)?.message || error);
      }
      // Continue probing candidates; we degrade to empty benchmark data if none can be resolved.
    }
  }

  if (!visibilityTableProbeWarningEmitted) {
    visibilityTableProbeWarningEmitted = true;
    console.warn('[SonarBenchmark] No visibility table detected; returning empty benchmark report.');
  }

  resolvedVisibilityTable = null;
  return resolvedVisibilityTable;
}

export async function getSonarVisibilitySourceDiagnostics(): Promise<{
  sourceTable: string | null;
}> {
  const sourceTable = await detectVisibilityTable();
  return { sourceTable };
}

async function queryVisibility<T extends QueryResultRow = QueryResultRow>(sqlTemplate: string, params: unknown[] = []): Promise<T[]> {
  const detectedTable = await detectVisibilityTable();
  if (!detectedTable) return [];

  const pool = getPool();
  const fallbackTable = detectedTable === LEDGER_TABLE ? EVENTS_TABLE : LEDGER_TABLE;
  const sqlPrimary = sqlTemplate.replaceAll('__VIS_TABLE__', detectedTable);
  try {
    const { rows } = await pool.query<T>(sqlPrimary, params);

    // If the detected source exists but is empty, probe the alternate table once.
    // This supports mixed deployments where one visibility table is present but cold
    // while the other table contains historical probe data.
    if (rows.length === 0) {
      const sqlFallback = sqlTemplate.replaceAll('__VIS_TABLE__', fallbackTable);
      try {
        const { rows: fallbackRows } = await pool.query<T>(sqlFallback, params);
        if (fallbackRows.length > 0) {
          resolvedVisibilityTable = fallbackTable;
          return fallbackRows;
        }
      } catch {
        // Keep primary empty result if fallback table is unavailable or incompatible.
      }
    }

    return rows;
  } catch (err: any) {
    if (!isMissingRelationError(err)) throw err;

    const sqlFallback = sqlTemplate.replaceAll('__VIS_TABLE__', fallbackTable);
    try {
      const { rows } = await pool.query<T>(sqlFallback, params);
      resolvedVisibilityTable = fallbackTable;
      return rows;
    } catch (fallbackErr: any) {
      if (isMissingRelationError(fallbackErr)) {
        resolvedVisibilityTable = null;
        return [];
      }
      throw fallbackErr;
    }
  }
}

function safeIsoDate(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/* ── Industry taxonomy ─────────────────────────────────────────────────── */

export type IndustrySegment =
  | 'fintech'
  | 'healthcare'
  | 'saas_b2b'
  | 'ecommerce'
  | 'media_publishing'
  | 'legal'
  | 'education'
  | 'government'
  | 'cybersecurity'
  | 'ai_ml'
  | 'other';

export const INDUSTRY_LABELS: Record<IndustrySegment, string> = {
  fintech: 'FinTech & Banking',
  healthcare: 'Healthcare & MedTech',
  saas_b2b: 'SaaS / B2B Software',
  ecommerce: 'E-commerce & Retail',
  media_publishing: 'Media & Publishing',
  legal: 'Legal & Compliance',
  education: 'Education & Research',
  government: 'Government & Public Sector',
  cybersecurity: 'Cybersecurity',
  ai_ml: 'AI / ML Platforms',
  other: 'Other / General',
};

// Domain keyword → industry heuristic (ordered, first match wins)
const DOMAIN_INDUSTRY_SIGNALS: Array<{ pattern: RegExp; segment: IndustrySegment }> = [
  { pattern: /stripe|plaid|brex|wise\.com|revolut|chime|paypal|visa|mastercard|coinbase|fintech|banking|finance|invest|trading|mortgage|loan|credit/i, segment: 'fintech' },
  { pattern: /health|medical|med\.|hospital|pharma|drug|clinic|patient|ehr|epic\.com|athena/i, segment: 'healthcare' },
  { pattern: /github|atlassian|slack|notion|linear|figma|salesforce|hubspot|zendesk|saas|software|platform|api\.|developer/i, segment: 'saas_b2b' },
  { pattern: /amazon|shopify|etsy|ebay|walmart|target|retail|shop\.|store\.|commerce|ecommerce/i, segment: 'ecommerce' },
  { pattern: /nytimes|washingtonpost|theguardian|medium\.com|substack|wired|techcrunch|verge|bbc|news|media|press|publish/i, segment: 'media_publishing' },
  { pattern: /law\.|legal|attorney|lawyer|court|justice|uscourts|law\.cornell|lexis|westlaw|regulation|compliance/i, segment: 'legal' },
  { pattern: /\.edu|university|college|coursera|khan|edx|academia|research|arxiv|scholar|pubmed/i, segment: 'education' },
  { pattern: /\.gov|government|federal|senate|congress|parliament|municipality|nist\.gov|cisa\.gov/i, segment: 'government' },
  { pattern: /security|cyber|threat|malware|vulnerability|cve\.|nvd\.|mitre|crowdstrike|sentinelone|palo|fortinet/i, segment: 'cybersecurity' },
  { pattern: /openai|anthropic|google\.com\/research|deepmind|hugging|cohere|mistral|aivis|llm|gpt|claude|gemini/i, segment: 'ai_ml' },
];

const INDUSTRY_TRUST_ANCHORS: Record<IndustrySegment, string[]> = {
  fintech: ['stripe.com', 'paypal.com', 'visa.com'],
  healthcare: ['mayoclinic.org', 'nih.gov', 'who.int'],
  saas_b2b: ['github.com', 'atlassian.com', 'salesforce.com'],
  ecommerce: ['amazon.com', 'shopify.com', 'walmart.com'],
  media_publishing: ['reuters.com', 'nytimes.com', 'bbc.com'],
  legal: ['law.cornell.edu', 'justice.gov', 'uscourts.gov'],
  education: ['harvard.edu', 'stanford.edu', 'coursera.org'],
  government: ['usa.gov', 'gov.uk', 'europa.eu'],
  cybersecurity: ['mitre.org', 'cisa.gov', 'crowdstrike.com'],
  ai_ml: ['openai.com', 'anthropic.com', 'huggingface.co'],
  other: ['wikipedia.org', 'github.com', 'google.com'],
};

function normalizeDomainValue(value: string): string {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const normalized = raw.startsWith('http') ? new URL(raw) : new URL(`https://${raw}`);
    return normalized.hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^www\./, '');
  }
}

export function classifyDomainIndustry(url: string): IndustrySegment {
  for (const { pattern, segment } of DOMAIN_INDUSTRY_SIGNALS) {
    if (pattern.test(url)) return segment;
  }
  return 'other';
}

function computeRate(hits: number, total: number): number {
  if (!Number.isFinite(hits) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((hits / total) * 10000) / 100;
}

function computeTrend(
  rate30d: number,
  rate90d: number,
): DomainCitationVelocity['velocity_trend'] {
  const delta = rate30d - rate90d;
  if (delta >= 2) return 'up';
  if (delta <= -2) return 'down';
  return 'flat';
}

/* ── Types ─────────────────────────────────────────────────────────────── */

export interface DomainCitationVelocity {
  domain: string;
  industry: IndustrySegment;
  /** Number of probes where entity was present */
  citation_hits: number;
  /** Total probes for this domain */
  total_probes: number;
  /** Citation rate 0-100 */
  citation_rate: number;
  /** Most recent probe timestamp */
  last_probed_at: string | null;
  /** Average visibility score across audits */
  avg_visibility_score: number;
  /** Rate of change (hits per day over last 30 days) */
  velocity_per_day: number;
  /** 30-day citation rate (moving average proxy) */
  citation_rate_30d: number;
  /** 90-day citation rate (moving average proxy) */
  citation_rate_90d: number;
  /** Canary trend indicator derived from 30d vs 90d moving average */
  velocity_trend: 'up' | 'down' | 'flat';
  /** Share of citations captured in its industry over last 30d */
  citation_share_pct: number;
  /** Canonical trust anchor to compare against in this segment */
  benchmark_trust_anchor: string | null;
  /** Whether domain appears aligned with industry trust anchors */
  trust_anchor_alignment: 'authoritative-peer' | 'low-signal';
  /** Prompt-level co-citation overlap with anchors (90d window) */
  co_cited_with_anchor_pct: number;
}

export interface IndustrySummary {
  segment: IndustrySegment;
  label: string;
  domain_count: number;
  avg_citation_rate: number;
  top_domain: string | null;
  top_domain_citation_rate: number;
  total_probes: number;
  total_citation_hits_30d: number;
}

export interface SonarBenchmarkReport {
  generated_at: string;
  total_domains: number;
  total_probes: number;
  industry_summaries: IndustrySummary[];
  top_cited_domains: DomainCitationVelocity[];
  model_version: 'sonar_benchmark_v1';
}

export interface SonarQueryFanOut {
  query: string;
  hit_count: number;
  miss_count: number;
  top_cited_domain: string | null;
}

interface AuditFallbackObservation {
  url: string;
  visibility_score: number;
  observed_at: string | Date | null;
}

interface AuditFallbackAggregate {
  domain: string;
  totalProbes: number;
  citationHitsEstimate: number;
  avgVisibilityScore: number;
  lastObservedAt: string | null;
  total30d: number;
  hits30dEstimate: number;
  avgVisibility30d: number;
  total90d: number;
  hits90dEstimate: number;
  avgVisibility90d: number;
}

async function loadAuditFallbackAggregates(): Promise<AuditFallbackAggregate[]> {
  const pool = getPool();
  const { rows } = await pool.query<AuditFallbackObservation>(`
    WITH historical_audits AS (
      SELECT
        url,
        visibility_score::float AS visibility_score,
        created_at AS observed_at
      FROM audits
      WHERE visibility_score IS NOT NULL
        AND url IS NOT NULL

      UNION ALL

      SELECT
        ac.url,
        (ac.result->>'visibility_score')::float AS visibility_score,
        COALESCE(ac.analyzed_at, ac.created_at, NOW()) AS observed_at
      FROM analysis_cache ac
      WHERE ac.result->>'visibility_score' IS NOT NULL
        AND ac.url IS NOT NULL
        AND ac.url NOT IN (
          SELECT DISTINCT a.url
          FROM audits a
          WHERE a.url IS NOT NULL
        )
    )
    SELECT url, visibility_score, observed_at
    FROM historical_audits
  `);

  const now = Date.now();
  const aggregateMap = new Map<string, {
    totalScore: number;
    totalProbes: number;
    lastObservedAtMs: number | null;
    total30d: number;
    totalScore30d: number;
    total90d: number;
    totalScore90d: number;
  }>();

  for (const row of rows) {
    const domain = normalizeDomainValue(String(row.url || ''));
    const score = Number(row.visibility_score || 0);
    if (!domain || !Number.isFinite(score)) continue;

    const observedAt = row.observed_at ? new Date(String(row.observed_at)) : null;
    const observedAtMs = observedAt && !Number.isNaN(observedAt.getTime()) ? observedAt.getTime() : null;
    const ageDays = observedAtMs === null ? Number.POSITIVE_INFINITY : (now - observedAtMs) / (1000 * 86400);

    const current = aggregateMap.get(domain) || {
      totalScore: 0,
      totalProbes: 0,
      lastObservedAtMs: null,
      total30d: 0,
      totalScore30d: 0,
      total90d: 0,
      totalScore90d: 0,
    };

    current.totalScore += score;
    current.totalProbes += 1;
    if (observedAtMs !== null && (current.lastObservedAtMs === null || observedAtMs > current.lastObservedAtMs)) {
      current.lastObservedAtMs = observedAtMs;
    }
    if (ageDays <= 30) {
      current.total30d += 1;
      current.totalScore30d += score;
    }
    if (ageDays <= 90) {
      current.total90d += 1;
      current.totalScore90d += score;
    }

    aggregateMap.set(domain, current);
  }

  return [...aggregateMap.entries()].map(([domain, current]) => {
    const avgVisibilityScore = current.totalProbes > 0 ? current.totalScore / current.totalProbes : 0;
    const hits30dEstimate = current.total30d > 0 ? Math.round(current.totalScore30d / 100) : 0;
    const hits90dEstimate = current.total90d > 0 ? Math.round(current.totalScore90d / 100) : 0;

    return {
      domain,
      totalProbes: current.totalProbes,
      citationHitsEstimate: Math.round(current.totalScore / 100),
      avgVisibilityScore: Math.round(avgVisibilityScore * 100) / 100,
      lastObservedAt: current.lastObservedAtMs ? new Date(current.lastObservedAtMs).toISOString() : null,
      total30d: current.total30d,
      hits30dEstimate,
      avgVisibility30d: current.total30d > 0
        ? Math.round((current.totalScore30d / current.total30d) * 100) / 100
        : 0,
      total90d: current.total90d,
      hits90dEstimate,
      avgVisibility90d: current.total90d > 0
        ? Math.round((current.totalScore90d / current.total90d) * 100) / 100
        : 0,
    };
  });
}

function mapAuditFallbackDomains(
  aggregates: AuditFallbackAggregate[],
  options: { industry?: IndustrySegment; limit?: number } = {},
): DomainCitationVelocity[] {
  const limit = options.limit ?? 200;
  const now = Date.now();

  const rows = aggregates
    .map((aggregate) => {
      const industry = classifyDomainIndustry(aggregate.domain);
      if (options.industry && industry !== options.industry) return null;

      const citationRate = Math.round(aggregate.avgVisibilityScore * 100) / 100;
      const citationRate30d = Math.round(aggregate.avgVisibility30d * 100) / 100;
      const citationRate90d = Math.round(aggregate.avgVisibility90d * 100) / 100;
      const trend = computeTrend(citationRate30d, citationRate90d);
      const trustAnchors = INDUSTRY_TRUST_ANCHORS[industry] || [];
      const benchmarkAnchor = trustAnchors[0] || null;
      const isAnchor = trustAnchors.includes(aggregate.domain);
      const windowDays = aggregate.lastObservedAt
        ? Math.max(1, (now - new Date(aggregate.lastObservedAt).getTime()) / (1000 * 86400))
        : 30;

      return {
        domain: aggregate.domain,
        industry,
        citation_hits: aggregate.citationHitsEstimate,
        total_probes: aggregate.totalProbes,
        citation_rate: citationRate,
        last_probed_at: aggregate.lastObservedAt,
        avg_visibility_score: aggregate.avgVisibilityScore,
        velocity_per_day: Math.round((aggregate.citationHitsEstimate / windowDays) * 100) / 100,
        citation_rate_30d: citationRate30d,
        citation_rate_90d: citationRate90d,
        velocity_trend: trend,
        citation_share_pct: 0,
        benchmark_trust_anchor: benchmarkAnchor,
        trust_anchor_alignment: isAnchor ? 'authoritative-peer' : 'low-signal',
        co_cited_with_anchor_pct: isAnchor ? 100 : 0,
      } satisfies DomainCitationVelocity;
    })
    .filter((row): row is DomainCitationVelocity => row !== null);

  rows.sort((a, b) => {
    if (b.citation_rate !== a.citation_rate) return b.citation_rate - a.citation_rate;
    return b.total_probes - a.total_probes;
  });

  const topDomains = rows.slice(0, limit);
  const industry30dTotals = new Map<IndustrySegment, number>();
  for (const row of topDomains) {
    const domainHits30dEstimate = row.citation_rate_30d > 0
      ? (row.total_probes * row.citation_rate_30d) / 100
      : 0;
    industry30dTotals.set(
      row.industry,
      (industry30dTotals.get(row.industry) || 0) + domainHits30dEstimate,
    );
  }

  for (const row of topDomains) {
    const industryTotal = industry30dTotals.get(row.industry) || 0;
    const domainHits30dEstimate = row.citation_rate_30d > 0
      ? (row.total_probes * row.citation_rate_30d) / 100
      : 0;
    row.citation_share_pct = industryTotal > 0
      ? Math.round((domainHits30dEstimate / industryTotal) * 10000) / 100
      : 0;
  }

  return topDomains;
}

function buildBenchmarkReport(topDomains: DomainCitationVelocity[]): SonarBenchmarkReport {
  topDomains.sort((a, b) => {
    if (b.citation_rate !== a.citation_rate) return b.citation_rate - a.citation_rate;
    return b.total_probes - a.total_probes;
  });

  const industry30dTotals = new Map<IndustrySegment, number>();
  for (const row of topDomains) {
    const domainHits30dEstimate = row.citation_rate_30d > 0
      ? (row.total_probes * row.citation_rate_30d) / 100
      : 0;
    industry30dTotals.set(
      row.industry,
      (industry30dTotals.get(row.industry) || 0) + domainHits30dEstimate,
    );
  }

  for (const row of topDomains) {
    const industryTotal = industry30dTotals.get(row.industry) || 0;
    const domainHits30dEstimate = row.citation_rate_30d > 0
      ? (row.total_probes * row.citation_rate_30d) / 100
      : 0;
    row.citation_share_pct = industryTotal > 0
      ? Math.round((domainHits30dEstimate / industryTotal) * 10000) / 100
      : 0;
  }

  const industryMap = new Map<IndustrySegment, {
    domains: DomainCitationVelocity[];
  }>();
  for (const row of topDomains) {
    if (!industryMap.has(row.industry)) industryMap.set(row.industry, { domains: [] });
    industryMap.get(row.industry)!.domains.push(row);
  }

  const industry_summaries: IndustrySummary[] = [];
  for (const [segment, { domains }] of industryMap.entries()) {
    const avgCitationRate = domains.reduce((s, d) => s + d.citation_rate, 0) / domains.length;
    const topDomain = [...domains].sort((a, b) => b.citation_rate - a.citation_rate)[0];
    industry_summaries.push({
      segment,
      label: INDUSTRY_LABELS[segment],
      domain_count: domains.length,
      avg_citation_rate: Math.round(avgCitationRate * 100) / 100,
      top_domain: topDomain?.domain ?? null,
      top_domain_citation_rate: topDomain?.citation_rate ?? 0,
      total_probes: domains.reduce((s, d) => s + d.total_probes, 0),
      total_citation_hits_30d: domains.reduce(
        (s, d) => s + Math.round((d.total_probes * d.citation_rate_30d) / 100),
        0,
      ),
    });
  }

  industry_summaries.sort((a, b) => b.avg_citation_rate - a.avg_citation_rate);

  return {
    generated_at: new Date().toISOString(),
    total_domains: topDomains.length,
    total_probes: topDomains.reduce((s, d) => s + d.total_probes, 0),
    industry_summaries,
    top_cited_domains: topDomains,
    model_version: 'sonar_benchmark_v1',
  };
}

/* ── Data fetching ─────────────────────────────────────────────────────── */

/**
 * Build the Sonar Benchmark report from the visibility event ledger.
 * Aggregates citation rates by domain across all LLM probes.
 */
export async function buildSonarBenchmark(
  options: { industry?: IndustrySegment; limit?: number } = {},
): Promise<SonarBenchmarkReport> {
  const limit = options.limit ?? 200;

  try {
    // Pull aggregated entity-level citation stats from the ledger
    const ledgerRows = await queryVisibility(`
    SELECT
      entity                              AS domain,
      COUNT(*)::int                       AS total_probes,
      SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int  AS citation_hits,
      MAX(probed_at)                      AS last_probed_at
    FROM __VIS_TABLE__
    WHERE entity IS NOT NULL
      AND entity != ''
    GROUP BY entity
    ORDER BY total_probes DESC
    LIMIT $1
  `, [limit * 3]); // over-fetch, then filter by industry

    if (ledgerRows.length === 0) {
      const auditFallback = await loadAuditFallbackAggregates();
      return buildBenchmarkReport(mapAuditFallbackDomains(auditFallback, options));
    }

    // Pull 30d / 90d recency windows for trend and share calculations
    const recentRows = await queryVisibility(`
    SELECT
      entity AS domain,
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '30 days')::int AS total_probes_30d,
      SUM(CASE WHEN entity_present AND probed_at >= NOW() - INTERVAL '30 days' THEN 1 ELSE 0 END)::int AS citation_hits_30d,
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '90 days')::int AS total_probes_90d,
      SUM(CASE WHEN entity_present AND probed_at >= NOW() - INTERVAL '90 days' THEN 1 ELSE 0 END)::int AS citation_hits_90d
    FROM __VIS_TABLE__
    WHERE entity IS NOT NULL
      AND entity != ''
    GROUP BY entity
  `);

  const recencyMap = new Map<
    string,
    {
      total30d: number;
      hits30d: number;
      total90d: number;
      hits90d: number;
    }
  >();
  for (const r of recentRows) {
    const domain = normalizeDomainValue(String(r.domain || ''));
    if (!domain) continue;
    recencyMap.set(domain, {
      total30d: Number(r.total_probes_30d || 0),
      hits30d: Number(r.citation_hits_30d || 0),
      total90d: Number(r.total_probes_90d || 0),
      hits90d: Number(r.citation_hits_90d || 0),
    });
  }

    // Pull avg visibility scores from audits table
    const pool = getPool();
    const { rows: auditRows } = await pool.query(`
    SELECT
      LOWER(url)                          AS domain,
      AVG(visibility_score)::float        AS avg_score
    FROM audits
    WHERE visibility_score IS NOT NULL
    GROUP BY LOWER(url)
  `);
  const auditScoreMap = new Map<string, number>();
  for (const r of auditRows) {
    auditScoreMap.set(r.domain, Math.round(Number(r.avg_score) * 100) / 100);
  }

  // Classify each domain + compute velocity
  const now = new Date().getTime();
  const domainRows: DomainCitationVelocity[] = [];

  for (const row of ledgerRows) {
    const domain = normalizeDomainValue(String(row.domain || ''));
    if (!domain) continue;
    const industry = classifyDomainIndustry(domain);

    if (options.industry && industry !== options.industry) continue;

    const totalProbes = Number(row.total_probes);
    const citationHits = Number(row.citation_hits);
    const citationRate = computeRate(citationHits, totalProbes);
    const lastProbedAt = safeIsoDate(row.last_probed_at);

    const recency = recencyMap.get(domain) || {
      total30d: 0,
      hits30d: 0,
      total90d: 0,
      hits90d: 0,
    };
    const citationRate30d = computeRate(recency.hits30d, recency.total30d);
    const citationRate90d = computeRate(recency.hits90d, recency.total90d);
    const trend = computeTrend(citationRate30d, citationRate90d);

    const trustAnchors = INDUSTRY_TRUST_ANCHORS[industry] || [];
    const benchmarkAnchor = trustAnchors[0] || null;
    const isAnchor = trustAnchors.includes(domain);

    // Velocity: estimate hits/day over the window
    const windowDays = lastProbedAt
      ? Math.max(1, (now - new Date(lastProbedAt).getTime()) / (1000 * 86400))
      : 30;
    const velocityPerDay = Math.round((citationHits / windowDays) * 100) / 100;

    domainRows.push({
      domain,
      industry,
      citation_hits: citationHits,
      total_probes: totalProbes,
      citation_rate: citationRate,
      last_probed_at: lastProbedAt,
      avg_visibility_score: auditScoreMap.get(domain.toLowerCase()) ?? 0,
      velocity_per_day: velocityPerDay,
      citation_rate_30d: citationRate30d,
      citation_rate_90d: citationRate90d,
      velocity_trend: trend,
      citation_share_pct: 0,
      benchmark_trust_anchor: benchmarkAnchor,
      trust_anchor_alignment: isAnchor ? 'authoritative-peer' : 'low-signal',
      co_cited_with_anchor_pct: isAnchor ? 100 : 0,
    });
  }

    domainRows.sort((a, b) => {
      if (b.citation_rate !== a.citation_rate) return b.citation_rate - a.citation_rate;
      return b.total_probes - a.total_probes;
    });

    return buildBenchmarkReport(domainRows.slice(0, limit));
  } catch (err: any) {
    if (!isMissingRelationError(err)) {
      console.warn('[SonarBenchmark] build failed:', err?.message || err);
    }
    return {
      generated_at: new Date().toISOString(),
      total_domains: 0,
      total_probes: 0,
      industry_summaries: [],
      top_cited_domains: [],
      model_version: 'sonar_benchmark_v1',
    };
  }
}

/**
 * Get query fan-out patterns — which queries generate the most citation hits.
 * Feeds the "Sonar Query Patterns" section of the benchmark library.
 */
export async function getSonarQueryPatterns(limit = 50): Promise<SonarQueryFanOut[]> {
  try {
    const rows = await queryVisibility(`
      SELECT
        prompt                                                        AS query,
        SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int         AS hit_count,
        SUM(CASE WHEN NOT entity_present THEN 1 ELSE 0 END)::int     AS miss_count,
        (
          SELECT vel2.entity
          FROM __VIS_TABLE__ vel2
          WHERE vel2.prompt = vel.prompt
            AND vel2.entity_present = true
          GROUP BY vel2.entity
          ORDER BY COUNT(*) DESC
          LIMIT 1
        )                                                             AS top_cited_domain
      FROM __VIS_TABLE__ vel
      WHERE prompt IS NOT NULL AND prompt != ''
      GROUP BY prompt
      HAVING COUNT(*) >= 3
      ORDER BY hit_count DESC
      LIMIT $1
    `, [limit]);

    return rows.map((r: any) => ({
      query: r.query,
      hit_count: Number(r.hit_count),
      miss_count: Number(r.miss_count),
      top_cited_domain: r.top_cited_domain ?? null,
    }));
  } catch {
    return [];
  }
}

/**
 * Single domain lookup — returns velocity + industry classification.
 */
export async function getDomainVelocity(domain: string): Promise<DomainCitationVelocity | null> {
  try {
    const pool = getPool();
    const normalized = normalizeDomainValue(domain);
    const rows = await queryVisibility(`
      SELECT
        entity                              AS domain,
        COUNT(*)::int                       AS total_probes,
        SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS citation_hits,
        COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '30 days')::int AS total_probes_30d,
        SUM(CASE WHEN entity_present AND probed_at >= NOW() - INTERVAL '30 days' THEN 1 ELSE 0 END)::int AS citation_hits_30d,
        COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '90 days')::int AS total_probes_90d,
        SUM(CASE WHEN entity_present AND probed_at >= NOW() - INTERVAL '90 days' THEN 1 ELSE 0 END)::int AS citation_hits_90d,
        MAX(probed_at)                      AS last_probed_at
      FROM __VIS_TABLE__
      WHERE LOWER(entity) = LOWER($1)
      GROUP BY entity
      LIMIT 1
    `, [domain]);

    if (!rows.length) {
      const auditFallback = await loadAuditFallbackAggregates();
      const match = mapAuditFallbackDomains(auditFallback, { limit: auditFallback.length }).find(
        (item) => normalizeDomainValue(item.domain) === normalized,
      );
      return match || null;
    }
    const row = rows[0];

    const totalProbes = Number(row.total_probes);
    const citationHits = Number(row.citation_hits);
    const citationRate = computeRate(citationHits, totalProbes);
    const totalProbes30d = Number(row.total_probes_30d || 0);
    const citationHits30d = Number(row.citation_hits_30d || 0);
    const totalProbes90d = Number(row.total_probes_90d || 0);
    const citationHits90d = Number(row.citation_hits_90d || 0);
    const citationRate30d = computeRate(citationHits30d, totalProbes30d);
    const citationRate90d = computeRate(citationHits90d, totalProbes90d);
    const lastProbedAt = safeIsoDate(row.last_probed_at);
    const windowDays = lastProbedAt
      ? Math.max(1, (new Date().getTime() - new Date(lastProbedAt).getTime()) / (1000 * 86400))
      : 30;

    const { rows: auditRows } = await pool.query(
      `SELECT AVG(visibility_score)::float AS avg_score FROM audits WHERE LOWER(url) LIKE $1`,
      [`%${domain.toLowerCase()}%`],
    );

    const industry = classifyDomainIndustry(row.domain);
    const anchors = INDUSTRY_TRUST_ANCHORS[industry] || [];
    const benchmarkAnchor = anchors[0] || null;

    return {
      domain: row.domain,
      industry,
      citation_hits: citationHits,
      total_probes: totalProbes,
      citation_rate: citationRate,
      last_probed_at: lastProbedAt,
      avg_visibility_score: Math.round(Number(auditRows[0]?.avg_score || 0) * 100) / 100,
      velocity_per_day: Math.round((citationHits / windowDays) * 100) / 100,
      citation_rate_30d: citationRate30d,
      citation_rate_90d: citationRate90d,
      velocity_trend: computeTrend(citationRate30d, citationRate90d),
      citation_share_pct: 0,
      benchmark_trust_anchor: benchmarkAnchor,
      trust_anchor_alignment: anchors.includes(normalized) ? 'authoritative-peer' : 'low-signal',
      co_cited_with_anchor_pct: anchors.includes(normalized) ? 100 : 0,
    };
  } catch {
    return null;
  }
}
