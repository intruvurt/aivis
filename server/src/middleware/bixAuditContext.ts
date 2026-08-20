/**
 * bixAuditContext.ts
 *
 * Centralized request validation and context enrichment for BIX tool routes.
 *
 * Replaces every `req as any` cast, ad-hoc `auditId` extraction, manual
 * `user-agent` coercion, and unvalidated `traceId` usage in the BIX handlers.
 *
 * Execution order (must follow this middleware chain):
 *   authRequired → workspaceRequired → resolveTenantContext → bixAuditContext → handler
 *
 * What this middleware does:
 *   1. Validates `auditId` path param is a valid UUID (rejects malformed IDs)
 *   2. Loads the audit via `loadAccessibleAudit` (workspace-scoped authorization)
 *   3. Verifies the audit belongs to the authenticated workspace
 *   4. Normalizes the `user-agent` header once (bounded, sanitized)
 *   5. Derives a trace ID from the `x-request-id` header or generates one
 *   6. Stores everything in a typed `BixAuditContext` on `req.bixAuditContext`
 *
 * What this middleware does NOT do:
 *   - It does not perform authorization (authRequired + workspaceRequired do that)
 *   - It does not handle errors or create log entries (handlers do that)
 *   It only validates, loads, and enriches.
 */

import type { Request, Response, NextFunction } from 'express';
import { loadAccessibleAudit } from '../services/auditAccess.js';
import { z } from 'zod';

// ── Zod schema for path parameter validation ─────────────────────────────────
const AuditIdParam = z.object({
    auditId: z.string().uuid({ message: 'auditId must be a valid UUID' }),
});

// ── Normalized request metadata ──────────────────────────────────────────────
interface RequestMetadata {
    traceId: string;
    clientIp: string | undefined;
    userAgent: string | undefined;
}

// ── Loaded audit record (subset of what the DB returns) ──────────────────────
export interface BixAuditRecord {
    id: string;
    status: string | null;
    workspace_id: string | null;
    user_id: string | null;
    findings: unknown[] | null;
    created_at: string | null;
    updated_at: string | null;
    [key: string]: unknown; // Allow access to other audit columns if needed
}

// ── Runtime guard: validates that a loaded record meets the BixAuditRecord contract ──
function isBixAuditRecord(
    value: Record<string, unknown> | null,
): value is BixAuditRecord {
    return Boolean(
        value &&
            typeof value.id === 'string' &&
            typeof value.status === 'string' &&
            typeof value.workspace_id === 'string' &&
            typeof value.user_id === 'string'
    );
}

// ── Full context available to handlers ───────────────────────────────────────
export interface BixAuditContext {
    auditId: string;
    audit: BixAuditRecord;
    workspaceId: string;
    actorId: string;
    tier: string;
    metadata: RequestMetadata;
}

// ── Header normalization ─────────────────────────────────────────────────────
const USER_AGENT_MAX_LENGTH = 512;
const CONTROL_CHARS_RE = /[\r\n\0]/g;

function normalizeUserAgent(raw: string | string[] | undefined): string | undefined {
    const first = Array.isArray(raw) ? raw[0] : raw;
    if (!first) return undefined;

    const normalized = first.replace(CONTROL_CHARS_RE, '').trim();
    if (!normalized) return undefined;
    return normalized.length > USER_AGENT_MAX_LENGTH
        ? normalized.slice(0, USER_AGENT_MAX_LENGTH)
        : normalized;
}

// ── Middleware ────────────────────────────────────────────────────────────────

/**
 * Centralized BIX audit context middleware.
 *
 * Validates the `auditId` path parameter, loads the audit with workspace-scoped
 * authorization, and stores the typed context on `req.bixAuditContext`.
 *
 * Handlers after this middleware can safely access:
 *   - `req.bixAuditContext.auditId`     — validated UUID
 *   - `req.bixAuditContext.audit`       — full audit record (workspace-authorized)
 *   - `req.bixAuditContext.workspaceId` — authenticated workspace
 *   - `req.bixAuditContext.actorId`     — authenticated user
 *   - `req.bixAuditContext.tier`        — effective tier
 *   - `req.bixAuditContext.metadata`    — normalized traceId, clientIp, userAgent
 */
export async function bixAuditContext(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    // 1. Validate auditId is a UUID
    const paramResult = AuditIdParam.safeParse(req.params);
    if (!paramResult.success) {
        res.status(400).json({
            ok: false,
            error: {
                code: 'INVALID_AUDIT_ID',
                message: 'auditId must be a valid UUID.',
            },
        });
        return;
    }

    const auditId = paramResult.data.auditId;

    // 2. Verify authentication context exists (should be guaranteed by authRequired)
    const userId = req.userId;
    const workspaceId = req.workspace?.id;
    const tier = req.tier;

    if (!userId || !workspaceId || !tier) {
        res.status(401).json({
            ok: false,
            error: {
                code: 'UNAUTHENTICATED',
                message: 'Authentication context is required.',
            },
        });
        return;
    }

    // 3. Load audit with workspace-scoped authorization
    //    loadAccessibleAudit verifies the user has access through either direct
    //    ownership or workspace membership.
    let audit: BixAuditRecord;
    try {
        const loaded = await loadAccessibleAudit(auditId, userId);
        if (!isBixAuditRecord(loaded)) {
            res.status(404).json({
                ok: false,
                error: {
                    code: 'AUDIT_NOT_FOUND',
                    message: 'Audit was not found or is unavailable.',
                },
            });
            return;
        }
        audit = loaded;
    } catch (err) {
        // Database errors during audit load should not leak details
        console.error('[bixAuditContext] loadAccessibleAudit failed:', (err as Error).message);
        res.status(500).json({
            ok: false,
            error: {
                code: 'INTERNAL_ERROR',
                message: 'Failed to load audit.',
            },
        });
        return;
    }

    // 4. Verify workspace boundary (audit must belong to the authenticated workspace)
    if (audit.workspace_id && audit.workspace_id !== workspaceId) {
        res.status(403).json({
            ok: false,
            error: {
                code: 'WORKSPACE_MISMATCH',
                message: 'Audit is not accessible in this workspace.',
            },
        });
        return;
    }

    // 5. Normalize request metadata once
    const traceId = (req.headers['x-request-id'] as string | undefined) || `trace_${Date.now()}`;

    const metadata: RequestMetadata = {
        traceId,
        clientIp: req.ip,
        userAgent: normalizeUserAgent(req.headers['user-agent']),
    };

    // 6. Store typed context on request
    (req as any).bixAuditContext = {
        auditId,
        audit,
        workspaceId,
        actorId: userId,
        tier,
        metadata,
    } satisfies BixAuditContext;

    next();
}
