#!/usr/bin/env tsx
/**
 * Production verification harness.
 * Runs against a real database and real worker pool.
 * MUST pass before any deployment.
 */

import { getPool } from '../server/src/services/postgresql.js';
import { citationLedgerTable } from '../server/src/db/schema/citation_ledger.js';
import { entityMentionsTable } from '../server/src/db/schema/entity_mentions.js';
import { auditScoreCitationRefsTable } from '../server/src/db/schema/audit_score_citation_refs.js';
import { fixArtifactsTable } from '../server/src/db/schema/fix_artifacts.js';

type ProductionPool = ReturnType<typeof getPool>;
type Check = (pool: ProductionPool) => Promise<void>;

const REQUIRED_CITE_LEDGER_COLUMNS = [
  'evidence_hash',
  'raw_evidence',
  'ledger_hash',
] as const;

async function assertRequiredColumns(
  pool: ProductionPool,
  tableName: string,
  columns: readonly string[],
): Promise<void> {
  const result = await pool.query<{ column_name: string }>(
    `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = $1
        AND column_name = ANY($2::text[])
    `,
    [tableName, columns],
  );

  const presentColumns = new Set(result.rows.map((row) => row.column_name));
  const missingColumns = columns.filter((column) => !presentColumns.has(column));

  if (missingColumns.length > 0) {
    throw new Error(`${tableName} missing required columns: ${missingColumns.join(', ')}`);
  }
}

async function countRows(pool: ProductionPool, sql: string): Promise<number> {
  const result = await pool.query<{ count: string }>(sql);
  return Number(result.rows[0]?.count ?? 0);
}

const CHECKS: Record<string, Check> = {
  async cite_ledger_has_required_columns(pool) {
    await assertRequiredColumns(pool, citationLedgerTable, REQUIRED_CITE_LEDGER_COLUMNS);
  },

  async entity_mentions_linked_to_cite(pool) {
    const orphaned = await countRows(
      pool,
      `SELECT COUNT(*) FROM ${entityMentionsTable} WHERE cite_ledger_id IS NULL`,
    );

    if (orphaned > 0) {
      throw new Error(`${entityMentionsTable} has ${orphaned} rows without cite_ledger_id`);
    }
  },

  async score_refs_linked_to_cite(pool) {
    const orphaned = await countRows(
      pool,
      `SELECT COUNT(*) FROM ${auditScoreCitationRefsTable} WHERE cite_ledger_id IS NULL`,
    );

    if (orphaned > 0) {
      throw new Error(`${auditScoreCitationRefsTable} has ${orphaned} rows without cite_ledger_id`);
    }
  },

  async no_placeholder_scores(pool) {
    const zeroed = await countRows(
      pool,
      `
        SELECT COUNT(*)
        FROM audit_score_snapshots
        WHERE consensus_score = 0
          AND divergence_index = 0
      `,
    );

    if (zeroed > 5) {
      throw new Error(
        `Too many zero-score snapshots (${zeroed}) , placeholder logic still running`,
      );
    }
  },

  async fix_artifacts_have_cite_refs(pool) {
    const orphaned = await countRows(
      pool,
      `SELECT COUNT(*) FROM ${fixArtifactsTable} WHERE cite_ledger_id IS NULL`,
    );

    if (orphaned > 0) {
      throw new Error(`${fixArtifactsTable} has ${orphaned} rows without cite_ledger_id`);
    }
  },
};

let passed = 0;
let failed = 0;

const pool = getPool();

try {
  for (const [name, check] of Object.entries(CHECKS)) {
    try {
      await check(pool);
      console.log(`✅ ${name}`);
      passed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`❌ ${name}: ${message}`);
      failed++;
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
