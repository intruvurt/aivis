/**
 * agentRequestLog.ts
 *
 * Immutable per-invocation transaction log for all external agent, MCP,
 * WebMCP, and external API tool calls.
 *
 * Usage pattern (write-once, update-on-complete):
 *   const logId = await openAgentRequest({ traceId, userId, source, toolName, ... })
 *   // ... execute tool ...
 *   await closeAgentRequest(logId, { status: 'success', elapsedMs, quotaConsumed })
 */

import { getPool } from './postgresql.js';

export type AgentRequestSource = 'mcp' | 'webmcp' | 'external_api' | 'oauth';
export type AgentRequestStatus = 'pending' | 'success' | 'failed' | 'quota_exceeded' | 'rejected' | 'capability_unavailable';

export interface OpenAgentRequestArgs {
  traceId: string;
  userId: string | null;
  workspaceId?: string | null;
  source: AgentRequestSource;
  toolName?: string;
  canonicalTool?: string;
  authType?: string;
  apiKeyId?: string | null;
  tier: string;
  clientIp?: string;
  userAgent?: string;
  requestHash?: string;
  idempotencyKey?: string;
}

export interface CloseAgentRequestArgs {
  status: AgentRequestStatus;
  elapsedMs?: number;
  quotaConsumed?: number;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Write the initial pending row.
 * Returns the log row id, pass to closeAgentRequest on completion.
 */
export async function openAgentRequest(args: OpenAgentRequestArgs): Promise<string> {
  const pool = getPool();
  try {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO agent_request_log (
         trace_id, user_id, workspace_id, source,
         tool_name, canonical_tool, auth_type, api_key_id,
         tier, client_ip, user_agent, request_hash,
         idempotency_key, status, created_at
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11, $12,
         $13, 'pending', NOW()
       ) RETURNING id`,
      [
        args.traceId,
        args.userId || null,
        args.workspaceId || null,
        args.source,
        args.toolName || null,
        args.canonicalTool || null,
        args.authType || null,
        args.apiKeyId || null,
        args.tier,
        args.clientIp || null,
        args.userAgent ? args.userAgent.slice(0, 512) : null,
        args.requestHash || null,
        args.idempotencyKey || null,
      ],
    );
    return rows[0].id;
  } catch (err) {
    // Non-blocking, observability must never break execution
    console.error('[agentRequestLog] openAgentRequest failed:', (err as Error).message);
    return '';
  }
}

/**
 * Update the pending row with final status, timing, and quota consumed.
 * Idempotent: no-ops if logId is empty (openAgentRequest failed silently).
 */
export async function closeAgentRequest(
  logId: string,
  args: CloseAgentRequestArgs,
): Promise<void> {
  if (!logId) return;
  const pool = getPool();
  try {
    await pool.query(
      `UPDATE agent_request_log
          SET status        = $2,
              elapsed_ms    = $3,
              quota_consumed = COALESCE($4, quota_consumed),
              error_code    = $5,
              error_message = $6,
              completed_at  = NOW()
        WHERE id = $1`,
      [
        logId,
        args.status,
        args.elapsedMs ?? null,
        args.quotaConsumed ?? null,
        args.errorCode || null,
        args.errorMessage ? args.errorMessage.slice(0, 1024) : null,
      ],
    );
  } catch (err) {
    console.error('[agentRequestLog] closeAgentRequest failed:', (err as Error).message);
  }
}

// ── Query helpers ─────────────────────────────────────────────────────────────

export interface AgentRequestRow {
  id: string;
  trace_id: string;
  source: AgentRequestSource;
  tool_name: string | null;
  canonical_tool: string | null;
  tier: string;
  quota_consumed: number;
  status: AgentRequestStatus;
  elapsed_ms: number | null;
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

/**
 * Return the last N requests for a user, newest first.
 * Used by /api/mcp/requests and internal observability endpoints.
 */
export async function listAgentRequests(
  userId: string,
  opts: {
    limit?: number;
    offset?: number;
    source?: AgentRequestSource;
    tool?: string;
    status?: AgentRequestStatus;
    daysBack?: number;
  } = {},
): Promise<{ rows: AgentRequestRow[]; total: number }> {
  const pool = getPool();
  const limit = Math.min(opts.limit ?? 50, 200);
  const offset = opts.offset ?? 0;
  const daysBack = opts.daysBack ?? 30;

  const conditions: string[] = [
    `user_id = $1`,
    `created_at >= NOW() - INTERVAL '${Number(daysBack)} days'`,
  ];
  const params: unknown[] = [userId];

  if (opts.source) {
    params.push(opts.source);
    conditions.push(`source = $${params.length}`);
  }
  if (opts.tool) {
    params.push(opts.tool);
    conditions.push(`(tool_name = $${params.length} OR canonical_tool = $${params.length})`);
  }
  if (opts.status) {
    params.push(opts.status);
    conditions.push(`status = $${params.length}`);
  }

  const where = conditions.join(' AND ');

  const [dataRes, countRes] = await Promise.all([
    pool.query<AgentRequestRow>(
      `SELECT id, trace_id, source, tool_name, canonical_tool, tier,
              quota_consumed, status, elapsed_ms, error_code, created_at, completed_at
         FROM agent_request_log
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    pool.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM agent_request_log WHERE ${where}`,
      params,
    ),
  ]);

  return { rows: dataRes.rows, total: Number(countRes.rows[0]?.total ?? 0) };
}

/**
 * Aggregate quota consumed per tool for a user in the current month.
 * Used by the usage dashboard and quota enforcement diagnostics.
 */
export async function getAgentRequestUsageSummary(userId: string): Promise<
  Array<{ tool_name: string | null; source: string; calls: number; quota_consumed: number }>
> {
  const pool = getPool();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { rows } = await pool.query(
    `SELECT tool_name, source,
            COUNT(*) AS calls,
            SUM(quota_consumed) AS quota_consumed
       FROM agent_request_log
      WHERE user_id = $1
        AND status = 'success'
        AND created_at >= $2
      GROUP BY tool_name, source
      ORDER BY quota_consumed DESC`,
    [userId, monthStart],
  );
  return rows.map((r) => ({
    tool_name: r.tool_name,
    source: r.source,
    calls: Number(r.calls),
    quota_consumed: Number(r.quota_consumed),
  }));
}

export async function getPlatformAgentRequestUsageSummary(opts: {
  daysBack?: number;
  source?: AgentRequestSource;
  status?: AgentRequestStatus;
} = {}): Promise<{
  totals: { requests: number; quota_consumed: number; unique_users: number };
  by_tool: Array<{ tool_name: string | null; source: string; calls: number; quota_consumed: number; unique_users: number }>;
  by_status: Array<{ status: string; calls: number }>;
}> {
  const pool = getPool();
  const daysBack = Math.min(Math.max(Number(opts.daysBack || 30), 1), 365);
  const conditions: string[] = [`created_at >= NOW() - INTERVAL '${daysBack} days'`];
  const params: unknown[] = [];

  if (opts.source) {
    params.push(opts.source);
    conditions.push(`source = $${params.length}`);
  }
  if (opts.status) {
    params.push(opts.status);
    conditions.push(`status = $${params.length}`);
  }

  const where = conditions.join(' AND ');
  const [totalsRes, toolRes, statusRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS requests,
              COALESCE(SUM(quota_consumed), 0)::numeric AS quota_consumed,
              COUNT(DISTINCT user_id)::int AS unique_users
         FROM agent_request_log
        WHERE ${where}`,
      params,
    ),
    pool.query(
      `SELECT tool_name, source,
              COUNT(*)::int AS calls,
              COALESCE(SUM(quota_consumed), 0)::numeric AS quota_consumed,
              COUNT(DISTINCT user_id)::int AS unique_users
         FROM agent_request_log
        WHERE ${where}
        GROUP BY tool_name, source
        ORDER BY calls DESC
        LIMIT 100`,
      params,
    ),
    pool.query(
      `SELECT status, COUNT(*)::int AS calls
         FROM agent_request_log
        WHERE ${where}
        GROUP BY status
        ORDER BY calls DESC`,
      params,
    ),
  ]);

  const totals = totalsRes.rows[0] || {};
  return {
    totals: {
      requests: Number(totals.requests || 0),
      quota_consumed: Number(totals.quota_consumed || 0),
      unique_users: Number(totals.unique_users || 0),
    },
    by_tool: toolRes.rows.map((r) => ({
      tool_name: r.tool_name,
      source: r.source,
      calls: Number(r.calls || 0),
      quota_consumed: Number(r.quota_consumed || 0),
      unique_users: Number(r.unique_users || 0),
    })),
    by_status: statusRes.rows.map((r) => ({
      status: String(r.status || ''),
      calls: Number(r.calls || 0),
    })),
  };
}
