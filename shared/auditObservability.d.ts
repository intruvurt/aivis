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
export type ObservabilityEvent = AuditEvent;
export interface LedgerWriteEvent extends AuditEvent {
    eventType: 'ledger_write';
    details: {
        ledgerId: string;
        rows: number;
        hash: string;
        stage: string;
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
export declare class AuditObserver {
    private redis;
    private auditId;
    private streamKey;
    constructor(redis: RedisClient, auditId: string);
    /**
     * Record a pipeline stage starting
     */
    recordStageStart(stage: string, context?: Record<string, unknown>): Promise<void>;
    /**
     * Record a pipeline stage completing
     */
    recordStageEnd(stage: string, status: 'ok' | 'partial' | 'failed', duration: number, context?: Record<string, unknown>): Promise<void>;
    /**
     * Record a ledger write (citation evidence commit)
     */
    recordLedgerWrite(ledgerId: string, rowCount: number, hash: string, stage: string): Promise<void>;
    /**
     * Record a service API call
     */
    recordServiceCall(service: string, method: string, status: 'success' | 'timeout' | 'error' | 'degraded', duration: number, stage: string, errorMessage?: string, fallbackUsed?: string): Promise<void>;
    /**
     * Record an error
     */
    recordError(stage: string, message: string, context?: Record<string, unknown>): Promise<void>;
    /**
     * Record a warning
     */
    recordWarning(stage: string, message: string, context?: Record<string, unknown>): Promise<void>;
    /**
     * Write event to Redis stream for durability and replay
     */
    private logEvent;
    /**
     * Retrieve complete audit trace
     */
    getTrace(): Promise<AuditEvent[]>;
    /**
     * Get summary statistics about this audit
     */
    getSummary(): Promise<{
        auditId: string;
        totalStages: number;
        successfulStages: number;
        failedStages: number;
        ledgerWrites: number;
        totalDuration: number;
        serviceErrors: number;
        serviceTimeouts: number;
    }>;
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
export declare function collectSystemMetrics(redis: RedisClient, period?: 'last_hour' | 'last_24h', opts?: {
    /** Optional provider that returns aggregated queue metrics (BullMQ or other queueing system) */
    queueStats?: () => Promise<{
        pending: number;
        processing: number;
        failed: number;
        avgQueueTime: number;
    }>;
}): Promise<SystemMetrics>;
//# sourceMappingURL=auditObservability.d.ts.map