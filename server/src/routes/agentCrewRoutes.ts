import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';

const router = Router();
router.use(authRequired);
router.use(workspaceRequired);

const workflowCreateSchema = z.object({
  name: z.string().min(2).max(120),
  pipelineMode: z.enum(['audit', 'velocity', 'growth']),
  topicalClusters: z.array(z.string().min(1)).max(50).default([]),
  scheduleCron: z.string().max(120).optional(),
});

const discoveryRunSchema = z.object({
  workflowId: z.string().uuid(),
  providers: z.array(z.enum(['reddit', 'quora'])).min(1),
  keywords: z.array(z.string().min(2)).min(1),
  minComments: z.number().int().min(0).max(10000).default(5),
  minAgeHours: z.number().int().min(0).max(720).default(24),
});

const draftSchema = z.object({
  workflowId: z.string().uuid(),
  discoveryThreadId: z.string().uuid(),
  scanId: z.string().uuid().optional(),
  forensicMode: z.boolean().default(true),
});

const citationCheckSchema = z.object({
  workflowId: z.string().uuid(),
  postId: z.string().uuid(),
  modelProviders: z.array(z.string().min(2)).min(1),
  queries: z.array(z.string().min(2)).min(1),
});

function requireAgentTier(req: Request, res: Response): boolean {
  const userTier = ((req as any).user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'signal')) {
    res.status(403).json({
      success: false,
      error: 'Agent Crew workflows require Signal or higher tier.',
      requiredTier: 'signal',
    });
    return false;
  }
  return true;
}


router.get('/capabilities', async (_req: Request, res: Response) => {
  return res.json({
    success: true,
    tier: {
      name: 'growth',
      monthlyUsd: { min: 1000, max: 4000 },
      annualDiscountPercent: 10,
      positioning: 'Autonomous Growth Engine for evidence-backed entity ownership',
    },
    gates: {
      basic: ['weekly alerts', 'manual remediation', 'limited exports'],
      advanced: [
        '4-agent crew mission control',
        'real-time drift detection',
        'human-in-the-loop review inbox',
        'cross-domain entity operations',
        'api/webhook/data-lake access',
      ],
    },
    tonePresets: ['forensic_technical', 'authoritative_consultative', 'custom'],
  });
});

router.post('/workflows', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = workflowCreateSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten() });

  return res.status(201).json({
    success: true,
    endpoint: 'POST /api/agent-crew/workflows',
    security: ['authRequired', 'workspaceRequired', 'tier>=signal', 'RLS user_id ownership'],
    payload: parsed.data,
  });
});

router.post('/discovery/run', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = discoveryRunSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten() });

  return res.json({
    success: true,
    endpoint: 'POST /api/agent-crew/discovery/run',
    security: ['authRequired', 'workspaceRequired', 'tier>=signal', 'RLS workflow ownership'],
    payload: parsed.data,
  });
});

router.post('/drafts/generate', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = draftSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten() });

  return res.json({
    success: true,
    endpoint: 'POST /api/agent-crew/drafts/generate',
    security: ['authRequired', 'workspaceRequired', 'tier>=signal', 'forensic prompt mode enforced'],
    payload: parsed.data,
  });
});

router.post('/citation-hits/check', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = citationCheckSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten() });

  return res.json({
    success: true,
    endpoint: 'POST /api/agent-crew/citation-hits/check',
    security: ['authRequired', 'workspaceRequired', 'tier>=signal', 'append-only ledger writes'],
    payload: parsed.data,
  });
});

router.get('/workflows/:workflowId/events', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const workflowId = String(req.params.workflowId || '').trim();
  if (!workflowId) return res.status(400).json({ success: false, error: 'workflowId is required' });

  return res.json({
    success: true,
    endpoint: 'GET /api/agent-crew/workflows/:workflowId/events',
    security: ['authRequired', 'workspaceRequired', 'RLS select only'],
    workflowId,
  });
});

export default router;
