/**
 * Regression tests for the Dec 2026 master production-readiness audit fixes.
 * See docs/production-readiness/REMEDIATION_PLAN.md (findings PR-P1-01..05).
 *
 * Unit tests run everywhere. The `.db` block needs DATABASE_URL (real Postgres)
 * and is skipped otherwise: a skip is not a pass.
 */
import { describe, expect, it, vi } from 'vitest';

// Same isolation as citationTester.unit.test.ts: these modules pull in
// embedding/queue infrastructure the pure functions under test never call.
vi.mock('../services/embeddingEnsemble.js', () => ({
  evaluateEmbeddingConsensus: vi.fn().mockResolvedValue({ ecsScore: 0 }),
}));
vi.mock('../infra/queues/citationVerificationQueue.js', () => ({
  enqueueCitationUrlsFromResult: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../infra/queues/embeddingEnrichmentQueue.js', () => ({
  enqueueEmbeddingEnrichment: vi.fn().mockResolvedValue(undefined),
}));
import { randomUUID } from 'node:crypto';
import { calculateCitationSummary } from '../services/citationTester.js';
import { classifyExistence, fetchPublicUrl, BlockedUrlError } from '../services/citationVerifier.js';

const row = (over: Record<string, unknown>) => ({
  id: randomUUID(),
  query: 'q',
  platform: 'chatgpt' as const,
  mentioned: false,
  position: 0,
  excerpt: '',
  competitors_mentioned: [],
  created_at: new Date().toISOString(),
  ...over,
});

describe('calculateCitationSummary: provider failures are not negative findings (PR-P1-02)', () => {
  it('excludes provider_error and suppressed rows from the mention-rate denominator', () => {
    const summary = calculateCitationSummary([
      {
        query: 'q1',
        tested_at: new Date().toISOString(),
        results: [
          row({ mentioned: true, position: 1 }),
          row({ mentioned: false }),
          row({ mentioned: false, excerpt: 'Error: 503', measurement_status: 'provider_error' }),
          row({ mentioned: false, excerpt: 'Error: timeout', measurement_status: 'provider_error' }),
          row({ mentioned: false, measurement_status: 'suppressed' }),
        ],
      } as any,
    ]);
    // 1 mentioned of 2 real observations = 50%, not 1 of 5 = 20%.
    expect(summary.mention_rate).toBe(50);
    expect(summary.results_measured).toBe(2);
    expect(summary.results_provider_error).toBe(2);
    expect(summary.results_suppressed).toBe(1);
    expect(summary.mention_rate_status).toBe('measured');
  });

  it('marks a run where every provider failed as not_measured, not as 0% observed', () => {
    const summary = calculateCitationSummary([
      {
        query: 'q1',
        tested_at: new Date().toISOString(),
        results: [row({ measurement_status: 'provider_error' }), row({ measurement_status: 'provider_error' })],
      } as any,
    ]);
    expect(summary.results_measured).toBe(0);
    expect(summary.mention_rate_status).toBe('not_measured');
  });

  it('keeps legacy rows without measurement_status as measured', () => {
    const summary = calculateCitationSummary([
      { query: 'q', tested_at: '', results: [row({ mentioned: true, position: 2 }), row({})] } as any,
    ]);
    expect(summary.mention_rate).toBe(50);
  });
});

describe('citation verifier existence + SSRF guard (PR-P1-03)', () => {
  it('only 404/410 count as "source does not exist"', () => {
    expect(classifyExistence(200)).toBe('exists');
    expect(classifyExistence(301)).toBe('exists');
    expect(classifyExistence(404)).toBe('not_found');
    expect(classifyExistence(410)).toBe('not_found');
    for (const s of [0, 401, 403, 408, 429, 500, 502, 503]) {
      expect(classifyExistence(s)).toBe('unreachable');
    }
  });

  it.each([
    'http://127.0.0.1:6379/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/',
    'http://localhost:3911/api/health',
    'http://[::1]/',
  ])('refuses to fetch private/internal target %s', async (url) => {
    await expect(fetchPublicUrl(url, { method: 'HEAD', timeoutMs: 1000 })).rejects.toBeInstanceOf(BlockedUrlError);
  });
});

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());

