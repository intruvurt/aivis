/**
 * teamFeaturesService.ts — team-facing workflow features on top of workspaces.
 *
 *  1. Citation Watch assignments: a tracked query/competitor/url assigned to a
 *     teammate with status + optional due date. Turns audit findings into
 *     accountable team work items (logged to workspace_activity_log).
 *  2. Share links: revocable, read-only viewer tokens scoped to ONE workspace
 *     domain. Raw token is returned exactly once; only a sha256 hash is stored.
 *  3. Weekly Team Digest: per-workspace opt-in summary email (audits run, score
 *     movement per domain, open assignments), dispatched by a startup loop.
 *
 * Tables ship via incremental patch 052 in postgresql.ts.
 */
import { createHash, randomBytes } from 'crypto';
import { getPool } from './postgresql.js';
import { logWorkspaceActivity } from './workspaceActivityService.js';
import { isEmailDeliveryConfigured, sendTeamDigestEmail } from './emailService.js';

// ─── Citation Watch assignments ──────────────────────────────────────────────

export type WatchTargetType = 'query' | 'competitor' | 'url';
export type WatchStatus = 'open' | 'done' | 'dismissed';

export interface WatchAssignment {
  id: string;
  workspace_id: string;
  assignee_user_id: string;
  assignee_email?: string;
  assigned_by_user_id: string;
  target_type: WatchTargetType;
  target_value: string;
  note: string | null;
  status: WatchStatus;
  due_at: string | null;
  resolved_at: string | null;
  created_at: string;
}

export async function createWatchAssignment(args: {
  workspaceId: string;
  assigneeUserId: string;
  assignedByUserId: string;
  targetType: WatchTargetType;
  targetValue: string;
  note?: string | null;
  dueAt?: string | null;
}): Promise<WatchAssignment> {
  const pool = getPool();

  // Assignee must be a member of the workspace — assignments to outsiders are meaningless.
  const member = await pool.query(
    `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
    [args.workspaceId, args.assigneeUserId],
  );
  if (member.rows.length === 0) throw new Error('ASSIGNEE_NOT_MEMBER');

  const { rows } = await pool.query(
    `INSERT INTO workspace_watch_assignments
       (workspace_id, assignee_user_id, assigned_by_user_id, target_type, target_value, note, due_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      args.workspaceId,
      args.assigneeUserId,
      args.assignedByUserId,
      args.targetType,
      args.targetValue.slice(0, 500),
      args.note ? String(args.note).slice(0, 1000) : null,
      args.dueAt || null,
    ],
  );

  await logWorkspaceActivity({
    workspaceId: args.workspaceId,
    userId: args.assignedByUserId,
    type: 'watch_assignment_created',
    metadata: { assignmentId: rows[0].id, targetType: args.targetType, targetValue: args.targetValue, assigneeUserId: args.assigneeUserId },
  }).catch(() => undefined);

  return rows[0] as WatchAssignment;
}

