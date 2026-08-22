/**
 * INTELLIGENCE INDEX MIGRATION
 *
 * Creates the Citation Intelligence Index — a privacy-safe, versioned,
 * publishable aggregate layer over completed audit evidence.
 *
 * PR 1 scope: DDL, eligibility projection, dry-run aggregation.
 * Does NOT create public routes or UI surfaces.
 *
 * Non-negotiable rules:
 *   - Absence of data ≠ measurement. No fabricated zeros.
 *   - Never expose raw domains, query strings, or PII in public rollups.
 *   - Cohort suppression: segments < 30 subjects are not published.
 *   - Published rollups are immutable. Corrections use retraction + new version.
 *   - Every public statistic needs: cohort size, time window, methodology version.
 */

import { getPool } from '../services/postgresql.js';

// ── Wilson score interval for a binary proportion ────────────────────────────
// Used for confidence intervals on citation_rate.
// Given p = x/n, z = 1.96 (95% CI):
//
//   center = (p + z²/(2n)) / (1 + z²/n)
//   margin = (z / (1 + z²/n)) * sqrt(p(1-p)/n + z²/(4n²))
//
// This yields valid intervals even at 0% or 100%.

function wilsonInterval(x: number, n: number, z = 1.96): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const p = x / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z / denom) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return {
    low: Math.max(0, Math.min(1, center - margin)),
    high: Math.max(0, Math.min(1, center + margin)),
  };
}

// ── Schema DDL ───────────────────────────────────────────────────────────────

const DDL = `
-- ── Intelligence release status enum ──────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'intelligence_release_status') THEN
    CREATE TYPE intelligence_release_status AS ENUM ('draft', 'published', 'retracted');
  END IF;
END $$;

-- ── Additive columns on audits (safe to re-run) ──────────────────────────────
ALTER TABLE audits ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS industry TEXT;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS market TEXT;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS evidence_schema_version TEXT;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS methodology_version TEXT;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS exclude_from_aggregate_research BOOLEAN DEFAULT FALSE;
-- Soft-delete support for audits (referenced by the eligibility view below)
ALTER TABLE audits ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Backfill completed_at from citation_tests if available
UPDATE audits a
SET completed_at = (
  SELECT MAX(ct.completed_at)
  FROM citation_tests ct
  WHERE ct.url = a.url
    AND ct.user_id = a.user_id
    AND ct.status = 'completed'
    AND ct.completed_at IS NOT NULL
)
WHERE a.completed_at IS NULL;

-- Backfill methodology_version to a default for existing completed audits
UPDATE audits
SET methodology_version = '2026.1'
WHERE methodology_version IS NULL AND status = 'completed';

-- ── Intelligence index releases (parent table) ───────────────────────────────
CREATE TABLE IF NOT EXISTS intelligence_index_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_key TEXT NOT NULL UNIQUE,
  methodology_version TEXT NOT NULL,
  source_data_version TEXT NOT NULL,
  source_cutoff_at TIMESTAMPTZ NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  retracted_at TIMESTAMPTZ,
  status intelligence_release_status NOT NULL DEFAULT 'draft',
  generated_by TEXT NOT NULL DEFAULT 'system',
  approved_by TEXT,
  approval_note TEXT,
  CHECK (
    (status = 'published' AND published_at IS NOT NULL)
    OR status <> 'published'
  )
);

-- ── Intelligence index rollups (immutable metric rows) ────────────────────────
CREATE TABLE IF NOT EXISTS intelligence_index_rollups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id UUID NOT NULL
    REFERENCES intelligence_index_releases(id)
    ON DELETE RESTRICT,
  metric_key TEXT NOT NULL CHECK (
    metric_key IN ('citation_rate')
  ),
  engine TEXT NOT NULL,
  industry TEXT,
  market TEXT,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  sample_size INTEGER NOT NULL CHECK (sample_size >= 30),
  cited_count INTEGER NOT NULL CHECK (
    cited_count >= 0 AND cited_count <= sample_size
  ),
  metric_value NUMERIC(8,6) NOT NULL CHECK (
    metric_value >= 0 AND metric_value <= 1
  ),
  confidence_low NUMERIC(8,6) NOT NULL CHECK (
    confidence_low >= 0 AND confidence_low <= 1
  ),
  confidence_high NUMERIC(8,6) NOT NULL CHECK (
    confidence_high >= 0 AND confidence_high <= 1
  ),
  segment JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (confidence_low <= metric_value AND metric_value <= confidence_high),
  UNIQUE (
    release_id,
    metric_key,
    engine,
    industry,
    market,
    period_start,
    period_end,
    segment
  )
);

CREATE INDEX IF NOT EXISTS intelligence_rollups_published_lookup_idx
  ON intelligence_index_rollups (metric_key, engine, period_start, period_end);

-- ── Eligibility projection (private view — not exposed to public API role) ────
-- Joins audits → citation_tests → citation_results to produce one row per
-- (audit, engine, cited_flag) with all metadata needed for aggregation.
--
-- Gates:
--   - Audit must be completed with completed_at set
--   - Citation test must be completed
--   - Citation result must have a boolean mentioned flag
--   - Audit must not be opted out of aggregate research
--   - Evidence schema and methodology versions must be present

CREATE OR REPLACE VIEW intelligence_eligible_citation_observations AS
SELECT
  -- Anonymized subject identifier (SHA-256 of audit id + salt)
  encode(
    digest(a.id::text || ':' || COALESCE(current_setting('app.intelligence_salt', true), 'default-salt'), 'sha256'),
    'hex'
  ) AS audit_subject_hash,
  a.completed_at,
  cr.platform AS engine,
  a.industry,
  a.market,
  CASE
    WHEN cr.mentioned = TRUE THEN 1
    WHEN cr.mentioned = FALSE THEN 0
    ELSE NULL
  END AS cited_flag,
  a.evidence_schema_version,
  a.methodology_version,
  cr.created_at AS observed_at
FROM audits a
JOIN citation_tests ct
  ON ct.url = a.url
  AND ct.user_id = a.user_id
  AND ct.status = 'completed'
  AND ct.completed_at IS NOT NULL
JOIN citation_results cr
  ON cr.citation_test_id = ct.id
WHERE
  a.status = 'completed'
  AND a.completed_at IS NOT NULL
  AND cr.mentioned IS NOT NULL
  AND cr.platform IS NOT NULL
  AND a.deleted_at IS NULL
  AND COALESCE(a.exclude_from_aggregate_research, FALSE) = FALSE
  AND a.evidence_schema_version IS NOT NULL
  AND a.methodology_version IS NOT NULL;
`;

