import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { getPool } from './postgresql.js';

const ENTITLEMENT_SIGNING_SECRET =
  String(process.env.ENTITLEMENT_SIGNING_SECRET || process.env.JWT_SECRET || '').trim();

const DEFAULT_TRACE_HEADER = 'x-trace-id';

let ensuredMcpIdempotencyTable = false;
let ensuredWorkerExecutionTable = false;

export type McpExecutionEnvelope = {
  user_id: string;
  plan_id: string;
  entitlement_signature: string;
  quota_snapshot_hash: string;
  idempotency_key: string;
};

export function getOrCreateTraceId(req: Request, res?: Response): string {
  const fromHeader = String(req.headers[DEFAULT_TRACE_HEADER] || req.headers['x-request-id'] || '').trim();
  const traceId = fromHeader || crypto.randomUUID();
  (req as any).traceId = traceId;
  if (res && !res.getHeader('X-Trace-Id')) {
    res.setHeader('X-Trace-Id', traceId);
  }
  return traceId;
}

export function buildQuotaSnapshotHash(input: {
  userId: string;
  planId: string;
  quotaLimit: number;
  monthStart: string;
  monthEnd: string;
}): string {
  const canonical = `${input.userId}|${input.planId}|${input.quotaLimit}|${input.monthStart}|${input.monthEnd}`;
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function buildEntitlementSignature(input: {
  userId: string;
  planId: string;
  quotaSnapshotHash: string;
}): string {
  if (!ENTITLEMENT_SIGNING_SECRET) {
    return '';
  }
  const payload = `${input.userId}|${input.planId}|${input.quotaSnapshotHash}`;
  return crypto
    .createHmac('sha256', ENTITLEMENT_SIGNING_SECRET)
    .update(payload)
    .digest('hex');
}

export function verifyMcpExecutionEnvelope(input: {
  envelope: McpExecutionEnvelope;
  authenticatedUserId: string;
  authenticatedPlanId: string;
  quotaLimit: number;
  monthStart: string;
  monthEnd: string;
}): { ok: true } | { ok: false; error: string; code: string } {
  const { envelope } = input;
  if (!envelope?.user_id || !envelope?.plan_id || !envelope?.entitlement_signature || !envelope?.quota_snapshot_hash || !envelope?.idempotency_key) {
    return { ok: false, error: 'Missing required execution_context fields', code: 'MCP_CONTEXT_INVALID' };
  }

  if (envelope.user_id !== input.authenticatedUserId) {
    return { ok: false, error: 'execution_context.user_id does not match authenticated principal', code: 'MCP_CONTEXT_USER_MISMATCH' };
  }

  if (envelope.plan_id !== input.authenticatedPlanId) {
    return { ok: false, error: 'execution_context.plan_id does not match authoritative tier', code: 'MCP_CONTEXT_PLAN_MISMATCH' };
  }

  const expectedHash = buildQuotaSnapshotHash({
    userId: input.authenticatedUserId,
    planId: input.authenticatedPlanId,
    quotaLimit: input.quotaLimit,
    monthStart: input.monthStart,
    monthEnd: input.monthEnd,
  });

  if (expectedHash !== envelope.quota_snapshot_hash) {
    return { ok: false, error: 'execution_context.quota_snapshot_hash mismatch', code: 'MCP_CONTEXT_HASH_MISMATCH' };
  }

  const expectedSig = buildEntitlementSignature({
    userId: input.authenticatedUserId,
    planId: input.authenticatedPlanId,
    quotaSnapshotHash: expectedHash,
  });

  if (!expectedSig) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, error: 'Server entitlement signing secret is not configured', code: 'MCP_SIGNATURE_MISCONFIGURED' };
    }
    return { ok: true };
  }

  if (expectedSig !== envelope.entitlement_signature) {
    return { ok: false, error: 'execution_context.entitlement_signature is invalid', code: 'MCP_CONTEXT_SIGNATURE_INVALID' };
  }

  return { ok: true };
}

async function ensureMcpIdempotencyTable(): Promise<void> {
  if (ensuredMcpIdempotencyTable) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mcp_call_idempotency (
      id BIGSERIAL PRIMARY KEY,
      user_id UUID NOT NULL,
      idempotency_key TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      response_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, idempotency_key)
    )
  `);
  ensuredMcpIdempotencyTable = true;
}

export async function claimMcpIdempotency(args: {
  userId: string;
  idempotencyKey: string;
  toolName: string;
  traceId: string;
  payloadHash: string;
}): Promise<
  | { status: 'claimed' }
  | { status: 'in_progress' }
  | { status: 'completed'; responseJson: any }
> {
  await ensureMcpIdempotencyTable();
  const pool = getPool();
  const inserted = await pool.query(
    `INSERT INTO mcp_call_idempotency (user_id, idempotency_key, tool_name, trace_id, payload_hash, status)
     VALUES ($1, $2, $3, $4, $5, 'pending')
     ON CONFLICT (user_id, idempotency_key) DO NOTHING`,
    [args.userId, args.idempotencyKey, args.toolName, args.traceId, args.payloadHash],
  );

  if ((inserted.rowCount || 0) > 0) {
    return { status: 'claimed' };
  }

  const { rows } = await pool.query(
    `SELECT status, response_json FROM mcp_call_idempotency
     WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1`,
    [args.userId, args.idempotencyKey],
  );
  const row = rows[0];
  if (!row) return { status: 'in_progress' };
  if (row.status === 'completed' && row.response_json) {
    return { status: 'completed', responseJson: row.response_json };
  }
  return { status: 'in_progress' };
}

export async function completeMcpIdempotency(args: {
  userId: string;
  idempotencyKey: string;
  responseJson: any;
}): Promise<void> {
  await ensureMcpIdempotencyTable();
  const pool = getPool();
  await pool.query(
    `UPDATE mcp_call_idempotency
     SET status = 'completed', response_json = $3::jsonb, updated_at = NOW()
     WHERE user_id = $1 AND idempotency_key = $2`,
    [args.userId, args.idempotencyKey, JSON.stringify(args.responseJson)],
  );
}

export async function failMcpIdempotency(args: {
  userId: string;
  idempotencyKey: string;
}): Promise<void> {
  await ensureMcpIdempotencyTable();
  const pool = getPool();
  await pool.query(
    `UPDATE mcp_call_idempotency
     SET status = 'failed', updated_at = NOW()
     WHERE user_id = $1 AND idempotency_key = $2`,
    [args.userId, args.idempotencyKey],
  );
}

async function ensureWorkerExecutionTable(): Promise<void> {
  if (ensuredWorkerExecutionTable) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS worker_job_executions (
      id BIGSERIAL PRIMARY KEY,
      worker_name TEXT NOT NULL,
      job_type TEXT NOT NULL,
      job_id TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      cost_units NUMERIC NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress',
      result_hash TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      UNIQUE (job_type, job_id, dedupe_key)
    )
  `);
  ensuredWorkerExecutionTable = true;
}

