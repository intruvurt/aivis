/**
 * routes/a2aAnalysisRoutes.ts
 *
 * Agent-to-Agent (A2A) analysis endpoints protected by x402 micropayments.
 * These routes allow machine clients to pay per-call using the x402 protocol
 * (payment proof in `x402-proof` or `x-payment-proof` header). The middleware
 * `verifyX402Payment` verifies a proof with the configured facilitator and
 * `x402PaymentGate` returns a 402/Accept-Payment response when payment is
 * required. Authenticated users (human customers) are treated as paid by
 * the gate (no extra charge) to allow hybrid usage.
 */

import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyX402Payment, x402PaymentGate, isX402SettlementReady } from '../middleware/x402PaymentGate.js';
import { authRequired } from '../middleware/authRequired.js';
import { getRequestAuthToken } from '../lib/authSession.js';
import { fetchPublicUrl, BlockedUrlError } from '../services/citationVerifier.js';
import { AgentRegistry } from '../agents/strategy/AgentRegistry.js';
import { extractContent } from '../agents/strategy/ContentExtractor.js';
import { isPrivateOrLocalHost } from '../lib/urlSafety.js';
import type { AgentContext, CanonicalTier } from '@aivis/shared-types';

// Rate limit agentic, paid endpoints — keep low to avoid abusive loops.
const analysisRateLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many analysis requests. Please wait before retrying.', code: 'RATE_LIMITED' },
});

const router = Router();

/**
 * Who may run an agent: a signed-in account (API key or session), or an
 * anonymous agent that paid with x402. When x402 cannot settle (X402_ENABLED
 * off, or the CDP facilitator has no API keys) there is no way to pay, so the
 * route must NOT fall open to anonymous callers; it asks for an account.
 */
/** Attach req.user when the caller sent credentials; anonymous callers pass through. */
function attachUserIfPresent(req: Request, res: Response, next: NextFunction) {
    if (!getRequestAuthToken(req)) return next();
    return authRequired(req, res, next);
}

function requireAccountOrX402(req: Request, res: Response, next: NextFunction) {
    if ((req as any).user?.id) return next();
    if (isX402SettlementReady()) return x402PaymentGate()(req, res, next);
    return res.status(401).json({
        error: 'Sign in or use an AiVIS API key to run agents. Pay-per-call (x402) is not available right now.',
        code: 'AUTH_REQUIRED',
    });
}

async function fetchTargetHtml(url: string) {
    const t0 = Date.now();
    const fetchRes = await fetchPublicUrl(url, { method: 'GET', timeoutMs: 12_000 });
    return {
        responseTimeMs: Date.now() - t0,
        statusCode: fetchRes.status,
        html: await fetchRes.text(),
    };
}

/** List available agents (paid access for anonymous agents) */
router.get('/agents', (_req: Request, res: Response) => {
    return res.json({ agents: AgentRegistry.list() });
});

/** Run one agent against a URL (paid). */
router.post('/agents/:agentId', attachUserIfPresent, verifyX402Payment, requireAccountOrX402, analysisRateLimit, async (req: Request, res: Response) => {
    const agentId = req.params['agentId'] as string;
    const { url } = req.body as { url?: string };

    if (!url || typeof url !== 'string') return res.status(400).json({ error: 'url is required' });

    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { return res.status(400).json({ error: 'Invalid URL' }); }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return res.status(400).json({ error: 'Invalid URL' });
    if (isPrivateOrLocalHost(parsedUrl.hostname)) return res.status(400).json({ error: 'Invalid URL' });

    const agent = AgentRegistry.get(agentId);
    if (!agent) return res.status(404).json({ error: `Unknown agent: ${agentId}` });

    try {
        const { responseTimeMs, statusCode, html } = await fetchTargetHtml(parsedUrl.toString());

        const fetchedAt = new Date().toISOString();
        const content = extractContent(html, parsedUrl.toString(), { statusCode, responseTimeMs, fetchedAt });
        const tier = (req as any).user?.tier ?? 'observer';

        const context: AgentContext = {
            tier: tier as CanonicalTier,
            content,
            priorResults: new Map(),
        };

        const result = await AgentRegistry.runOne(agentId, context);
        return res.json(result);
    } catch (err: any) {
        if (err instanceof BlockedUrlError) return res.status(400).json({ error: 'Invalid URL' });
        console.error('[A2A Agent] execution error:', err?.message || err);
        return res.status(502).json({ error: 'Agent execution failed', });
    }
});

/** Run all registered agents (paid). */
router.post('/full', attachUserIfPresent, verifyX402Payment, requireAccountOrX402, analysisRateLimit, async (req: Request, res: Response) => {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') return res.status(400).json({ error: 'url is required' });

    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { return res.status(400).json({ error: 'Invalid URL' }); }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return res.status(400).json({ error: 'Invalid URL' });
    if (isPrivateOrLocalHost(parsedUrl.hostname)) return res.status(400).json({ error: 'Invalid URL' });

    try {
        const { responseTimeMs, statusCode, html } = await fetchTargetHtml(parsedUrl.toString());

        const fetchedAt = new Date().toISOString();
        const content = extractContent(html, parsedUrl.toString(), { statusCode, responseTimeMs, fetchedAt });
        const tier = (req as any).user?.tier ?? 'observer';

        const context: AgentContext = {
            tier: tier as CanonicalTier,
            content,
            priorResults: new Map(),
        };

        const result = await AgentRegistry.runAll(context);
        return res.json(result);
    } catch (err: any) {
        if (err instanceof BlockedUrlError) return res.status(400).json({ error: 'Invalid URL' });
        console.error('[A2A Agent] execution error:', err?.message || err);
        return res.status(502).json({ error: 'Agent execution failed', });
    }
});

export default router;
