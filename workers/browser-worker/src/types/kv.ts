/**
 * KV Namespace Types and Interfaces
 * Defines the shape of data stored in each Cloudflare Workers KV namespace
 */

/**
 * BIX_AIVIS Namespace
 * Core application state for AiVIS at the edge
 */
export type BixAivisKey =
    | `invocation:${string}`
    | `context:${string}`
    | `metadata:${string}`;

/**
 * Invocation record stored in BIX_AIVIS KV namespace.
 * Single source of truth — both the interface and kv-client reference this type.
 */
export interface BixInvocationRecord {
    requestId: string;
    actorId: string;
    workspaceId: string;
    tool: string;
    input: string;
    createdAt: number;
    expiresAt: number;
}

export interface BixAivisValue {
    invocation?: BixInvocationRecord;
    context?: {
        sessionId: string;
        workspaceId: string;
        tier: string;
        capabilities: string[];
    };
}

/**
 * ENFORCEMENT_COMPLETED_JOBS Namespace
 * Finished enforcement/audit job records
 */
export type EnforcementCompletedJobKey = `job:${string}`;

export interface EnforcementCompletedJob {
    id: string;
    workspaceId: string;
    actorId: string;
    tool: string;
    status: "COMPLETED" | "FAILED";
    result?: any;
    errorCode?: string;
    errorMessage?: string;
    completedAt: string;
    elapsedMs: number;
    quotaConsumed: number;
}

/**
 * ENFORCEMENT_RESERVATION_TABLE Namespace
 * Job and resource locking/reservations
 */
export type EnforcementReservationKey =
    | `reservation:${string}`
    | `lock:${string}`;

export interface EnforcementReservation {
    id: string;
    workspaceId: string;
    actorId: string;
    status: "RESERVED" | "COMMITTED" | "RELEASED";
    amount: number;
    reason: string;
    createdAt: number;
    expiresAt: number;
    committedAt?: number;
    releasedAt?: number;
}

/**
 * ENFORCEMENT_TRACE_LOGS Namespace
 * Trace logs and debug output for enforcement runs
 */
export type EnforcementTraceLogKey = `trace:${string}:${string}`;

export interface EnforcementTraceLog {
    invocationId: string;
    stepName: string;
    status: "STARTED" | "COMPLETED" | "FAILED";
    elapsedMs: number;
    timestamp: number;
    details?: Record<string, any>;
    errorCode?: string;
    errorMessage?: string;
}

/**
 * ENFORCEMENT_USAGE_LEDGER Namespace
 * Usage metering and ledger of operations
 */
export type EnforcementUsageLedgerKey = `usage:${string}:${string}`;

export interface EnforcementUsageEvent {
    id: string;
    workspaceId: string;
    auditId?: string;
    invocationId: string;
    status: "RESERVED" | "COMMITTED" | "RELEASED";
    amount: number;
    tool: string;
    createdAt: number;
    committedAt?: number;
    releasedAt?: number;
}

/**
 * VISIBILITY_STATE Namespace
 * Cached or live visibility/citation-state data
 */
export type VisibilityStateKey = `entity:${string}` | `audit:${string}`;

export interface VisibilityState {
    entityId?: string;
    auditId?: string;
    citationReadinessScore: number;
    visibility: number;
    measuredAt: number;
    expiresAt: number;
    provenance: "measured" | "cached" | "observed";
}

/**
 * KV Environment Bindings
 * Declare all KV bindings available in the Worker environment
 */
export interface KvEnv {
    BIX_AIVIS: KVNamespace;
    ENFORCEMENT_COMPLETED_JOBS: KVNamespace;
    ENFORCEMENT_RESERVATION_TABLE: KVNamespace;
    ENFORCEMENT_TRACE_LOGS: KVNamespace;
    ENFORCEMENT_USAGE_LEDGER: KVNamespace;
    VISIBILITY_STATE: KVNamespace;
}

/**
 * Helper: Serialize KV value (handles JSON)
 */
export function serializeKvValue<T extends Record<string, any>>(value: T): string {
    return JSON.stringify(value);
}

/**
 * Helper: Deserialize KV value (handles JSON)
 */
export function deserializeKvValue<T>(raw: string | null | ArrayBuffer): T | null {
    if (!raw) return null;
    try {
        const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
        return JSON.parse(text) as T;
    } catch {
        return null;
    }
}

/**
 * Helper: TTL constants (in seconds)
 */
export const KV_TTL = {
    VERY_SHORT: 60,           // 1 minute
    SHORT: 300,               // 5 minutes
    MEDIUM: 3600,             // 1 hour
    LONG: 86400,              // 24 hours
    VERY_LONG: 604800,        // 7 days
} as const;
