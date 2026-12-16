import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { getPool } from '../services/postgresql.js';
import {
    TRACKING_MAX_QUERIES,
    createTrackingProjectForUser,
    buildTrackingQueryPlan,
    assertProjectTenantAccess,
    createRunForProject,
    getRunForUser,
    computeRunInsightsForUser,
    getEntityClarityWithSERP,
} from '../services/trackingService.js';
import { getRunCompetitorsForUser, getNERForRun } from '../services/trackingService.js';
import { enqueueTrackingRun } from '../infra/queues/trackingQueue.js';
import { recordWorkflowInvocation } from '../services/llmVisibilitySupervisor.js';

const router = Router();
router.use(authRequired);
router.use(workspaceRequired);

/**
 * POST /api/tracking/query-plan
 * Build deterministic tracking query plan with pattern labels and search identifiers.
 */
router.post('/query-plan', injectTenantContext, async (req: Request, res: Response) => {
    const { domain, seedQueries, competitorDomains, maxQueries } = req.body || {};

    if (!domain || typeof domain !== 'string') {
        return res.status(400).json({ error: 'domain is required' });
    }

    try {
        const queryPlan = buildTrackingQueryPlan({
            domain: domain.trim(),
            seedQueries: Array.isArray(seedQueries) ? seedQueries : [],
            competitorDomains: Array.isArray(competitorDomains) ? competitorDomains : [],
            maxQueries: Number.isFinite(Number(maxQueries)) ? Number(maxQueries) : TRACKING_MAX_QUERIES,
        });
        return res.json(queryPlan);
    } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'Failed to build query plan' });
    }
});

/** Validate tenantId looks like a safe UUID before injecting into set_config. */
function assertSafeTenantId(id: string): string {
    if (!id || !/^[0-9a-f-]{8,36}$/i.test(id)) throw new Error(`Unsafe tenantId: ${id}`);
    return id;
}

/**
 * Middleware: Inject Tenant Context
 * Sets the PostgreSQL session variable for Row-Level Security (RLS) using
 * the parameterised set_config() function, fully injection-safe.
 */
async function injectTenantContext(req: Request, res: Response, next: NextFunction) {
    const tenantId =
        (req as any).tenantId ||
        (req as any).workspace?.id ||
        (req as any).user?.tenantId ||
        (req as any).user?.tenant_id ||
        (req as any).user?.id;
    if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
    try {
        const safeTenantId = assertSafeTenantId(tenantId);
        // is_local=true → scoped to current transaction, never bleeds across pool connections
        await getPool().query(`SELECT set_config('app.current_tenant', $1, true)`, [safeTenantId]);
        next();
    } catch {
        return res.status(400).json({ error: 'Invalid tenant context' });
    }
}

/**
 * POST /api/tracking/projects
 * Logic: Strict 50-query validation and tenant-scoped project creation
 */
router.post('/projects', injectTenantContext, async (req: Request, res: Response) => {
    const { domain, queries, competitorDomains } = req.body;

    if (!domain) {
        return res.status(400).json({ error: 'Invalid project configuration' });
    }

    const normalizedQueries = Array.isArray(queries)
        ? queries.map((q) => String(q || '').trim()).filter(Boolean)
        : [];

    // 50-Query Limit Enforcement 
    if (normalizedQueries.length > TRACKING_MAX_QUERIES) {
        return res.status(400).json({
            error: `Project exceeds 50-query limit for standard tracking.`,
            limit: TRACKING_MAX_QUERIES
        });
    }

    const project = await createTrackingProjectForUser((req as any).user.id, {
        domain: domain.trim(),
        queries: normalizedQueries,
        competitorDomains: competitorDomains || [],
    });

    return res.status(201).json(project);
});

/**
 * POST /api/tracking/projects/:projectId/runs
 * Logic: Hybrid Parallelization Run Queue
 */
router.post('/projects/:projectId/runs', injectTenantContext, async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const userId = (req as any).user?.id as string;

    try {
        const access = await assertProjectTenantAccess(userId, projectId);

        // Initialize Run context including AI Tier and Domain data 
        const { runId, totalQueries } = await createRunForProject(projectId);

        // enqueueTrackingRun maps tenantTier to BullMQ priority (signal/enterprise → P0=1, others → P1=3)
        const jobId = await enqueueTrackingRun({
            runId,
            projectId,
            tenantTier: (req as any).user?.tier,
            workflowUserId: userId,
            workflowUserAgent: String(req.headers['user-agent'] || '').slice(0, 512),
        });

        void recordWorkflowInvocation({
            tenantId: access.tenantId,
            userId,
            runId,
            workflow: 'tracking_route_enqueue',
            userAgent: String(req.headers['user-agent'] || ''),
        });

        return res.status(202).json({ runId, totalQueries, jobId, status: 'enqueued' });
    } catch (err: any) {
        return res.status(403).json({ error: 'Unauthorized or invalid project' });
    }
});

