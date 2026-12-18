import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { RedditSearchError, isRedditSearchConfigured, redditSearchUserMessage } from '../services/redditSearchClient.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import {
  createWorkflow,
  listWorkflows,
  runDiscovery,
  generateDraft,
  approveDraft,
  rejectDraft,
  publishDraft,
  listDrafts,
  getDraft,
  runCitationCheck,
  getWorkflowEvents,
  listDiscoveryThreads,
  CREW_CITATION_MODELS,
  CrewOwnershipError,
  CrewComplianceError,
  CrewStateError,
  CrewInputError,
} from '../services/agentCrewService.js';
import {
  storeCredential,
  revokeCredential,
  listCredentials,
  type SupportedPlatform,
} from '../services/publishingCredentialService.js';

const router = Router();

// 403, not 503: the client treats 503 as a transient gateway failure and backs off
// every GET on the origin for up to 2 minutes, so a closed-beta gate must not use it.
const CLOSED_BETA_PAYLOAD = {
  success: false,
  status: 'coming_soon',
  feature: 'agent_crew',
  message: 'Agent Crew workflows are in final testing. Full access opens to Signal tier users in the next release.',
  roadmap: {
    eta: 'upcoming',
    tier: 'signal',
    mode: 'closed_beta',
  },
} as const;

function isAgentCrewClosedBeta(): boolean {
  // Closed beta unless explicitly turned off. Unset still means closed beta
  // (same as before), but AGENT_CREW_CLOSED_BETA=true used to *disable* it.
  const raw = String(process.env.AGENT_CREW_CLOSED_BETA ?? 'true').trim().toLowerCase();
  return raw !== 'false' && raw !== '0' && raw !== 'off';
}

/**
 * Closed-beta testers: AGENT_CREW_BETA_USERS is a comma-separated list of user
 * ids or emails. While the beta is closed, everyone else gets the
 * coming-soon payload. (Before this, closed beta blocked every user,
 * including the owner, so the feature could not be tested at all.)
 */
