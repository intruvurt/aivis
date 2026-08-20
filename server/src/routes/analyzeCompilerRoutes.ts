import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';
import { billingUsageGate, consumeBillingAuditUsage } from '../middleware/billingEntitlementGate.js';
import { enqueueAnalyzeCompilerJob } from '../infra/queues/analyzeCompilerQueue.js';
import {
    createAnalyzeCompilerJob,
    getAnalyzeCompilerJob,
    getAnalyzeCompilerJobScoped,
    publishAnalyzeCompilerJob,
    publishAnalyzeCompilerJobScoped,
    rescanAnalyzeCompilerJob,
    rescanAnalyzeCompilerJobScoped,
} from '../services/pageCompiler/compilerService.js';

const router = Router();

router.post(
    '/compiler',
    authRequired,
    workspaceRequired,
    billingUsageGate,
    consumeBillingAuditUsage,
    usageGate,
    incrementUsage,
    async (req: Request, res: Response) => {
        try {
            const userId = String((req as any).user?.id || '').trim();
            if (!userId) {
                return res.status(401).json({ error: 'Unauthorized' });
            }

            const payload = {
                input: String(req.body?.input || '').trim(),
                source: req.body?.source,
                mode: req.body?.mode,
                depth: req.body?.depth,
                idempotencyKey: req.body?.idempotencyKey,
            };

            const created = await createAnalyzeCompilerJob({
                userId,
                workspaceId: (req as any).workspace?.id || null,
                payload,
            });

            if (created.queued) {
                await enqueueAnalyzeCompilerJob({
                    jobId: created.jobId,
                    stage: 'scan',
                    usageReservationId: (req as any).usageReservationId || undefined,
                });
            }

            return res.status(202).json({
                job_id: created.jobId,
                status: created.queued ? 'queued' : 'existing',
                next: `/api/analyze/compiler/${created.jobId}`,
                // Honest product identity: this is the Content Intelligence Engine.
                // It generates content artifacts (page specs, compiled pages, schema).
                // It does NOT measure AI citation presence — use /api/audit/citation
                // for evidence-backed citation measurement.
                engine: 'content-intelligence',
                engine_note:
                    'Content Intelligence Engine: generates content artifacts. For evidence-backed citation measurement use /api/audit/citation.',
            });
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            return res.status(400).json({ error: message });
        }
    },
);

router.get(
    '/compiler/:jobId',
    authRequired,
    workspaceRequired,
    async (req: Request, res: Response) => {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim();
        const job = await getAnalyzeCompilerJobScoped({
            jobId: String(req.params.jobId || ''),
            userId,
            workspaceId: workspaceId || null,
        });
        if (!job) return res.status(404).json({ error: 'Job not found' });
        return res.json(job);
    },
);

router.post(
    '/compiler/:jobId/publish',
    authRequired,
    workspaceRequired,
    async (req: Request, res: Response) => {
        const jobId = String(req.params.jobId || '');
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim();
        const updated = await publishAnalyzeCompilerJobScoped({
            jobId,
            userId,
            workspaceId: workspaceId || null,
        });
        if (!updated) return res.status(404).json({ error: 'Job not found' });
        const job = await getAnalyzeCompilerJobScoped({
            jobId,
            userId,
            workspaceId: workspaceId || null,
        });
        return res.json({ success: true, job });
    },
);

router.post(
    '/compiler/:jobId/rescan',
    authRequired,
    workspaceRequired,
    async (req: Request, res: Response) => {
        const userId = String((req as any).user?.id || '').trim();
        const workspaceId = String((req as any).workspace?.id || '').trim();
        const result = await rescanAnalyzeCompilerJobScoped({
            jobId: String(req.params.jobId || ''),
            userId,
            workspaceId: workspaceId || null,
        });
        if (!result) return res.status(404).json({ error: 'Job not found' });
        return res.json({ success: true, ...result });
    },
);

export default router;
