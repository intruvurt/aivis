import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

import { getPool, runMigrations } from '../services/postgresql.js';
import { computeEvidenceHash, computeLedgerHash, type CiteLedgerInsert } from '../lib/citeLedgerPipeline.js';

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

// audit_score_snapshots rows must reference a real audit (the snapshot trigger
// looks the audit up), so create the parent user + audit inside the test tx.
async function insertParentAudit(client: PoolClient, auditId: string, userId: string): Promise<void> {
  await client.query(
    `INSERT INTO users (id, email, password_hash, tier, is_verified)
     VALUES ($1, $2, 'fixture-not-a-real-hash', 'observer', true)`,
    [userId, `ledger-trigger-${userId}@test.local`],
  );
  await client.query(
    `INSERT INTO audits (id, user_id, url) VALUES ($1, $2, 'https://example.com')`,
    [auditId, userId],
  );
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

      const queryRes = await client.query<{ id: string }>(
        `INSERT INTO scan_queries (scan_id, query, query_type)
         VALUES ($1, 'test citation query', 'test')
         RETURNING id`,
        [scanId],
      );
      const sourceRes = await client.query<{ id: string }>(
        `INSERT INTO sources (domain, url, source_type)
         VALUES ('example.com', 'https://example.com/evidence', 'web')
         RETURNING id`,
      );
      const rawEvidence = 'verbatim scraped passage for immutability verification';
      const rowWithoutLedgerHash: Omit<CiteLedgerInsert, 'ledger_hash'> = {
        scan_id: scanId,
        query_id: String(queryRes.rows[0]?.id || ''),
        source_id: String(sourceRes.rows[0]?.id || ''),
        source_type: 'web',
        position: 1,
        mentioned: true,
        cited: true,
        context: 'trigger test context',
        sentiment: 'neutral',
        confidence: 0.95,
        model: 'test-model',
        raw_evidence: rawEvidence,
        extracted_signal: { test: true },
        evidence_hash: computeEvidenceHash(rawEvidence),
      };
      const citationRes = await client.query<{ id: string }>(
        `INSERT INTO citation_ledger (
          scan_id, query_id, source_id, source_type, position, mentioned, cited, context,
          sentiment, confidence, model, raw_evidence, extracted_signal, evidence_hash, ledger_hash
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
         RETURNING id`,
        [
          rowWithoutLedgerHash.scan_id,
          rowWithoutLedgerHash.query_id,
          rowWithoutLedgerHash.source_id,
          rowWithoutLedgerHash.source_type,
          rowWithoutLedgerHash.position,
          rowWithoutLedgerHash.mentioned,
          rowWithoutLedgerHash.cited,
          rowWithoutLedgerHash.context,
          rowWithoutLedgerHash.sentiment,
          rowWithoutLedgerHash.confidence,
          rowWithoutLedgerHash.model,
          rowWithoutLedgerHash.raw_evidence,
          JSON.stringify(rowWithoutLedgerHash.extracted_signal),
          rowWithoutLedgerHash.evidence_hash,
          computeLedgerHash(rowWithoutLedgerHash),
        ],
      );
      const citationId = String(citationRes.rows[0]?.id || '');
      expect(citationId).toBeTruthy();

      await client.query('SAVEPOINT sp_update_test');
      await expect(
        client.query(`UPDATE citation_ledger SET confidence = confidence WHERE id = $1`, [citationId]),
      ).rejects.toThrow(/immutable.*(ledger|citation)/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_update_test');

      await client.query('SAVEPOINT sp_delete_test');
      await expect(
        client.query(`DELETE FROM citation_ledger WHERE id = $1`, [citationId]),
      ).rejects.toThrow(/immutable.*(ledger|citation)/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_delete_test');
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

      await client.query('SAVEPOINT sp_update_test');
      await expect(
        client.query(`UPDATE cite_ledger SET sequence = sequence WHERE id = $1`, [citeLedgerId]),
      ).rejects.toThrow(/immutable.*(ledger|citation)/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_update_test');

      await client.query('SAVEPOINT sp_delete_test');
      await expect(
        client.query(`DELETE FROM cite_ledger WHERE id = $1`, [citeLedgerId]),
      ).rejects.toThrow(/immutable.*(ledger|citation)/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_delete_test');
    });
  });

  it('rejects score snapshot rows when required score-to-cite lineage refs are missing', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const auditId = randomUUID();
      const userId = randomUUID();
      await insertParentAudit(client, auditId, userId);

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
      await insertParentAudit(client, auditId, userId);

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

      await client.query(
        `INSERT INTO scan_runs (id, url, domain, status)
         VALUES ($1, 'https://example.com', 'example.com', 'pending')`,
        [auditId],
      );
      const queryRes = await client.query<{ id: string }>(
        `INSERT INTO scan_queries (scan_id, query, query_type)
         VALUES ($1, 'score lineage citation query', 'test')
         RETURNING id`,
        [auditId],
      );
      const sourceRes = await client.query<{ id: string }>(
        `INSERT INTO sources (domain, url, source_type)
         VALUES ('example.com', $1, 'web')
         RETURNING id`,
        [`https://example.com/score-lineage-${auditId}`],
      );
      const rawEvidence = `canonical citation evidence for score lineage ${auditId}`;
      const rowWithoutLedgerHash: Omit<CiteLedgerInsert, 'ledger_hash'> = {
        scan_id: auditId,
        query_id: String(queryRes.rows[0]?.id || ''),
        source_id: String(sourceRes.rows[0]?.id || ''),
        source_type: 'web',
        position: 1,
        mentioned: true,
        cited: true,
        context: 'score lineage context',
        sentiment: 'neutral',
        confidence: 0.95,
        model: 'test-model',
        raw_evidence: rawEvidence,
        extracted_signal: { test: true },
        evidence_hash: computeEvidenceHash(rawEvidence),
      };
      const citationRes = await client.query<{ id: string }>(
        `INSERT INTO citation_ledger (
          scan_id, query_id, source_id, source_type, position, mentioned, cited, context,
          sentiment, confidence, model, raw_evidence, extracted_signal, evidence_hash, ledger_hash
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
         RETURNING id`,
        [
          rowWithoutLedgerHash.scan_id,
          rowWithoutLedgerHash.query_id,
          rowWithoutLedgerHash.source_id,
          rowWithoutLedgerHash.source_type,
          rowWithoutLedgerHash.position,
          rowWithoutLedgerHash.mentioned,
          rowWithoutLedgerHash.cited,
          rowWithoutLedgerHash.context,
          rowWithoutLedgerHash.sentiment,
          rowWithoutLedgerHash.confidence,
          rowWithoutLedgerHash.model,
          rowWithoutLedgerHash.raw_evidence,
          JSON.stringify(rowWithoutLedgerHash.extracted_signal),
          rowWithoutLedgerHash.evidence_hash,
          computeLedgerHash(rowWithoutLedgerHash),
        ],
      );
      const citationId = String(citationRes.rows[0]?.id || '');

      const layers = ['crawl', 'semantic', 'authority', 'citation', 'trust', 'final'];
      for (const layer of layers) {
        await client.query(
          `INSERT INTO audit_score_citation_refs (audit_id, layer, cite_hash, cite_ledger_id, evidence_hash)
           VALUES ($1, $2, $3, $4, $5)`,
          [auditId, layer, rowWithoutLedgerHash.evidence_hash, citationId, rowWithoutLedgerHash.evidence_hash],
        );
      }

      await expect(
        client.query(`SET CONSTRAINTS trg_enforce_audit_score_citation_refs IMMEDIATE`),
      ).resolves.not.toThrow();
    });
  });
});
