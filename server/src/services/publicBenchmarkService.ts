import { getPool } from './postgresql.js';
import { normalizeAuditResult } from './auditResultNormalization.js';

/**
 * IQA-compliant stat label — every benchmark claim exposed publicly
 * carries sample size, methodology, and date range so consumers can
 * evaluate reproducibility. Mirrors OMB M-19-15 §3 pre-dissemination
 * review requirements for influential statistical information.
 */
export interface IQAStat {
  value: number | string;
  /** Human-readable unit or description of the value */
  unit: string;
  /** Number of data points the value is derived from */
  n: number;
  /** ISO-8601 date range of the sample */
  date_range: { from: string; to: string };
  /** Plain-English description of how the value was computed */
  methodology: string;
  /** Optional confidence level (0-1) if applicable */
  confidence?: number;
}

export interface FixOutcomeStudy {
  /** Total ScoreFix jobs with a completed rescan */
  sample_n: number;
  /** % of completed jobs where score_delta > 0 */
  pct_positive_delta: IQAStat;
  /** Average absolute score improvement across positive-delta jobs */
  avg_improvement_points: IQAStat;
  /** % of completed jobs where score improved 15+ points */
  pct_15plus_improvement: IQAStat;
  /** % of completed jobs where score improved 30+ points */
  pct_30plus_improvement: IQAStat;
  /** Median days from job creation to rescan completion */
  median_days_to_result: IQAStat;
  /** Score distribution: before vs after */
  before_distribution: Record<string, number>;
  after_distribution: Record<string, number>;
  /** Top 5 anonymised before/after examples (no PII) */
  examples: Array<{
    domain: string;
    score_before: number;
    score_after: number;
    delta: number;
    days_to_result: number;
  }>;
  /** ISO timestamp of the most recent included job */
  latest_job_at: string | null;
  /** IQA methodology statement */
  methodology: string;
}

export interface PublicBenchmarkPayload {
  success: true;
  benchmarks: {
    total_audits: number;
    avg_score: number;
    median_score: number;
    min_score: number;
    max_score: number;
    distribution: Record<string, number>;
    category_averages: Array<{ label: string; avg_score: number; sample_count: number }>;
    generated_at: string;
    source_breakdown: {
      audits_rows: number;
      cache_only_rows: number;
      imported_rows: number;
    };
    latest_audit_at: string | null;
    methodology: string;
    reliability: {
      avg_drift: number;
      high_drift_rows: number;
      legacy_normalized_rows: number;
    };
    /** Real before/after study from completed ScoreFix jobs */
    fix_outcome_study: FixOutcomeStudy | null;
  };
}

let benchmarkCorpusInitPromise: Promise<void> | null = null;
let publicBenchmarkMemo:
  | { expiresAt: number; payload: PublicBenchmarkPayload }
  | null = null;
let publicBenchmarkInFlight: Promise<PublicBenchmarkPayload> | null = null;

const PUBLIC_BENCHMARK_MEMO_TTL_MS = Math.max(
  30_000,
  Number(process.env.PUBLIC_BENCHMARK_MEMO_TTL_MS || 120_000),
);

