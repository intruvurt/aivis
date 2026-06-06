/**
 * traceContext.ts — Law 6: Observability Before Features
 *
 * Every request, job, async operation, and database call must carry a trace context:
 *   trace_id   → unique per logical operation chain (follows a user request → queue jobs)
 *   span_id    → unique per operation (synchronous call, async task, etc.)
 *   audit_id   → links to the audit being performed (if any)
 *   tenant_id  → workspace/user for data isolation
 *   worker_id  → identifies which worker (bull queue job, lambda, etc.)
 *
 * Without a trace, the event does not exist for observability purposes.
 *
 * Implementation: AsyncLocalStorage (Node.js native async context), similar to tenantContext.ts.
 * Propagation: HTTP middleware extracts/generates trace_id from headers; queue jobs carry it;
 * database operations inject it as comments or tags for log correlation.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';

/** Trace context for a single logical operation chain. */
export interface TraceContext {
  /** Unique per logical chain (persists across queued jobs spawned by this request). */
  trace_id: string;
  /** Unique per operation (regenerated for sub-operations). */
  span_id: string;
  /** Audit being performed, if any. */
  audit_id?: string | null;
  /** Workspace/user for RLS + correlation. */
  tenant_id?: string | null;
  /** Which worker/process (background job, queue consumer, lambda, etc.). */
  worker_id?: string | null;
  /** Timestamp when the trace started (ISO 8601). */
  started_at: string;
}

const traceStorage = new AsyncLocalStorage<TraceContext>();

/** Express middleware: extract/generate trace context for the request. Mount EARLY. */
export function bindTraceContext(req: Request, _res: Response, next: NextFunction): void {
  const traceId =
    (req.headers['x-trace-id'] as string) ||
    (req.headers['traceparent'] as string)?.split('-')[1] || // OpenTelemetry W3C format
    randomUUID();

  const spanId = randomUUID();

  const ctx: TraceContext = {
    trace_id: traceId,
    span_id: spanId,
    started_at: new Date().toISOString(),
  };

  // Pass trace context to response headers for downstream services.
  res.setHeader('x-trace-id', traceId);
  res.setHeader('x-span-id', spanId);

  traceStorage.run(ctx, () => next());
}

/** Populate the active request's trace context with audit/tenant info. */
export function enrichTraceContext(partial: Partial<TraceContext>): void {
  const ctx = traceStorage.getStore();
  if (ctx) {
    if (partial.audit_id) ctx.audit_id = partial.audit_id;
    if (partial.tenant_id) ctx.tenant_id = partial.tenant_id;
    if (partial.worker_id) ctx.worker_id = partial.worker_id;
  }
}

/** Get the current trace context, or null outside a bound context. */
export function getTraceContext(): TraceContext | null {
  return traceStorage.getStore() ?? null;
}

/** Create a new child span (increments depth; reuses trace_id). */
export function createChildSpan(): TraceContext {
  const parent = traceStorage.getStore();
  if (!parent) {
    return {
      trace_id: randomUUID(),
      span_id: randomUUID(),
      started_at: new Date().toISOString(),
    };
  }

  return {
    trace_id: parent.trace_id,
    span_id: randomUUID(),
    audit_id: parent.audit_id,
    tenant_id: parent.tenant_id,
    worker_id: parent.worker_id,
    started_at: new Date().toISOString(),
  };
}

/** Run `fn` with an explicit trace context (e.g. background jobs). */
export function runWithTraceContext<T>(ctx: TraceContext, fn: () => T): T {
  return traceStorage.run({ ...ctx }, fn);
}

/** Run `fn` in a new child span context (same trace_id, new span_id). */
export function runWithChildSpan<T>(fn: (span: TraceContext) => T): T {
  const span = createChildSpan();
  return traceStorage.run(span, () => fn(span));
}

/**
 * Format the trace context as a JSON object for logging.
 * Use in every structured log: `log({ ...getTraceJSON(), message: '...', level: 'info' })`
 */
export function getTraceJSON(): Record<string, string | null> {
  const ctx = getTraceContext();
  return {
    trace_id: ctx?.trace_id ?? null,
    span_id: ctx?.span_id ?? null,
    audit_id: ctx?.audit_id ?? null,
    tenant_id: ctx?.tenant_id ?? null,
    worker_id: ctx?.worker_id ?? null,
  };
}

/**
 * Convenience: formatted trace string for inline logging.
 * Use: `console.log(\`[\${getTraceString()}] message\`)`
 */
export function getTraceString(): string {
  const ctx = getTraceContext();
  if (!ctx) return 'trace=none';
  return `trace=${ctx.trace_id.slice(0, 8)}.${ctx.span_id.slice(0, 8)}${ctx.audit_id ? `#${ctx.audit_id.slice(0, 8)}` : ''}`;
}
