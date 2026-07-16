import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { benchmarkInitSchema, benchmarkScanParamsSchema } from '../schemas/benchmarkSchemas.js';
import {
    canAccessBenchmarkScan,
    getBenchmarkAttributionInsights,
    getBenchmarkHeatmap,
    getBenchmarkSov,
    getBenchmarkSummary,
    initBenchmarkScan,
} from '../services/benchmarkPipelineService.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';

const router = Router();

router.use(authRequired);
router.use(workspaceRequired);

router.use((req, res, next) => {
    const userTier = ((req as any).user?.tier || 'observer') as CanonicalTier | LegacyTier;
    if (!meetsMinimumTier(userTier, 'alignment')) {
        return res.status(403).json({
            error: 'Benchmarking requires Alignment or higher plan.',
            code: 'TIER_INSUFFICIENT',
            requiredTier: 'alignment',
        });
    }
    next();
});

router.post('/init', async (req, res) => {
    const parsed = benchmarkInitSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({
            error: 'Invalid benchmark init payload',
            issues: parsed.error.issues,
        });
    }

    const userId = String((req as any).user?.id || '').trim();
    const workspaceId = String((req as any).workspace?.id || '').trim() || null;

    try {
        const result = await initBenchmarkScan({
            userId,
            workspaceId,
            targetUrl: parsed.data.targetUrl,
            competitorUrls: parsed.data.competitors,
            includeAutoDiscovery: parsed.data.includeAutoDiscovery,
        });

        return res.json({
            success: true,
            scanId: result.scanId,
            competitors: result.domains,
        });
    } catch (err: any) {
        return res.status(500).json({
            error: err?.message || 'Benchmark init failed',
        });
    }
});

router.get('/:scanId/summary', async (req, res) => {
    const parsed = benchmarkScanParamsSchema.safeParse(req.params);
    if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid scan id' });
    }

    try {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim() || null;
        const allowed = await canAccessBenchmarkScan({ scanId: parsed.data.scanId, userId, workspaceId });
        if (!allowed) {
            return res.status(404).json({ error: 'Benchmark scan not found' });
        }

        const summary = await getBenchmarkSummary(parsed.data.scanId);
        return res.json({ success: true, ...summary });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message || 'Summary retrieval failed' });
    }
});

router.get('/:scanId/sov', async (req, res) => {
    const parsed = benchmarkScanParamsSchema.safeParse(req.params);
    if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid scan id' });
    }

    try {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim() || null;
        const allowed = await canAccessBenchmarkScan({ scanId: parsed.data.scanId, userId, workspaceId });
        if (!allowed) {
            return res.status(404).json({ error: 'Benchmark scan not found' });
        }

        const sov = await getBenchmarkSov(parsed.data.scanId);
        return res.json({ success: true, ...sov });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message || 'SoV retrieval failed' });
    }
});

router.get('/:scanId/platform-heatmap', async (req, res) => {
    const parsed = benchmarkScanParamsSchema.safeParse(req.params);
    if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid scan id' });
    }

    try {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim() || null;
        const allowed = await canAccessBenchmarkScan({ scanId: parsed.data.scanId, userId, workspaceId });
        if (!allowed) {
            return res.status(404).json({ error: 'Benchmark scan not found' });
        }

        const heatmap = await getBenchmarkHeatmap(parsed.data.scanId);
        return res.json({ success: true, ...heatmap });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message || 'Heatmap retrieval failed' });
    }
});

router.get('/:scanId/attribution-insights', async (req, res) => {
    const parsed = benchmarkScanParamsSchema.safeParse(req.params);
    if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid scan id' });
    }

    try {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim() || null;
        const allowed = await canAccessBenchmarkScan({ scanId: parsed.data.scanId, userId, workspaceId });
        if (!allowed) {
            return res.status(404).json({ error: 'Benchmark scan not found' });
        }

        const insights = await getBenchmarkAttributionInsights(parsed.data.scanId);
        return res.json({ success: true, ...insights });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message || 'Attribution insights retrieval failed' });
    }
});

export default router;