export async function claimWorkerExecution(args: {
  workerName: string;
  jobType: string;
  jobId: string;
  dedupeKey: string;
  traceId: string;
  costUnits: number;
  /**
   * An 'in_progress' claim older than this is treated as abandoned (the
   * worker that held it crashed or was timed out by the queue) and may be
   * taken over. Omit to never take over a live claim.
   */
  staleAfterMs?: number;
}): Promise<{ status: 'claimed' } | { status: 'already_completed' } | { status: 'in_progress' }> {
  await ensureWorkerExecutionTable();
  const pool = getPool();

  const ceiling = Number(process.env.WORKER_DAILY_COST_CEILING_UNITS || 0);
  if (Number.isFinite(ceiling) && ceiling > 0) {
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(cost_units), 0)::numeric AS used
       FROM worker_job_executions
       WHERE DATE(started_at) = CURRENT_DATE AND status = 'completed'`,
      [],
    );
    const used = Number(rows[0]?.used || 0);
    if (used + args.costUnits > ceiling) {
      throw new Error(`Worker daily cost ceiling reached (${used}/${ceiling})`);
    }
  }

  const inserted = await pool.query(
    `INSERT INTO worker_job_executions (worker_name, job_type, job_id, dedupe_key, trace_id, cost_units, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'in_progress')
     ON CONFLICT (job_type, job_id, dedupe_key) DO NOTHING`,
    [args.workerName, args.jobType, args.jobId, args.dedupeKey, args.traceId, args.costUnits],
  );

  if ((inserted.rowCount || 0) > 0) return { status: 'claimed' };

  // A retry of a job whose earlier attempt failed (or was abandoned) must be
  // able to run again. Without this, every retry after failWorkerExecution()
  // looked like a duplicate and the job was "completed" with no result.
  const staleAfterMs = Number(args.staleAfterMs);
  const reclaimed = await pool.query(
    `UPDATE worker_job_executions
     SET status = 'in_progress', trace_id = $4, worker_name = $5, started_at = NOW(),
         completed_at = NULL, result_hash = NULL
     WHERE job_type = $1 AND job_id = $2 AND dedupe_key = $3
       AND (
         status = 'failed'
         OR ($6::bigint > 0 AND status = 'in_progress'
             AND started_at < NOW() - ($6::bigint * INTERVAL '1 millisecond'))
       )`,
    [
      args.jobType,
      args.jobId,
      args.dedupeKey,
      args.traceId,
      args.workerName,
      Number.isFinite(staleAfterMs) && staleAfterMs > 0 ? Math.floor(staleAfterMs) : 0,
    ],
  );
  if ((reclaimed.rowCount || 0) > 0) return { status: 'claimed' };

  const { rows } = await pool.query(
    `SELECT status FROM worker_job_executions
     WHERE job_type = $1 AND job_id = $2 AND dedupe_key = $3
     LIMIT 1`,
    [args.jobType, args.jobId, args.dedupeKey],
  );
  const status = String(rows[0]?.status || 'in_progress');
  if (status === 'completed') return { status: 'already_completed' };
  return { status: 'in_progress' };
}

export async function completeWorkerExecution(args: {
  jobType: string;
  jobId: string;
  dedupeKey: string;
  resultHash: string;
}): Promise<void> {
  await ensureWorkerExecutionTable();
  const pool = getPool();
  await pool.query(
    `UPDATE worker_job_executions
     SET status = 'completed', result_hash = $4, completed_at = NOW()
     WHERE job_type = $1 AND job_id = $2 AND dedupe_key = $3`,
    [args.jobType, args.jobId, args.dedupeKey, args.resultHash],
  );
}

export async function failWorkerExecution(args: {
  jobType: string;
  jobId: string;
  dedupeKey: string;
}): Promise<void> {
  await ensureWorkerExecutionTable();
  const pool = getPool();
  await pool.query(
    `UPDATE worker_job_executions
     SET status = 'failed', completed_at = NOW()
     WHERE job_type = $1 AND job_id = $2 AND dedupe_key = $3`,
    [args.jobType, args.jobId, args.dedupeKey],
  );
}

export function computeDeterministicHash(input: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
