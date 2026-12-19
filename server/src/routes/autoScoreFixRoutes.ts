/**
 * Auto Score Fix Routes
 *
 * VCS token management + job submission/management for automated PR generation.
 * All routes require authentication.
 * Job submission requires ≥10 pack credits (purchased via ScoreFix upgrade).
 * Any tier can access ScoreFix as long as they purchase the upgrade.
 *
 * FEATURE LOCKED - GitHub remediation mechanism is being redesigned.
 * All endpoints return 503 until the lock is lifted.
 */

import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireAnyBillingFeature } from '../middleware/billingEntitlementGate.js';
import { uiTierFromCanonical } from '@aivis/shared-types/server';
import type { BillingFeatureKey, CanonicalTier, LegacyTier } from '@aivis/shared-types';
import { getWorkspaceEntitlements } from '../services/entitlements.js';
import { getBullMQConnection } from '../infra/queues/connection.js';
import { getPool } from '../services/postgresql.js';
import { getAvailablePackCredits } from '../services/scanPackCredits.js';
import {
  isGitHubAppConfigured,
  getInstallationForWorkspace,
  getInstallationForUser,
  listInstallationRepos,
  listInstallationBranches,
  listInstallationTree,
} from '../services/githubAppService.js';
import {
  AUTO_SCORE_FIX_CREDIT_COST,
  ScreenshotMode,
  VcsProvider,
  saveVcsToken,
  getVcsToken,
  decryptVcsToken,
  listVcsTokens,
  deleteVcsToken,
  submitAutoScoreFixJob,
  getJobsForUser,
  getJobById,
  approveJob,
  rejectJob,
  cancelJob,
} from '../services/autoScoreFixService.js';
import { getScoreFixAiGenerationReadiness } from '../services/scoreFixReadiness.js';
import {
  SCOREFIX_AUTO_MODEL,
  canPickScoreFixModel,
  resolveScoreFixModelChoice,
  scoreFixModelChoicesForTier,
} from '../services/scoreFixModelChoices.js';

const router = Router();
const VALID_PROVIDERS: VcsProvider[] = ['github', 'gitlab', 'bitbucket'];
const VALID_SCREENSHOT_MODES: ScreenshotMode[] = ['off', 'on', 'auto'];

// ── Feature lock ─────────────────────────────────────────────────────────────
// Set to true to disable Auto Score Fix if the remediation pipeline needs maintenance.
const AUTO_SCORE_FIX_LOCKED = false;

function isScreenshotCaptureEligible(
  tier: CanonicalTier | LegacyTier,
  availableCredits: number,
): boolean {
  const normalized = uiTierFromCanonical(tier);
  if (normalized === 'signal' || normalized === 'agency' || normalized === 'scorefix') {
    return true;
  }
  return Number(availableCredits || 0) >= AUTO_SCORE_FIX_CREDIT_COST;
}

// Standardized error response helper for this router.
function sendError(
  res: Response,
  status: number,
  err: unknown,
  opts?: { code?: string; message?: string; retryable?: boolean; retry_after?: number | null },
) {
  const message = opts?.message || (typeof err === 'string' ? err : (err && (err as any).message) || 'Internal server error');
  const payload: Record<string, unknown> = { error: message };
  if (opts?.code) payload.code = opts.code;
  if (typeof opts?.retryable !== 'undefined') payload.retryable = Boolean(opts.retryable);
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'retry_after')) payload.retry_after = opts.retry_after ?? null;

  // Log full error server-side for debugging; never expose stack to clients.
  console.error('[AutoScoreFix]', opts?.code || 'INTERNAL_ERROR', err);
  return res.status(status).json(payload);
}

const GATE_FEATURES: BillingFeatureKey[] = ['githubAutofixPr', 'githubPrGeneration'];

// ─── Status / Eligibility Check ──────────────────────────────────────────────

/**
 * GET /api/auto-score-fix/status - credit balance + eligibility.
 *
 * Registered BEFORE the billing-feature gate below on purpose: the ScoreFix
 * page calls this for every signed-in user to decide what to show, so a user
 * without the githubAutofixPr feature must get `feature_unlocked: false`, not
 * a 403. Every other route in this router stays behind the gate.
 */