export async function listWatchAssignments(
  workspaceId: string,
  filters?: { status?: WatchStatus; assigneeUserId?: string },
): Promise<WatchAssignment[]> {
  const pool = getPool();
  const where: string[] = ['a.workspace_id = $1'];
  const params: unknown[] = [workspaceId];
  if (filters?.status) {
    params.push(filters.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filters?.assigneeUserId) {
    params.push(filters.assigneeUserId);
    where.push(`a.assignee_user_id = $${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT a.*, u.email AS assignee_email
       FROM workspace_watch_assignments a
       LEFT JOIN users u ON u.id = a.assignee_user_id
      WHERE ${where.join(' AND ')}
      ORDER BY (a.status = 'open') DESC, a.due_at NULLS LAST, a.created_at DESC
      LIMIT 200`,
    params,
  );
  return rows as WatchAssignment[];
}

export async function updateWatchAssignmentStatus(args: {
  workspaceId: string;
  assignmentId: string;
  actorUserId: string;
  actorCanManageTeam: boolean;
  status: WatchStatus;
}): Promise<WatchAssignment | null> {
  const pool = getPool();
  const existing = await pool.query(
    `SELECT * FROM workspace_watch_assignments WHERE id = $1 AND workspace_id = $2`,
    [args.assignmentId, args.workspaceId],
  );
  const row = existing.rows[0];
  if (!row) return null;

  // Only the assignee or a team manager may change status.
  if (String(row.assignee_user_id) !== args.actorUserId && !args.actorCanManageTeam) {
    throw new Error('ASSIGNMENT_FORBIDDEN');
  }

  const { rows } = await pool.query(
    `UPDATE workspace_watch_assignments
        SET status = $3,
            resolved_at = CASE WHEN $3 IN ('done','dismissed') THEN NOW() ELSE NULL END,
            updated_at = NOW()
      WHERE id = $1 AND workspace_id = $2
      RETURNING *`,
    [args.assignmentId, args.workspaceId, args.status],
  );

  await logWorkspaceActivity({
    workspaceId: args.workspaceId,
    userId: args.actorUserId,
    type: 'watch_assignment_status',
    metadata: { assignmentId: args.assignmentId, status: args.status },
  }).catch(() => undefined);

  return (rows[0] as WatchAssignment) || null;
}

export async function deleteWatchAssignment(workspaceId: string, assignmentId: string): Promise<boolean> {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `DELETE FROM workspace_watch_assignments WHERE id = $1 AND workspace_id = $2`,
    [assignmentId, workspaceId],
  );
  return (rowCount ?? 0) > 0;
}

// ─── Share links (read-only viewer tokens) ───────────────────────────────────

function hashShareToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export async function createShareLink(args: {
  workspaceId: string;
  createdByUserId: string;
  domain: string;
  label?: string | null;
  expiresInDays?: number | null;
}): Promise<{ id: string; token: string; domain: string; expires_at: string | null }> {
  const pool = getPool();
  const rawToken = randomBytes(24).toString('base64url');
  const expiresAt =
    args.expiresInDays && args.expiresInDays > 0
      ? new Date(Date.now() + Math.min(365, args.expiresInDays) * 86400_000).toISOString()
      : null;

  const domain = String(args.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!domain || !domain.includes('.')) throw new Error('INVALID_DOMAIN');

  const { rows } = await pool.query(
    `INSERT INTO workspace_share_links (workspace_id, created_by_user_id, domain, label, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, domain, expires_at`,
    [args.workspaceId, args.createdByUserId, domain, args.label ? String(args.label).slice(0, 120) : null, hashShareToken(rawToken), expiresAt],
  );

  await logWorkspaceActivity({
    workspaceId: args.workspaceId,
    userId: args.createdByUserId,
    type: 'share_link_created',
    metadata: { shareLinkId: rows[0].id, domain },
  }).catch(() => undefined);

  return { id: String(rows[0].id), token: rawToken, domain: rows[0].domain, expires_at: rows[0].expires_at };
}

export async function listShareLinks(workspaceId: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, domain, label, expires_at, revoked_at, view_count, last_viewed_at, created_at
       FROM workspace_share_links
      WHERE workspace_id = $1
      ORDER BY created_at DESC
      LIMIT 100`,
    [workspaceId],
  );
  return rows;
}

export async function revokeShareLink(workspaceId: string, shareLinkId: string, actorUserId: string): Promise<boolean> {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `UPDATE workspace_share_links SET revoked_at = NOW() WHERE id = $1 AND workspace_id = $2 AND revoked_at IS NULL`,
    [shareLinkId, workspaceId],
  );
  if ((rowCount ?? 0) > 0) {
    await logWorkspaceActivity({
      workspaceId,
      userId: actorUserId,
      type: 'share_link_revoked',
      metadata: { shareLinkId },
    }).catch(() => undefined);
    return true;
  }
  return false;
}

/**
 * Resolve a raw share token to its read-only payload: the latest completed
 * audit for the link's workspace+domain. Returns null for unknown, revoked,
 * or expired tokens (indistinguishable to the caller by design).
 */
export async function resolveShareLink(rawToken: string): Promise<{
  domain: string;
  label: string | null;
  workspace_name: string | null;
  audit: { url: string; visibility_score: number; analyzed_at: string; category_grades: unknown } | null;
} | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT l.id, l.workspace_id, l.domain, l.label, w.name AS workspace_name
       FROM workspace_share_links l
       LEFT JOIN workspaces w ON w.id = l.workspace_id
      WHERE l.token_hash = $1
        AND l.revoked_at IS NULL
        AND (l.expires_at IS NULL OR l.expires_at > NOW())
      LIMIT 1`,
    [hashShareToken(rawToken)],
  );
  const link = rows[0];
  if (!link) return null;

  // Best-effort view accounting; never block the read on it.
  pool
    .query(`UPDATE workspace_share_links SET view_count = view_count + 1, last_viewed_at = NOW() WHERE id = $1`, [link.id])
    .catch(() => undefined);

  const audits = await pool.query(
    `SELECT url, visibility_score, result, created_at
       FROM audits
      WHERE workspace_id = $1
        AND status = 'completed'
        AND (url ILIKE '%' || $2 || '%')
      ORDER BY created_at DESC
      LIMIT 1`,
    [link.workspace_id, link.domain],
  );
  const audit = audits.rows[0];

  return {
    domain: String(link.domain),
    label: link.label ? String(link.label) : null,
    workspace_name: link.workspace_name ? String(link.workspace_name) : null,
    audit: audit
      ? {
          url: String(audit.url),
          visibility_score: Number(audit.visibility_score) || 0,
          analyzed_at: new Date(audit.created_at).toISOString(),
          category_grades: (audit.result && (audit.result.category_grades ?? audit.result?.analysis_result?.category_grades)) || [],
        }
      : null,
  };
}

