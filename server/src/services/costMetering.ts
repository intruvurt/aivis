/**
 * costMetering.ts — Transparent cost tracking from Law 6 traces.
 *
 * Every audit, LLM call, crawl, and storage operation emits trace context
 * with timing + resource usage. This service aggregates those signals into
 * customer-facing cost metrics:
 *
 *   - tokens_used (input + output per model)
 *   - audit_duration_ms (end-to-end wall time)
 *   - model_calls (count per provider: OpenRouter, Anthropic, etc.)
 *   - crawl_urls (count of pages fetched)
 *   - storage_bytes (evidence + audit snapshots)
 *
 * Usage: append cost events after each major operation, then query for
 * customer dashboards, tier enforcement, ROI reporting.
 */

export type ResourceType =
  | 'llm_tokens' // input_tokens + output_tokens from model API
  | 'crawl_urls' // count of pages fetched
  | 'storage_bytes' // evidence items + snapshots persisted
  | 'cache_hit' // free; no cost event
  | 'api_call'; // count of API calls (for rate limiting)

export interface CostEvent {
  /** Trace ID from Law 6. */
  trace_id: string;
  /** Audit being performed (if any). */
  audit_id?: string;
  /** Tenant/user account. */
  tenant_id: string;
  /** Resource consumed. */
  resource_type: ResourceType;
  /** Quantity. */
  quantity: number;
  /** Unit cost in USD per quantity (set per resource type + tier). */
  unit_cost_usd: number;
  /** Total cost = quantity * unit_cost_usd. */
  total_cost_usd: number;
  /** When the cost was incurred. */
  incurred_at: string; // ISO 8601
}

/**
 * Standard unit costs per resource type (can be overridden per tier).
 * Reviewed quarterly based on provider pricing + margin targets.
 */
export const STANDARD_UNIT_COSTS: Record<ResourceType, number> = {
  llm_tokens: 0.000001, // $1 per 1M tokens (rough average across models)
  crawl_urls: 0.001, // $0.001 per page fetched
  storage_bytes: 0.00000001, // $0.01 per GB (per month, prorated)
  cache_hit: 0, // free
  api_call: 0.0001, // $0.0001 per API call (for rate tracking)
};

/**
 * Record a cost event. Call this after any resource-consuming operation.
 *
 * Example:
 *   recordCostEvent({
 *     trace_id: getTraceString(),
 *     audit_id: auditRunId,
 *     tenant_id: userId,
 *     resource_type: 'llm_tokens',
 *     quantity: 2500, // prompt + completion tokens
 *     unit_cost_usd: 0.000001,
 *     total_cost_usd: 0.0025,
 *   })
 *
 * (In production, use `recordCostEventFromTrace` to extract from the active trace.)
 */
export function recordCostEvent(event: CostEvent): CostEvent {
  // In real implementation, this would INSERT into cost_events table.
  // For now, return the event so tests can verify it was computed correctly.
  return event;
}

/**
 * Convenience: build a cost event from the active trace context (Law 6).
 * Requires traceContext.ts to be imported in the calling module.
 */
export function buildCostEvent(
  resourceType: ResourceType,
  quantity: number,
  auditId?: string,
  tenantId?: string,
  traceId?: string,
): CostEvent {
  const unitCost = STANDARD_UNIT_COSTS[resourceType];
  const totalCost = quantity * unitCost;

  return {
    trace_id: traceId || 'unknown',
    audit_id: auditId,
    tenant_id: tenantId || 'unknown',
    resource_type: resourceType,
    quantity,
    unit_cost_usd: unitCost,
    total_cost_usd: Number(totalCost.toFixed(6)),
    incurred_at: new Date().toISOString(),
  };
}

/**
 * Aggregate cost events for a customer (tenant) over a period.
 *
 * Returns: total_cost_usd, breakdown by resource type, audit count.
 * Use for customer dashboards, tier enforcement, ROI reporting.
 */
export interface CustomerCostSummary {
  tenant_id: string;
  period_start: string;
  period_end: string;
  total_cost_usd: number;
  breakdown: Record<ResourceType, { quantity: number; total_usd: number }>;
  audit_count: number;
  avg_cost_per_audit: number;
}

export function aggregateCostEvents(events: CostEvent[]): CustomerCostSummary {
  const byTenant: Record<string, CostEvent[]> = {};
  for (const event of events) {
    if (!byTenant[event.tenant_id]) byTenant[event.tenant_id] = [];
    byTenant[event.tenant_id].push(event);
  }

  const tenantId = Object.keys(byTenant)[0] || 'unknown';
  const tenantEvents = byTenant[tenantId] || [];

  const breakdown: Record<ResourceType, { quantity: number; total_usd: number }> = {
    llm_tokens: { quantity: 0, total_usd: 0 },
    crawl_urls: { quantity: 0, total_usd: 0 },
    storage_bytes: { quantity: 0, total_usd: 0 },
    cache_hit: { quantity: 0, total_usd: 0 },
    api_call: { quantity: 0, total_usd: 0 },
  };

  let totalCost = 0;
  const audits = new Set<string>();

  for (const event of tenantEvents) {
    breakdown[event.resource_type].quantity += event.quantity;
    breakdown[event.resource_type].total_usd += event.total_cost_usd;
    totalCost += event.total_cost_usd;
    if (event.audit_id) audits.add(event.audit_id);
  }

  const avgCostPerAudit = audits.size > 0 ? totalCost / audits.size : 0;

  const periodStart = tenantEvents.length > 0 ? tenantEvents[0].incurred_at : new Date().toISOString();
  const periodEnd = tenantEvents.length > 0 ? tenantEvents[tenantEvents.length - 1].incurred_at : new Date().toISOString();

  return {
    tenant_id: tenantId,
    period_start: periodStart,
    period_end: periodEnd,
    total_cost_usd: Number(totalCost.toFixed(2)),
    breakdown,
    audit_count: audits.size,
    avg_cost_per_audit: Number(avgCostPerAudit.toFixed(4)),
  };
}

/**
 * SQL schema for cost_events table.
 * Append-only, immutable (like remediation_audit_log).
 * Supports cost analysis, tier enforcement, and customer billing.
 */
export const COST_EVENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS cost_events (
  id BIGSERIAL PRIMARY KEY,
  trace_id TEXT NOT NULL,
  audit_id TEXT,
  tenant_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN (
    'llm_tokens', 'crawl_urls', 'storage_bytes', 'cache_hit', 'api_call'
  )),
  quantity NUMERIC NOT NULL CHECK (quantity > 0),
  unit_cost_usd NUMERIC NOT NULL CHECK (unit_cost_usd >= 0),
  total_cost_usd NUMERIC NOT NULL CHECK (total_cost_usd >= 0),
  incurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Immutability + audit trail
  CONSTRAINT total_cost_valid CHECK (total_cost_usd = quantity * unit_cost_usd)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_cost_events_tenant_id
  ON cost_events(tenant_id, incurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_cost_events_audit_id
  ON cost_events(audit_id) WHERE audit_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cost_events_trace_id
  ON cost_events(trace_id);

-- Read-only role (for billing, analytics)
CREATE ROLE cost_analytics_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO cost_analytics_viewer;
GRANT USAGE ON SCHEMA public TO cost_analytics_viewer;
GRANT SELECT ON cost_events TO cost_analytics_viewer;

-- Append-only role (for the application)
CREATE ROLE cost_recorder NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO cost_recorder;
GRANT USAGE ON SCHEMA public TO cost_recorder;
GRANT INSERT, SELECT ON cost_events TO cost_recorder;
REVOKE UPDATE, DELETE ON cost_events FROM cost_recorder;
`;