router.get('/status', authRequired, workspaceRequired, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const workspaceId = String((req as any).workspace?.id || '').trim();

  let featureUnlocked = false;
  if (workspaceId) {
    try {
      const entitlements = await getWorkspaceEntitlements(workspaceId);
      featureUnlocked = GATE_FEATURES.some((key) => Boolean(entitlements.features[key]));
    } catch { /* non-fatal: report locked */ }
  }
  const userId = String(user?.id || '');
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;

  let availableCredits = 0;
  try {
    availableCredits = await getAvailablePackCredits(userId);
  } catch { /* non-fatal */ }

  const redisConfigured = Boolean(getBullMQConnection());
  const githubAppConfigured = isGitHubAppConfigured();
  const pipelineReady = !AUTO_SCORE_FIX_LOCKED && redisConfigured && githubAppConfigured;
  const screenshotCaptureEligible = isScreenshotCaptureEligible(userTier, availableCredits);
  const aiGeneration = getScoreFixAiGenerationReadiness();

  return res.json({
    tier: userTier,
    tier_eligible: featureUnlocked,
    available_credits: availableCredits,
    required_credits: AUTO_SCORE_FIX_CREDIT_COST,
    feature_unlocked: featureUnlocked,
    eligible: featureUnlocked && availableCredits >= AUTO_SCORE_FIX_CREDIT_COST,
    locked: AUTO_SCORE_FIX_LOCKED,
    pipeline: {
      redis_configured: redisConfigured,
      github_app_configured: githubAppConfigured,
      pr_worker_ready: pipelineReady,
    },
    ai_generation: aiGeneration,
    // Which code-gen models this user may pick. Empty below Alignment: those
    // plans always use the default chain and the client shows no picker.
    model_picker: {
      available: canPickScoreFixModel(userTier),
      default: SCOREFIX_AUTO_MODEL,
      choices: scoreFixModelChoicesForTier(userTier).map((c) => ({ id: c.id, label: c.label })),
    },
    screenshot_capture_eligible: screenshotCaptureEligible,
    screenshot_mode_default: 'auto',
    screenshot_mode_options: VALID_SCREENSHOT_MODES,
    execution_mode: pipelineReady ? 'automated_pr' : 'plan_only_until_pipeline_ready',
  });
});

router.use(authRequired, workspaceRequired, requireAnyBillingFeature(GATE_FEATURES));

// When locked, short-circuit all requests with 503
router.use((_req: Request, res: Response, next: NextFunction) => {
  if (AUTO_SCORE_FIX_LOCKED) {
    return res.status(503).json({
      error: 'Auto Score Fix is temporarily unavailable while the remediation pipeline is being upgraded.',
      locked: true,
      retry_after: null,
    });
  }
  next();
});

