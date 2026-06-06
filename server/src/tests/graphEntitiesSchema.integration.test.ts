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

// 768-dim embedding literal, matching the Graph Knowledge Layer's vector(768).
function vec768(seed = 0.01): string {
  return `[${Array.from({ length: 768 }, () => seed).join(',')}]`;
}

/**
 * Regression coverage for the entities/graph_entities schema split.
 *
 * Before the fix, the Graph Knowledge Layer FK-referenced the Entity OS
 * `entities` table (name NOT NULL, entity_type, vector(1536)), which is
 * INCOMPATIBLE with the graph layer's inserts (canonical_name, type,
 * vector(768)). graphIngestionService failed on every audit and was swallowed
 * as GRAPH_PERSIST_DEGRADED, so claims/claim_clusters/resolutions never
 * populated. These tests exercise the exact DB write path ingestEntityGraph
 * relies on against the real migrated schema.
 */
describeIfDb('graph_entities schema split', () => {
  beforeAll(async () => {
    try {
      await runMigrations();
      const client = await getPool().connect();
      client.release();
      dbReady = true;
    } catch (error) {
      dbReady = false;
      console.warn('[graphEntitiesSchema.integration] skipping: database is not reachable', error);
    }
  }, 120_000);

  it('creates a dedicated graph_entities table with the 768-dim graph shape', async () => {
    if (!dbReady) return;
    const pool = getPool();
    const cols = await pool.query<{ column_name: string; is_nullable: string; udt_name: string }>(
      `SELECT column_name, is_nullable, udt_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'graph_entities'`,
    );
    const byName = new Map(cols.rows.map((r) => [r.column_name, r]));
    expect(byName.has('canonical_name')).toBe(true);
    expect(byName.get('canonical_name')?.is_nullable).toBe('NO');
    expect(byName.has('type')).toBe(true);
    expect(byName.has('embedding')).toBe(true);
    // graph_entities must NOT carry the Entity OS columns
    expect(byName.has('domain')).toBe(false);
    expect(byName.has('user_id')).toBe(false);
  });

  it('points the graph FKs at graph_entities, not the Entity OS entities table', async () => {
    if (!dbReady) return;
    const pool = getPool();
    const fks = await pool.query<{ child: string; col: string; parent: string }>(
      `SELECT rel.relname AS child, att.attname AS col, fref.relname AS parent
       FROM pg_constraint con
       JOIN pg_class rel ON rel.oid = con.conrelid
       JOIN pg_class fref ON fref.oid = con.confrelid
       JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
       WHERE con.contype = 'f'
         AND rel.relname IN ('claims', 'claim_clusters', 'entity_edges', 'entity_relationships')
         AND att.attname IN ('subject_id', 'from_entity', 'to_entity', 'from_entity_id', 'to_entity_id')`,
    );
    expect(fks.rows.length).toBeGreaterThan(0);
    for (const row of fks.rows) {
      expect(row.parent).toBe('graph_entities');
    }
  });

  it('ingests a graph entity + claim + cluster + resolution end-to-end', async () => {
    if (!dbReady) return;
    await withRollbackTx(async (client) => {
      const scanId = randomUUID();
      await client.query(
        `INSERT INTO scans (id, url, status) VALUES ($1, $2, 'running')`,
        [scanId, `test:${scanId}`],
      );

      // This is the insert that previously threw against the colliding entities
      // table (NOT NULL name, missing type, 768 != 1536 vector dim).
      const entRes = await client.query<{ id: string }>(
        `INSERT INTO graph_entities (canonical_name, type, embedding)
         VALUES ($1, $2, $3::vector)
         RETURNING id`,
        ['Acme Corp', 'organization', vec768()],
      );
      const subjectId = entRes.rows[0]?.id;
      expect(subjectId).toBeTruthy();

      const claimRes = await client.query<{ id: string }>(
        `INSERT INTO claims (scan_id, subject_id, predicate, object_value, confidence, domain_authority, freshness)
         VALUES ($1, $2, 'founded_year', '2020', 0.9, 0.8, 0.9)
         RETURNING id`,
        [scanId, subjectId],
      );
      const claimId = claimRes.rows[0]?.id;
      expect(claimId).toBeTruthy();

      const clusterRes = await client.query<{ id: string }>(
        `INSERT INTO claim_clusters (subject_id, predicate)
         VALUES ($1, 'founded_year')
         RETURNING id`,
        [subjectId],
      );
      const clusterId = clusterRes.rows[0]?.id;
      expect(clusterId).toBeTruthy();

      await client.query(
        `INSERT INTO cluster_members (cluster_id, claim_id) VALUES ($1, $2)`,
        [clusterId, claimId],
      );

      const resRes = await client.query<{ id: string }>(
        `INSERT INTO resolutions (cluster_id, value, probability, support, status)
         VALUES ($1, '2020', 1.0, 0.7, 'VERIFIED')
         RETURNING id`,
        [clusterId],
      );
      expect(resRes.rows[0]?.id).toBeTruthy();

      // Confirm the chain reads back joined through graph_entities.
      const readback = await client.query<{ canonical_name: string; value: string }>(
        `SELECT ge.canonical_name, r.value
         FROM resolutions r
         JOIN claim_clusters cc ON cc.id = r.cluster_id
         JOIN graph_entities ge ON ge.id = cc.subject_id
         WHERE r.cluster_id = $1`,
        [clusterId],
      );
      expect(readback.rows[0]?.canonical_name).toBe('Acme Corp');
      expect(readback.rows[0]?.value).toBe('2020');
    });
  });
});
