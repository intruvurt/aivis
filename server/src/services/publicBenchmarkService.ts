import { getPool } from './postgresql.js';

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
  };
}

let benchmarkCorpusInitPromise: Promise<void> | null = null;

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
  return withBenchmarkCorpusSchema(async () => {
    const pool = getPool();
    const allScoresCte = `
      WITH all_audits AS (
        SELECT visibility_score, result, created_at, 'audits'::text AS source_bucket
        FROM audits
        UNION ALL
        SELECT (result->>'visibility_score')::int AS visibility_score, result, created_at, 'analysis_cache'::text AS source_bucket
        FROM analysis_cache
        WHERE result->>'visibility_score' IS NOT NULL
          AND url NOT IN (SELECT url FROM audits)
        UNION ALL
        SELECT visibility_score, result, source_created_at AS created_at, 'legacy_import'::text AS source_bucket
        FROM benchmark_corpus_imports
      )`;

    const [scoreResult, categoryResult, sourceResult] = await Promise.all([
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
        SELECT
          g->>'label' AS label,
          ROUND(AVG((g->>'score')::numeric))::int AS avg_score,
          COUNT(*)::int AS sample_count
        FROM all_audits,
             jsonb_array_elements(result->'category_grades') AS g
        WHERE jsonb_typeof(result->'category_grades') = 'array'
          AND g->>'label' IS NOT NULL
          AND g->>'score' IS NOT NULL
        GROUP BY g->>'label'
        ORDER BY avg_score ASC
      `),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM audits) AS audits_rows,
          (
            SELECT COUNT(*)::int
            FROM analysis_cache ac
            WHERE ac.result->>'visibility_score' IS NOT NULL
              AND ac.url NOT IN (SELECT DISTINCT a.url FROM audits a WHERE a.url IS NOT NULL)
          ) AS cache_only_rows,
          (SELECT COUNT(*)::int FROM benchmark_corpus_imports) AS imported_rows,
          GREATEST(
            COALESCE((SELECT MAX(created_at) FROM audits), to_timestamp(0)),
            COALESCE((SELECT MAX(created_at) FROM analysis_cache), to_timestamp(0)),
            COALESCE((SELECT MAX(source_created_at) FROM benchmark_corpus_imports), to_timestamp(0))
          ) AS latest_audit_at
      `),
    ]);

    const row = scoreResult.rows[0] || {};
    const source = sourceResult.rows[0] || {};

    return {
      success: true,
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
        category_averages: (categoryResult.rows || []).map((category: Record<string, unknown>) => ({
          label: String(category.label || ''),
          avg_score: Number(category.avg_score || 0),
          sample_count: Number(category.sample_count || 0),
        })),
        generated_at: generatedAt,
        source_breakdown: {
          audits_rows: Number(source.audits_rows || 0),
          cache_only_rows: Number(source.cache_only_rows || 0),
          imported_rows: Number(source.imported_rows || 0),
        },
        latest_audit_at: source.latest_audit_at ? new Date(source.latest_audit_at).toISOString() : null,
        methodology:
          'Scores are aggregated from completed audits, cache-only snapshots for URLs not yet persisted as audits, and explicitly imported legacy benchmark corpus rows stored in benchmark_corpus_imports. Imported legacy rows are backfilled once and kept outside live audit tables so historical evidence can be counted without overwriting current production records.',
      },
    };
  });
}