async function fetchGitHubApi(path: string, token: string) {
  const response = await fetch(`https://api.github.com${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`GitHub API ${response.status}: ${body.slice(0, 240)}`);
  }

  return response.json();
}

// ─── VCS Token Management ─────────────────────────────────────────────────────

/** POST /api/auto-score-fix/tokens - save or update a VCS token (any tier with ScoreFix upgrade) */
router.post('/tokens', async (req: Request, res: Response) => {
  const user = (req as any).user;
  const userId = String(user?.id || '');

  const { provider, token } = (req.body || {}) as { provider?: string; token?: string };
  if (!provider || !VALID_PROVIDERS.includes(provider as VcsProvider)) {
    return res.status(400).json({ error: `provider must be one of: ${VALID_PROVIDERS.join(', ')}` });
  }
  if (!token || typeof token !== 'string' || token.trim().length < 8) {
    return res.status(400).json({ error: 'token must be a non-empty string (min 8 chars)' });
  }

  try {
    await saveVcsToken(userId, provider as VcsProvider, token.trim());
    return res.json({ ok: true, provider, hint: token.slice(0, 4) + '****' + token.slice(-4) });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'SAVE_TOKEN_FAILED', message: 'Failed to save token' });
  }
});

/** GET /api/auto-score-fix/tokens - list connected providers (hints only) */
router.get('/tokens', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  try {
    const tokens = await listVcsTokens(userId);
    return res.json({ tokens });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'LIST_TOKENS_FAILED', message: 'Failed to list tokens' });
  }
});

/** DELETE /api/auto-score-fix/tokens/:provider - remove a VCS token */
router.delete('/tokens/:provider', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const provider = req.params.provider as VcsProvider;
  if (!VALID_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: 'Invalid provider' });
  }
  try {
    await deleteVcsToken(userId, provider);
    return res.json({ ok: true });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'DELETE_TOKEN_FAILED', message: 'Failed to delete token' });
  }
});

/** GET /api/auto-score-fix/github/repos - list GitHub repos for connected token */
router.get('/github/repos', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const perPage = Math.min(100, Math.max(10, Number(req.query.per_page || 50)));

  try {
    const storedToken = await getVcsToken(userId, 'github');
    if (!storedToken && isGitHubAppConfigured()) {
      const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
      if (installation) {
        const result = await listInstallationRepos(installation.installation_id, 1);
        const repos = (result.repos || []).slice(0, perPage).map((repo: any) => ({
          id: `${repo.owner}/${repo.name}`,
          full_name: repo.full_name,
          owner: repo.owner,
          name: repo.name,
          default_branch: repo.default_branch || 'main',
          private: Boolean(repo.private),
          permissions: { app_installation: true },
          pushed_at: null,
          html_url: `https://github.com/${repo.full_name}`,
        }));
        return res.json({ repos, count: repos.length, auth_mode: 'github_app' });
      }
    }

    if (!storedToken) {
      return res.status(400).json({
        error: 'No GitHub token or GitHub App installation found. Connect GitHub first.',
        code: 'NO_GITHUB_AUTH',
      });
    }

    const plainToken = decryptVcsToken(storedToken.encrypted);
    const payload = await fetchGitHubApi(`/user/repos?sort=updated&per_page=${perPage}&affiliation=owner,collaborator,organization_member`, plainToken);
    const repos = Array.isArray(payload)
      ? payload.map((repo: any) => ({
        id: repo.id,
        full_name: repo.full_name,
        owner: repo?.owner?.login || '',
        name: repo.name,
        default_branch: repo.default_branch || 'main',
        private: Boolean(repo.private),
        permissions: repo.permissions || {},
        pushed_at: repo.pushed_at || null,
        html_url: repo.html_url || null,
      }))
      : [];

    return res.json({ repos, count: repos.length });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'GITHUB_REPO_LIST_FAILED', message: 'Failed to list GitHub repositories' });
  }
});