export function isAgentCrewBetaTester(user: { id?: unknown; email?: unknown } | undefined): boolean {
  if (!user) return false;
  const allow = String(process.env.AGENT_CREW_BETA_USERS || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  if (!allow.length) return false;
  const id = String(user.id || '').toLowerCase();
  const email = String(user.email || '').toLowerCase();
  return (id !== '' && allow.includes(id)) || (email !== '' && allow.includes(email));
}

function hasCrewAccess(req: Request): boolean {
  return !isAgentCrewClosedBeta() || isAgentCrewBetaTester((req as any).user);
}

// ── Zod schemas ───────────────────────────────────────────────────────────────
const workflowCreateSchema = z.object({
  name: z.string().min(2).max(120),
  pipelineMode: z.enum(['audit', 'velocity', 'growth']),
  topicalClusters: z.array(z.string().min(1)).max(50).default([]),
  scheduleCron: z.string().max(120).optional(),
});

const discoveryRunSchema = z.object({
  workflowId: z.string().uuid(),
  providers: z.array(z.enum(['reddit', 'x'])).min(1),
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

const credentialConnectSchema = z.object({
  platform: z.enum(['reddit', 'linkedin', 'devto', 'medium', 'twitter', 'bluesky']),
  accessToken: z.string().min(1).max(4096),
  refreshToken: z.string().max(4096).optional(),
  scopes: z.array(z.string()).default([]),
  expiresAt: z.string().datetime().optional(),
});

const draftReviewSchema = z.object({
  notes: z.string().max(2000).optional(),
});

const draftRejectSchema = z.object({
  notes: z.string().min(1).max(2000),
});

// ── Tier guard ────────────────────────────────────────────────────────────────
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

// ── Error handler helper ──────────────────────────────────────────────────────
function handleCrewError(err: unknown, res: Response): void {
  const sanitizeComplianceReason = (value: unknown): string => {
    const raw = String(value || '').toLowerCase();
    if (raw.includes('trace') || raw.includes('fabricat')) return 'evidence_traceability';
    if (raw.includes('privacy') || raw.includes('pii') || raw.includes('dox')) return 'privacy_violation';
    if (raw.includes('stat') || raw.includes('number') || raw.includes('unverified')) return 'unverified_statistics';
    if (raw.includes('tone') || raw.includes('platform')) return 'tone_mismatch';
    if (raw.includes('spam') || raw.includes('promotion')) return 'spam_signal';
    return 'compliance_rejected';
  };

  if (err instanceof CrewOwnershipError) {
    res.status(404).json({ success: false, error: 'Not found or access denied.' });
    return;
  }
  if (err instanceof CrewStateError) {
    res.status(409).json({ success: false, error: err.message });
    return;
  }
  if (err instanceof CrewInputError) {
    res.status(400).json({ success: false, error: err.message });
    return;
  }
  if (err instanceof CrewComplianceError) {
    res.status(422).json({
      success: false,
      error: 'Compliance validation rejected this draft.',
      reason: sanitizeComplianceReason(err.reason),
    });
    return;
  }
  if (err instanceof RedditSearchError) {
    console.error('[agentCrewRoutes] discovery search failed:', err.message);
    // 503, not 502: the API itself answered; the search could not run. A 502
    // reads as a broken gateway in the browser console and hid the real reason.
    res.status(err.kind === 'rate_limited' ? 429 : 503).json({
      success: false,
      error: redditSearchUserMessage(err.kind),
      code: `reddit_${err.kind}`,
      threads_discovered: 0,
    });
    return;
  }
  console.error('[agentCrewRoutes]', err);
  res.status(500).json({ success: false, error: 'Internal server error.' });
}

// ── GET /capabilities ─────────────────────────────────────────────────────────
router.get('/capabilities', (_req: Request, res: Response) => {
  res.json({
    success: true,
    feature_status: isAgentCrewClosedBeta() ? 'closed_beta' : 'enabled',
    tier: {
      name: 'signal',
      positioning: 'Coordinated agent-team workflows for evidence-backed visibility operations',
    },
    gates: {
      basic: ['weekly alerts', 'manual remediation', 'limited exports'],
      advanced: [
        'supervisor-led agent team orchestration',
        'evidence-linked drift detection',
        'human-in-the-loop review inbox',
        'cross-domain entity operations',
        'api and webhook access to ledger-backed outputs',
      ],
    },
    tonePresets: ['forensic_technical', 'authoritative_consultative', 'custom'],
  });
});

// ── GET /status ───────────────────────────────────────────────────────────────
router.get('/status', (_req: Request, res: Response) => {
  if (isAgentCrewClosedBeta()) {
    return res.status(403).json(CLOSED_BETA_PAYLOAD);
  }
  return res.json({
    success: true,
    status: 'enabled',
    feature: 'agent_crew',
  });
});

router.use(authRequired);

// ── GET /access ── what the signed-in user can do (drives the UI gate) ──────
router.get('/access', (req: Request, res: Response) => {
  const userTier = ((req as any).user?.tier || 'observer') as CanonicalTier | LegacyTier;
  res.json({
    success: true,
    feature_status: isAgentCrewClosedBeta() ? 'closed_beta' : 'enabled',
    has_access: hasCrewAccess(req),
    tier_ok: meetsMinimumTier(userTier, 'signal'),
    required_tier: 'signal',
    citation_models: CREW_CITATION_MODELS,
    // Reddit search only runs from our servers with Reddit app credentials;
    // without them Reddit blocks the request, so tell the page up front.
    discovery_providers: { reddit: isRedditSearchConfigured(), x: false },
  });
});

// Keep capability/status discoverable, but gate operational routes in closed
// beta to listed beta testers.
router.use((req: Request, res: Response, next) => {
  if (!hasCrewAccess(req)) {
    return res.status(403).json(CLOSED_BETA_PAYLOAD);
  }
  return next();
});

router.use(workspaceRequired);

// ── GET /workflows ─────────────────────────────────────────────────────────────
router.get('/workflows', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  try {
    const userId = String((req as any).user?.id || '');
    const workflows = await listWorkflows(userId);
    res.json({ success: true, workflows });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /workflows ───────────────────────────────────────────────────────────
router.post('/workflows', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = workflowCreateSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const workspaceId = String((req as any).workspace?.id || '') || null;
    const workflow = await createWorkflow(userId, workspaceId, parsed.data);
    res.status(201).json({ success: true, workflow });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── GET /workflows/:workflowId/events ─────────────────────────────────────────
router.get('/workflows/:workflowId/events', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const workflowId = String(req.params.workflowId || '').trim();
  if (!z.string().uuid().safeParse(workflowId).success) return void res.status(400).json({ success: false, error: 'workflowId must be a UUID' });

  try {
    const userId = String((req as any).user?.id || '');
    const events = await getWorkflowEvents(workflowId, userId);
    res.json({ success: true, workflowId, events });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── GET /workflows/:workflowId/threads ───────────────────────────────────────
router.get('/workflows/:workflowId/threads', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const workflowId = String(req.params.workflowId || '').trim();
  if (!z.string().uuid().safeParse(workflowId).success) {
    return void res.status(400).json({ success: false, error: 'workflowId must be a UUID' });
  }
  try {
    const userId = String((req as any).user?.id || '');
    const threads = await listDiscoveryThreads(workflowId, userId);
    res.json({ success: true, workflowId, threads });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /discovery/run ───────────────────────────────────────────────────────
router.post('/discovery/run', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = discoveryRunSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const threads = await runDiscovery(userId, parsed.data);
    // X discovery needs API access that is not configured; say so instead of returning an empty run.
    const unavailable = parsed.data.providers.filter((p) => p === 'x');
    res.json({ success: true, threads_discovered: threads.length, threads, unavailable_providers: unavailable });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /drafts/generate ─────────────────────────────────────────────────────
router.post('/drafts/generate', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = draftSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const draft = await generateDraft(userId, parsed.data);
    res.status(201).json({ success: true, draft });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── GET /drafts ───────────────────────────────────────────────────────────────
router.get('/drafts', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  try {
    const userId = String((req as any).user?.id || '');
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const drafts = await listDrafts(userId, status);
    res.json({ success: true, drafts });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── GET /drafts/:draftId ──────────────────────────────────────────────────────
router.get('/drafts/:draftId', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const draftId = String(req.params.draftId || '').trim();
  if (!z.string().uuid().safeParse(draftId).success) return void res.status(400).json({ success: false, error: 'draftId must be a UUID' });

  try {
    const userId = String((req as any).user?.id || '');
    const draft = await getDraft(draftId, userId);
    res.json({ success: true, draft });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /drafts/:draftId/approve ─────────────────────────────────────────────
router.post('/drafts/:draftId/approve', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const draftId = String(req.params.draftId || '').trim();
  if (!z.string().uuid().safeParse(draftId).success) return void res.status(400).json({ success: false, error: 'draftId must be a UUID' });

  const parsed = draftReviewSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const draft = await approveDraft(draftId, userId, parsed.data.notes);
    res.json({ success: true, draft });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /drafts/:draftId/reject ──────────────────────────────────────────────
router.post('/drafts/:draftId/reject', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const draftId = String(req.params.draftId || '').trim();
  if (!z.string().uuid().safeParse(draftId).success) return void res.status(400).json({ success: false, error: 'draftId must be a UUID' });

  const parsed = draftRejectSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const draft = await rejectDraft(draftId, userId, parsed.data.notes);
    res.json({ success: true, draft });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /drafts/:draftId/publish ─────────────────────────────────────────────
router.post('/drafts/:draftId/publish', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const draftId = String(req.params.draftId || '').trim();
  if (!z.string().uuid().safeParse(draftId).success) return void res.status(400).json({ success: false, error: 'draftId must be a UUID' });

  try {
    const userId = String((req as any).user?.id || '');
    const draft = await publishDraft(draftId, userId);
    res.json({ success: true, draft, published_url: draft.published_url });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /citation-hits/check ─────────────────────────────────────────────────
router.post('/citation-hits/check', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = citationCheckSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const results = await runCitationCheck(userId, parsed.data);
    res.json({ success: true, results, total: results.length, found: results.filter((r) => r.found).length });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── GET /credentials ──────────────────────────────────────────────────────────
router.get('/credentials', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  try {
    const userId = String((req as any).user?.id || '');
    const credentials = await listCredentials(userId);
    res.json({ success: true, credentials });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── POST /credentials/connect ─────────────────────────────────────────────────
router.post('/credentials/connect', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const parsed = credentialConnectSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: parsed.error.flatten() });

  try {
    const userId = String((req as any).user?.id || '');
    const workspaceId = String((req as any).workspace?.id || '') || null;
    await storeCredential(userId, workspaceId, parsed.data.platform as SupportedPlatform, {
      accessToken: parsed.data.accessToken,
      refreshToken: parsed.data.refreshToken,
      scopes: parsed.data.scopes,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined,
    });
    res.status(201).json({ success: true, platform: parsed.data.platform, connected: true });
  } catch (err) {
    handleCrewError(err, res);
  }
});

// ── DELETE /credentials/:platform ────────────────────────────────────────────
router.delete('/credentials/:platform', async (req: Request, res: Response) => {
  if (!requireAgentTier(req, res)) return;
  const platform = String(req.params.platform || '').trim() as SupportedPlatform;
  const validPlatforms: SupportedPlatform[] = ['reddit', 'linkedin', 'devto', 'medium', 'twitter', 'bluesky'];
  if (!validPlatforms.includes(platform)) {
    return void res.status(400).json({ success: false, error: 'Invalid platform.' });
  }

  try {
    const userId = String((req as any).user?.id || '');
    const removed = await revokeCredential(userId, platform);
    if (!removed) return void res.status(404).json({ success: false, error: 'Credential not found.' });
    res.json({ success: true, platform, revoked: true });
  } catch (err) {
    handleCrewError(err, res);
  }
});

export default router;
