import type { PoolClient } from 'pg';

export interface CanonicalScoreCiteRow {
  id: string;
  evidence_hash: string;
}

/**
 * Loads the canonical citation ledger rows that a score snapshot must reference.
 * The score lineage anchor is citation_ledger.id + citation_ledger.evidence_hash.
 */
export async function loadCanonicalScoreCiteRows(
  db: PoolClient,
  scanId: string,
): Promise<CanonicalScoreCiteRow[]> {
  const { rows } = await db.query<CanonicalScoreCiteRow>(
    `SELECT cl.id, cl.evidence_hash
       FROM citation_ledger cl
       JOIN scan_runs sr ON sr.id = cl.scan_id
      WHERE cl.scan_id = $1
         OR sr.audit_id = $1
      ORDER BY cl.created_at ASC, cl.id ASC`,
    [scanId],
  );

  if (rows.length === 0) {
    throw new Error(`[scoringWorker] No cite ledger rows for scan ${scanId} , cannot create score snapshot`);
  }

  return rows;
}