/** GET /api/auto-score-fix/github/branches?owner=:owner&repo=:repo */
router.get('/github/branches', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();

  if (!owner || !repo) {
    return res.status(400).json({ error: 'owner and repo are required query params' });
  }

  try {
    const storedToken = await getVcsToken(userId, 'github');
    if (!storedToken && isGitHubAppConfigured()) {
      const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
      if (installation) {
        const branches = await listInstallationBranches(installation.installation_id, owner, repo);
        return res.json({
          branches: branches.map((branch) => ({
            name: String(branch.name || ''),
            sha: '',
            protected: Boolean(branch.protected),
          })),
          count: branches.length,
          auth_mode: 'github_app',
        });
      }
    }

    if (!storedToken) {
      return res.status(400).json({
        error: 'No GitHub token or GitHub App installation found. Connect GitHub first.',
        code: 'NO_GITHUB_AUTH',
      });
    }

    const plainToken = decryptVcsToken(storedToken.encrypted);
    const payload = await fetchGitHubApi(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`, plainToken);
    const branches = Array.isArray(payload)
      ? payload.map((branch: any) => ({
        name: String(branch?.name || ''),
        sha: String(branch?.commit?.sha || ''),
        protected: Boolean(branch?.protected),
      }))
      : [];

    return res.json({ branches, count: branches.length });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'GITHUB_BRANCH_LIST_FAILED', message: 'Failed to list GitHub branches' });
  }
});

/** GET /api/auto-score-fix/github/tree?owner=:owner&repo=:repo&branch=:branch - repo file tree */
router.get('/github/tree', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();
  const branch = String(req.query.branch || 'main').trim();

  if (!owner || !repo) {
    return res.status(400).json({ error: 'owner and repo are required query params' });
  }

  try {
    const storedToken = await getVcsToken(userId, 'github');
    if (!storedToken && isGitHubAppConfigured()) {
      const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
      if (installation) {
        const appTree = await listInstallationTree(installation.installation_id, owner, repo, branch);
        return res.json({
          tree: appTree.tree,
          count: appTree.tree.length,
          truncated: appTree.truncated,
          auth_mode: 'github_app',
        });
      }
    }

    if (!storedToken) {
      return res.status(400).json({ error: 'No GitHub token or GitHub App installation found. Connect GitHub first.', code: 'NO_GITHUB_AUTH' });
    }

    const plainToken = decryptVcsToken(storedToken.encrypted);
    const payload = await fetchGitHubApi(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      plainToken
    );

    const tree = Array.isArray(payload?.tree)
      ? payload.tree
        .filter((item: any) => item.type === 'blob')
        .slice(0, 500)
        .map((item: any) => String(item.path))
      : [];

    return res.json({ tree, count: tree.length, truncated: !!payload?.truncated });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'GITHUB_TREE_FAILED', message: 'Failed to fetch repository file tree' });
  }
});

// ─── Job Submission ───────────────────────────────────────────────────────────

/** POST /api/auto-score-fix/jobs - submit an Auto Score Fix job */
router.post('/jobs', workspaceRequired, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const userId = String(user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;

  // Credit gate, any tier can use ScoreFix as long as they purchased the upgrade
  const availableCredits = await getAvailablePackCredits(userId);
  if (availableCredits < AUTO_SCORE_FIX_CREDIT_COST) {
    return res.status(402).json({
      error: `Auto Score Fix requires ${AUTO_SCORE_FIX_CREDIT_COST} credits. You have ${availableCredits.toFixed(2)}.`,
      code: 'INSUFFICIENT_CREDITS',
      required_credits: AUTO_SCORE_FIX_CREDIT_COST,
      available_credits: availableCredits,
    });
  }

  const body = (req.body || {}) as {
    audit_id?: string;
    target_url?: string;
    vcs_provider?: string;
    repo_owner?: string;
    repo_name?: string;
    repo_branch?: string;
    screenshot_mode?: ScreenshotMode;
    model_choice?: string;
  };

  // Tier comes from the session, never the client. A choice above the plan
  // is refused, not silently swapped, so the user knows which model ran.
  const modelResolution = resolveScoreFixModelChoice(userTier, body.model_choice);
  if (!modelResolution.ok) {
    return res.status(modelResolution.status).json({
      error: modelResolution.error,
      code: modelResolution.code,
    });
  }

  const auditId = String(body.audit_id || '').trim();
  const targetUrl = String(body.target_url || '').trim();
  const vcsProvider = String(body.vcs_provider || '').toLowerCase() as VcsProvider;
  const repoOwner = String(body.repo_owner || '').trim();
  const repoName = String(body.repo_name || '').trim();
  const repoBranch = String(body.repo_branch || 'main').trim();
  const screenshotMode = String(body.screenshot_mode || 'auto').toLowerCase() as ScreenshotMode;

  if (!auditId) return res.status(400).json({ error: 'audit_id is required' });
  if (!targetUrl) return res.status(400).json({ error: 'target_url is required' });
  if (!VALID_PROVIDERS.includes(vcsProvider)) {
    return res.status(400).json({ error: `vcs_provider must be one of: ${VALID_PROVIDERS.join(', ')}` });
  }
  if (!repoOwner || !repoName) {
    return res.status(400).json({ error: 'repo_owner and repo_name are required' });
  }
  if (!VALID_SCREENSHOT_MODES.includes(screenshotMode)) {
    return res.status(400).json({ error: `screenshot_mode must be one of: ${VALID_SCREENSHOT_MODES.join(', ')}` });
  }

  const screenshotCaptureEligible = isScreenshotCaptureEligible(userTier, availableCredits);
  if (screenshotMode === 'on' && !screenshotCaptureEligible) {
    return res.status(403).json({
      error: 'Screenshot capture is only available on signal/agency tiers or with active ScoreFix add-on credits.',
      code: 'SCREENSHOT_CAPTURE_NOT_ELIGIBLE',
    });
  }

  const auditSnapshot = await getPool().query<{
    visibility_score: number | null;
    result: Record<string, unknown> | null;
  }>(
    `SELECT visibility_score, result
     FROM audits
     WHERE id = $1
       AND user_id = $2
       AND workspace_id = $3
     LIMIT 1`,
    [auditId, userId, workspaceId],
  );

  if (auditSnapshot.rowCount === 0) {
    return res.status(404).json({ error: 'Audit not found for this workspace', code: 'AUDIT_NOT_FOUND' });
  }

  const persistedResult = (auditSnapshot.rows[0]?.result || {}) as Record<string, unknown>;
  const persistedRecommendations = Array.isArray(persistedResult.recommendations)
    ? (persistedResult.recommendations as Array<Record<string, unknown>>)
    : [];

  if (persistedRecommendations.length === 0) {
    return res.status(422).json({
      error: 'Audit has no persisted recommendations for remediation',
      code: 'AUDIT_EVIDENCE_INCOMPLETE',
    });
  }

  const serverAuditEvidence = {
    visibility_score:
      Number(auditSnapshot.rows[0]?.visibility_score)
      || Number(persistedResult.visibility_score)
      || 0,
    recommendations: persistedRecommendations.map((recommendation) => ({
      title: String(recommendation.title || ''),
      description: String(recommendation.description || ''),
      priority: String(recommendation.priority || 'medium'),
      category: String(recommendation.category || 'general'),
      implementation:
        typeof recommendation.implementation === 'string'
          ? recommendation.implementation
          : undefined,
      evidence_ids: Array.isArray(recommendation.evidence_ids)
        ? recommendation.evidence_ids.map((id) => String(id))
        : [],
    })),
    technical_signals:
      typeof persistedResult.technical_signals === 'object' && persistedResult.technical_signals !== null
        ? (persistedResult.technical_signals as Record<string, unknown>)
        : undefined,
    schema_markup:
      typeof persistedResult.schema_markup === 'object' && persistedResult.schema_markup !== null
        ? (persistedResult.schema_markup as Record<string, unknown>)
        : undefined,
    content_analysis:
      typeof persistedResult.content_analysis === 'object' && persistedResult.content_analysis !== null
        ? (persistedResult.content_analysis as Record<string, unknown>)
        : undefined,
    private_exposure_scan:
      typeof persistedResult.private_exposure_scan === 'object' && persistedResult.private_exposure_scan !== null
        ? (persistedResult.private_exposure_scan as Record<string, unknown>)
        : undefined,
  };

  // Retrieve encrypted token (optional when GitHub App installation exists)
  const storedToken = await getVcsToken(userId, vcsProvider);
  const githubAppInstallation = vcsProvider === 'github' && isGitHubAppConfigured()
    ? await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId)
    : null;

  if (!storedToken && !(vcsProvider === 'github' && githubAppInstallation)) {
    return res.status(400).json({
      error: `No ${vcsProvider} token found. Connect a token or install the GitHub App first.`,
      code: 'NO_VCS_TOKEN',
    });
  }

  try {
    const jobId = await submitAutoScoreFixJob({
      userId,
      workspaceId,
      auditId,
      targetUrl,
      vcsProvider,
      repoOwner,
      repoName,
      repoBranch,
      encryptedToken: storedToken?.encrypted || '',
      screenshotMode,
      modelChoice: modelResolution.choice?.id ?? null,
      auditEvidence: serverAuditEvidence as any,
      // Must be explicit: the service defaults to dry_run, which saves no job,
      // opens no PR and returns a JSON plan string instead of a job id.
      mode: 'review_pr',
    });

    return res.status(202).json({
      ok: true,
      job_id: jobId,
      message: 'Auto Score Fix job submitted. PR will be created within 60–90 seconds.',
      credits_reserved: AUTO_SCORE_FIX_CREDIT_COST,
      expires_in_hours: 48,
      refund_policy: 'No refund after confirmed PR or code push. Full refund only if the job fails before code reaches your repository.',
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_SUBMIT_FAILED', message: 'Failed to submit job', retryable: true });
  }
});

// ─── Job Retrieval ────────────────────────────────────────────────────────────

/** GET /api/auto-score-fix/jobs - list user's jobs */
router.get('/jobs', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
  try {
    const jobs = await getJobsForUser(userId, workspaceId, limit);
    return res.json({
      jobs,
      count: jobs.length,
      ai_generation: getScoreFixAiGenerationReadiness(),
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOBS_LIST_FAILED', message: 'Failed to retrieve jobs' });
  }
});

/** GET /api/auto-score-fix/jobs/:id - get a specific job */
router.get('/jobs/:id', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const jobId = String(req.params.id || '');
  try {
    const job = await getJobById(jobId, userId, workspaceId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    return res.json({
      job,
      ai_generation: getScoreFixAiGenerationReadiness(),
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_RETRIEVE_FAILED', message: 'Failed to retrieve job' });
  }
});

/** GET /api/auto-score-fix/jobs/:id/diffs - per-file diff preview for a job */
router.get('/jobs/:id/diffs', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const jobId = String(req.params.id || '');
  try {
    const job = await getJobById(jobId, userId, workspaceId);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const fileChanges: Array<{
      path: string;
      operation: string;
      is_deterministic: boolean;
      diff: unknown;
      validation_warnings: string[];
    }> = ((job as any).fix_plan?.file_changes ?? []).map((fc: any) => ({
      path: fc.path,
      operation: fc.operation,
      is_deterministic: fc.is_deterministic === true,
      diff: fc.diff ?? null,
      validation_warnings: Array.isArray(fc.validation_warnings) ? fc.validation_warnings : [],
    }));

    return res.json({
      job_id: jobId,
      deterministic_patches_count: (job as any).fix_plan?.deterministic_patches_count ?? 0,
      diffs: fileChanges,
      ai_generation: getScoreFixAiGenerationReadiness(),
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_DIFFS_FAILED', message: 'Failed to retrieve diffs' });
  }
});

// ─── Job Actions ──────────────────────────────────────────────────────────────

/** POST /api/auto-score-fix/jobs/:id/approve */
router.post('/jobs/:id/approve', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const jobId = String(req.params.id || '');
  try {
    const result = await approveJob(jobId, userId, workspaceId);
    if (!result.ok) {
      return res.status(404).json({ error: 'Job not found or not in pending_approval state' });
    }
    return res.json({ ok: true, message: 'Job approved. Merge the PR at your convenience.' });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_APPROVE_FAILED', message: 'Failed to approve job' });
  }
});

/** POST /api/auto-score-fix/jobs/:id/reject - 80% credit refund */
router.post('/jobs/:id/reject', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const jobId = String(req.params.id || '');
  try {
    const result = await rejectJob(jobId, userId, workspaceId);
    if (!result.ok) {
      return res.status(404).json({ error: 'Job not found or not in pending_approval state' });
    }
    return res.json({
      ok: true,
      refund_credits: result.refund,
      message: `Job rejected. ${result.refund} credits (80%) have been returned to your balance.`,
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_REJECT_FAILED', message: 'Failed to reject job' });
  }
});

/** POST /api/auto-score-fix/jobs/:id/cancel - cancel job with policy-based refund */
router.post('/jobs/:id/cancel', workspaceRequired, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String((req as any).workspace?.id || '');
  const jobId = String(req.params.id || '');
  try {
    const result = await cancelJob(jobId, userId, workspaceId);
    if (!result.ok) {
      return res.status(404).json({ error: 'Job not found or not in a cancelable state' });
    }

    const policy = result.status === 'cancelled'
      ? 'Cancelled before PR approval - full refund applied.'
      : 'PR was pending approval - 80% rejection refund applied.';

    return res.json({
      ok: true,
      refund_credits: result.refund,
      status: result.status,
      message: `${policy} Refunded ${result.refund} credits.`,
    });
  } catch (err: any) {
    return sendError(res, 500, err, { code: 'JOB_CANCEL_FAILED', message: 'Failed to cancel job' });
  }
});

export default router;