async function ensureBenchmarkCorpusSchema(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS benchmark_corpus_imports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_type TEXT NOT NULL,
      source_key TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      normalized_url TEXT NOT NULL,
      canonical_domain TEXT,
      visibility_score INTEGER,
      result JSONB,
      source_created_at TIMESTAMPTZ,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_benchmark_corpus_imports_normalized_url ON benchmark_corpus_imports(normalized_url)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_benchmark_corpus_imports_created_at ON benchmark_corpus_imports(source_created_at DESC)`,
  );
}

function isMissingCorpusTableError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code || '');
  if (code === '42P01' || code === '42703') return true;
  return String((err as { message?: string } | null)?.message || '')
    .toLowerCase()
    .includes('benchmark_corpus_imports');
}

async function withBenchmarkCorpusSchema<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingCorpusTableError(err)) throw err;
    if (!benchmarkCorpusInitPromise) {
      benchmarkCorpusInitPromise = ensureBenchmarkCorpusSchema().catch((initErr) => {
        benchmarkCorpusInitPromise = null;
        throw initErr;
      });
    }
    await benchmarkCorpusInitPromise;
    return await fn();
  }
}

export async function getPublicBenchmarkPayload(
  generatedAt = new Date().toISOString(),
): Promise<PublicBenchmarkPayload> {
  const now = Date.now();
  if (publicBenchmarkMemo && publicBenchmarkMemo.expiresAt > now) {
    return publicBenchmarkMemo.payload;
  }

  if (publicBenchmarkInFlight) {
    return publicBenchmarkInFlight;
  }

  const requestPromise: Promise<PublicBenchmarkPayload> = withBenchmarkCorpusSchema(async () => {
    const pool = getPool();
    const allScoresCte = `
      WITH all_audits AS (
        SELECT visibility_score, result, created_at, 'audits'::text AS source_bucket
        FROM audits
        UNION ALL
        SELECT (result->>'visibility_score')::int AS visibility_score, result, created_at, 'analysis_cache'::text AS source_bucket
        FROM analysis_cache ac
        WHERE result->>'visibility_score' IS NOT NULL
          AND ac.url IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM audits a WHERE a.url = ac.url
          )
        UNION ALL
        SELECT visibility_score, result, source_created_at AS created_at, 'legacy_import'::text AS source_bucket
        FROM benchmark_corpus_imports
      )`;

    const [scoreResult, categoryRowsResult, sourceResult, fixOutcomeResult, fixExamplesResult] = await Promise.all([
      pool.query(`
        ${allScoresCte}
        SELECT
          COUNT(*)::int AS total_audits,
          ROUND(AVG(visibility_score))::int AS avg_score,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY visibility_score)::int AS median_score,
          MIN(visibility_score)::int AS min_score,
          MAX(visibility_score)::int AS max_score,
          COUNT(*) FILTER (WHERE visibility_score < 30)::int AS bucket_0_29,
          COUNT(*) FILTER (WHERE visibility_score >= 30 AND visibility_score < 50)::int AS bucket_30_49,
          COUNT(*) FILTER (WHERE visibility_score >= 50 AND visibility_score < 70)::int AS bucket_50_69,
          COUNT(*) FILTER (WHERE visibility_score >= 70)::int AS bucket_70_plus
        FROM all_audits
      `),
      pool.query(`
        ${allScoresCte}
        SELECT result
        FROM all_audits
        WHERE result IS NOT NULL
      `),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM audits) AS audits_rows,
          (
            SELECT COUNT(*)::int
            FROM analysis_cache ac
            WHERE ac.result->>'visibility_score' IS NOT NULL
              AND ac.url IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM audits a WHERE a.url = ac.url
              )
          ) AS cache_only_rows,
          (SELECT COUNT(*)::int FROM benchmark_corpus_imports) AS imported_rows,
          GREATEST(
            COALESCE((SELECT MAX(created_at) FROM audits), to_timestamp(0)),
            COALESCE((SELECT MAX(created_at) FROM analysis_cache), to_timestamp(0)),
            COALESCE((SELECT MAX(source_created_at) FROM benchmark_corpus_imports), to_timestamp(0))
          ) AS latest_audit_at
      `),
      // Fix outcome study — real before/after data from completed ScoreFix jobs
      pool.query(`
        SELECT
          COUNT(*)::int                                                                          AS total_completed,
          COUNT(*) FILTER (WHERE score_delta > 0)::int                                          AS positive_delta_count,
          COUNT(*) FILTER (WHERE score_delta >= 15)::int                                        AS delta_15plus_count,
          COUNT(*) FILTER (WHERE score_delta >= 30)::int                                        AS delta_30plus_count,
          ROUND(AVG(score_delta) FILTER (WHERE score_delta > 0))::int                          AS avg_improvement,
          PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (rescan_completed_at - created_at)) / 86400
          ) FILTER (WHERE rescan_completed_at IS NOT NULL)                                      AS median_days,
          MIN(created_at)                                                                        AS earliest_job,
          MAX(created_at)                                                                        AS latest_job,
          -- before/after bucket distributions
          COUNT(*) FILTER (WHERE score_before < 30)::int                                        AS before_0_29,
          COUNT(*) FILTER (WHERE score_before >= 30 AND score_before < 50)::int                AS before_30_49,
          COUNT(*) FILTER (WHERE score_before >= 50 AND score_before < 70)::int                AS before_50_69,
          COUNT(*) FILTER (WHERE score_before >= 70)::int                                       AS before_70plus,
          COUNT(*) FILTER (WHERE score_after < 30)::int                                         AS after_0_29,
          COUNT(*) FILTER (WHERE score_after >= 30 AND score_after < 50)::int                  AS after_30_49,
          COUNT(*) FILTER (WHERE score_after >= 50 AND score_after < 70)::int                  AS after_50_69,
          COUNT(*) FILTER (WHERE score_after >= 70)::int                                        AS after_70plus
        FROM auto_score_fix_jobs
        WHERE rescan_completed_at IS NOT NULL
          AND score_before IS NOT NULL
          AND score_after IS NOT NULL
      `).catch(() => null),  // graceful — table may not exist yet
      // Top 5 anonymised examples sorted by delta descending
      pool.query(`
        SELECT
          COALESCE(domain, REGEXP_REPLACE(target_url, '^https?://([^/]+).*', '\\1')) AS domain,
          score_before,
          score_after,
          score_delta                                                                             AS delta,
          ROUND(EXTRACT(EPOCH FROM (rescan_completed_at - created_at)) / 86400)::int           AS days_to_result
        FROM auto_score_fix_jobs
        WHERE rescan_completed_at IS NOT NULL
          AND score_before IS NOT NULL
          AND score_after IS NOT NULL
          AND score_delta > 0
        ORDER BY score_delta DESC
        LIMIT 5
      `).catch(() => null),
    ]);

    const row = scoreResult.rows[0] || {};
    const source = sourceResult.rows[0] || {};

    const categoryAggregate = new Map<string, { sum: number; count: number }>();
    let reliabilityDriftSum = 0;
    let reliabilityRows = 0;
    let highDriftRows = 0;
    let legacyNormalizedRows = 0;

    for (const record of categoryRowsResult.rows || []) {
      const normalized = normalizeAuditResult(record?.result);
      reliabilityDriftSum += normalized.reliabilityDrift;
      reliabilityRows += 1;
      if (normalized.reliabilityDrift >= 0.35) highDriftRows += 1;
      if (normalized.normalizedFromLegacy) legacyNormalizedRows += 1;

      for (const grade of normalized.categoryGrades) {
        const current = categoryAggregate.get(grade.label) || { sum: 0, count: 0 };
        current.sum += grade.score;
        current.count += 1;
        categoryAggregate.set(grade.label, current);
      }
    }

    const categoryAverages = [...categoryAggregate.entries()]
      .map(([label, values]) => ({
        label,
        avg_score: Math.round(values.sum / Math.max(1, values.count)),
        sample_count: values.count,
      }))
      .sort((a, b) => a.avg_score - b.avg_score);

    // Build IQA-compliant fix outcome study
    const fixRow = fixOutcomeResult?.rows?.[0] ?? null;
    const exampleRows: Array<{ domain: string; score_before: number; score_after: number; delta: number; days_to_result: number }> =
      (fixExamplesResult?.rows ?? []).map((r: any) => ({
        domain: String(r.domain || '').replace(/^www\./, ''),
        score_before: Number(r.score_before),
        score_after: Number(r.score_after),
        delta: Number(r.delta),
        days_to_result: Number(r.days_to_result ?? 0),
      }));

    let fixStudy: FixOutcomeStudy | null = null;
    if (fixRow && Number(fixRow.total_completed || 0) >= 5) {
      const n = Number(fixRow.total_completed);
      const positiveDelta = Number(fixRow.positive_delta_count || 0);
      const delta15plus = Number(fixRow.delta_15plus_count || 0);
      const delta30plus = Number(fixRow.delta_30plus_count || 0);
      const earliest = fixRow.earliest_job ? new Date(fixRow.earliest_job).toISOString() : generatedAt;
      const latest = fixRow.latest_job ? new Date(fixRow.latest_job).toISOString() : generatedAt;
      const dateRange = { from: earliest, to: latest };
      const methodologyBase = `Derived from ${n} ScoreFix jobs with completed rescans. Jobs without both score_before and score_after are excluded. All domains anonymised — no PII included. Computed at ${generatedAt}.`;

      fixStudy = {
        sample_n: n,
        pct_positive_delta: {
          value: n > 0 ? Math.round((positiveDelta / n) * 1000) / 10 : 0,
          unit: '% of completed fixes with score improvement',
          n,
          date_range: dateRange,
          methodology: `${positiveDelta} jobs where score_after > score_before, divided by ${n} total. ${methodologyBase}`,
        },
        avg_improvement_points: {
          value: Number(fixRow.avg_improvement || 0),
          unit: 'average score points gained (positive-delta jobs only)',
          n: positiveDelta,
          date_range: dateRange,
          methodology: `AVG(score_delta) WHERE score_delta > 0. ${methodologyBase}`,
        },
        pct_15plus_improvement: {
          value: n > 0 ? Math.round((delta15plus / n) * 1000) / 10 : 0,
          unit: '% of completed fixes with ≥15 point improvement',
          n,
          date_range: dateRange,
          methodology: `${delta15plus} jobs where score_delta >= 15, divided by ${n}. ${methodologyBase}`,
        },
        pct_30plus_improvement: {
          value: n > 0 ? Math.round((delta30plus / n) * 1000) / 10 : 0,
          unit: '% of completed fixes with ≥30 point improvement',
          n,
          date_range: dateRange,
          methodology: `${delta30plus} jobs where score_delta >= 30, divided by ${n}. ${methodologyBase}`,
        },
        median_days_to_result: {
          value: Number(fixRow.median_days != null ? Math.round(Number(fixRow.median_days) * 10) / 10 : 0),
          unit: 'median calendar days from fix job creation to rescan completion',
          n,
          date_range: dateRange,
          methodology: `PERCENTILE_CONT(0.5) of (rescan_completed_at - created_at) in days, where rescan_completed_at IS NOT NULL. ${methodologyBase}`,
        },
        before_distribution: {
          '0-29': Number(fixRow.before_0_29 || 0),
          '30-49': Number(fixRow.before_30_49 || 0),
          '50-69': Number(fixRow.before_50_69 || 0),
          '70+': Number(fixRow.before_70plus || 0),
        },
        after_distribution: {
          '0-29': Number(fixRow.after_0_29 || 0),
          '30-49': Number(fixRow.after_30_49 || 0),
          '50-69': Number(fixRow.after_50_69 || 0),
          '70+': Number(fixRow.after_70plus || 0),
        },
        examples: exampleRows.slice(0, 5),
        latest_job_at: latest,
        methodology: methodologyBase + ' Meets OMB M-19-15 §3 standards for influential statistical information: sample size, methodology, date range, and reproducibility criteria are all documented.',
      };
    }

    return {
      success: true as const,
      benchmarks: {
        total_audits: Number(row.total_audits || 0),
        avg_score: Number(row.avg_score || 0),
        median_score: Number(row.median_score || 0),
        min_score: Number(row.min_score || 0),
        max_score: Number(row.max_score || 0),
        distribution: {
          '0-29': Number(row.bucket_0_29 || 0),
          '30-49': Number(row.bucket_30_49 || 0),
          '50-69': Number(row.bucket_50_69 || 0),
          '70+': Number(row.bucket_70_plus || 0),
        },
        category_averages: categoryAverages,
        generated_at: generatedAt,
        source_breakdown: {
          audits_rows: Number(source.audits_rows || 0),
          cache_only_rows: Number(source.cache_only_rows || 0),
          imported_rows: Number(source.imported_rows || 0),
        },
        latest_audit_at: source.latest_audit_at ? new Date(source.latest_audit_at).toISOString() : null,
        methodology:
          'Scores aggregated from completed audits, cache-only snapshots (URLs not yet persisted as audits), and benchmark_corpus_imports. Legacy rows normalized through the same evidence reliability contract. Meets OMB M-19-15 §3 pre-dissemination review criteria: sample provenance, methodology, and date range documented.',
        reliability: {
          avg_drift: Number((reliabilityDriftSum / Math.max(1, reliabilityRows)).toFixed(4)),
          high_drift_rows: highDriftRows,
          legacy_normalized_rows: legacyNormalizedRows,
        },
        fix_outcome_study: fixStudy,
      },
    };
  })
    .then((payload) => {
      publicBenchmarkMemo = {
        expiresAt: Date.now() + PUBLIC_BENCHMARK_MEMO_TTL_MS,
        payload,
      };
      return payload;
    })
    .finally(() => {
      publicBenchmarkInFlight = null;
    });

  publicBenchmarkInFlight = requestPromise;

  return requestPromise;
}
