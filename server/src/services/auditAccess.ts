import { getPool } from './postgresql.js';

type DbLike = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

const AUDIT_ACCESS_SQL = `SELECT a.*
   FROM audits a
  WHERE a.id = $1
    AND (
      a.user_id = $2
      OR EXISTS (
        SELECT 1
          FROM workspace_members wm
         WHERE wm.workspace_id = a.workspace_id
           AND wm.user_id = $2
      )
    )
  LIMIT 1`;

export async function loadAccessibleAuditWithColumns(
  auditId: string,
  userId: string,
  columns: string,
  db: DbLike = getPool(),
): Promise<Record<string, unknown> | null> {
  const { rows } = await db.query(
    `SELECT ${columns}
           FROM audits a
          WHERE a.id = $1
            AND (
              a.user_id = $2
              OR EXISTS (
                SELECT 1
                  FROM workspace_members wm
                 WHERE wm.workspace_id = a.workspace_id
                   AND wm.user_id = $2
              )
            )
          LIMIT 1`,
    [auditId, userId],
  );
  return (rows[0] as Record<string, unknown>) || null;
}

export async function loadAccessibleAudit(
  auditId: string,
  userId: string,
  db: DbLike = getPool(),
): Promise<Record<string, unknown> | null> {
  return loadAccessibleAuditWithColumns(auditId, userId, 'a.*', db);
}

export async function userCanAccessAudit(
  auditId: string,
  userId: string,
  db: DbLike = getPool(),
): Promise<boolean> {
  const row = await loadAccessibleAudit(auditId, userId, db);
  return !!row;
}

/**
 * Delete rule for an audit the caller can already read: its creator may delete
 * it, and so may an owner/admin of the workspace it belongs to.
 */
export async function userCanDeleteAudit(
  audit: Record<string, unknown>,
  userId: string,
  db: DbLike = getPool(),
): Promise<boolean> {
  if (!userId) return false;
  if (String(audit.user_id || '') === userId) return true;
  const workspaceId = audit.workspace_id ? String(audit.workspace_id) : '';
  if (!workspaceId) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM workspace_members
      WHERE workspace_id = $1 AND user_id = $2 AND role IN ('owner', 'admin')
      LIMIT 1`,
    [workspaceId, userId],
  );
  return rows.length > 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A "scan id" in graph/visibility tables is either an audits.id or a scans.id
 * whose audit_id the caller can access. Fails closed on non-UUID input.
 */
export async function userCanAccessScan(
  scanId: string,
  userId: string,
  db: DbLike = getPool(),
): Promise<boolean> {
  if (!userId || !UUID_RE.test(scanId)) return false;
  if (await userCanAccessAudit(scanId, userId, db)) return true;
  const { rows } = await db.query(`SELECT audit_id FROM scans WHERE id = $1 LIMIT 1`, [scanId]);
  const auditId = rows[0]?.audit_id ? String(rows[0].audit_id) : '';
  return auditId ? userCanAccessAudit(auditId, userId, db) : false;
}

export { AUDIT_ACCESS_SQL };
/**
 * SQL condition that limits a user's own audit history to the workspace being
 * viewed. Audits written before workspace_id was recorded (NULL) belong to the
 * user's default (personal) workspace, so they show there and nowhere else.
 * `wsParam` and `isDefaultParam` are the $ positions of the workspace id and a
 * boolean "this is the default workspace".
 */
export function personalWorkspaceAuditCondition(wsParam: number, isDefaultParam: number): string {
  return `(a.workspace_id = $${wsParam}::uuid OR ($${isDefaultParam}::boolean AND a.workspace_id IS NULL))`;
}
