import { getPool } from "../postgresql.js";

export type AuditListStatus = "running" | "completed" | "cancelled" | "stopped";
export type AuditListItemStatus =
  "waiting" | "auditing" | "completed" | "failed" | "not_run";

export interface AuditListRow {
  id: string;
  workspace_id: string;
  user_id: string;
  name: string | null;
  tier: string;
  status: AuditListStatus;
  total: number;
  stop_reason: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface AuditListItemRow {
  id: string;
  list_id: string;
  position: number;
  url: string;
  status: AuditListItemStatus;
  audit_id: string | null;
  score: number | null;
  error: string | null;
  charged_via: string | null;
  charged_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export const AUDIT_LIST_MIGRATIONS = `
CREATE TABLE IF NOT EXISTS site_crawl_audit_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL,
  user_id UUID NOT NULL,
  name TEXT,
  tier TEXT NOT NULL DEFAULT 'observer',
  status TEXT NOT NULL DEFAULT 'running',
  total INTEGER NOT NULL DEFAULT 0,
  stop_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_audit_lists_ws_created ON site_crawl_audit_lists(workspace_id, created_at DESC);
CREATE TABLE IF NOT EXISTS site_crawl_audit_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES site_crawl_audit_lists(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  audit_id TEXT,
  score NUMERIC,
  error TEXT,
  charged_via TEXT,
  charged_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_audit_list_items_list ON site_crawl_audit_list_items(list_id, position);
`;

let ready = false;
export async function ensureAuditListSchema(): Promise<void> {
  if (ready) return;
  await getPool().query(AUDIT_LIST_MIGRATIONS);
  ready = true;
}

export async function createAuditList(input: {
  workspaceId: string;
  userId: string;
  name: string | null;
  tier: string;
  urls: string[];
}): Promise<AuditListRow> {
  await ensureAuditListSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO site_crawl_audit_lists (workspace_id, user_id, name, tier, total)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        input.workspaceId,
        input.userId,
        input.name,
        input.tier,
        input.urls.length,
      ],
    );
    const list = rows[0] as AuditListRow;
    await client.query(
      `INSERT INTO site_crawl_audit_list_items (list_id, position, url)
       SELECT $1::uuid, t.ord::int, t.url FROM unnest($2::text[]) WITH ORDINALITY AS t(url, ord)`,
      [list.id, input.urls],
    );
    await client.query("COMMIT");
    return list;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function getAuditList(
  listId: string,
  workspaceId: string,
): Promise<AuditListRow | null> {
  await ensureAuditListSchema();
  const { rows } = await getPool().query(
    `SELECT * FROM site_crawl_audit_lists WHERE id = $1::uuid AND workspace_id = $2::uuid`,
    [listId, workspaceId],
  );
  return (rows[0] as AuditListRow) ?? null;
}

export async function getAuditListById(
  listId: string,
): Promise<AuditListRow | null> {
  await ensureAuditListSchema();
  const { rows } = await getPool().query(
    `SELECT * FROM site_crawl_audit_lists WHERE id = $1::uuid`,
    [listId],
  );
  return (rows[0] as AuditListRow) ?? null;
}

export async function listAuditLists(workspaceId: string, limit = 20) {
  await ensureAuditListSchema();
  const { rows } = await getPool().query(
    `SELECT l.*,
            COUNT(i.*) FILTER (WHERE i.status = 'completed')::int AS completed_count,
            COUNT(i.*) FILTER (WHERE i.status = 'failed')::int AS failed_count,
            COUNT(i.*) FILTER (WHERE i.status = 'not_run')::int AS not_run_count,
            ROUND(AVG(i.score) FILTER (WHERE i.status = 'completed'))::int AS avg_score
       FROM site_crawl_audit_lists l
       LEFT JOIN site_crawl_audit_list_items i ON i.list_id = l.id
      WHERE l.workspace_id = $1::uuid
      GROUP BY l.id
      ORDER BY l.created_at DESC
      LIMIT $2`,
    [workspaceId, limit],
  );
  return rows;
}

export async function getAuditListItems(
  listId: string,
): Promise<AuditListItemRow[]> {
  const { rows } = await getPool().query(
    `SELECT * FROM site_crawl_audit_list_items WHERE list_id = $1::uuid ORDER BY position`,
    [listId],
  );
  return rows as AuditListItemRow[];
}

export async function countRunningAuditLists(
  workspaceId: string,
): Promise<number> {
  await ensureAuditListSchema();
  const { rows } = await getPool().query(
    `SELECT COUNT(*)::int AS n FROM site_crawl_audit_lists WHERE workspace_id = $1::uuid AND status = 'running'`,
    [workspaceId],
  );
  return Number(rows[0]?.n || 0);
}

export async function listRunningAuditListIds(): Promise<string[]> {
  await ensureAuditListSchema();
  const { rows } = await getPool().query(
    `SELECT id FROM site_crawl_audit_lists WHERE status = 'running'`,
  );
  return rows.map((r: any) => String(r.id));
}

/** The next item to work on: one already started (resume) before a waiting one. */
export async function nextAuditListItem(
  listId: string,
): Promise<AuditListItemRow | null> {
  const { rows } = await getPool().query(
    `SELECT * FROM site_crawl_audit_list_items
      WHERE list_id = $1::uuid AND status IN ('auditing', 'waiting')
      ORDER BY (status = 'auditing') DESC, position
      LIMIT 1`,
    [listId],
  );
  return (rows[0] as AuditListItemRow) ?? null;
}

export async function updateAuditListItem(
  itemId: string,
  patch: Partial<AuditListItemRow>,
): Promise<void> {
  const allowed = [
    "status",
    "audit_id",
    "score",
    "error",
    "charged_via",
    "charged_at",
    "started_at",
    "finished_at",
  ] as const;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (key in patch) {
      values.push((patch as any)[key]);
      sets.push(`${key} = $${values.length}`);
    }
  }
  if (!sets.length) return;
  values.push(itemId);
  await getPool().query(
    `UPDATE site_crawl_audit_list_items SET ${sets.join(", ")} WHERE id = $${values.length}::uuid`,
    values,
  );
}

export async function markRemainingNotRun(
  listId: string,
  reason: string,
): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_audit_list_items SET status = 'not_run', error = $2, finished_at = NOW()
      WHERE list_id = $1::uuid AND status = 'waiting'`,
    [listId, reason],
  );
}

export async function finishAuditList(
  listId: string,
  status: AuditListStatus,
  stopReason: string | null = null,
): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_audit_lists SET status = $2, stop_reason = $3, finished_at = NOW(), updated_at = NOW()
      WHERE id = $1::uuid AND status = 'running'`,
    [listId, status, stopReason],
  );
}

export async function touchAuditList(listId: string): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_audit_lists SET updated_at = NOW() WHERE id = $1::uuid`,
    [listId],
  );
}

export async function getAuditScore(auditId: string): Promise<number | null> {
  try {
    const { rows } = await getPool().query(
      `SELECT visibility_score FROM audits WHERE id::text = $1 LIMIT 1`,
      [auditId],
    );
    const v = rows[0]?.visibility_score;
    return v === null || v === undefined ? null : Number(v);
  } catch {
    return null;
  }
}
