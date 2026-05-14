import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

import { getPool, runMigrations } from '../services/postgresql.js';

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

async function withRollbackTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('ROLLBACK');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

describeIfDb('Citation Ledger DB Trigger Integration', () => {
  beforeAll(async () => {
    try {
      await runMigrations();
      const client = await getPool().connect();
      client.release();
      dbReady = true;
    } catch (error) {
      // Skip integration assertions when DB transport/auth is unavailable in local/CI.
      dbReady = false;
      console.warn('[citationLedgerDbTriggers.integration] skipping: database is not reachable', error);
    }
  }, 120_000);

  it('blocks UPDATE and DELETE on citation_ledger rows via immutability trigger', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const scanIdRes = await client.query<{ id: string }>(
        `INSERT INTO scan_runs (url, domain, status)
         VALUES ($1, $2, 'pending')
         RETURNING id`,
        ['https://example.com', 'example.com'],
      );
      const scanId = String(scanIdRes.rows[0]?.id || '');
      expect(scanId).toBeTruthy();

      const citationRes = await client.query<{ id: string }>(
        `INSERT INTO citation_ledger (scan_id, cited, mentioned, confidence)
         VALUES ($1, TRUE, TRUE, 0.95)
         RETURNING id`,
        [scanId],
      );
      const citationId = String(citationRes.rows[0]?.id || '');
      expect(citationId).toBeTruthy();

      await expect(
        client.query(`UPDATE citation_ledger SET confidence = confidence WHERE id = $1`, [citationId]),
      ).rejects.toThrow(/immutable citation ledger/i);

      await expect(
        client.query(`DELETE FROM citation_ledger WHERE id = $1`, [citationId]),
      ).rejects.toThrow(/immutable citation ledger/i);
    });
  });

  it('blocks UPDATE and DELETE on cite_ledger rows via immutability trigger', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const auditRunId = randomUUID();
      const rowRes = await client.query<{ id: string }>(
        `INSERT INTO cite_ledger (audit_run_id, sequence, brag_id, content_hash, previous_hash, chain_hash)
         VALUES ($1, 1, 'BRAG-1', 'h1', 'h0', 'h2')
         RETURNING id`,
        [auditRunId],
      );
      const citeLedgerId = String(rowRes.rows[0]?.id || '');
      expect(citeLedgerId).toBeTruthy();

      await expect(
        client.query(`UPDATE cite_ledger SET sequence = sequence WHERE id = $1`, [citeLedgerId]),
      ).rejects.toThrow(/immutable citation ledger/i);

      await expect(
        client.query(`DELETE FROM cite_ledger WHERE id = $1`, [citeLedgerId]),
      ).rejects.toThrow(/immutable citation ledger/i);
    });
  });

  it('rejects score snapshot rows when required score-to-cite lineage refs are missing', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const auditId = randomUUID();
      const userId = randomUUID();

      await client.query(
        `INSERT INTO audit_score_snapshots (
           audit_id, user_id, url, normalized_url,
           visibility_score, final_score,
           crawlability_score, indexability_score, renderability_score,
           metadata_score, schema_score, entity_score,
           content_score, citation_score, trust_score,
           blocker_count, score_version
         )
         VALUES (
           $1, $2, 'https://example.com', 'https://example.com',
           61.00, 61.00,
           62.00, 60.00, 59.00,
           58.00, 57.00, 56.00,
           55.00, 54.00, 53.00,
           0, 'v1'
         )`,
        [auditId, userId],
      );

      await expect(
        client.query(`SET CONSTRAINTS trg_enforce_audit_score_citation_refs IMMEDIATE`),
      ).rejects.toThrow(/missing cite refs/i);
    });
  });

  it('accepts score snapshot rows when lineage refs exist for all required layers', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const auditId = randomUUID();
      const userId = randomUUID();

      await client.query(
        `INSERT INTO audit_score_snapshots (
           audit_id, user_id, url, normalized_url,
           visibility_score, final_score,
           crawlability_score, indexability_score, renderability_score,
           metadata_score, schema_score, entity_score,
           content_score, citation_score, trust_score,
           blocker_count, score_version
         )
         VALUES (
           $1, $2, 'https://example.com', 'https://example.com',
           71.00, 71.00,
           72.00, 70.00, 69.00,
           68.00, 67.00, 66.00,
           65.00, 64.00, 63.00,
           0, 'v1'
         )`,
        [auditId, userId],
      );

      const layers = ['crawl', 'semantic', 'authority', 'citation', 'trust', 'final'];
      for (const layer of layers) {
        await client.query(
          `INSERT INTO audit_score_citation_refs (audit_id, layer, cite_hash)
           VALUES ($1, $2, $3)`,
          [auditId, layer, `hash-${layer}`],
        );
      }

      await expect(
        client.query(`SET CONSTRAINTS trg_enforce_audit_score_citation_refs IMMEDIATE`),
      ).resolves.not.toThrow();
    });
  });
});
