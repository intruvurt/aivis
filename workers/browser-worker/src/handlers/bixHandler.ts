/**
 * BIX Handler — Cloudflare Worker integration for Phase 1 tools
 *
 * Security model:
 * - JWT validation (token passed in Authorization header)
 * - Workspace boundary enforcement (workspace_id from token + audit ownership check)
 * - Error sanitization (no stack traces, SQL, internals in production)
 * - Idempotency logging via agentRequestLog table
 *
 * Tools:
 * 1. audit_status — Derive status from audit state + job observability
 * 2. citation_trends — Aggregate citation metrics within workspace boundary
 * 3. queue_status — Surface queue job progress for audit
 * 4. evidence_details — Return audit evidence collection with confidence ranking
 */

import type { Request } from 'itty-router';

export interface BixContextRequest extends Request {
    userId?: string;
    workspaceId?: string;
    tier?: string;
    tenantId?: string;
}

export interface BixResponse<T = any> {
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
 * Shared BIX response formatter
 */
export function formatBixResponse<T>(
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
 * Sanitize error for production response
 *
 * Rules:
 * - Never expose stack traces
 * - Never expose SQL
 * - Never expose system internals
 * - Production: generic "Internal Error"
 * - Dev: actual error message
 */
export function sanitizeBixError(
    err: unknown,
    environment: 'production' | 'development' = 'production',
): { code: string; message: string } {
    const error = err instanceof Error ? err : new Error(String(err || 'Unknown error'));
    const isDev = environment === 'development';

    // Recognize error types and map to safe codes
    if (error.message.includes('unauthorized') || error.message.includes('403')) {
        return { code: 'UNAUTHORIZED', message: 'Access denied' };
    }
    if (error.message.includes('not found') || error.message.includes('404')) {
        return { code: 'NOT_FOUND', message: 'Audit not found' };
    }
    if (error.message.includes('workspace')) {
        return { code: 'WORKSPACE_MISMATCH', message: 'Audit not in this workspace' };
    }

    // Generic fallback
    return {
        code: 'INTERNAL_ERROR',
        message: isDev ? error.message : 'An error occurred',
    };
}

/**
 * Placeholder: JWT validation will be implemented in worker entry point
 * This is called by middleware before BIX tools run
 */
export async function validateBixRequest(req: BixContextRequest): Promise<{
    valid: boolean;
    userId?: string;
    workspaceId?: string;
    tier?: string;
    error?: { code: string; message: string };
}> {
    // TODO: Implement JWT validation
    // - Extract token from Authorization header
    // - Verify signature via worker environment secret
    // - Extract userId, workspaceId, tier from claims
    // - Return validation result

    if (!req.userId || !req.workspaceId) {
        return {
            valid: false,
            error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
        };
    }

    return {
        valid: true,
        userId: req.userId,
        workspaceId: req.workspaceId,
        tier: req.tier,
    };
}

/**
 * Placeholder: Resolve audit + workspace boundary check
 * This is called by each BIX tool to enforce workspace isolation
 */
export async function resolveBixAudit(
    auditId: string,
    userId: string,
    expectedWorkspaceId: string,
    env: any, // Cloudflare env (for KV + secrets)
): Promise<{
    ok: boolean;
    audit?: Record<string, any>;
    error?: { code: string; message: string };
}> {
    // TODO: Implement audit authorization check
    // Steps:
    // 1. Call Express backend: GET /api/audits/{auditId}?userId={userId}
    // 2. Verify response.workspace_id === expectedWorkspaceId
    // 3. Return audit object or error

    return {
        ok: false,
        error: { code: 'NOT_IMPLEMENTED', message: 'Audit resolution not yet implemented' },
    };
}

/**
 * BIX Tool: audit_status
 *
 * Returns: { status, progress, findingsCount, created_at, updated_at }
 */
export async function handleAuditStatus(
    auditId: string,
    userId: string,
    workspaceId: string,
    env: any,
): Promise<BixResponse<{ status: string; progress: number; findingsCount: number }>> {
    try {
        // Step 1: Resolve audit + workspace boundary
        const auditRes = await resolveBixAudit(auditId, userId, workspaceId, env);
        if (!auditRes.ok) {
            return formatBixResponse('audit_status', auditId, workspaceId, null, auditRes.error);
        }

        const audit = auditRes.audit!;

        // Step 2: Derive status from audit state + queue observability
        // TODO: Query queue observability to determine if job is still processing
        // For now, use audit_date as proxy for completion
        const status = audit.updated_at ? 'completed' : 'processing';
        const progress = status === 'completed' ? 100 : 45; // placeholder
        const findingsCount = Array.isArray(audit.findings) ? audit.findings.length : 0;

        return formatBixResponse('audit_status', auditId, workspaceId, {
            status,
            progress,
            findingsCount,
        });
    } catch (err) {
        const error = sanitizeBixError(err);
        return formatBixResponse('audit_status', auditId, workspaceId, null, error);
    }
}

/**
 * BIX Tool: citation_trends
 *
 * Returns: { domain, citedCount, notCitedCount, citationRate, topSources }
 */
export async function handleCitationTrends(
    auditId: string,
    userId: string,
    workspaceId: string,
    env: any,
): Promise<BixResponse<{ domain: string; citedCount: number; notCitedCount: number; citationRate: number; topSources: string[] }>> {
    try {
        // Step 1: Resolve audit + workspace boundary
        const auditRes = await resolveBixAudit(auditId, userId, workspaceId, env);
        if (!auditRes.ok) {
            return formatBixResponse('citation_trends', auditId, workspaceId, null, auditRes.error);
        }

        const audit = auditRes.audit!;

        // Step 2: Query citation analysis services
        // TODO: Call Express backend endpoint to retrieve citation metrics
        // /api/citations/{auditId}?metrics=aggregated

        return formatBixResponse('citation_trends', auditId, workspaceId, {
            domain: audit.website_id || '',
            citedCount: 0,
            notCitedCount: 0,
            citationRate: 0,
            topSources: [],
        });
    } catch (err) {
        const error = sanitizeBixError(err);
        return formatBixResponse('citation_trends', auditId, workspaceId, null, error);
    }
}

/**
 * BIX Tool: queue_status
 *
 * Returns: { jobId, stage, status, progress, retries, error }
 */
export async function handleQueueStatus(
    auditId: string,
    userId: string,
    workspaceId: string,
    env: any,
): Promise<BixResponse<{ jobId: string; stage: string; status: string; progress: number; retries: number; error?: string }>> {
    try {
        // Step 1: Resolve audit + workspace boundary
        const auditRes = await resolveBixAudit(auditId, userId, workspaceId, env);
        if (!auditRes.ok) {
            return formatBixResponse('queue_status', auditId, workspaceId, null, auditRes.error);
        }

        // Step 2: Query queue observability
        // TODO: Call Express backend endpoint to retrieve queue job status
        // /api/queue/{jobId}?metrics=live

        return formatBixResponse('queue_status', auditId, workspaceId, {
            jobId: auditId,
            stage: 'unknown',
            status: 'unknown',
            progress: 0,
            retries: 0,
        });
    } catch (err) {
        const error = sanitizeBixError(err);
        return formatBixResponse('queue_status', auditId, workspaceId, null, error);
    }
}

/**
 * BIX Tool: evidence_details
 *
 * Returns: { evidenceCount, byType, topEvidence }
 */
export async function handleEvidenceDetails(
    auditId: string,
    userId: string,
    workspaceId: string,
    env: any,
): Promise<BixResponse<{ evidenceCount: number; byType: Record<string, number>; topEvidence: any[] }>> {
    try {
        // Step 1: Resolve audit + workspace boundary
        const auditRes = await resolveBixAudit(auditId, userId, workspaceId, env);
        if (!auditRes.ok) {
            return formatBixResponse('evidence_details', auditId, workspaceId, null, auditRes.error);
        }

        // Step 2: Query evidence collection from audit
        // TODO: Call Express backend endpoint to retrieve evidence
        // /api/evidence?auditId={auditId}&sort=confidence

        return formatBixResponse('evidence_details', auditId, workspaceId, {
            evidenceCount: 0,
            byType: {},
            topEvidence: [],
        });
    } catch (err) {
        const error = sanitizeBixError(err);
        return formatBixResponse('evidence_details', auditId, workspaceId, null, error);
    }
}
