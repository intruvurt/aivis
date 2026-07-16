/**
 * Simulation Routes, /api/simulate
 *
 * Exposes the AI Answer Simulation Engine (AVP) as an authenticated API.
 *
 * POST /api/simulate
 *   Body: { url, primaryEntity, aliases?, queries?, scanId?, workspaceId? }
 *   Returns: SimulationRunResult
 *
 * GET  /api/simulate/drift
 *   Query: url, days?
 *   Returns: TemporalDriftPoint[], unified audit score + AVP timeline
 *
 * Security: authRequired on all routes. userId from JWT, no client trust.
 * Rate limiting: simulation honours tier query caps internally.
 */

import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import { getSimulationRunHistory, runSimulation } from '../services/aiAnswerSimulationEngine.js';
import { getTemporalDriftWithAVP } from '../services/visibilityTimeline.js';
import { sanitizeInput } from '../utils/sanitize.js';
import { uiTierFromCanonical, meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, UiTier } from '@aivis/shared-types';
import { buildSimulationFallbackQueries } from '../services/systemGeneratedQueries.js';
import { buildForgeGraph, type ForgeSourcePage } from '../services/forgeGraphService.js';

const router = Router();
router.use(authRequired);
router.use(workspaceRequired);

function toSimulationTier(tier: UiTier): 'observer' | 'starter' | 'alignment' | 'signal' {
    if (meetsMinimumTier(tier as CanonicalTier, 'signal')) return 'signal';
    if (meetsMinimumTier(tier as CanonicalTier, 'alignment')) return 'alignment';
    if (meetsMinimumTier(tier as CanonicalTier, 'starter')) return 'starter';
    return 'observer';
}

// ── POST /api/simulate ────────────────────────────────────────────────────────

router.post('/', async (req: Request, res: Response) => {
    try {
        const userId = String(req.user?.id ?? '').trim();
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }

        const rawUrl = req.body?.url;
        const rawEntity = req.body?.primaryEntity ?? req.body?.primary_entity ?? '';
        const rawAliases: unknown[] = Array.isArray(req.body?.aliases) ? req.body.aliases : [];
        const rawQueries: unknown[] = Array.isArray(req.body?.queries) ? req.body.queries : [];
        const scanId: string | null = typeof req.body?.scanId === 'string' ? req.body.scanId : null;
        const workspaceId: string | null = String(req.workspace?.id || '').trim() || null;

        if (!rawUrl || typeof rawUrl !== 'string') {
            res.status(400).json({ success: false, error: 'url is required' });
            return;
        }

        const normalized = normalizePublicHttpUrl(sanitizeInput(rawUrl as string).slice(0, 500));
        if (!normalized.ok) {
            res.status(400).json({ success: false, error: normalized.error });
            return;
        }
        const url = normalized.url;
        const primaryEntity = sanitizeInput(String(rawEntity)).slice(0, 200);
        const aliases = rawAliases
            .filter((a): a is string => typeof a === 'string')
            .map((a) => sanitizeInput(a).slice(0, 100))
            .slice(0, 10);
        const queries = rawQueries
            .filter((q): q is string => typeof q === 'string')
            .map((q) => sanitizeInput(q).slice(0, 300))
            .filter(Boolean);

        // Resolve tier from JWT
        const canonicalTier = (req.user?.tier ?? 'observer') as CanonicalTier;
        const uiTier = uiTierFromCanonical(canonicalTier);
        const tier = toSimulationTier(uiTier);

        // Fall back to entity name derived from URL if not provided
        const resolvedEntity = primaryEntity || normalized.hostname.replace(/^www\./, '');

        // Fall back to a minimal default query set if none provided
        const resolvedQueries =
            queries.length > 0
                ? queries
                : buildSimulationFallbackQueries(resolvedEntity).map((item) => item.query);

        const result = await runSimulation({
            primaryEntity: resolvedEntity,
            aliases,
            queries: resolvedQueries,
            url,
            scanId,
            userId,
            workspaceId,
            tier,
        });

        res.json({
            success: true,
            data: result,
            query_source: queries.length > 0 ? 'user_authored' : 'system_generated',
            system_generated_queries: queries.length === 0,
            resolved_queries: resolvedQueries,
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Simulation failed';
        const status = /unavailable|all model calls failed/i.test(message) ? 503 : 500;
        res.status(status).json({ success: false, error: message });
    }
});

// ── GET /api/simulate/drift ───────────────────────────────────────────────────

router.get('/drift', async (req: Request, res: Response) => {
    try {
        const userId = String(req.user?.id ?? '').trim();
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }

        const rawUrl = req.query?.url;
        if (!rawUrl || typeof rawUrl !== 'string') {
            res.status(400).json({ success: false, error: 'url query param is required' });
            return;
        }

        const normalized = normalizePublicHttpUrl(sanitizeInput(rawUrl).slice(0, 500));
        if (!normalized.ok) {
            res.status(400).json({ success: false, error: normalized.error });
            return;
        }
        const url = normalized.url;
        const days = Math.min(365, Math.max(1, Number(req.query?.days ?? 30)));

        const workspaceId = String(req.workspace?.id || '').trim() || null;
        const points = await getTemporalDriftWithAVP(userId, url, days, workspaceId);

        res.json({ success: true, data: points });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Drift fetch failed';
        res.status(500).json({ success: false, error: message });
    }
});

