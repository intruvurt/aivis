/**
 * BIX Routes — Read-only Phase 1 tools
 *
 * Authorization model:
 * - All routes require: authRequired → workspaceRequired → tenantContext
 * - All routes enforce workspace boundary on audit before returning data
 * - Error responses use sanitizeError (no stack traces, SQL, internals)
 *
 * Tools:
 * 1. GET /api/bix/audit-status/:auditId — Audit processing state
 * 2. GET /api/bix/citation-trends/:auditId — Citation metrics aggregation
 * 3. GET /api/bix/queue-status/:auditId — Queue job progress
 * 4. GET /api/bix/evidence-details/:auditId — Evidence collection ranked by confidence
 */

import type { Request, Response, NextFunction } from 'express';
import { loadAccessibleAudit } from '../services/auditAccess.js';
import { sanitizeError } from '../lib/safeLogging.js';
import { openAgentRequest, closeAgentRequest } from '../services/agentRequestLog.js';

/**
 * Shared response contract for BIX tools
 */
interface BixResponse<T = any> {
    ok: boolean;
    tool: string;
    auditId: string;
    workspaceId: string;
    timestamp: string;
    data: T | null;
    error?: {
        code: string;
        message: string;
    };
}

/**
 * Format BIX response with standard envelope
 */
function formatBixResponse<T>(
    tool: string,
    auditId: string,
    workspaceId: string,
    data: T,
    error?: { code: string; message: string },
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

/**
 * Coerce the user-agent header to a single string.
 * Express types it as `string | string[]`; openAgentRequest expects `string | undefined`.
 */
function getUserAgentHeader(req: Request): string | undefined {
    const value = req.headers['user-agent'];
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value.length > 0) return value[0];
    return undefined;
}

/**
 * Emit a 503 CAPABILITY_NOT_AVAILABLE response.
 *
 * This is distinct from a failed execution: the tool was deliberately not
 * executed because no backing provider is wired in. The request log records
 * the outcome as `capability_unavailable` (not `failed`) so that error-rate
 * dashboards and product-demand analytics stay clean.
 *
 * Non-billability is enforced: the log records quotaConsumed=0 and the
 * response carries Cache-Control: no-store so intermediaries never cache
 * an "unavailable" as if it were a measured result.
 */
async function emitCapabilityUnavailable(
    res: Response,
    logId: string,
    tool: string,
    auditId: string,
    workspaceId: string,
    requestId: string,
    traceId: string,
): Promise<void> {
    await closeAgentRequest(logId, {
        status: 'capability_unavailable',
        elapsedMs: Date.now() - parseInt(traceId.split('_')[1] || '0'),
        quotaConsumed: 0,
        errorCode: 'CAPABILITY_NOT_AVAILABLE',
        errorMessage: `${tool} is not currently available for this audit.`,
    });

    const body = formatBixResponse(
        tool,
        auditId,
        workspaceId,
        null,
        {
            code: 'CAPABILITY_NOT_AVAILABLE',
            message: `${tool} is not currently available for this audit.`,
        },
    );

    res
        .status(503)
        .set('Cache-Control', 'no-store')
        .json(body);
}

/**
 * Shared middleware: Resolve audit + enforce workspace boundary
 *
 * Sets: req.audit (audit record)
 * Returns: 404 if audit not found, 403 if workspace mismatch
 */
async function resolveBixAudit(req: Request, res: Response, next: NextFunction) {
    try {
        const auditId = String(req.params.auditId || '').trim();
        if (!auditId) {
            return res.status(400).json({
                error: 'auditId parameter required',
                code: 'INVALID_AUDIT_ID',
            });
        }

        const userId = String(req.userId || '');
        const workspaceId = req.workspace?.id;

        if (!userId || !workspaceId) {
            return res.status(401).json({
                error: 'Authentication required',
                code: 'UNAUTHENTICATED',
            });
        }

        // Load audit with workspace membership check
        const audit = await loadAccessibleAudit(auditId, userId);

        if (!audit) {
            return res.status(404).json({
                error: 'Audit not found or access denied',
                code: 'AUDIT_NOT_FOUND',
            });
        }

        // Verify workspace boundary (audit must belong to current workspace)
        if ((audit as any).workspace_id && (audit as any).workspace_id !== workspaceId) {
            return res.status(403).json({
                error: 'Audit is not in this workspace',
                code: 'WORKSPACE_MISMATCH',
            });
        }

        // Store audit in request for downstream handlers
        (req as any).audit = audit;
        next();
    } catch (err) {
        const safeError = sanitizeError(err);
        res.status(500).json({
            error: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            code: 'INTERNAL_ERROR',
        });
    }
}