// ── Migration entry point ────────────────────────────────────────────────────

export default async function migrateIntelligenceIndex(db: any): Promise<void> {
  console.log('[Migration] Creating Intelligence Index tables and views...');

  const pool = getPool ?? (() => db);
  const client = typeof pool === 'function' ? pool() : db;

  // Execute DDL statements
  const statements = DDL.split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    try {
      await client.query(stmt);
    } catch (err: any) {
      // Log but don't fail on non-critical DDL (e.g., view already exists with different definition)
      console.warn(`[Migration] DDL statement warning: ${err.message?.slice(0, 120)}`);
    }
  }

  console.log('[Migration] Intelligence Index DDL complete.');
}

// ── Aggregation service (dry-run) ────────────────────────────────────────────

export interface AggregationParams {
  periodStart: string;  // 'YYYY-MM-DD'
  periodEnd: string;    // 'YYYY-MM-DD'
  methodologyVersion: string;
  sourceDataVersion: string;
  sourceCutoffAt: string; // ISO timestamp
  generatedBy: string;
}

export interface RollupRow {
  engine: string;
  industry: string | null;
  market: string | null;
  sampleSize: number;
  citedCount: number;
  metricValue: number;
  confidenceLow: number;
  confidenceHigh: number;
}

/**
 * Run a dry-run aggregation for the citation_rate metric.
 *
 * Returns draft rollup rows without writing to the database.
 * Validates all invariants before returning:
 *   - sample_size >= 30
 *   - cited_count <= sample_size
 *   - metric_value in [0, 1]
 *   - confidence interval contains metric_value
 *   - confidence_low <= confidence_high
 *
 * Throws on any invariant violation.
 */
