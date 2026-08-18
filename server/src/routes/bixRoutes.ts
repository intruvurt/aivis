/**
 * BIX Routes — Read-only Phase 1 tools
 *
 * Authorization model:
 * - Middleware chain: authRequired → workspaceRequired → tenantContext → bixAuditContext → handler
 * - All routes enforce workspace boundary on audit before returning data
 * - Error responses use sanitizeError (no stack traces, SQL, internals)
 *
 * Tools:
 * 1. GET /api/bix/audit-status/:auditId — Audit processing state
 * 2. GET /api/bix/citation-trends/:auditId — Citation metrics aggregation (capability_unavailable)
 * 3. GET /api/bix/queue-status/:auditId — Queue job progress (capability_unavailable)
 * 4. GET /api/bix/evidence-details/:auditId — Evidence collection (capability_unavailable)
 *
 * P1 note: All request validation, audit loading, workspace boundary enforcement,
 * header normalization, and trace-ID derivation are handled by the bixAuditContext
 * middleware. Handlers never use `req as any`, never extract params directly, and
 * never coerce headers manually.
 */

import type { Request, Response } from 'express';
import { sanitizeError } from '../lib/safeLogging.js';
import { openAgentRequest, closeAgentRequest } from '../services/agentRequestLog.js';
import { bixAuditContext } from '../middleware/bixAuditContext.js';

// ── Response contract ────────────────────────────────────────────────────────

interface BixResponse<T = unknown> {
    ok: boolean;
    tool: string;
    auditId: string;
    workspaceId: string;
    timestamp: string;
    data: T | null;
    error?: {
        code: string;
        message: string;
        retryable?: boolean;
    };
}

function formatBixResponse<T>(
    tool: string,
    auditId: string,
    workspaceId: string,
    data: T,
    error?: { code: string; message: string; retryable?: boolean },
): BixResponse<T> {
    return {
        ok: !error,
        tool,
        auditId,
        workspaceId,
        timestamp: new Date().toISOString(),
        data: error ? null : data,
        error,
    };
}

// ── Capability-unavailable response (shared by all unimplemented tools) ───────

async function emitCapabilityUnavailable(
    res: Response,
    logId: string,
    tool: string,
    ctx: NonNullable<Request['bixAuditContext']>,
): Promise<void> {
    const elapsed = Date.now() - parseInt(ctx.metadata.traceId.split('_')[1] || '0');

    await closeAgentRequest(logId, {
        status: 'capability_unavailable',
        elapsedMs: elapsed,
        quotaConsumed: 0,
        errorCode: 'CAPABILITY_NOT_AVAILABLE',
        errorMessage: `${tool} is not currently available for this audit.`,
    });

    res
        .status(503)
        .set('Cache-Control', 'no-store')
        .json(formatBixResponse(
            tool,
            ctx.auditId,
            ctx.workspaceId,
            null,
            {
                code: 'CAPABILITY_NOT_AVAILABLE',
                message: `${tool} is not currently available for this audit.`,
                retryable: false,
            },
        ));
}

// ── Tool 1: Audit Status ─────────────────────────────────────────────────────

export async function getAuditStatus(req: Request, res: Response): Promise<void> {
    const ctx = req.bixAuditContext!;
    const { audit, auditId, workspaceId, metadata } = ctx;

    const logId = await openAgentRequest({
        traceId: metadata.traceId,
        userId: ctx.actorId,
        workspaceId,
        source: 'external_api',
        toolName: 'audit_status',
        tier: ctx.tier,
        clientIp: metadata.clientIp,
        userAgent: metadata.userAgent,
        idempotencyKey: `audit_status:${auditId}`,
    });

    try {
        // Return ONLY genuinely persisted audit state. Never fabricate
        // status from `updated_at` presence, never invent progress.
        const response = formatBixResponse(
            'audit_status',
            auditId,
            workspaceId,
            {
                status: audit.status ?? null,
                progress: null,
                findingsCount: Array.isArray(audit.findings) ? audit.findings.length : null,
                createdAt: audit.created_at ?? null,
                updatedAt: audit.updated_at ?? null,
            },
        );

        const elapsed = Date.now() - parseInt(metadata.traceId.split('_')[1] || '0');
        await closeAgentRequest(logId, {
            status: 'success',
            elapsedMs: elapsed,
            quotaConsumed: 1,
        });

        res.json(response);
    } catch (err) {
        const safeError = sanitizeError(err);
        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(formatBixResponse(
            'audit_status',
            auditId,
            workspaceId,
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        ));
    }
}

