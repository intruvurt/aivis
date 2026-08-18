/**
 * KV Client
 * Provides type-safe access to Cloudflare Workers KV namespaces
 * Handles serialization, error handling, and TTL management
 */

import type {
    BixAivisKey,
    BixAivisValue,
    EnforcementCompletedJob,
    EnforcementReservation,
    EnforcementTraceLog,
    EnforcementUsageEvent,
    KvEnv,
    VisibilityState,
} from "../types/kv.js";
import {
    deserializeKvValue,
    serializeKvValue,
    KV_TTL,
} from "../types/kv.js";

/**
 * KV Client
 * Single interface to all KV operations across the 6 namespaces
 */
export class KvClient {
    constructor(private env: KvEnv) { }

    /**
     * BIX_AIVIS: Store and retrieve BIX invocation context
     */
    async storeBixInvocation(
        requestId: string,
        value: { requestId: string; actorId: string; workspaceId: string; tool: string; input: string; createdAt: number; expiresAt: number }
    ): Promise<void> {
        try {
            await this.env.BIX_AIVIS.put(
                `invocation:${requestId}`,
                serializeKvValue(value),
                { expirationTtl: KV_TTL.LONG }
            );
        } catch (err) {
            throw new Error(`Failed to store BIX invocation: ${err}`);
        }
    }

