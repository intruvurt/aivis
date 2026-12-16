/**
 * Regression: GET /api/cite-ledger/audit/:auditId/projection returned 500 for
 * every audit because getAuditEvidenceEntries compared one untyped parameter to
 * both a uuid column and a text expression (`sr.audit_id = $1 OR sr.id::text = $1`).
 * Postgres inferred $1 as uuid and failed with "operator does not exist: text = uuid".
 *
 * These tests run the real SQL against Postgres (DATABASE_URL), inside a
 * transaction that is rolled back, because citation_ledger rows are immutable
 * and cannot be deleted afterwards.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

const txState = vi.hoisted(() => ({ client: null as null | { query: (...args: any[]) => any } }));

// Route the service's getPool() through the test transaction while one is open.
vi.mock('../services/postgresql.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/postgresql.js')>();
  return {
    ...actual,
    getPool: () => {
      if (txState.client) {
        const client = txState.client;
        return { query: (...args: any[]) => client.query(...args) } as any;
      }
      return actual.getPool();
    },
  };
});

import { getPool, runMigrations } from '../services/postgresql.js';
import {
  getAuditEvidenceEntries,
  getEvidenceLedgerProjectionForAudit,
} from '../services/citeLedgerService.js';
import { computeEvidenceHash, computeLedgerHash, type CiteLedgerInsert } from '../lib/citeLedgerPipeline.js';

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

async function withRollbackTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    txState.client = client;
    return await fn(client);
  } finally {
    txState.client = null;
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

async function seedAuditWithLedgerRow(client: PoolClient) {
  const userId = randomUUID();
  const auditId = randomUUID();
  await client.query(
    `INSERT INTO users (id, email, password_hash, tier, is_verified)
     VALUES ($1, $2, 'hash', 'alignment', TRUE)`,
    [userId, `projection-${userId}@test.local`],
  );
  await client.query(
    `INSERT INTO audits (id, user_id, url, visibility_score, result)
     VALUES ($1, $2, 'https://example.com', 64, '{"summary":"ok"}'::jsonb)`,
    [auditId, userId],
  );
  const scanRun = await client.query<{ id: string }>(
    `INSERT INTO scan_runs (audit_id, url, domain, status)
     VALUES ($1, 'https://example.com', 'example.com', 'complete') RETURNING id`,
    [auditId],
  );
  const scanRunId = scanRun.rows[0].id;
  const query = await client.query<{ id: string }>(
    `INSERT INTO scan_queries (scan_id, query, query_type)
     VALUES ($1, 'best example tool', 'commercial') RETURNING id`,
    [scanRunId],
  );
  const source = await client.query<{ id: string }>(
    `INSERT INTO sources (domain, url, source_type)
     VALUES ('example.com', $1, 'web') RETURNING id`,
    [`https://example.com/${auditId}`],
  );
  const rawEvidence = 'Example Corp is a widely cited example tool.';
  const row: Omit<CiteLedgerInsert, 'ledger_hash'> = {
    scan_id: scanRunId,
    query_id: query.rows[0].id,
    source_id: source.rows[0].id,
    source_type: 'web',
    position: 1,
    mentioned: true,
    cited: true,
    context: 'projection regression',
    sentiment: 'neutral',
    confidence: 0.9,
    model: 'test-model',
    raw_evidence: rawEvidence,
    extracted_signal: { entity_refs: [{ name: 'Example Corp', type: 'Organization' }] },
    evidence_hash: computeEvidenceHash(rawEvidence),
  };
  await client.query(
    `INSERT INTO citation_ledger (
       scan_id, query_id, source_id, source_type, position, mentioned, cited, context,
       sentiment, confidence, model, raw_evidence, extracted_signal, evidence_hash, ledger_hash
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)`,
    [
      row.scan_id, row.query_id, row.source_id, row.source_type, row.position, row.mentioned,
      row.cited, row.context, row.sentiment, row.confidence, row.model, row.raw_evidence,
      JSON.stringify(row.extracted_signal), row.evidence_hash, computeLedgerHash(row),
    ],
  );
  return { auditId, scanRunId };
}

describeIfDb('cite ledger projection (database-backed)', () => {
  beforeAll(async () => {
    try {
      await runMigrations();
      const client = await getPool().connect();
      client.release();
      dbReady = true;
    } catch (error) {
      dbReady = false;
      console.warn('[citeLedgerProjection.db] skipping: database not reachable', error);
    }
  }, 120_000);

  it('loads evidence by audit id and by scan_runs id without a type error', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const { auditId, scanRunId } = await seedAuditWithLedgerRow(client);

      const byAudit = await getAuditEvidenceEntries(auditId);
      expect(byAudit).toHaveLength(1);
      expect(byAudit[0].raw_evidence).toContain('Example Corp');

      const byScanRun = await getAuditEvidenceEntries(scanRunId);
      expect(byScanRun).toHaveLength(1);
    });
  });

  it('builds a projection for an audit with ledger evidence', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const { auditId } = await seedAuditWithLedgerRow(client);
      const projection = await getEvidenceLedgerProjectionForAudit(auditId);
      expect(projection).not.toBeNull();
      expect(projection!.entries.length).toBeGreaterThan(0);
    });
  });

  it('returns no evidence for a non-UUID id instead of throwing', async () => {
    if (!dbReady) return;
    await expect(getAuditEvidenceEntries('not-a-uuid')).resolves.toEqual([]);
  });
});
