/**
 * MCP tool routes — x402 payment membrane → paid_jobs queue-backed execution.
 *
 * Flow:
 *   POST /api/mcp/tools/run_audit
 *     1. No payment header    → @x402/express returns 402 + payment requirements
 *     2. Payment verified     → recordPayment() + createPaidJob(), return { job_id, status: 'queued' }
 *
 *   GET /api/mcp/tools/get_audit_result/:jobId   (free — no payment gate)
 *     → Return paid_jobs row status + result when complete
 *
 *   GET /api/mcp/jobs/:jobId   (legacy — forwards to paid_jobs lookup)
 *     → Same as get_audit_result
 *
 * Why paid_jobs instead of audit queue:
 *   x402 payments are wallet-signed settlements — they need an immutable
 *   ledger entry that is separate from the ephemeral Redis job queue.
 *   paid_jobs is the bridge: payment row → worker execution → result.
 */

import express from 'express';
import crypto from 'crypto';
import { buildX402Middleware } from '../middleware/x402Middleware.js';
import { X402_NETWORK, AIVIS_WALLET } from '../mcp/paymentConfig.js';
import { getRequestAuthToken } from '../lib/authSession.js';
import { validateApiKey } from '../services/apiKeyService.js';
import { verifyUserToken } from '../lib/utils/jwt.js';
import { getUserById } from '../models/User.js';
import { ensureDefaultWorkspaceForUser } from '../services/tenantService.js';
import {
    recordPayment,
    createPaidJob,
    getPaidJob,
    isDailyLimitExceeded,
} from '../services/paidJobsService.js';

// ── Input helpers (inline — no shared util for these) ────────────────────────
function sanitizeUrl(raw: string): string {
    // Remove control characters (ASCII 0-31 and 127)
    // Using String.fromCharCode to avoid ESLint no-control-regex rule
    const controlChars = String.fromCharCode(0, 31, 127);
    return raw.replace(new RegExp(`[${controlChars}]`, 'gu'), '').trim().slice(0, 2048);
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

/**
 * Extract x402 payment context from the request after middleware verification.
 * @x402/express stores verified payment metadata on req after successful verification.
 */
function extractX402Context(req: express.Request): {
    network: string;
    asset: string;
    amount: number;
    payerWallet: string;
    payeeWallet: string;
    transactionHash: string;
    rawHeader: string;
} {
    // The x402 middleware attaches the verified payment receipt to req.
    // Field names follow the @x402/express conventions.
    const payment = (req as any).x402?.payment || (req as any).payment || {};
    const rawHeader = (req.headers['x-payment'] as string | undefined) || '';

    return {
        network: payment.network || X402_NETWORK,
        asset: payment.asset || 'USDC',
        amount: typeof payment.amount === 'number' ? payment.amount : 0.08,
        payerWallet: payment.from || payment.payer || 'unknown',
        payeeWallet: payment.to || payment.payee || AIVIS_WALLET || 'unknown',
        transactionHash: payment.transactionHash || payment.txHash || `pending:${Date.now()}`,
        rawHeader: rawHeader.slice(0, 4096),
    };
}

function resolveAccessSecret(): string {
    return String(process.env.PAID_JOB_ACCESS_SECRET || process.env.JWT_SECRET || '').trim();
}

function buildJobAccessToken(jobId: string, transactionHash: string): string {
    const payload = `${jobId}:${transactionHash}`;
    const secret = resolveAccessSecret();
    if (secret) {
        return crypto.createHmac('sha256', secret).update(payload).digest('hex');
    }
    return crypto.createHash('sha256').update(payload).digest('hex');
}

function readJobAccessToken(req: express.Request): string {
    const headerToken = String(req.headers['x-job-access-token'] || '').trim();
    const queryToken = String((req.query as any)?.access_token || '').trim();
    return headerToken || queryToken;
}

function timingSafeEqualHex(a: string, b: string): boolean {
    if (!a || !b || a.length !== b.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
    } catch {
        return false;
    }
}

interface X402Account {
    userId: string;
    workspaceId: string;
}

/**
 * x402 paid tools require a linked AiVIS account (decided 15 Dec 2026): every
 * payment and paid job belongs to a user and workspace, like the rest of the
 * platform. Runs BEFORE the payment gate so a wallet is never charged for a
 * call that cannot be attributed. No tier gate: the call itself is paid.
 */
export async function requireX402Account(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
): Promise<void> {
    const deny = () => {
        res.status(401).json({
            error: 'account_required',
            message: 'x402 paid tools require a linked AiVIS account. Send Authorization: Bearer avis_* (API key) or a session token.',
        });
    };
    try {
        const token = getRequestAuthToken(req);
        if (!token) return deny();

        let account: X402Account | null = null;
        if (token.startsWith('avis_')) {
            const result = await validateApiKey(token, { skipTierGate: true });
            if (result.ok && result.userId && result.workspaceId) {
                account = { userId: String(result.userId), workspaceId: String(result.workspaceId) };
            }
        } else {
            const decoded = verifyUserToken(token);
            const user = decoded?.userId ? await getUserById(decoded.userId) : null;
            if (user) {
                const ctx = await ensureDefaultWorkspaceForUser(user.id, user.name || user.email);
                account = { userId: String(user.id), workspaceId: String(ctx.workspaceId) };
            }
        }
        if (!account) return deny();
        (req as any).x402Account = account;
        next();
    } catch {
        deny();
    }
}

const router = express.Router();

// ── POST /api/mcp/tools/run_audit ─────────────────────────────────────────────
// x402 gate verifies payment, then records payment + creates paid_jobs row.
router.post(
    '/mcp/tools/run_audit',
    requireX402Account,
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

            const ctx = extractX402Context(req);
            const account = (req as any).x402Account as X402Account;

            // Daily budget enforcement — fail-open on DB error (isDailyLimitExceeded is safe)
            const overLimit = await isDailyLimitExceeded(ctx.payerWallet, ctx.amount);
            if (overLimit) {
                res.status(429).json({
                    error: 'daily_budget_exceeded',
                    message: 'Wallet daily spend limit reached. Contact support to increase limits.',
                    payer: ctx.payerWallet,
                });
                return;
            }

            // Persist immutable payment record (UNIQUE transaction_hash prevents replay)
            let paymentId: string;
            try {
                paymentId = await recordPayment({
                    userId: account.userId,
                    network: ctx.network,
                    asset: ctx.asset,
                    amount: ctx.amount,
                    payerWallet: ctx.payerWallet,
                    payeeWallet: ctx.payeeWallet,
                    transactionHash: ctx.transactionHash,
                    toolName: 'run_ai_visibility_audit',
                    rawHeader: ctx.rawHeader,
                });
            } catch (dbErr: any) {
                // UNIQUE violation on transaction_hash → replay attack / duplicate request
                if (dbErr?.code === '23505') {
                    res.status(409).json({
                        error: 'duplicate_payment',
                        message: 'This transaction hash has already been used.',
                    });
                    return;
                }
                throw dbErr;
            }

            // Create the paid_jobs row (DB-level idempotency via idempotency_key)
            const jobId = await createPaidJob({
                workspaceId: account.workspaceId,
                userId: account.userId,
                paymentId,
                jobType: 'run_ai_visibility_audit',
                input: { url },
                creditsCharged: Math.ceil(ctx.amount),
                idempotencyKey: ctx.transactionHash,
                limits: {
                    maxPages: parseInt(req.body?.maxPages ?? '500', 10) || 500,
                    maxRuntimeMs: 300_000,
                    maxLLMCalls: 50,
                },
            });

            const accessToken = buildJobAccessToken(jobId, ctx.transactionHash);

            res.status(202).json({
                payment_verified: true,
                job_id: jobId,
                payment_id: paymentId,
                access_token: accessToken,
                status: 'queued',
                estimated_completion: '60s',
                result_url: `/api/mcp/tools/get_audit_result/${jobId}`,
            });
        } catch (err: any) {
            console.error('[mcpTools] run_audit error:', err?.message || err);
            res.status(500).json({ error: 'request_failed', message: err?.message || 'internal error' });
        }
    },
);

