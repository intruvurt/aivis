/**
 * Audit Observability and Operational Monitoring
 *
 * Tracks audit execution from start to finish:
 *  - Ledger write events (citeLedger commits)
 *  - Pipeline stage transitions and timings
 *  - Service call successes/failures
 *  - Error rates and backpressure signals
 *
 * All events are indexed by auditId + stageName for replay/verification.
 */

// Generic Redis-like interface to avoid ioredis dependency in shared
export interface RedisClient {
  xadd(key: string, id: string, ...args: any[]): Promise<string>;
  xrange(key: string, start: string, end: string): Promise<Array<[string, string[]]>>;
  expire(key: string, seconds: number): Promise<any>;
  keys(pattern: string): Promise<string[]>;
}

export interface AuditEvent {
  auditId: string;
  timestamp: string;
  stage: string;
  eventType: 'stage_start' | 'stage_end' | 'ledger_write' | 'service_call' | 'error' | 'warning';
  duration?: number;
  status?: 'ok' | 'partial' | 'failed';
  details: Record<string, unknown>;
}

// Backward-compatible alias used by shared barrel exports.
export type ObservabilityEvent = AuditEvent;

export interface LedgerWriteEvent extends AuditEvent {
  eventType: 'ledger_write';
  details: {
    ledgerId: string;
    rows: number;
    hash: string; // SHA-256 of the ledger commit
    stage: string; // which stage committed this
    timestamp: string;
  };
}

export interface ServiceCallEvent extends AuditEvent {
  eventType: 'service_call';
  details: {
    service: string;
    method: string;
    status: 'success' | 'timeout' | 'error' | 'degraded';
    duration: number;
    errorMessage?: string;
    fallbackUsed?: string;
  };
}

export class AuditObserver {
  private redis: RedisClient;
  private auditId: string;
  private streamKey: string;

  constructor(redis: RedisClient, auditId: string) {
    this.redis = redis;
    this.auditId = auditId;
    this.streamKey = `audit:${auditId}:trace`;
  }

  /**
   * Record a pipeline stage starting
   */
  async recordStageStart(stage: string, context: Record<string, unknown> = {}): Promise<void> {
    await this.logEvent({
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'stage_start',
      details: context,
    });
  }

  /**
   * Record a pipeline stage completing
   */
  async recordStageEnd(stage: string, status: 'ok' | 'partial' | 'failed', duration: number, context: Record<string, unknown> = {}): Promise<void> {
    await this.logEvent({
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'stage_end',
      status,
      duration,
      details: context,
    });
  }

  /**
   * Record a ledger write (citation evidence commit)
   */
  async recordLedgerWrite(ledgerId: string, rowCount: number, hash: string, stage: string): Promise<void> {
    const event: LedgerWriteEvent = {
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'ledger_write',
      details: {
        ledgerId,
        rows: rowCount,
        hash,
        stage,
        timestamp: new Date().toISOString(),
      },
    };
    await this.logEvent(event);
  }

  /**
   * Record a service API call
   */
  async recordServiceCall(
    service: string,
    method: string,
    status: 'success' | 'timeout' | 'error' | 'degraded',
    duration: number,
    stage: string,
    errorMessage?: string,
    fallbackUsed?: string,
  ): Promise<void> {
    const event: ServiceCallEvent = {
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'service_call',
      details: {
        service,
        method,
        status,
        duration,
        errorMessage,
        fallbackUsed,
      },
    };
    await this.logEvent(event);
  }

  /**
   * Record an error
   */
  async recordError(stage: string, message: string, context: Record<string, unknown> = {}): Promise<void> {
    await this.logEvent({
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'error',
      status: 'failed',
      details: { message, ...context },
    });
  }

  /**
   * Record a warning
   */
  async recordWarning(stage: string, message: string, context: Record<string, unknown> = {}): Promise<void> {
    await this.logEvent({
      auditId: this.auditId,
      timestamp: new Date().toISOString(),
      stage,
      eventType: 'warning',
      details: { message, ...context },
    });
  }

  /**
   * Write event to Redis stream for durability and replay
   */
  private async logEvent(event: AuditEvent): Promise<void> {
    try {
      await this.redis.xadd(
        this.streamKey,
        '*',
        'event',
        JSON.stringify(event),
      );
      // Set expiry so old traces don't consume storage forever
      await this.redis.expire(this.streamKey, 7 * 86400); // 7 days
    } catch (e) {
      console.error(`[AuditObserver] Failed to log event for ${this.auditId}:`, e);
    }
  }

  /**
   * Retrieve complete audit trace
   */
  async getTrace(): Promise<AuditEvent[]> {
    try {
      const entries = await this.redis.xrange(this.streamKey, '-', '+');
      return entries
        .filter(([_id, fields]) => fields.length > 0)
        .map(([_id, fields]) => {
          const eventStr = fields[fields.indexOf('event') + 1];
          return JSON.parse(eventStr || '{}') as AuditEvent;
        });
    } catch (e) {
      console.error(`[AuditObserver] Failed to retrieve trace for ${this.auditId}:`, e);
      return [];
    }
  }

