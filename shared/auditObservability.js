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
export class AuditObserver {
    redis;
    auditId;
    streamKey;
    constructor(redis, auditId) {
        this.redis = redis;
        this.auditId = auditId;
        this.streamKey = `audit:${auditId}:trace`;
    }
    /**
     * Record a pipeline stage starting
     */
    async recordStageStart(stage, context = {}) {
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
    async recordStageEnd(stage, status, duration, context = {}) {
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
    async recordLedgerWrite(ledgerId, rowCount, hash, stage) {
        const event = {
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
    async recordServiceCall(service, method, status, duration, stage, errorMessage, fallbackUsed) {
        const event = {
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
    async recordError(stage, message, context = {}) {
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
    async recordWarning(stage, message, context = {}) {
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
    async logEvent(event) {
        try {
            await this.redis.xadd(this.streamKey, '*', 'event', JSON.stringify(event));
            // Set expiry so old traces don't consume storage forever
            await this.redis.expire(this.streamKey, 7 * 86400); // 7 days
        }
        catch (e) {
            console.error(`[AuditObserver] Failed to log event for ${this.auditId}:`, e);
        }
    }
    /**
     * Retrieve complete audit trace
     */
    async getTrace() {
        try {
            const entries = await this.redis.xrange(this.streamKey, '-', '+');
            return entries
                .filter(([_id, fields]) => fields.length > 0)
                .map(([_id, fields]) => {
                const eventStr = fields[fields.indexOf('event') + 1];
                return JSON.parse(eventStr || '{}');
            });
        }
        catch (e) {
            console.error(`[AuditObserver] Failed to retrieve trace for ${this.auditId}:`, e);
            return [];
        }
    }
    /**
     * Get summary statistics about this audit
     */
    async getSummary() {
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
            serviceErrors: (serviceCalls.filter(e => e.details.status === 'error') || []).length,
            serviceTimeouts: (serviceCalls.filter(e => e.details.status === 'timeout') || []).length,
        };
    }
}
/**
 * Collect system-wide metrics from Redis
 */
export async function collectSystemMetrics(redis, period = 'last_hour') {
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
    const serviceMetrics = {};
    let totalLedgerWrites = 0;
    let totalLedgerRows = 0;
    for (const key of auditKeys) {
        try {
            const entries = await redis.xrange(key, cutoffTime, '+');
            let stageFailed = false;
            for (const [_id, fields] of entries) {
                const eventStr = fields[fields.indexOf('event') + 1];
                const event = JSON.parse(eventStr || '{}');
                if (event.eventType === 'stage_end') {
                    if (event.status === 'failed')
                        stageFailed = true;
                    audits.avgDuration += event.duration || 0;
                }
                if (event.eventType === 'service_call') {
                    const svc = event.details.service;
                    if (!serviceMetrics[svc]) {
                        serviceMetrics[svc] = { calls: 0, errors: 0, timeouts: 0, durations: [] };
                    }
                    serviceMetrics[svc].calls++;
                    if (event.details.status === 'error')
                        serviceMetrics[svc].errors++;
                    if (event.details.status === 'timeout')
                        serviceMetrics[svc].timeouts++;
                    serviceMetrics[svc].durations.push(event.details.duration);
                }
                if (event.eventType === 'ledger_write') {
                    totalLedgerWrites++;
                    totalLedgerRows += (event.details.rows || 0);
                }
            }
            if (!stageFailed)
                audits.successful++;
            else
                audits.failed++;
        }
        catch (e) {
            console.error(`[SystemMetrics] Error processing ${key}:`, e);
        }
    }
    audits.avgDuration = audits.total > 0 ? audits.avgDuration / audits.total : 0;
    // Try to read BullMQ queue statistics if available (best-effort).
    try {
        // BullMQ stores queue keys in Redis; we attempt to read common queue stats
        // for 'audit' queue if present. This is non-fatal and guarded.
        const auditQueueKey = 'bull:audit:meta';
        const exists = await redis.exists(auditQueueKey);
        if (exists) {
            const pending = Number(await redis.get('bull:audit:delayed') || 0) + Number(await redis.get('bull:audit:wait') || 0);
            const active = Number(await redis.get('bull:audit:active') || 0);
            const failedCount = Number(await redis.get('bull:audit:failed') || 0);
            // Estimate avgQueueTime from a stored histogram key if present
            const avgQueueTime = Number(await redis.get('bull:audit:avgQueueTime') || 0);
            // Assign safely
            // eslint-disable-next-line no-param-reassign
            // (we'll return a new object below; just capture values)
            var bullStats = { pending, processing: active, failed: failedCount, avgQueueTime };
        }
    }
    catch (e) {
        // ignore - Redis may not have BullMQ keys in this environment
        // console.debug('[AuditObservability] BullMQ stats not available:', e?.message || e);
    }

    return {
        timestamp: new Date().toISOString(),
        period,
        audits,
        services: Object.fromEntries(Object.entries(serviceMetrics).map(([service, stats]) => [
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
        ])),
        queue: bullStats || {
            pending: 0,
            processing: 0,
            failed: 0,
            avgQueueTime: 0,
        },
        ledger: {
            totalWrites: totalLedgerWrites,
            totalRows: totalLedgerRows,
            avgRowsPerWrite: totalLedgerWrites > 0 ? totalLedgerRows / totalLedgerWrites : 0,
        },
    };
}
