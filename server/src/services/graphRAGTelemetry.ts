/**
 * GraphRAGTelemetry — observability layer for the Graph Knowledge Layer.
 *
 * Tracks graph ingestion throughput, entity resolution cache-hit rates,
 * claim cluster growth, resolution distribution (VERIFIED/DEGRADED/CONTRADICTORY),
 * and ANN similarity query latencies. Publishes metrics to the structured log
 * stream so they surface in Sentry/Datadog/Railway dashboards without coupling
 * to a specific observability vendor.
 *
 * Lifecycle:
 *   await GraphRAGTelemetry.init()   — call once at server startup
 *   GraphRAGTelemetry.record(event)  — fire-and-forget from graph workers
 *   GraphRAGTelemetry.flush()        — called during graceful shutdown
 */

import { getPool } from './postgresql.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type GraphTelemetryEventType =
  | 'graph_ingestion_started'
  | 'graph_ingestion_completed'
  | 'graph_ingestion_failed'
  | 'entity_resolved'
  | 'entity_created'
  | 'claim_inserted'
  | 'cluster_resolved'
  | 'resolution_written'
  | 'ann_query';

export interface GraphTelemetryEvent {
  type: GraphTelemetryEventType;
  scanId?: string;
  entityId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
  timestamp?: string;
}

interface AggregatedCounts {
  ingestions_started: number;
  ingestions_completed: number;
  ingestions_failed: number;
  entities_resolved: number;
  entities_created: number;
  claims_inserted: number;
  clusters_resolved: number;
  resolutions_written: number;
  ann_queries: number;
  ann_total_ms: number;
}

// ── State ─────────────────────────────────────────────────────────────────────

let _initialized = false;
let _buffer: GraphTelemetryEvent[] = [];
const _counts: AggregatedCounts = {
  ingestions_started: 0,
  ingestions_completed: 0,
  ingestions_failed: 0,
  entities_resolved: 0,
  entities_created: 0,
  claims_inserted: 0,
  clusters_resolved: 0,
  resolutions_written: 0,
  ann_queries: 0,
  ann_total_ms: 0,
};

const FLUSH_INTERVAL_MS = 60_000; // 1 minute
let _flushTimer: ReturnType<typeof setInterval> | null = null;

// ── Core ──────────────────────────────────────────────────────────────────────

function incrementCounter(type: GraphTelemetryEventType, durationMs?: number) {
  switch (type) {
    case 'graph_ingestion_started': _counts.ingestions_started++; break;
    case 'graph_ingestion_completed': _counts.ingestions_completed++; break;
    case 'graph_ingestion_failed': _counts.ingestions_failed++; break;
    case 'entity_resolved': _counts.entities_resolved++; break;
    case 'entity_created': _counts.entities_created++; break;
    case 'claim_inserted': _counts.claims_inserted++; break;
    case 'cluster_resolved': _counts.clusters_resolved++; break;
    case 'resolution_written': _counts.resolutions_written++; break;
    case 'ann_query':
      _counts.ann_queries++;
      _counts.ann_total_ms += durationMs ?? 0;
      break;
  }
}

async function persistFlush(): Promise<void> {
  if (
    _counts.ingestions_started === 0 &&
    _counts.ingestions_completed === 0 &&
    _counts.ingestions_failed === 0
  ) {
    return; // nothing to persist
  }

  const snapshot = { ..._counts };
  // Reset after snapshot
  for (const key of Object.keys(_counts) as (keyof AggregatedCounts)[]) {
    _counts[key] = 0;
  }

  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO telemetry_snapshots (subsystem, counters, recorded_at)
       VALUES ('graph_rag', $1::jsonb, NOW())`,
      [JSON.stringify(snapshot)],
    );
  } catch {
    // telemetry_snapshots may not exist yet; log and carry on
    console.log(
      '[GraphRAGTelemetry] flush:',
      `ingestions=${snapshot.ingestions_completed}/${snapshot.ingestions_started}`,
      `entities=${snapshot.entities_created}+${snapshot.entities_resolved}`,
      `claims=${snapshot.claims_inserted}`,
      `ann_avg_ms=${snapshot.ann_queries > 0 ? Math.round(snapshot.ann_total_ms / snapshot.ann_queries) : 0}`,
    );
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

export const GraphRAGTelemetry = {
  async init(): Promise<void> {
    if (_initialized) return;
    _initialized = true;
    _flushTimer = setInterval(() => {
      void persistFlush();
    }, FLUSH_INTERVAL_MS);
    // Don't block startup if timer ref keeps process alive
    if (_flushTimer && typeof _flushTimer === 'object' && 'unref' in _flushTimer) {
      _flushTimer.unref();
    }
    console.log('[GraphRAGTelemetry] Initialized (flush every 60s)');
  },

  record(event: GraphTelemetryEvent): void {
    if (!_initialized) return;
    incrementCounter(event.type, event.durationMs);
    _buffer.push({ ...event, timestamp: event.timestamp ?? new Date().toISOString() });
    // Cap buffer to prevent unbounded growth
    if (_buffer.length > 10_000) {
      _buffer = _buffer.slice(-5_000);
    }
  },

  async flush(): Promise<void> {
    await persistFlush();
    _buffer = [];
  },

  /** Read-only snapshot for /health or /api/system/telemetry */
  snapshot(): Readonly<AggregatedCounts> & { buffered: number } {
    return { ..._counts, buffered: _buffer.length };
  },

  stop(): void {
    if (_flushTimer) {
      clearInterval(_flushTimer);
      _flushTimer = null;
    }
    _initialized = false;
  },
};