// ── Tool 2: Citation Trends ──────────────────────────────────────────────────

export async function getCitationTrends(req: Request, res: Response): Promise<void> {
    const ctx = req.bixAuditContext!;
    const { auditId, workspaceId, metadata } = ctx;

    const logId = await openAgentRequest({
        traceId: metadata.traceId,
        userId: ctx.actorId,
        workspaceId,
        source: 'external_api',
        toolName: 'citation_trends',
        tier: ctx.tier,
        clientIp: metadata.clientIp,
        userAgent: metadata.userAgent,
        idempotencyKey: `citation_trends:${auditId}`,
    });

    try {
        // P0: Not connected to a real analysis provider. Fail closed.
        await emitCapabilityUnavailable(res, logId, 'citation_trends', ctx);
    } catch (err) {
        const safeError = sanitizeError(err);
        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(formatBixResponse(
            'citation_trends',
            auditId,
            workspaceId,
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        ));
    }
}

// ── Tool 3: Queue Status ─────────────────────────────────────────────────────

export async function getQueueStatus(req: Request, res: Response): Promise<void> {
    const ctx = req.bixAuditContext!;
    const { auditId, workspaceId, metadata } = ctx;

    const logId = await openAgentRequest({
        traceId: metadata.traceId,
        userId: ctx.actorId,
        workspaceId,
        source: 'external_api',
        toolName: 'queue_status',
        tier: ctx.tier,
        clientIp: metadata.clientIp,
        userAgent: metadata.userAgent,
        idempotencyKey: `queue_status:${auditId}`,
    });

    try {
        // P0: Not connected to a real queue observability service. Fail closed.
        await emitCapabilityUnavailable(res, logId, 'queue_status', ctx);
    } catch (err) {
        const safeError = sanitizeError(err);
        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(formatBixResponse(
            'queue_status',
            auditId,
            workspaceId,
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        ));
    }
}

// ── Tool 4: Evidence Details ─────────────────────────────────────────────────

export async function getEvidenceDetails(req: Request, res: Response): Promise<void> {
    const ctx = req.bixAuditContext!;
    const { auditId, workspaceId, metadata } = ctx;

    const logId = await openAgentRequest({
        traceId: metadata.traceId,
        userId: ctx.actorId,
        workspaceId,
        source: 'external_api',
        toolName: 'evidence_details',
        tier: ctx.tier,
        clientIp: metadata.clientIp,
        userAgent: metadata.userAgent,
        idempotencyKey: `evidence_details:${auditId}`,
    });

    try {
        // P0: Not connected to a real evidence collection service. Fail closed.
        await emitCapabilityUnavailable(res, logId, 'evidence_details', ctx);
    } catch (err) {
        const safeError = sanitizeError(err);
        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(formatBixResponse(
            'evidence_details',
            auditId,
            workspaceId,
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        ));
    }
}

// ── Route registration ───────────────────────────────────────────────────────

/**
 * Register BIX routes with the full authorization middleware chain.
 *
 * Usage in main app:
 *   import { registerBixRoutes } from './routes/bixRoutes.js';
 *   registerBixRoutes(app);
 *
 * The middleware chain applied to every BIX tool route is:
 *   authRequired → workspaceRequired → resolveTenantContext → bixAuditContext → handler
 *
 * The bixAuditContext middleware handles:
 *   - UUID validation of auditId
 *   - Audit loading with workspace-scoped authorization
 *   - Workspace boundary verification
 *   - Header normalization (user-agent bounded and sanitized)
 *   - Trace-ID derivation
 *
 * Handlers receive a fully typed `req.bixAuditContext` and never touch
 * `req as any`, request params directly, or raw headers.
 */
export function registerBixRoutes(app: any): void {
    // Import the shared middleware chain
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { authRequired } = require('../middleware/authRequired.js');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { workspaceRequired } = require('../middleware/workspaceRequired.js');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { resolveTenantContext } = require('../middleware/tenantContext.js');

    const bixChain = [authRequired, workspaceRequired, resolveTenantContext, bixAuditContext];

    app.get('/api/bix/audit-status/:auditId', ...bixChain, getAuditStatus);
    app.get('/api/bix/citation-trends/:auditId', ...bixChain, getCitationTrends);
    app.get('/api/bix/queue-status/:auditId', ...bixChain, getQueueStatus);
    app.get('/api/bix/evidence-details/:auditId', ...bixChain, getEvidenceDetails);
}