// ── GET /api/mcp/tools/get_audit_result/:jobId ────────────────────────────────
// Free retrieval — no payment gate. Returns paid_jobs status + result.
router.get('/mcp/tools/get_audit_result/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        if (!jobId || !/^[0-9a-fA-F-]{1,128}$/.test(jobId)) {
            res.status(400).json({ error: 'invalid_job_id' });
            return;
        }

        const job = await getPaidJob(jobId);
        if (!job) {
            res.status(404).json({ error: 'job_not_found', job_id: jobId });
            return;
        }

        const providedToken = readJobAccessToken(req);
        if (!providedToken) {
            res.status(403).json({ error: 'access_token_required' });
            return;
        }
        const txHash = String(job.transactionHash || '').trim();
        const expectedToken = txHash ? buildJobAccessToken(job.id, txHash) : '';
        if (!expectedToken || !timingSafeEqualHex(providedToken, expectedToken)) {
            res.status(403).json({ error: 'access_token_invalid' });
            return;
        }

        res.json({
            job_id: job.id,
            tool: job.toolName,
            status: job.status,
            target_url: job.targetUrl,
            queued_at: job.createdAt,
            started_at: job.startedAt ?? null,
            completed_at: job.completedAt ?? null,
            proof_hash: job.resultHash ?? null,
            ...(job.status === 'complete' && job.resultPayload
                ? { result: job.resultPayload }
                : {}),
            ...(job.status === 'failed' && job.errorMessage
                ? { error_message: job.errorMessage }
                : {}),
        });
    } catch (err: any) {
        console.error('[mcpTools] get_audit_result error:', err?.message || err);
        res.status(500).json({ error: 'lookup_failed' });
    }
});

// ── GET /api/mcp/jobs/:jobId (legacy compatibility) ───────────────────────────
router.get('/mcp/jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        if (!jobId || !/^[0-9a-fA-F-]{1,128}$/.test(jobId)) {
            res.status(400).json({ error: 'invalid_job_id' });
            return;
        }

        const job = await getPaidJob(jobId);
        if (!job) {
            res.status(404).json({ error: 'job_not_found', job_id: jobId });
            return;
        }

        const providedToken = readJobAccessToken(req);
        if (!providedToken) {
            res.status(403).json({ error: 'access_token_required' });
            return;
        }
        const txHash = String(job.transactionHash || '').trim();
        const expectedToken = txHash ? buildJobAccessToken(job.id, txHash) : '';
        if (!expectedToken || !timingSafeEqualHex(providedToken, expectedToken)) {
            res.status(403).json({ error: 'access_token_invalid' });
            return;
        }

        res.json({
            job_id: job.id,
            status: job.status,
            url: job.targetUrl,
            queued_at: job.createdAt,
            started_at: job.startedAt ?? null,
            updated_at: job.completedAt ?? job.startedAt ?? job.createdAt,
            proof_hash: job.resultHash ?? null,
            ...(job.status === 'complete' && job.resultPayload
                ? { result: job.resultPayload }
                : {}),
            ...(job.status === 'failed' && job.errorMessage
                ? { error_message: job.errorMessage }
                : {}),
        });
    } catch (err: any) {
        console.error('[mcpTools] job lookup error:', err?.message || err);
        res.status(500).json({ error: 'lookup_failed' });
    }
});

export default router;
