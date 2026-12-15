import { getPool } from './postgresql.js';
import { deriveAuditLifecycle, toAuditStorageStatus } from './auditLifecycle.js';

type Db = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

/**
 * Merge fields from a background check that finished after the audit was saved
 * (late answer presence, the multi-model probe) into the stored result, and
 * recompute audit_lifecycle and the row status from the merged result.
 *
 * Without the recompute, the stored lifecycle written at save time ("pending",
 * basis "unavailable") stayed forever and the report header kept saying
 * "Evidence state: pending" after every result was in (nike.com, 15 Dec).
 *
 * `onlyIf` lets a caller skip the write when the stored result has moved on
 * (e.g. only fill answer presence while it is still pending).
 */
export async function patchAuditResult(
  auditId: string,
  patch: Record<string, unknown>,
  onlyIf?: (current: Record<string, unknown>) => boolean,
  db?: Db,
): Promise<boolean> {
  if (!auditId) return false;
  const pool = (db || getPool()) as Db & { connect?: () => Promise<Db & { release: () => void }> };
  const client = typeof pool.connect === 'function' ? await pool.connect() : null;
  const q: Db = client || pool;
  try {
    await q.query('BEGIN');
    const { rows } = await q.query(`SELECT result FROM audits WHERE id = $1 FOR UPDATE`, [auditId]);
    if (!rows.length) {
      await q.query('ROLLBACK');
      console.warn(`[audit-late-patch] audit ${auditId} not found; fields not saved: ${Object.keys(patch).join(',')}`);
      return false;
    }
    const raw = rows[0].result;
    const current = (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
    if (onlyIf && !onlyIf(current)) {
      await q.query('ROLLBACK');
      return false;
    }
    const merged: Record<string, unknown> = { ...current, ...patch };
    const lifecycle = deriveAuditLifecycle(merged);
    merged.audit_lifecycle = lifecycle;
    await q.query(
      `UPDATE audits SET result = $1::jsonb, status = $2, updated_at = NOW() WHERE id = $3`,
      [JSON.stringify(merged), toAuditStorageStatus(lifecycle), auditId],
    );
    await q.query('COMMIT');
    return true;
  } catch (err) {
    await q.query('ROLLBACK').catch(() => undefined);
    console.warn('[audit-late-patch] failed:', err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    client?.release();
  }
}