// ─── Weekly Team Digest ──────────────────────────────────────────────────────

export async function getDigestSettings(workspaceId: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT workspace_id, enabled, frequency, last_sent_at, updated_at FROM workspace_digest_settings WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows[0] || { workspace_id: workspaceId, enabled: false, frequency: 'weekly', last_sent_at: null };
}

export async function setDigestEnabled(workspaceId: string, enabled: boolean, actorUserId: string) {
  const pool = getPool();
  await pool.query(
    `INSERT INTO workspace_digest_settings (workspace_id, enabled, updated_by_user_id, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (workspace_id) DO UPDATE SET enabled = $2, updated_by_user_id = $3, updated_at = NOW()`,
    [workspaceId, enabled, actorUserId],
  );
  await logWorkspaceActivity({
    workspaceId,
    userId: actorUserId,
    type: enabled ? 'digest_enabled' : 'digest_disabled',
    metadata: {},
  }).catch(() => undefined);
  return getDigestSettings(workspaceId);
}

export interface TeamDigestData {
  workspaceName: string;
  auditsRunLast7d: number;
  domains: Array<{ domain: string; latestScore: number; previousScore: number | null; delta: number | null }>;
  openAssignments: Array<{ assigneeEmail: string; targetType: string; targetValue: string; dueAt: string | null }>;
}

