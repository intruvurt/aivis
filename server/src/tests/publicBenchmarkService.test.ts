import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockQuery }),
}));

describe('publicBenchmarkService', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('includes imported legacy rows in public benchmark aggregates', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (/^\s*CREATE\b/i.test(sql)) {
        return { rows: [] };
      }

      if (sql.includes('COUNT(*)::int AS total_audits')) {
        return {
          rows: [
            {
              total_audits: 912,
              avg_score: 48,
              median_score: 47,
              min_score: 9,
              max_score: 92,
              bucket_0_29: 101,
              bucket_30_49: 260,
              bucket_50_69: 380,
              bucket_70_plus: 171,
            },
          ],
        };
      }

      if (sql.includes('SELECT result') && sql.includes('FROM all_audits')) {
        return {
          rows: [
            {
              result: {
                category_grades: [
                  { label: 'Content Depth', score: 40 },
                  { label: 'Schema & Structured Data', score: 51 },
                  { label: 'Heading Structure', score: 90 },
                ],
              },
            },
            {
              result: {
                category_grades: [{ label: 'Schema & Structured Data', score: 61 }],
              },
            },
          ],
        };
      }

      if (sql.includes("jsonb_array_elements(result->'category_grades')")) {
        return {
          rows: [{ label: 'Schema', avg_score: 51, sample_count: 500 }],
        };
      }

      if (sql.includes('AS imported_rows')) {
        return {
          rows: [
            {
              audits_rows: 662,
              cache_only_rows: 14,
              imported_rows: 236,
              latest_audit_at: '2026-05-15T00:00:00.000Z',
            },
          ],
        };
      }

      throw new Error(`Unexpected SQL: ${sql}`);
    });

    const { getPublicBenchmarkPayload } = await import('../services/publicBenchmarkService.js');
    const payload = await getPublicBenchmarkPayload('2026-05-15T12:00:00.000Z');

    expect(payload.success).toBe(true);
    expect(payload.benchmarks.total_audits).toBe(912);
    expect(payload.benchmarks.source_breakdown.imported_rows).toBe(236);
    expect(payload.benchmarks.methodology).toContain('benchmark_corpus_imports');
    // Only the ten current categories are averaged, in canonical order; legacy
    // labels such as 'Heading Structure' are left out.
    expect(payload.benchmarks.category_averages).toEqual([
      { label: 'Schema & Structured Data', avg_score: 56, sample_count: 2 },
      { label: 'Content Depth', avg_score: 40, sample_count: 1 },
    ]);
  });
});
