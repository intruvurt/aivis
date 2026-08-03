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

export { AUDIT_ACCESS_SQL };