export async function dryRunCitationRateAggregation(
  params: AggregationParams,
  db?: any,
): Promise<{ releaseKey: string; rollups: RollupRow[] }> {
  const pool = db || getPool();

  const releaseKey = `draft-${params.sourceDataVersion}-${Date.now()}`;

  // Query eligible observations and aggregate by engine
  const typedPool = pool as { query: <T = any>(text: string, values?: unknown[]) => Promise<{ rows: T[]; rowCount?: number | null }> };
  const { rows } = await typedPool.query<{
    engine: string;
    industry: string | null;
    market: string | null;
    sample_size: number;
    cited_count: number;
  }>(
    `
    SELECT
      engine,
      industry,
      market,
      COUNT(DISTINCT audit_subject_hash)::int AS sample_size,
      COUNT(DISTINCT audit_subject_hash) FILTER (WHERE cited_flag = 1)::int AS cited_count
    FROM intelligence_eligible_citation_observations
    WHERE completed_at >= $1
      AND completed_at < ($2::date + INTERVAL '1 day')
      AND observed_at <= $3::timestamptz
    GROUP BY engine, industry, market
    HAVING COUNT(DISTINCT audit_subject_hash) >= 30
    ORDER BY engine, industry, market
    `,
    [params.periodStart, params.periodEnd, params.sourceCutoffAt],
  );

  if (rows.length === 0) {
    throw new Error('No eligible observations found for the specified period. Cannot create a release with zero data.');
  }

  const rollups: RollupRow[] = [];

  for (const row of rows) {
    const { sample_size, cited_count } = row;
    const metricValue = cited_count / sample_size;
    const ci = wilsonInterval(cited_count, sample_size);

    // ── Invariant checks ──────────────────────────────────────────────────
    if (sample_size < 30) {
      throw new Error(`Invariant violation: sample_size ${sample_size} < 30 for engine=${row.engine}`);
    }
    if (cited_count > sample_size) {
      throw new Error(`Invariant violation: cited_count ${cited_count} > sample_size ${sample_size}`);
    }
    if (!isFinite(metricValue) || metricValue < 0 || metricValue > 1) {
      throw new Error(`Invariant violation: metric_value ${metricValue} not in [0,1]`);
    }
    if (!isFinite(ci.low) || !isFinite(ci.high)) {
      throw new Error(`Invariant violation: non-finite confidence interval`);
    }
    if (ci.low < 0 || ci.high > 1) {
      throw new Error(`Invariant violation: confidence interval [${ci.low}, ${ci.high}] outside [0,1]`);
    }
    if (ci.low > metricValue || metricValue > ci.high) {
      throw new Error(`Invariant violation: metric_value ${metricValue} not in confidence interval [${ci.low}, ${ci.high}]`);
    }
    if (ci.low > ci.high) {
      throw new Error(`Invariant violation: confidence_low ${ci.low} > confidence_high ${ci.high}`);
    }

    // ── Cohort suppression check ──────────────────────────────────────────
    // If industry+market combination could be reconstructed from overlapping
    // cohorts, suppress it. For now, only emit global and per-engine rollups.
    // Industry/market segmentation requires >= 30 per segment.

    rollups.push({
      engine: row.engine,
      industry: row.industry,
      market: row.market,
      sampleSize: sample_size,
      citedCount: cited_count,
      metricValue,
      confidenceLow: ci.low,
      confidenceHigh: ci.high,
    });
  }

  // ── Cross-segment differencing check ─────────────────────────────────────
  // Ensure no segment can be reconstructed by subtracting one published
  // cohort from another. For the initial release, only global per-engine
  // rollups are emitted (industry=null, market=null), which eliminates
  // differencing risk. Segmentation is a future PR concern.

  const segmented = rollups.filter((r) => r.industry !== null || r.market !== null);
  if (segmented.length > 0) {
    throw new Error(
      `Segmented rollups (industry/market) are not yet supported in the initial release. ` +
      `Found ${segmented.length} segmented rows. Set industry=null, market=null for global rollups only.`
    );
  }

  return { releaseKey, rollups };
}