/**
 * GET /api/tracking/runs/:runId
 * Returns run status and metadata for polling from the client.
 */
router.get('/runs/:runId', injectTenantContext, async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string;
    try {
        const run = await getRunForUser(userId, String(req.params.runId));
        if (!run) return res.status(404).json({ error: 'Run not found' });
        return res.json(run);
    } catch {
        return res.status(403).json({ error: 'Access denied' });
    }
});

/**
 * GET /api/tracking/runs/:runId/insights
 * Computes aggregate visibility insights for a completed run.
 */
router.get('/runs/:runId/insights', injectTenantContext, async (req: Request, res: Response) => {
    const userId2 = (req as any).user?.id as string;
    try {
        const insights = await computeRunInsightsForUser(userId2, String(req.params.runId));
        if (!insights) return res.status(404).json({ error: 'Insights not yet available' });
        return res.json(insights);
    } catch {
        return res.status(403).json({ error: 'Access denied' });
    }
});

/**
 * GET /api/tracking/runs/:runId/entity-clarity
 * Calculates how consistently AI engines describe the brand,
 * optionally boosted by live SERP signals (Knowledge Panels, Featured Snippets).
 */
router.get('/runs/:runId/entity-clarity', injectTenantContext, async (req: Request, res: Response) => {
    let clarityData;
    try {
        clarityData = await getEntityClarityWithSERP(
            (req as any).user?.id as string,
            String(req.params.runId),
            (req as any).user?.tier as string,
        );
    } catch (err: any) {
        // Same contract as the sibling /runs/:runId routes: a run the caller
        // does not own is "access denied", not an unhandled 500.
        if (String(err?.message || '').startsWith('Unauthorized')) {
            return res.status(403).json({ error: 'Access denied' });
        }
        throw err;
    }
    if (!clarityData) return res.status(404).json({ error: 'Data not yet available' });
    return res.json(clarityData);
});

/**
 * GET /api/tracking/projects/:projectId/runs
 * Returns a paginated list of runs for the given project, most recent first.
 * Auth: caller must be a tenant member with access to this project.
 */
router.get('/projects/:projectId/runs', injectTenantContext, async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string;
    const projectId = String(req.params.projectId);
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    try {
        // Verify caller has access to this project
        const access = await getPool().query(
            `SELECT p.id FROM tracking_projects p
             JOIN tenant_users tu ON tu.tenant_id = p.tenant_id
             WHERE p.id = $1 AND tu.user_id = $2 LIMIT 1`,
            [projectId, userId],
        );
        if (!access.rowCount) return res.status(403).json({ error: 'Access denied' });

        const runsRes = await getPool().query(
            `SELECT id, status, total_queries, completed_queries, created_at, updated_at, error_message
             FROM tracking_runs
             WHERE project_id = $1
             ORDER BY created_at DESC
             LIMIT $2 OFFSET $3`,
            [projectId, limit, offset],
        );
        return res.json({ runs: runsRes.rows, projectId, limit, offset });
    } catch {
        return res.status(500).json({ error: 'Failed to retrieve runs' });
    }
});

/**
 * GET /api/tracking/runs/:runId/competitors
 * Returns competitor citation share data for a completed tracking run.
 * Auth: caller must own the run via tenant membership.
 */
router.get('/runs/:runId/competitors', injectTenantContext, async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string;
    try {
        const competitors = await getRunCompetitorsForUser(userId, String(req.params.runId));
        return res.json({ competitors });
    } catch (err: any) {
        if (err?.message === 'Unauthorized') return res.status(403).json({ error: 'Access denied' });
        return res.status(500).json({ error: 'Failed to retrieve competitor data' });
    }
});

/**
 * GET /api/tracking/runs/:runId/ner
 * Returns Named Entity Recognition (NER) summary for a completed tracking run.
 * Entities are extracted from raw AI responses, no external API needed.
 * Auth: caller must own the run via tenant membership.
 */
router.get('/runs/:runId/ner', injectTenantContext, async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string;
    try {
        const nerSummary = await getNERForRun(userId, String(req.params.runId));
        if (!nerSummary) return res.status(404).json({ error: 'NER data not yet available for this run' });
        return res.json(nerSummary);
    } catch (err: any) {
        if (err?.message === 'Unauthorized') return res.status(403).json({ error: 'Access denied' });
        return res.status(500).json({ error: 'Failed to retrieve NER data' });
    }
});

export default router;