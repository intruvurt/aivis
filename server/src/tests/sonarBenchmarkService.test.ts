import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  getPool: vi.fn(() => ({ query: queryMock })),
}));

describe('sonar benchmark service fallback', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('to_regclass($1)')) {
        return { rows: [{ rel: 'visibility_event_ledger' }] };
      }

      if (sql.includes('FROM visibility_event_ledger') || sql.includes('FROM visibility_events')) {
        return { rows: [] };
      }

      if (sql.includes('WITH historical_audits')) {
        return {
          rows: [
            {
              url: 'https://acme.com/page-a',
              visibility_score: 80,
              observed_at: '2026-05-01T00:00:00Z',
            },
            {
              url: 'https://acme.com/page-b',
              visibility_score: 60,
              observed_at: '2026-05-10T00:00:00Z',
            },
            {
              url: 'https://beta.dev/home',
              visibility_score: 40,
              observed_at: '2026-05-11T00:00:00Z',
            },
          ],
        };
      }

      throw new Error(`Unexpected SQL in sonar benchmark test: ${sql.slice(0, 120)}`);
    });
  });

  it('builds benchmark report from audit history when visibility ledger is cold', async () => {
    const { buildSonarBenchmark } = await import('../services/sonarBenchmarkService.js');

    const report = await buildSonarBenchmark({ limit: 10 });

    expect(report.total_domains).toBe(2);
    expect(report.total_probes).toBe(3);
    expect(report.top_cited_domains[0]?.domain).toBe('acme.com');
    expect(report.top_cited_domains[0]?.citation_rate).toBe(70);
    expect(report.top_cited_domains[0]?.avg_visibility_score).toBe(70);
    expect(report.industry_summaries.length).toBeGreaterThan(0);
  });

  it('returns domain velocity from audit fallback when visibility ledger is empty', async () => {
    const { getDomainVelocity } = await import('../services/sonarBenchmarkService.js');

    const velocity = await getDomainVelocity('acme.com');

    expect(velocity).not.toBeNull();
    expect(velocity?.domain).toBe('acme.com');
    expect(velocity?.citation_rate).toBe(70);
    expect(velocity?.avg_visibility_score).toBe(70);
    expect(velocity?.total_probes).toBe(2);
  });
});