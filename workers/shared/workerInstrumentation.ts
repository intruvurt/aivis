/**
 * Worker Instrumentation Utility
 *
 * Provides observability & degradation tracking for all workers.
 * Simplifies integration across scan/gap/page/publish/visibility/feedback-loop/entity workers.
 *
 * Usage:
 * ```
 * const instr = new WorkerInstrumentation(redis, auditId, 'scan-worker');
 * await instr.stageStart({ url, userId });
 * // ... do work ...
 * await instr.recordServiceCall('cloudflare_browser_run', 'fetchViaCFBrowserRun', 'success', duration);
 * await instr.stageEnd('ok', duration, { rowsScanned: 42 });
 * ```
 */

import { ServiceName } from '../../shared/auditDegradation.js';

type InstrumentationRedisClient = {
  hset: (...args: any[]) => Promise<unknown>;
  xadd: (...args: any[]) => Promise<string | null>;
  expire: (...args: any[]) => Promise<unknown>;
  hgetall: (key: string) => Promise<Record<string, string>>;
};

export class WorkerInstrumentation {
  private redis: InstrumentationRedisClient;
  private auditId: string;
  private workerName: string;
  private stageName: string;
  private traceStreamKey: string;
  private serviceTrackerHashKey: string;
  private stageStartTime: number = 0;

  constructor(redis: InstrumentationRedisClient, auditId: string, workerName: string, stageName?: string) {
    this.redis = redis;
    this.auditId = auditId;
    this.workerName = workerName;
    this.stageName = stageName || workerName.replace('-worker', '');
    this.traceStreamKey = `audit:${auditId}:trace`;
    this.serviceTrackerHashKey = `audit:${auditId}:services`;
  }

  /**
   * Record stage start event
   */
  async stageStart(context: Record<string, unknown> = {}): Promise<void> {
    this.stageStartTime = Date.now();
    await this._logEvent({
      eventType: 'stage_start',
      stage: this.stageName,
      details: context,
    });
  }

  /**
   * Record stage completion
   */
  async stageEnd(status: 'ok' | 'partial' | 'failed', context: Record<string, unknown> = {}): Promise<void> {
    const duration = Date.now() - this.stageStartTime;
    await this._logEvent({
      eventType: 'stage_end',
      stage: this.stageName,
      status,
      duration,
      details: context,
    });
  }

  /**
   * Record service availability
   */
  async recordServiceAvailable(service: ServiceName): Promise<void> {
    await this.redis.hset(this.serviceTrackerHashKey, service, 'available');
    await this._logEvent({
      eventType: 'service_call',
      stage: this.stageName,
      details: {
        service,
        status: 'available',
        method: 'availability_check',
        duration: 0,
      },
    });
  }

  /**
   * Record service unavailability with reason
   */
  async recordServiceUnavailable(service: ServiceName, reason?: string): Promise<void> {
    const value = reason ? `unavailable:${reason}` : 'unavailable';
    await this.redis.hset(this.serviceTrackerHashKey, service, value);
    await this._logEvent({
      eventType: 'warning',
      stage: this.stageName,
      details: {
        service,
        reason,
        message: `${service} unavailable: ${reason || 'unknown'}`,
      },
    });
  }

  /**
   * Record degraded service (fallback used)
   */
  async recordServiceDegraded(service: ServiceName, fallback: string, reason?: string): Promise<void> {
    await this.redis.hset(this.serviceTrackerHashKey, service, `degraded:${fallback}`);
    await this._logEvent({
      eventType: 'service_call',
      stage: this.stageName,
      details: {
        service,
        status: 'degraded',
        fallbackUsed: fallback,
        reason,
        method: 'fallback',
        duration: 0,
      },
    });
  }

  /**
   * Record an API/service call with timing and status
   */
  async recordServiceCall(
    service: ServiceName,
    method: string,
    status: 'success' | 'timeout' | 'error' | 'degraded',
    duration: number,
    errorMessage?: string,
    fallbackUsed?: string,
  ): Promise<void> {
    // Update service tracker based on status
    if (status === 'success') {
      await this.redis.hset(this.serviceTrackerHashKey, service, 'available');
    } else if (status === 'error' || status === 'timeout') {
      await this.redis.hset(this.serviceTrackerHashKey, service, `unavailable:${status}`);
    } else if (status === 'degraded' && fallbackUsed) {
      await this.redis.hset(this.serviceTrackerHashKey, service, `degraded:${fallbackUsed}`);
    }

    // Log the call
    await this._logEvent({
      eventType: 'service_call',
      stage: this.stageName,
      details: {
        service,
        method,
        status,
        duration,
        errorMessage,
        fallbackUsed,
      },
    });
  }

  /**
   * Record a ledger write (citation evidence commit)
   */
  async recordLedgerWrite(ledgerId: string, rowCount: number, hash: string): Promise<void> {
    await this._logEvent({
      eventType: 'ledger_write',
      stage: this.stageName,
      details: {
        ledgerId,
        rows: rowCount,
        hash,
        timestamp: new Date().toISOString(),
      },
    });
  }