describe.skipIf(!HAS_DB)('real Postgres: schema patch + tenant scoping (PR-P1-01, PR-P0-01, PR-P1-04)', () => {
  it('a failing patch statement no longer aborts the statements after it', async () => {
    const pg = await import('pg');
    const { queryInSavepoint } = await import('../services/postgresql.js');
    const client = new pg.default.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const table = `savepoint_probe_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
      await client.query('BEGIN');
      await queryInSavepoint(client, `CREATE TABLE ${table} (id int)`);
      await expect(queryInSavepoint(client, `ALTER TABLE ${table} ALTER COLUMN missing SET NOT NULL`)).rejects.toThrow();
      // Before the fix this failed with "current transaction is aborted".
      await queryInSavepoint(client, `ALTER TABLE ${table} ADD COLUMN later_col text`);
      await client.query('COMMIT');
      const { rows } = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name`,
        [table],
      );
      expect(rows.map((r: any) => r.column_name)).toEqual(['id', 'later_col']);
    } finally {
      await client.query(`DROP TABLE IF EXISTS ${table}`).catch(() => undefined);
      await client.end();
    }
  });

  it('users_tier_canonical accepts every sold tier, including agency', async () => {
    const { getPool, runMigrations } = await import('../services/postgresql.js');
    await runMigrations();
    const { rows } = await getPool().query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'users_tier_canonical'`,
    );
    if (rows.length) expect(rows[0].def).toContain('agency');
  });

  it('graph scan routes deny another tenant and allow the owner', async () => {
    const { getPool, runMigrations } = await import('../services/postgresql.js');
    const { userCanAccessScan } = await import('../routes/graphRoutes.js');
    await runMigrations();
    const pool = getPool();
    const owner = randomUUID();
    const outsider = randomUUID();
    const auditId = randomUUID();
    const scanId = randomUUID();
    try {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'x', 'observer', TRUE), ($3, $4, 'x', 'observer', TRUE)`,
        [owner, `owner-${owner}@example.test`, outsider, `outsider-${outsider}@example.test`],
      );
      await pool.query(`INSERT INTO audits (id, user_id, url) VALUES ($1, $2, 'https://example.com')`, [auditId, owner]);
      await pool.query(`INSERT INTO scans (id, audit_id, url) VALUES ($1, $2, 'https://example.com')`, [scanId, auditId]);

      expect(await userCanAccessScan(scanId, owner)).toBe(true);
      expect(await userCanAccessScan(auditId, owner)).toBe(true);
      expect(await userCanAccessScan(scanId, outsider)).toBe(false);
      expect(await userCanAccessScan(auditId, outsider)).toBe(false);
      expect(await userCanAccessScan('not-a-uuid', owner)).toBe(false);
      expect(await userCanAccessScan(randomUUID(), owner)).toBe(false);
    } finally {
      await pool.query(`DELETE FROM scans WHERE id = $1`, [scanId]).catch(() => undefined);
      await pool.query(`DELETE FROM audits WHERE id = $1`, [auditId]).catch(() => undefined);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[owner, outsider]]).catch(() => undefined);
    }
  });

  it('entity-keyed graph rows are filtered to scans the caller owns', async () => {
    const { getPool, runMigrations } = await import('../services/postgresql.js');
    const { filterRowsByScanAccess } = await import('../routes/graphRoutes.js');
    await runMigrations();
    const pool = getPool();
    const owner = randomUUID();
    const outsider = randomUUID();
    const ownAudit = randomUUID();
    const otherAudit = randomUUID();
    try {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'x', 'observer', TRUE), ($3, $4, 'x', 'observer', TRUE)`,
        [owner, `owner-${owner}@example.test`, outsider, `outsider-${outsider}@example.test`],
      );
      await pool.query(
        `INSERT INTO audits (id, user_id, url) VALUES ($1, $2, 'https://a.example'), ($3, $4, 'https://b.example')`,
        [ownAudit, owner, otherAudit, outsider],
      );
      const rows = [
        { id: 'mine', scan_id: ownAudit },
        { id: 'theirs', scan_id: otherAudit },
        { id: 'orphan', scan_id: null },
      ];
      expect((await filterRowsByScanAccess(rows, owner)).map((r) => r.id)).toEqual(['mine']);
      expect((await filterRowsByScanAccess(rows, outsider)).map((r) => r.id)).toEqual(['theirs']);
      expect(await filterRowsByScanAccess(rows, '')).toEqual([]);
    } finally {
      await pool.query(`DELETE FROM audits WHERE id = ANY($1::uuid[])`, [[ownAudit, otherAudit]]).catch(() => undefined);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[owner, outsider]]).catch(() => undefined);
    }
  });
});
