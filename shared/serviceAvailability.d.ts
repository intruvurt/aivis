/**
 * Service Availability Tracking (Audit-scoped)
 *
 * Each audit tracks which external services were available/degraded.
 * Workers update this Redis hash as they execute.
 * Final audit response includes complete degradation state for transparency.
 */
import { ServiceName } from './auditDegradation.js';
export interface RedisClient {
    hset(key: string, ...args: any[]): Promise<any>;
    hgetall(key: string): Promise<Record<string, string>>;
    del(key: string): Promise<any>;
    expire(key: string, seconds: number): Promise<any>;
}
export declare class ServiceAvailabilityTracker {
    private redis;
    private auditId;
    private hashKey;
    constructor(redis: RedisClient, auditId: string);
    /**
     * Record that a service was available
     */
    recordAvailable(service: ServiceName): Promise<void>;
    /**
     * Record that a service was unavailable and why
     */
    recordUnavailable(service: ServiceName, reason?: string): Promise<void>;
    /**
     * Record that a service was used but degraded (e.g., fallback or timeout)
     */
    recordDegraded(service: ServiceName, fallback: string): Promise<void>;
    /**
     * Get all recorded service statuses for this audit
     */
    getAll(): Promise<Record<ServiceName, string>>;
    /**
     * Clean up this audit's service tracking
     */
    cleanup(): Promise<void>;
    /**
     * Set expiry so old records are cleaned up automatically
     */
    setExpiry(ttlSeconds?: number): Promise<void>;
}
/**
 * Startup check: verify that critical services have API keys configured
 */
export declare function checkCriticalServiceConfiguration(): {
    ok: boolean;
    available: string[];
    missing: string[];
};
/**
 * Runtime health summary for /api/health endpoints
 */
export declare function getServiceHealthSummary(): {
    timestamp: string;
    services: Array<{
        service: ServiceName;
        available: boolean;
        critical: boolean;
    }>;
    summary: {
        total: number;
        available: number;
        critical_available: number;
        critical_total: number;
    };
};
//# sourceMappingURL=serviceAvailability.d.ts.map