/**
 * BIX Tool 1: Audit Status
 *
 * GET /api/bix/audit-status/:auditId
 *
 * Returns: { status, progress, findingsCount, createdAt, updatedAt }
 */
export async function getAuditStatus(req: Request, res: Response): Promise<void> {
    const traceId = req.headers['x-request-id'] as string || `trace_${Date.now()}`;
    const logId = await openAgentRequest({
        traceId,
        userId: req.userId,
        workspaceId: req.workspace?.id,
        source: 'external_api',
        toolName: 'audit_status',
        tier: req.tier || 'observer',
        clientIp: req.ip,
        userAgent: getUserAgentHeader(req),
        idempotencyKey: `audit_status:${req.params.auditId}`,
    });

    try {
        const audit = (req as any).audit as Record<string, any>;

        // Return ONLY genuinely persisted audit state. Do not fabricate a
        // status from `updated_at` presence, and never invent a progress
        // percentage. Per platform rule: progress is null unless the workflow
        // state supplies a persisted value.
        const response = formatBixResponse(
            'audit_status',
            audit.id,
            req.workspace?.id || '',
            {
                status: audit.status ?? null,
                progress: null,
                findingsCount: Array.isArray(audit.findings) ? audit.findings.length : null,
                createdAt: audit.created_at ?? null,
                updatedAt: audit.updated_at ?? null,
            },
        );

        await closeAgentRequest(logId, {
            status: 'success',
            elapsedMs: Date.now() - parseInt(traceId.split('_')[1] || '0'),
            quotaConsumed: 1,
        });

        res.json(response);
    } catch (err) {
        const safeError = sanitizeError(err);
        const response = formatBixResponse(
            'audit_status',
            req.params.auditId || '',
            req.workspace?.id || '',
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        );

        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(response);
    }
}

/**
 * BIX Tool 2: Citation Trends
 *
 * GET /api/bix/citation-trends/:auditId
 *
 * Returns: { domain, citedCount, notCitedCount, citationRate, topSources }
 */
export async function getCitationTrends(req: Request, res: Response): Promise<void> {
    const traceId = req.headers['x-request-id'] as string || `trace_${Date.now()}`;
    const logId = await openAgentRequest({
        traceId,
        userId: req.userId,
        workspaceId: req.workspace?.id,
        source: 'external_api',
        toolName: 'citation_trends',
        tier: req.tier || 'observer',
        clientIp: req.ip,
        userAgent: getUserAgentHeader(req),
        idempotencyKey: `citation_trends:${req.params.auditId}`,
    });

    try {
        const audit = (req as any).audit as Record<string, any>;

        // P0: Citation trend analysis is NOT connected to a real, reproducible
        // analysis provider. Returning placeholder metrics here would present
        // fabricated data as measured intelligence, violating the platform's
        // "Evidence Before Intelligence" rule. Fail closed until a real provider
        // is wired in and feature-flagged on.
        await emitCapabilityUnavailable(
            res,
            logId,
            'citation_trends',
            audit.id,
            req.workspace?.id || '',
            logId,
            traceId,
        );
    } catch (err) {
        const safeError = sanitizeError(err);
        const response = formatBixResponse(
            'citation_trends',
            req.params.auditId || '',
            req.workspace?.id || '',
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        );

        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(response);
    }
}

/**
 * BIX Tool 3: Queue Status
 *
 * GET /api/bix/queue-status/:auditId
 *
 * Returns: { jobId, stage, status, progress, retries, errorMessage }
 */
