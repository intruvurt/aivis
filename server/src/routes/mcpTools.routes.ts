/**
 * MCP tool routes — x402 payment membrane → queue-backed execution.
 *
 * Flow:
 *   POST /api/mcp/tools/run_audit
 *     1. No payment header   → @x402/express returns 402 + payment requirements
 *     2. Payment verified     → enqueue audit job, return { job_id, status: 'queued' }
 *
 *   GET /api/mcp/jobs/:jobId
 *     → Return job status + result when complete
 *
 * Why queued instead of inline:
 *   A $0.08 paid call cannot safely execute synchronously.  A malicious agent
 *   can hold the HTTP connection open while consuming unbounded resources.
 *   The payment covers execution, not wall-clock HTTP time.
 */

import express from 'express';
import { buildX402Middleware } from '../middleware/x402Middleware.js';
import {
    enqueueAuditJob,
    getAuditJob,
    type AuditQueueJobData,
} from '../infra/queues/auditQueue.js';

// ── Input helpers (inline — no shared util for these) ────────────────────────
function sanitizeUrl(raw: string): string {
    return raw.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 2048);
}

function isSafePublicUrl(raw: string): boolean {
    try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
        const host = u.hostname.toLowerCase();
        if (
            host === 'localhost' ||
            host.endsWith('.local') ||
            /^127\./.test(host) ||
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
            host === '0.0.0.0' ||
            host === '::1'
        ) return false;
        return true;
    } catch {
        return false;
    }
}

const router = express.Router();

// ── POST /api/mcp/tools/run_audit ─────────────────────────────────────────────
// x402 gate verifies payment, then enqueues the audit job.
router.post(
    '/mcp/tools/run_audit',
    buildX402Middleware('run_ai_visibility_audit'),
    async (req, res) => {
        try {
            const rawUrl: string = req.body?.url || '';
            const url = sanitizeUrl(rawUrl);

            if (!url) {
                res.status(400).json({ error: 'missing_url', message: 'body.url is required' });
                return;
            }

            if (!isSafePublicUrl(url)) {
                res.status(400).json({ error: 'invalid_url', message: 'url must be a safe public https URL' });
                return;
            }

            // Agent identity: use X-Agent-Id header for job tracking; fall back to
            // a synthetic ID derived from IP so the job has a non-null userId.
            const agentId: string =
                (req.headers['x-agent-id'] as string | undefined)?.slice(0, 128) ||
                `x402-agent:${(req.ip ?? 'unknown').replace(/:/g, '_')}`;

            const jobData: AuditQueueJobData = {
                url,
                userId: agentId,
                priority: 'high',
                tier: 'signal',           // x402 paid jobs get signal-tier depth
                quotaSource: 'internal-system',
                quotaVerifiedAt: new Date().toISOString(),
                traceId: `x402-${Date.now()}`,
            };

            const jobId = await enqueueAuditJob(jobData);

            res.status(202).json({
                payment_verified: true,
                job_id: jobId,
                status: 'queued',
                estimated_seconds: 45,
                result_url: `/api/mcp/jobs/${jobId}`,
            });
        } catch (err: any) {
            console.error('[mcpTools] enqueue error:', err?.message || err);
            res.status(500).json({ error: 'enqueue_failed', message: err?.message || 'internal error' });
        }
    },
);

// ── GET /api/mcp/jobs/:jobId ──────────────────────────────────────────────────
// Agent polls this to retrieve audit result once status === 'complete'.
router.get('/mcp/jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        if (!jobId || !/^[a-zA-Z0-9_:-]{1,128}$/.test(jobId)) {
            res.status(400).json({ error: 'invalid_job_id' });
            return;
        }

        const job = await getAuditJob(jobId);
        if (!job) {
            res.status(404).json({ error: 'job_not_found', job_id: jobId });
            return;
        }

        // Lean projection — never expose internal userId or raw queue metadata
        res.json({
            job_id: job.id,
            status: job.state,
            url: job.payload?.url,
            queued_at: job.createdAt,
            started_at: job.lockedAt ?? null,
            updated_at: job.updatedAt,
            // Only surface result payload once complete
            ...(job.state === 'completed' && job.result
                ? { result: job.result }
                : {}),
            ...(job.state === 'failed' && job.error
                ? { error_message: job.error }
                : {}),
        });
    } catch (err: any) {
        console.error('[mcpTools] job lookup error:', err?.message || err);
        res.status(500).json({ error: 'lookup_failed' });
    }
});

export default router;
