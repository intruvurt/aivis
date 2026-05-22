import { getPool } from './postgresql.js';

export interface LegacyBenchmarkImportInput {
  sourceType: string;
  sourceKey: string;
  url: string;
  normalizedUrl: string;
  canonicalDomain?: string | null;
  visibilityScore?: number | null;
  originalAuditDate?: string | null;
  result: Record<string, unknown>;
  legacyMetadata: {
    legacyId?: string;
    evidenceFidelity: 'full' | 'partial' | 'historical';
    validationState: 'imported' | 'validated';
    benchmarkEligible: boolean;
    category?: string;
    vertical?: string;
    commonIssues?: string[];
  };
}

export async function importLegacyBenchmarkRow(input: LegacyBenchmarkImportInput): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO benchmark_corpus_imports (
      source_type,
      source_key,
      url,
      normalized_url,
      canonical_domain,
      visibility_score,
      result,
      source_created_at,
      imported_at
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,NOW())
    ON CONFLICT (source_key)
    DO UPDATE SET
      source_type = EXCLUDED.source_type,
      url = EXCLUDED.url,
      normalized_url = EXCLUDED.normalized_url,
      canonical_domain = EXCLUDED.canonical_domain,
      visibility_score = EXCLUDED.visibility_score,
      result = EXCLUDED.result,
      source_created_at = EXCLUDED.source_created_at`,
    [
      input.sourceType,
      input.sourceKey,
      input.url,
      input.normalizedUrl,
      input.canonicalDomain ?? null,
      input.visibilityScore ?? null,
      JSON.stringify({
        ...input.result,
        is_legacy: true,
        legacy_source: input.sourceType,
        legacy_metadata: input.legacyMetadata,
      }),
      input.originalAuditDate ?? null,
    ],
  );
}

export async function getLegacyBenchmarkCoverage(): Promise<{
  totalLegacyRows: number;
  benchmarkEligibleRows: number;
  fidelityBreakdown: Record<string, number>;
}> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT
      COUNT(*)::int AS total_legacy_rows,
      COUNT(*) FILTER (WHERE COALESCE((result->'legacy_metadata'->>'benchmarkEligible')::boolean, false))::int AS benchmark_eligible_rows,
      COUNT(*) FILTER (WHERE result->'legacy_metadata'->>'evidenceFidelity' = 'full')::int AS full_rows,
      COUNT(*) FILTER (WHERE result->'legacy_metadata'->>'evidenceFidelity' = 'partial')::int AS partial_rows,
      COUNT(*) FILTER (WHERE result->'legacy_metadata'->>'evidenceFidelity' = 'historical')::int AS historical_rows
     FROM benchmark_corpus_imports`,
  );

  const row = rows[0] || {};
  return {
    totalLegacyRows: Number(row.total_legacy_rows || 0),
    benchmarkEligibleRows: Number(row.benchmark_eligible_rows || 0),
    fidelityBreakdown: {
      full: Number(row.full_rows || 0),
      partial: Number(row.partial_rows || 0),
      historical: Number(row.historical_rows || 0),
    },
  };
}