export async function computeTeamDigest(workspaceId: string): Promise<TeamDigestData> {
  const pool = getPool();

  const ws = await pool.query(`SELECT name FROM workspaces WHERE id = $1`, [workspaceId]);
  const workspaceName = String(ws.rows[0]?.name || 'Workspace');

  const countRes = await pool.query(
    `SELECT count(*)::int n FROM audits WHERE workspace_id = $1 AND created_at > NOW() - INTERVAL '7 days'`,
    [workspaceId],
  );

  // Latest vs previous completed score per normalized domain (top 10 most recently audited).
  const domainsRes = await pool.query(
    `WITH ranked AS (
       SELECT COALESCE(normalized_url, url) AS domain,
              visibility_score,
              created_at,
              ROW_NUMBER() OVER (PARTITION BY COALESCE(normalized_url, url) ORDER BY created_at DESC) AS rn
         FROM audits
        WHERE workspace_id = $1 AND status = 'completed'
     )
     SELECT a.domain,
            a.visibility_score AS latest_score,
            b.visibility_score AS previous_score,
            a.created_at
       FROM ranked a
       LEFT JOIN ranked b ON b.domain = a.domain AND b.rn = 2
      WHERE a.rn = 1
      ORDER BY a.created_at DESC
      LIMIT 10`,
    [workspaceId],
  );

  const assignmentsRes = await pool.query(
    `SELECT u.email AS assignee_email, a.target_type, a.target_value, a.due_at
       FROM workspace_watch_assignments a
       LEFT JOIN users u ON u.id = a.assignee_user_id
      WHERE a.workspace_id = $1 AND a.status = 'open'
      ORDER BY a.due_at NULLS LAST, a.created_at ASC
      LIMIT 25`,
    [workspaceId],
  );

  return {
    workspaceName,
    auditsRunLast7d: Number(countRes.rows[0]?.n || 0),
    domains: domainsRes.rows.map((r: any) => {
      const latest = Number(r.latest_score) || 0;
      const prev = r.previous_score === null || r.previous_score === undefined ? null : Number(r.previous_score);
      return {
        domain: String(r.domain || '').replace(/^https?:\/\//, '').replace(/\/$/, ''),
        latestScore: latest,
        previousScore: prev,
        delta: prev === null ? null : Math.round((latest - prev) * 10) / 10,
      };
    }),
    openAssignments: assignmentsRes.rows.map((r: any) => ({
      assigneeEmail: String(r.assignee_email || 'unassigned'),
      targetType: String(r.target_type),
      targetValue: String(r.target_value),
      dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
    })),
  };
}

export async function sendDigestForWorkspace(workspaceId: string): Promise<{ sent: number }> {
  const pool = getPool();
  const digest = await computeTeamDigest(workspaceId);

  const members = await pool.query(
    `SELECT u.email
       FROM workspace_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = $1 AND COALESCE(u.is_test, FALSE) = FALSE`,
    [workspaceId],
  );

  let sent = 0;
  for (const row of members.rows) {
    const email = String(row.email || '').trim();
    if (!email || email.endsWith('@aivis.internal')) continue;
    try {
      await sendTeamDigestEmail({ to: email, digest });
      sent++;
    } catch (err: any) {
      console.warn(`[TeamDigest] send failed for ${email}: ${err?.message || err}`);
    }
  }

  await pool.query(
    `INSERT INTO workspace_digest_settings (workspace_id, enabled, last_sent_at)
     VALUES ($1, TRUE, NOW())
     ON CONFLICT (workspace_id) DO UPDATE SET last_sent_at = NOW()`,
    [workspaceId],
  );

  return { sent };
}

let digestLoopStarted = false;

/**
 * Hourly sweep: send the weekly digest for every workspace that opted in and
 * hasn't received one in ~7 days. No-ops cleanly when email isn't configured.
 */
export function startTeamDigestLoop(): void {
  if (digestLoopStarted) return;
  digestLoopStarted = true;

  const sweep = async () => {
    if (!isEmailDeliveryConfigured()) return;
    try {
      const pool = getPool();
      const due = await pool.query(
        `SELECT workspace_id FROM workspace_digest_settings
          WHERE enabled = TRUE
            AND (last_sent_at IS NULL OR last_sent_at < NOW() - INTERVAL '6 days 12 hours')
          LIMIT 50`,
      );
      for (const row of due.rows) {
        const wsId = String(row.workspace_id);
        try {
          const { sent } = await sendDigestForWorkspace(wsId);
          console.log(`[TeamDigest] workspace ${wsId.slice(0, 8)}…: sent ${sent} digest emails`);
        } catch (err: any) {
          console.warn(`[TeamDigest] workspace ${wsId.slice(0, 8)}… failed: ${err?.message || err}`);
        }
      }
    } catch (err: any) {
      // Table may not exist yet on first boot before patch 052 runs — quiet skip.
      if (!/relation .* does not exist/i.test(String(err?.message || ''))) {
        console.warn(`[TeamDigest] sweep failed: ${err?.message || err}`);
      }
    }
  };

  setInterval(() => void sweep(), 60 * 60 * 1000).unref?.();
  setTimeout(() => void sweep(), 90 * 1000).unref?.();
  console.log('[TeamDigest] weekly digest loop started (hourly sweep)');
}