  /**
   * Record an error
   */
  async recordError(message: string, context: Record<string, unknown> = {}): Promise<void> {
    await this._logEvent({
      eventType: 'error',
      stage: this.stageName,
      status: 'failed',
      details: { message, ...context },
    });
  }

  /**
   * Record a warning
   */
  async recordWarning(message: string, context: Record<string, unknown> = {}): Promise<void> {
    await this._logEvent({
      eventType: 'warning',
      stage: this.stageName,
      details: { message, ...context },
    });
  }

  /**
   * Helper: measure execution time and record service call
   */
  async measureServiceCall<T>(
    service: ServiceName,
    method: string,
    fn: () => Promise<T>,
    fallbackUsed?: string,
  ): Promise<{ result: T; duration: number; status: 'success' | 'error' | 'timeout' }> {
    const start = Date.now();
    try {
      const result = await Promise.race([
        fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 30_000),
        ),
      ]);
      const duration = Date.now() - start;
      await this.recordServiceCall(service, method, 'success', duration);
      return { result, duration, status: 'success' };
    } catch (e) {
      const duration = Date.now() - start;
      const isTimeout = (e as Error)?.message?.includes('timeout');
      const status = isTimeout ? 'timeout' : 'error';
      const errorMsg = (e as Error)?.message || String(e);
      await this.recordServiceCall(service, method, status, duration, errorMsg, fallbackUsed);
      throw e;
    }
  }

  /**
   * Get all recorded service statuses for this audit
   */
  async getServiceStatuses(): Promise<Record<string, string>> {
    const data = await this.redis.hgetall(this.serviceTrackerHashKey);
    return data;
  }

  /**
   * Internal: log event to trace stream
   */
  private async _logEvent(event: Record<string, unknown>): Promise<void> {
    try {
      const fullEvent = {
        auditId: this.auditId,
        timestamp: new Date().toISOString(),
        worker: this.workerName,
        ...event,
      };
      await this.redis.xadd(
        this.traceStreamKey,
        '*',
        'event',
        JSON.stringify(fullEvent),
      );
      // Set expiry so old traces don't consume storage forever
      await this.redis.expire(this.traceStreamKey, 7 * 86400); // 7 days
    } catch (err) {
      console.error(`[WorkerInstrumentation] Failed to log event:`, err);
    }
  }
}

/**
 * Startup configuration verification for workers
 */
export async function verifyWorkerConfiguration(
  requiredServices: ServiceName[] = [],
): Promise<{
  ok: boolean;
  available: ServiceName[];
  missing: ServiceName[];
}> {
  const available: ServiceName[] = [];
  const missing: ServiceName[] = [];

  const envMap: Record<ServiceName, string[]> = {
    openrouter_lm: ['OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY'],
    openai_embedding: ['OPENAI_API_KEY'],
    cloudflare_browser_run: ['CF_API_TOKEN', 'CF_BROWSER_RUN_API_TOKEN'],
    geekflare_metrics: ['GEEKFLARE_API_KEY', 'GF_API_KEY'],
    serp_api: ['SERP_API_KEY', 'SERPAPI_KEY'],
    exa_search: ['EXA_API_KEY'],
    knowledge_graph: ['GOOGLE_KG_KEY'], // optional
    dataforseo_backlinks: ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD'],
    web_search_you: ['SEARCH_API_KEY'],
    web_search_bing: [], // free, no key
    resend_email: ['RESEND_API_KEY'],
    playwright_scraper: [], // built-in
    firecrawl_scraper: ['FIRECRAWL_API_KEY'],
    anthropic_native: ['ANTHROPIC_API_KEY'], // optional/tier-gated
  };

  for (const service of requiredServices) {
    const keys = envMap[service] || [];
    if (keys.length === 0) {
      // Built-in service, always available
      available.push(service);
    } else if (keys.some(k => process.env[k]?.trim())) {
      available.push(service);
    } else {
      missing.push(service);
    }
  }

  return {
    ok: missing.length === 0,
    available,
    missing,
  };
}

/**
 * Safely measure an operation and record metrics
 */
export async function withMetrics<T>(
  instr: WorkerInstrumentation,
  service: ServiceName,
  method: string,
  fn: () => Promise<T>,
): Promise<T> {
  const start = Date.now();
  try {
    const result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${method} timed out`)), 30_000),
      ),
    ]);
    const duration = Date.now() - start;
    await instr.recordServiceCall(service, method, 'success', duration);
    return result;
  } catch (e) {
    const duration = Date.now() - start;
    const isTimeout = (e as Error)?.message?.includes('timed out');
    const status = isTimeout ? 'timeout' : 'error';
    await instr.recordServiceCall(service, method, status, duration, String(e));
    throw e;
  }
}