    async getBixInvocation(
        requestId: string
    ): Promise<BixAivisValue["invocation"] | null> {
        try {
            const raw = await this.env.BIX_AIVIS.get(`invocation:${requestId}`);
            return deserializeKvValue<BixAivisValue["invocation"]>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve BIX invocation: ${err}`);
            return null;
        }
    }

    /**
     * ENFORCEMENT_COMPLETED_JOBS: Mark job as completed
     */
    async markJobCompleted(job: EnforcementCompletedJob): Promise<void> {
        try {
            await this.env.ENFORCEMENT_COMPLETED_JOBS.put(
                `job:${job.id}`,
                serializeKvValue(job),
                { expirationTtl: KV_TTL.VERY_LONG }
            );
        } catch (err) {
            throw new Error(`Failed to mark job completed: ${err}`);
        }
    }

    async getCompletedJob(jobId: string): Promise<EnforcementCompletedJob | null> {
        try {
            const raw = await this.env.ENFORCEMENT_COMPLETED_JOBS.get(`job:${jobId}`);
            return deserializeKvValue<EnforcementCompletedJob>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve completed job: ${err}`);
            return null;
        }
    }

    /**
     * ENFORCEMENT_RESERVATION_TABLE: Reserve usage before execution
     */
    async reserveUsage(
        invocationId: string,
        reservation: EnforcementReservation
    ): Promise<void> {
        try {
            await this.env.ENFORCEMENT_RESERVATION_TABLE.put(
                `reservation:${invocationId}`,
                serializeKvValue(reservation),
                { expirationTtl: KV_TTL.LONG }
            );
        } catch (err) {
            throw new Error(`Failed to reserve usage: ${err}`);
        }
    }

    async getReservation(invocationId: string): Promise<EnforcementReservation | null> {
        try {
            const raw = await this.env.ENFORCEMENT_RESERVATION_TABLE.get(
                `reservation:${invocationId}`
            );
            return deserializeKvValue<EnforcementReservation>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve reservation: ${err}`);
            return null;
        }
    }

    async releaseReservation(invocationId: string): Promise<void> {
        try {
            const reservation = await this.getReservation(invocationId);
            if (reservation) {
                reservation.status = "RELEASED";
                reservation.releasedAt = Date.now();
                await this.reserveUsage(invocationId, reservation);
            }
        } catch (err) {
            console.warn(`Failed to release reservation: ${err}`);
        }
    }

    async commitReservation(invocationId: string): Promise<void> {
        try {
            const reservation = await this.getReservation(invocationId);
            if (reservation) {
                reservation.status = "COMMITTED";
                reservation.committedAt = Date.now();
                await this.reserveUsage(invocationId, reservation);
            }
        } catch (err) {
            console.warn(`Failed to commit reservation: ${err}`);
        }
    }

    /**
     * ENFORCEMENT_TRACE_LOGS: Log each step of enforcement pipeline
     */
    async logTraceStep(
        invocationId: string,
        stepName: string,
        log: EnforcementTraceLog
    ): Promise<void> {
        try {
            await this.env.ENFORCEMENT_TRACE_LOGS.put(
                `trace:${invocationId}:${stepName}`,
                serializeKvValue(log),
                { expirationTtl: KV_TTL.VERY_LONG }
            );
        } catch (err) {
            console.warn(`Failed to log trace step: ${err}`);
        }
    }

    async getTraceLog(
        invocationId: string,
        stepName: string
    ): Promise<EnforcementTraceLog | null> {
        try {
            const raw = await this.env.ENFORCEMENT_TRACE_LOGS.get(
                `trace:${invocationId}:${stepName}`
            );
            return deserializeKvValue<EnforcementTraceLog>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve trace log: ${err}`);
            return null;
        }
    }

    /**
     * ENFORCEMENT_USAGE_LEDGER: Track usage events
     */
    async recordUsageEvent(event: EnforcementUsageEvent): Promise<void> {
        try {
            await this.env.ENFORCEMENT_USAGE_LEDGER.put(
                `usage:${event.workspaceId}:${event.invocationId}`,
                serializeKvValue(event),
                { expirationTtl: KV_TTL.VERY_LONG }
            );
        } catch (err) {
            throw new Error(`Failed to record usage event: ${err}`);
        }
    }

    async getUsageEvent(
        workspaceId: string,
        invocationId: string
    ): Promise<EnforcementUsageEvent | null> {
        try {
            const raw = await this.env.ENFORCEMENT_USAGE_LEDGER.get(
                `usage:${workspaceId}:${invocationId}`
            );
            return deserializeKvValue<EnforcementUsageEvent>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve usage event: ${err}`);
            return null;
        }
    }

    /**
     * VISIBILITY_STATE: Cache visibility data
     */
    async cacheVisibilityState(
        entityOrAuditId: string,
        state: VisibilityState,
        ttl: number = KV_TTL.MEDIUM
    ): Promise<void> {
        try {
            const key = entityOrAuditId.startsWith("audit:")
                ? `audit:${entityOrAuditId}`
                : `entity:${entityOrAuditId}`;

            await this.env.VISIBILITY_STATE.put(
                key,
                serializeKvValue(state),
                { expirationTtl: ttl }
            );
        } catch (err) {
            console.warn(`Failed to cache visibility state: ${err}`);
        }
    }

    async getVisibilityState(entityOrAuditId: string): Promise<VisibilityState | null> {
        try {
            const key = entityOrAuditId.startsWith("audit:")
                ? `audit:${entityOrAuditId}`
                : `entity:${entityOrAuditId}`;

            const raw = await this.env.VISIBILITY_STATE.get(key);
            return deserializeKvValue<VisibilityState>(raw);
        } catch (err) {
            console.warn(`Failed to retrieve visibility state: ${err}`);
            return null;
        }
    }

    /**
     * Batch operations: Reserve usage and execute with cleanup on error
     */
    async executeWithReservation<T>(
        invocationId: string,
        workspaceId: string,
        actorId: string,
        quotaAmount: number,
        tool: string,
        fn: () => Promise<T>
    ): Promise<T> {
        // 1. Reserve usage
        const reservation: EnforcementReservation = {
            id: invocationId,
            workspaceId,
            actorId,
            status: "RESERVED",
            amount: quotaAmount,
            reason: `Tool execution: ${tool}`,
            createdAt: Date.now(),
            expiresAt: Date.now() + KV_TTL.LONG * 1000,
        };

        await this.reserveUsage(invocationId, reservation);

        try {
            // 2. Execute function
            const result = await fn();

            // 3. Commit on success
            await this.commitReservation(invocationId);

            return result;
        } catch (err) {
            // 4. Release on error
            await this.releaseReservation(invocationId);
            throw err;
        }
    }

    /**
     * Health check: Can we read/write to all KV namespaces?
     */
    async healthCheck(): Promise<{
        ok: boolean;
        namespaces: Record<string, boolean>;
    }> {
        const namespaces: Record<string, boolean> = {};

        try {
            await this.env.BIX_AIVIS.put("__health_check__", "ok", { expirationTtl: 10 });
            namespaces["BIX_AIVIS"] = true;
        } catch {
            namespaces["BIX_AIVIS"] = false;
        }

        try {
            await this.env.ENFORCEMENT_COMPLETED_JOBS.put("__health_check__", "ok", {
                expirationTtl: 10,
            });
            namespaces["ENFORCEMENT_COMPLETED_JOBS"] = true;
        } catch {
            namespaces["ENFORCEMENT_COMPLETED_JOBS"] = false;
        }

        try {
            await this.env.ENFORCEMENT_RESERVATION_TABLE.put("__health_check__", "ok", {
                expirationTtl: 10,
            });
            namespaces["ENFORCEMENT_RESERVATION_TABLE"] = true;
        } catch {
            namespaces["ENFORCEMENT_RESERVATION_TABLE"] = false;
        }

        try {
            await this.env.ENFORCEMENT_TRACE_LOGS.put("__health_check__", "ok", {
                expirationTtl: 10,
            });
            namespaces["ENFORCEMENT_TRACE_LOGS"] = true;
        } catch {
            namespaces["ENFORCEMENT_TRACE_LOGS"] = false;
        }

        try {
            await this.env.ENFORCEMENT_USAGE_LEDGER.put("__health_check__", "ok", {
                expirationTtl: 10,
            });
            namespaces["ENFORCEMENT_USAGE_LEDGER"] = true;
        } catch {
            namespaces["ENFORCEMENT_USAGE_LEDGER"] = false;
        }

        try {
            await this.env.VISIBILITY_STATE.put("__health_check__", "ok", {
                expirationTtl: 10,
            });
            namespaces["VISIBILITY_STATE"] = true;
        } catch {
            namespaces["VISIBILITY_STATE"] = false;
        }

        const ok = Object.values(namespaces).every((v) => v === true);

        return { ok, namespaces };
    }
}

/**
 * Factory: Create KV client from environment
 */
export function createKvClient(env: KvEnv): KvClient {
    return new KvClient(env);
}