// ── GET /api/simulate/history ───────────────────────────────────────────────

router.get('/history', async (req: Request, res: Response) => {
    try {
        const userId = String(req.user?.id ?? '').trim();
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }

        const rawUrl = req.query?.url;
        if (!rawUrl || typeof rawUrl !== 'string') {
            res.status(400).json({ success: false, error: 'url query param is required' });
            return;
        }

        const normalized = normalizePublicHttpUrl(sanitizeInput(rawUrl).slice(0, 500));
        if (!normalized.ok) {
            res.status(400).json({ success: false, error: normalized.error });
            return;
        }

        const limit = Math.min(100, Math.max(1, Number(req.query?.limit ?? 20)));
        const workspaceId = String(req.workspace?.id || '').trim() || null;
        const data = await getSimulationRunHistory(userId, normalized.url, workspaceId, limit);

        res.json({ success: true, data });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'History fetch failed';
        res.status(500).json({ success: false, error: message });
    }
});

// ── POST /api/simulate/entity-graph ─────────────────────────────────────────

router.post('/entity-graph', async (req: Request, res: Response) => {
    try {
        const userId = String(req.user?.id ?? '').trim();
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }

        // Tier gate: buildForgeGraph triggers AI provider calls — alignment+ only
        const userTier = (req.user?.tier || 'observer') as CanonicalTier;
        if (!meetsMinimumTier(userTier, 'alignment')) {
            res.status(403).json({ success: false, error: 'Entity graph extraction requires an Alignment plan or higher.', code: 'TIER_INSUFFICIENT', requiredTier: 'alignment' });
            return;
        }

        const rawPages = Array.isArray(req.body?.pages) ? req.body.pages : [];
        if (rawPages.length === 0) {
            res.status(400).json({ success: false, error: 'pages array is required' });
            return;
        }

        const pages: ForgeSourcePage[] = rawPages
            .map((item: unknown, index: number) => {
                const candidate = (item ?? {}) as Record<string, unknown>;
                const idRaw = typeof candidate.id === 'string' ? candidate.id : String(index + 1);
                const titleRaw = typeof candidate.title === 'string' ? candidate.title : '';
                const contentRaw = typeof candidate.content === 'string' ? candidate.content : '';

                return {
                    id: sanitizeInput(idRaw).slice(0, 64) || String(index + 1),
                    title: sanitizeInput(titleRaw).slice(0, 200),
                    content: sanitizeInput(contentRaw).slice(0, 12000),
                };
            })
            .filter((page: ForgeSourcePage) => page.title.length > 0 || page.content.length > 0)
            .slice(0, 100);

        if (pages.length === 0) {
            res.status(400).json({ success: false, error: 'pages contain no usable content' });
            return;
        }

        const graph = buildForgeGraph(pages);
        res.json({ success: true, data: graph });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Entity graph extraction failed';
        res.status(500).json({ success: false, error: message });
    }
});

export default router;