  /**
   * Get summary statistics about this audit
   */
  async getSummary(): Promise<{
    auditId: string;
    totalStages: number;
    successfulStages: number;
    failedStages: number;
    ledgerWrites: number;
    totalDuration: number;
    serviceErrors: number;
    serviceTimeouts: number;
  }> {
    const trace = await this.getTrace();

    const stageEnds = trace.filter(e => e.eventType === 'stage_end');
    const ledgerWrites = trace.filter(e => e.eventType === 'ledger_write');
    const serviceCalls = trace.filter(e => e.eventType === 'service_call');
    const errors = trace.filter(e => e.eventType === 'error');

    const totalDuration = stageEnds.reduce((sum, e) => sum + (e.duration || 0), 0);

    return {
      auditId: this.auditId,
      totalStages: stageEnds.length,
      successfulStages: stageEnds.filter(e => e.status === 'ok').length,
      failedStages: stageEnds.filter(e => e.status === 'failed').length,
      ledgerWrites: ledgerWrites.length,
      totalDuration,
      serviceErrors: (serviceCalls.filter(e => (e as ServiceCallEvent).details.status === 'error') || []).length,
      serviceTimeouts: (serviceCalls.filter(e => (e as ServiceCallEvent).details.status === 'timeout') || []).length,
    };
  }
}

/**
 * System-wide metrics for operational dashboards
 */
export interface SystemMetrics {
  timestamp: string;
  period: 'last_hour' | 'last_24h';
  audits: {
    total: number;
    successful: number;
    failed: number;
    avgDuration: number;
  };
  services: Record<string, {
    calls: number;
    errors: number;
    timeouts: number;
    avgDuration: number;
    errorRate: number;
  }>;
  queue: {
    pending: number;
    processing: number;
    failed: number;
    avgQueueTime: number;
  };
  ledger: {
    totalWrites: number;
    totalRows: number;
    avgRowsPerWrite: number;
  };
}

/**
 * Collect system-wide metrics from Redis
 */
export async function collectSystemMetrics(
  redis: RedisClient,
  period: 'last_hour' | 'last_24h' = 'last_hour',
  opts?: {
    /** Optional provider that returns aggregated queue metrics (BullMQ or other queueing system) */
    queueStats?: () => Promise<{ pending: number; processing: number; failed: number; avgQueueTime: number }>;
  },
): Promise<SystemMetrics> {
  const ttlSeconds = period === 'last_hour' ? 3600 : 86400;
  const cutoffTime = new Date(Date.now() - ttlSeconds * 1000).toISOString();

  // Count audits
  const auditKeys = await redis.keys('audit:*:trace');
  const audits = {
    total: auditKeys.length,
    successful: 0,
    failed: 0,
    avgDuration: 0,
  };

  // Collect service call metrics
  const serviceMetrics: Record<string, { calls: number; errors: number; timeouts: number; durations: number[] }> = {};

  let totalLedgerWrites = 0;
  let totalLedgerRows = 0;

  for (const key of auditKeys) {
    try {
      const entries = await redis.xrange(key, cutoffTime, '+');
      let stageFailed = false;

      for (const [_id, fields] of entries) {
        const eventStr = fields[fields.indexOf('event') + 1];
        const event = JSON.parse(eventStr || '{}') as AuditEvent;

        if (event.eventType === 'stage_end') {
          if (event.status === 'failed') stageFailed = true;
          audits.avgDuration += event.duration || 0;
        }

        if (event.eventType === 'service_call') {
          const svc = (event as ServiceCallEvent).details.service;
          if (!serviceMetrics[svc]) {
            serviceMetrics[svc] = { calls: 0, errors: 0, timeouts: 0, durations: [] };
          }
          serviceMetrics[svc].calls++;
          if ((event as ServiceCallEvent).details.status === 'error') serviceMetrics[svc].errors++;
          if ((event as ServiceCallEvent).details.status === 'timeout') serviceMetrics[svc].timeouts++;
          serviceMetrics[svc].durations.push((event as ServiceCallEvent).details.duration);
        }

        if (event.eventType === 'ledger_write') {
          totalLedgerWrites++;
          totalLedgerRows += ((event as LedgerWriteEvent).details.rows || 0);
        }
      }

      if (!stageFailed) audits.successful++;
      else audits.failed++;
    } catch (e) {
      console.error(`[SystemMetrics] Error processing ${key}:`, e);
    }
  }

  audits.avgDuration = audits.total > 0 ? audits.avgDuration / audits.total : 0;

  // Best-effort: allow caller to provide queue metrics via opts.queueStats
  let pending = 0;
  let processing = 0;
  let failed = 0;
  let avgQueueTime = 0;
  if (opts?.queueStats) {
    try {
      const q = await opts.queueStats();
      pending = q.pending ?? 0;
      processing = q.processing ?? 0;
      failed = q.failed ?? 0;
      avgQueueTime = q.avgQueueTime ?? 0;
    } catch (e) {
      console.error('[SystemMetrics] queueStats provider failed:', e);
    }
  }

  return {
    timestamp: new Date().toISOString(),
    period,
    audits,
    services: Object.fromEntries(
      Object.entries(serviceMetrics).map(([service, stats]) => [
        service,
        {
          calls: stats.calls,
          errors: stats.errors,
          timeouts: stats.timeouts,
          avgDuration: stats.durations.length > 0
            ? stats.durations.reduce((a, b) => a + b, 0) / stats.durations.length
            : 0,
          errorRate: stats.calls > 0 ? (stats.errors + stats.timeouts) / stats.calls : 0,
        },
      ]),
    ),
    queue: {
      pending,
      processing,
      failed,
      avgQueueTime,
    },
    ledger: {
      totalWrites: totalLedgerWrites,
      totalRows: totalLedgerRows,
      avgRowsPerWrite: totalLedgerWrites > 0 ? totalLedgerRows / totalLedgerWrites : 0,
    },
  };
}
