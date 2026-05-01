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

import { getPool } from './postgresql.js';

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

/* ── Data fetching ─────────────────────────────────────────────────────── */

/**
 * Build the Sonar Benchmark report from the visibility event ledger.
 * Aggregates citation rates by domain across all LLM probes.
 */
export async function buildSonarBenchmark(
  options: { industry?: IndustrySegment; limit?: number } = {},
): Promise<SonarBenchmarkReport> {
  const pool = getPool();
  const limit = options.limit ?? 200;

  // Pull aggregated entity-level citation stats from the ledger
  const { rows: ledgerRows } = await pool.query(`
    SELECT
      entity                              AS domain,
      COUNT(*)::int                       AS total_probes,
      SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int  AS citation_hits,
      MAX(probed_at)                      AS last_probed_at
    FROM visibility_event_ledger
    WHERE entity IS NOT NULL
      AND entity != ''
    GROUP BY entity
    ORDER BY total_probes DESC
    LIMIT $1
  `, [limit * 3]); // over-fetch, then filter by industry

  // Pull avg visibility scores from audits table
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
  const now = Date.now();
  const domainRows: DomainCitationVelocity[] = [];

  for (const row of ledgerRows) {
    const domain = String(row.domain || '').trim();
    if (!domain) continue;
    const industry = classifyDomainIndustry(domain);

    if (options.industry && industry !== options.industry) continue;

    const totalProbes = Number(row.total_probes);
    const citationHits = Number(row.citation_hits);
    const citationRate = totalProbes > 0 ? Math.round((citationHits / totalProbes) * 10000) / 100 : 0;
    const lastProbedAt = row.last_probed_at ? new Date(row.last_probed_at).toISOString() : null;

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
    });
  }

  // Sort by citation_rate desc, take top `limit`
  domainRows.sort((a, b) => b.citation_rate - a.citation_rate);
  const topDomains = domainRows.slice(0, limit);

  // Build industry summaries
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

/**
 * Get query fan-out patterns — which queries generate the most citation hits.
 * Feeds the "Sonar Query Patterns" section of the benchmark library.
 */
export async function getSonarQueryPatterns(limit = 50): Promise<SonarQueryFanOut[]> {
  const pool = getPool();

  try {
    const { rows } = await pool.query(`
      SELECT
        prompt                                                        AS query,
        SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int         AS hit_count,
        SUM(CASE WHEN NOT entity_present THEN 1 ELSE 0 END)::int     AS miss_count,
        (
          SELECT vel2.entity
          FROM visibility_event_ledger vel2
          WHERE vel2.prompt = vel.prompt
            AND vel2.entity_present = true
          GROUP BY vel2.entity
          ORDER BY COUNT(*) DESC
          LIMIT 1
        )                                                             AS top_cited_domain
      FROM visibility_event_ledger vel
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
  const pool = getPool();

  try {
    const { rows } = await pool.query(`
      SELECT
        entity                              AS domain,
        COUNT(*)::int                       AS total_probes,
        SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS citation_hits,
        MAX(probed_at)                      AS last_probed_at
      FROM visibility_event_ledger
      WHERE LOWER(entity) = LOWER($1)
      GROUP BY entity
      LIMIT 1
    `, [domain]);

    if (!rows.length) return null;
    const row = rows[0];

    const totalProbes = Number(row.total_probes);
    const citationHits = Number(row.citation_hits);
    const citationRate = totalProbes > 0 ? Math.round((citationHits / totalProbes) * 10000) / 100 : 0;
    const lastProbedAt = row.last_probed_at ? new Date(row.last_probed_at).toISOString() : null;
    const windowDays = lastProbedAt
      ? Math.max(1, (Date.now() - new Date(lastProbedAt).getTime()) / (1000 * 86400))
      : 30;

    const { rows: auditRows } = await pool.query(
      `SELECT AVG(visibility_score)::float AS avg_score FROM audits WHERE LOWER(url) LIKE $1`,
      [`%${domain.toLowerCase()}%`],
    );

    return {
      domain: row.domain,
      industry: classifyDomainIndustry(row.domain),
      citation_hits: citationHits,
      total_probes: totalProbes,
      citation_rate: citationRate,
      last_probed_at: lastProbedAt,
      avg_visibility_score: Math.round(Number(auditRows[0]?.avg_score || 0) * 100) / 100,
      velocity_per_day: Math.round((citationHits / windowDays) * 100) / 100,
    };
  } catch {
    return null;
  }
}
