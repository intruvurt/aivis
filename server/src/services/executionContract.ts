import crypto from 'node:crypto';
import { getPool } from './postgresql.js';
import type { Request } from 'express';
import { interceptWithFallback } from '../agents/supervisor/index.js';
import type { InterceptionContext } from '../agents/supervisor/types.js';

export interface ExecutionContext {
  traceId: string;
  userId: string;
  workspaceId?: string | null;
  action: string;
  source: 'http' | 'worker' | 'scheduler' | 'mcp' | 'dataset' | 'citation';
  payload: unknown;
  metadata?: Record<string, unknown>;
}

export interface SupervisorDecision {
  approved: boolean;
  modifiedPayload?: unknown;
  costScore: number;
  trustScore: number;
  traceId: string;
  verdict: 'clean' | 'corrected' | 'flagged' | 'rejected';
}

export interface ExecutionResult {
  approved: boolean;
  modifiedPayload?: unknown;
  costScore: number;
  trustScore: number;
  traceId: string;
}

let ensuredTraceTable = false;

async function ensureTraceTable(): Promise<void> {
  if (ensuredTraceTable) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS execution_traces (
      id BIGSERIAL PRIMARY KEY,
      trace_id TEXT NOT NULL UNIQUE,
      user_id TEXT,
      workspace_id TEXT,
      action TEXT NOT NULL,
      source TEXT NOT NULL,
      worker_id TEXT,
      outcome TEXT NOT NULL,
      supervisor_verdict TEXT NOT NULL,
      approved BOOLEAN NOT NULL,
      cost_score NUMERIC NOT NULL,
      trust_score NUMERIC NOT NULL,
      latency_ms INTEGER NOT NULL,
      payload_json JSONB,
      decision_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  ensuredTraceTable = true;
}

function coerceOutput(payload: unknown): string {
  if (typeof payload === 'string') return payload;
  return JSON.stringify(payload ?? {});
}

function toInterceptionContext(input: ExecutionContext): InterceptionContext {
  const payloadAny = (input.payload && typeof input.payload === 'object') ? input.payload as Record<string, unknown> : {};
  const crawled = payloadAny.crawledData && typeof payloadAny.crawledData === 'object'
    ? payloadAny.crawledData as Record<string, unknown>
    : {};

  return {
    scanId: input.traceId,
    userId: input.userId || 'system',
    entityUrl: String(payloadAny.url || payloadAny.entityUrl || input.metadata?.url || 'https://aivis.biz'),
    tier: String(input.metadata?.tier || 'observer'),
    rawLlmOutput: coerceOutput(payloadAny.rawLlmOutput || payloadAny.output || input.payload),
    models: Array.isArray(payloadAny.models) ? payloadAny.models.map((m) => String(m)) : ['control-plane'],
    crawledData: {
      pageText: String(crawled.pageText || ''),
      metaDescription: String(crawled.metaDescription || ''),
      entities: Array.isArray(crawled.entities) ? crawled.entities.map((e) => String(e)) : [],
      citations: Array.isArray(crawled.citations)
        ? crawled.citations.map((c) => ({
            url: String((c as any)?.url || ''),
            snippet: String((c as any)?.snippet || ''),
            engine: String((c as any)?.engine || 'unknown'),
          }))
        : [],
      mentionSources: Array.isArray(crawled.mentionSources)
        ? crawled.mentionSources.map((s) => String(s))
        : [],
    },
    workflowStartedAt: new Date().toISOString(),
  };
}

function estimateCostScore(ctx: ExecutionContext): number {
  const payloadSize = JSON.stringify(ctx.payload ?? {}).length;
  return Math.min(100, Math.max(1, Math.ceil(payloadSize / 2048)));
}

function estimateTrustScore(verdict: SupervisorDecision['verdict']): number {
  if (verdict === 'clean') return 90;
  if (verdict === 'corrected') return 70;
  if (verdict === 'flagged') return 30;
  return 0;
}

export async function recordExecutionTrace(input: {
  ctx: ExecutionContext;
  decision: SupervisorDecision;
  latencyMs: number;
  outcome: string;
  workerId?: string;
}): Promise<void> {
  await ensureTraceTable();
  const pool = getPool();
  await pool.query(
    `INSERT INTO execution_traces (
      trace_id, user_id, workspace_id, action, source, worker_id, outcome,
      supervisor_verdict, approved, cost_score, trust_score, latency_ms,
      payload_json, decision_json
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9,$10,$11,$12,
      $13::jsonb,$14::jsonb
    )
    ON CONFLICT (trace_id) DO UPDATE SET
      outcome = EXCLUDED.outcome,
      supervisor_verdict = EXCLUDED.supervisor_verdict,
      approved = EXCLUDED.approved,
      cost_score = EXCLUDED.cost_score,
      trust_score = EXCLUDED.trust_score,
      latency_ms = EXCLUDED.latency_ms,
      decision_json = EXCLUDED.decision_json`,
    [
      input.ctx.traceId,
      input.ctx.userId || null,
      input.ctx.workspaceId || null,
      input.ctx.action,
      input.ctx.source,
      input.workerId || null,
      input.outcome,
      input.decision.verdict,
      input.decision.approved,
      input.decision.costScore,
      input.decision.trustScore,
      Math.max(0, Math.trunc(input.latencyMs)),
      JSON.stringify(input.ctx.payload ?? {}),
      JSON.stringify(input.decision),
    ],
  );
}

export async function supervisorIntercept(ctx: ExecutionContext): Promise<SupervisorDecision> {
  const started = Date.now();
  const interception = await interceptWithFallback(toInterceptionContext(ctx));
  const latencyMs = Date.now() - started;

  const verdict = interception.verdict;
  const decision: SupervisorDecision = {
    approved: verdict === 'clean' || verdict === 'corrected',
    modifiedPayload: verdict === 'corrected' ? interception.sanitizedOutput : undefined,
    costScore: estimateCostScore(ctx),
    trustScore: estimateTrustScore(verdict),
    traceId: ctx.traceId,
    verdict,
  };

  await recordExecutionTrace({
    ctx,
    decision,
    latencyMs,
    outcome: decision.approved ? 'allowed' : 'rejected',
    workerId: String(ctx.metadata?.workerId || ''),
  }).catch(() => undefined);

  return decision;
}

export function deriveTraceId(req?: Request): string {
  const fromReq = req ? String(req.headers['x-trace-id'] || req.headers['x-request-id'] || '').trim() : '';
  return fromReq || crypto.randomUUID();
}

export async function listExecutionTraces(limit: number, userId: string): Promise<any[]> {
  if (!userId) return [];
  await ensureTraceTable();
  const pool = getPool();
  const safeLimit = Math.max(1, Math.min(limit, 200));
  const { rows } = await pool.query(
    `SELECT trace_id, user_id, workspace_id, action, source, worker_id, outcome,
            supervisor_verdict, approved, cost_score, trust_score, latency_ms, created_at
     FROM execution_traces
     WHERE user_id::text = $2
     ORDER BY created_at DESC
     LIMIT $1`,
    [safeLimit, userId],
  );
  return rows;
}

export async function getExecutionTraceById(traceId: string, userId: string): Promise<any | null> {
  if (!userId) return null;
  await ensureTraceTable();
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM execution_traces WHERE trace_id = $1 AND user_id::text = $2 LIMIT 1`,
    [traceId, userId],
  );
  return rows[0] || null;
}

export async function pruneExecutionTraces(retentionDays = 90): Promise<number> {
  await ensureTraceTable();
  const pool = getPool();
  const { rowCount } = await pool.query(
    `DELETE FROM execution_traces WHERE created_at < NOW() - INTERVAL '1 day' * $1`,
    [retentionDays],
  );
  return rowCount ?? 0;
}
