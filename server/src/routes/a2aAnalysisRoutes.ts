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

import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyX402Payment, x402PaymentGate } from '../middleware/x402PaymentGate.js';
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

/** List available agents (paid access for anonymous agents) */
router.get('/agents', verifyX402Payment, x402PaymentGate(), (_req: Request, res: Response) => {
    return res.json({ agents: AgentRegistry.list() });
});

/** Run one agent against a URL (paid). */
router.post('/agents/:agentId', verifyX402Payment, x402PaymentGate(), analysisRateLimit, async (req: Request, res: Response) => {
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
        const t0 = Date.now();
        const fetchRes = await fetch(parsedUrl.toString(), {
            headers: { 'User-Agent': 'AiVIS Agent/1.0 (+https://aivis.biz)' },
            signal: AbortSignal.timeout(12_000),
        });
        const responseTimeMs = Date.now() - t0;
        const statusCode = fetchRes.status;
        const html = await fetchRes.text();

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
        console.error('[A2A Agent] execution error:', err?.message || err);
        return res.status(502).json({ error: 'Agent execution failed', detail: err?.message || String(err) });
    }
});

/** Run all registered agents (paid). */
router.post('/full', verifyX402Payment, x402PaymentGate(), analysisRateLimit, async (req: Request, res: Response) => {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') return res.status(400).json({ error: 'url is required' });

    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { return res.status(400).json({ error: 'Invalid URL' }); }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return res.status(400).json({ error: 'Invalid URL' });
    if (isPrivateOrLocalHost(parsedUrl.hostname)) return res.status(400).json({ error: 'Invalid URL' });

    try {
        const t0 = Date.now();
        const fetchRes = await fetch(parsedUrl.toString(), {
            headers: { 'User-Agent': 'AiVIS Agent/1.0 (+https://aivis.biz)' },
            signal: AbortSignal.timeout(12_000),
        });
        const responseTimeMs = Date.now() - t0;
        const statusCode = fetchRes.status;
        const html = await fetchRes.text();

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
        console.error('[A2A Agent] execution error:', err?.message || err);
        return res.status(502).json({ error: 'Agent execution failed', detail: err?.message || String(err) });
    }
});

export default router;
