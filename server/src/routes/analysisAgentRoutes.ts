/**
 * Strategy Analysis Agent routes.
 *
 * GET  /api/analysis/agents          — list available agents
 * POST /api/analysis/agents/:agentId — run one agent against a URL
 * POST /api/analysis/full            — run all agents (ordered by dependency graph)
 */

import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { authRequired } from '../middleware/authRequired.js';
import { AgentRegistry } from '../agents/strategy/AgentRegistry.js';
import { extractContent } from '../agents/strategy/ContentExtractor.js';
import { isPrivateOrLocalHost } from '../lib/urlSafety.js';
import type { AgentContext, CanonicalTier } from '@aivis/shared-types';

// ── Agent registrations (idempotent on multi-import) ────────────────────────
import { SchemaAdvisorAgent } from '../agents/strategy/agents/SchemaAdvisorAgent.js';
import { AnswerabilityAgent } from '../agents/strategy/agents/AnswerabilityAgent.js';
import { IntentAlignmentAgent } from '../agents/strategy/agents/IntentAlignmentAgent.js';

function registerAgents() {
    const toRegister = [
        new SchemaAdvisorAgent(),
        new AnswerabilityAgent(),
        new IntentAlignmentAgent(),
    ];
    for (const agent of toRegister) {
        try { AgentRegistry.register(agent); } catch { /* already registered */ }
    }
}
registerAgents();

// ─────────────────────────────────────────────────────────────────────────────

const router = Router();

// Rate limit all fetch+analyze endpoints — each triggers external HTTP + AI calls
const analysisRateLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many analysis requests. Please wait before retrying.', code: 'RATE_LIMITED' },
});

/** List all registered agents and their metadata. */
router.get('/agents', authRequired, (_req: Request, res: Response) => {
    res.json({ agents: AgentRegistry.list() });
});

/** Fetch a URL and run a single agent against it. */
router.post('/agents/:agentId', authRequired, analysisRateLimit, async (req: Request, res: Response) => {
    const agentId = req.params['agentId'] as string;
    const { url } = req.body as { url?: string };

    if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'url is required' });
    }

    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch {
        return res.status(400).json({ error: 'Invalid URL' });
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return res.status(400).json({ error: 'Invalid URL' });
    }
    if (isPrivateOrLocalHost(parsedUrl.hostname)) {
        return res.status(400).json({ error: 'Invalid URL' });
    }

    const agent = AgentRegistry.get(agentId);
    if (!agent) {
        return res.status(404).json({ error: `Unknown agent: ${agentId}` });
    }

    let html: string;
    let statusCode: number | undefined;
    let responseTimeMs: number | undefined;
    try {
        const t0 = Date.now();
        const fetchRes = await fetch(parsedUrl.toString(), {
            headers: { 'User-Agent': 'AiVIS Strategy Agent/1.0 (+https://aivis.biz)' },
            signal: AbortSignal.timeout(12_000),
        });
        responseTimeMs = Date.now() - t0;
        statusCode = fetchRes.status;
        html = await fetchRes.text();
    } catch {
        return res.status(502).json({ error: 'Failed to fetch the requested URL' });
    }

    const fetchedAt = new Date().toISOString();
    const content = extractContent(html, parsedUrl.toString(), { statusCode, responseTimeMs, fetchedAt });
    const tier = (req as any).user?.tier ?? 'observer';

    const context: AgentContext = {
        tier: tier as CanonicalTier,
        content,
        priorResults: new Map(),
    };

    try {
        const result = await AgentRegistry.runOne(agentId, context);
        res.json(result);
    } catch (err: any) {
        res.status(500).json({ error: 'Agent execution failed', detail: err?.message });
    }
});

/** Fetch a URL and run ALL registered agents against it. */
router.post('/full', authRequired, analysisRateLimit, async (req: Request, res: Response) => {
    const { url } = req.body as { url?: string };

    if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'url is required' });
    }

    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch {
        return res.status(400).json({ error: 'Invalid URL' });
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return res.status(400).json({ error: 'Invalid URL' });
    }
    if (isPrivateOrLocalHost(parsedUrl.hostname)) {
        return res.status(400).json({ error: 'Invalid URL' });
    }

    let html: string;
    let statusCode: number | undefined;
    let responseTimeMs: number | undefined;
    try {
        const t0 = Date.now();
        const fetchRes = await fetch(parsedUrl.toString(), {
            headers: { 'User-Agent': 'AiVIS Strategy Agent/1.0 (+https://aivis.biz)' },
            signal: AbortSignal.timeout(12_000),
        });
        responseTimeMs = Date.now() - t0;
        statusCode = fetchRes.status;
        html = await fetchRes.text();
    } catch {
        return res.status(502).json({ error: 'Failed to fetch the requested URL' });
    }

    const fetchedAt = new Date().toISOString();
    const content = extractContent(html, parsedUrl.toString(), { statusCode, responseTimeMs, fetchedAt });
    const tier = (req as any).user?.tier ?? 'observer';

    const context: AgentContext = {
        tier: tier as CanonicalTier,
        content,
        priorResults: new Map(),
    };

    try {
        const result = await AgentRegistry.runAll(context);
        res.json(result);
    } catch (err: any) {
        res.status(500).json({ error: 'Agent execution failed', detail: err?.message });
    }
});

export default router;
