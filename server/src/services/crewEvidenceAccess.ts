/**
 * Ownership and commit rules for crew evidence.
 *
 * Fail-closed: any scan or workspace whose ownership cannot be proven from the
 * database is treated as not owned. A missing relationship is never permission.
 */
import { getPool } from './postgresql.js';

/** Statuses that mean a scan has finished writing its citation_ledger rows. */
export const COMMITTED_SCAN_STATUSES: readonly string[] = Object.freeze(['complete', 'completed']);

export function isCommittedScanStatus(status: unknown): boolean {
  return typeof status === 'string' && COMMITTED_SCAN_STATUSES.includes(status);
}

export class CrewEvidenceAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrewEvidenceAccessError';
  }
}

/**
 * Throws unless every scan id belongs to a scan whose audit is owned by userId.
 * scan_runs.audit_id is nullable: a scan with no audit has no provable owner and is rejected.
 */
export async function assertScanIdsOwned(userId: string, scanIds: string[]): Promise<void> {
  const unique = [...new Set(scanIds)];
  if (!unique.length) return;
  const res = await getPool().query(
    `SELECT sr.id
       FROM scan_runs sr
       JOIN audits a ON a.id = sr.audit_id
      WHERE sr.id = ANY($1::uuid[])
        AND a.user_id = $2`,
    [unique, userId],
  );
  const owned = new Set((res.rows as Array<{ id: string }>).map((r) => String(r.id)));
  if (unique.some((id) => !owned.has(id))) {
    throw new CrewEvidenceAccessError('One or more scans are not available to this account.');
  }
}

/** Throws unless userId is a member of the workspace. */
export async function assertWorkspaceOwned(userId: string, workspaceId: string): Promise<void> {
  const res = await getPool().query(
    `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 LIMIT 1`,
    [workspaceId, userId],
  );
  if (!res.rows.length) {
    throw new CrewEvidenceAccessError('This workspace is not available to this account.');
  }
}