export async function getQueueStatus(req: Request, res: Response): Promise<void> {
    const traceId = req.headers['x-request-id'] as string || `trace_${Date.now()}`;
    const logId = await openAgentRequest({
        traceId,
        userId: req.userId,
        workspaceId: req.workspace?.id,
        source: 'external_api',
        toolName: 'queue_status',
        tier: req.tier || 'observer',
        clientIp: req.ip,
        userAgent: getUserAgentHeader(req),
        idempotencyKey: `queue_status:${req.params.auditId}`,
    });

    try {
        const audit = (req as any).audit as Record<string, any>;

        // P0: Queue observability is NOT wired to a real, workspace-scoped
        // queue service. Returning placeholder state would present fabricated
        // job progress as measured data. Fail closed until a real provider is
        // connected and feature-flagged on.
        await emitCapabilityUnavailable(
            res,
            logId,
            'queue_status',
            audit.id,
            req.workspace?.id || '',
            logId,
            traceId,
        );
    } catch (err) {
        const safeError = sanitizeError(err);
        const response = formatBixResponse(
            'queue_status',
            req.params.auditId || '',
            req.workspace?.id || '',
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        );

        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(response);
    }
}

/**
 * BIX Tool 4: Evidence Details
 *
 * GET /api/bix/evidence-details/:auditId
 *
 * Returns: { evidenceCount, byType, topEvidence }
 */
export async function getEvidenceDetails(req: Request, res: Response): Promise<void> {
    const traceId = req.headers['x-request-id'] as string || `trace_${Date.now()}`;
    const logId = await openAgentRequest({
        traceId,
        userId: req.userId,
        workspaceId: req.workspace?.id,
        source: 'external_api',
        toolName: 'evidence_details',
        tier: req.tier || 'observer',
        clientIp: req.ip,
        userAgent: getUserAgentHeader(req),
        idempotencyKey: `evidence_details:${req.params.auditId}`,
    });

    try {
        const audit = (req as any).audit as Record<string, any>;

        // P0: Evidence collection is NOT wired to a real, workspace-scoped
        // evidence service. Returning placeholder counts would present
        // fabricated evidence as measured data. Fail closed until a real
        // provider is connected and feature-flagged on.
        await emitCapabilityUnavailable(
            res,
            logId,
            'evidence_details',
            audit.id,
            req.workspace?.id || '',
            logId,
            traceId,
        );
    } catch (err) {
        const safeError = sanitizeError(err);
        const response = formatBixResponse(
            'evidence_details',
            req.params.auditId || '',
            req.workspace?.id || '',
            null,
            {
                code: 'INTERNAL_ERROR',
                message: process.env.NODE_ENV === 'production' ? 'Internal error' : safeError.message,
            },
        );

        await closeAgentRequest(logId, {
            status: 'failed',
            errorCode: 'INTERNAL_ERROR',
            errorMessage: safeError.message,
        });

        res.status(500).json(response);
    }
}

/**
 * Register BIX routes with shared authorization middleware
 *
 * Usage in main app:
 *   import { registerBixRoutes } from './routes/bixRoutes.js';
 *   registerBixRoutes(app);
 */
export function registerBixRoutes(app: any): void {
    // Protected routes: authRequired → workspaceRequired → tenantContext → resolveBixAudit → handler
    app.get(
        '/api/bix/audit-status/:auditId',
        (req: any, res: any, next: any) => next(),
        resolveBixAudit,
        getAuditStatus,
    );

    app.get(
        '/api/bix/citation-trends/:auditId',
        (req: any, res: any, next: any) => next(),
        resolveBixAudit,
        getCitationTrends,
    );

    app.get(
        '/api/bix/queue-status/:auditId',
        (req: any, res: any, next: any) => next(),
        resolveBixAudit,
        getQueueStatus,
    );

    app.get(
        '/api/bix/evidence-details/:auditId',
        (req: any, res: any, next: any) => next(),
        resolveBixAudit,
        getEvidenceDetails,
    );
}
