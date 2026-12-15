/**
 * GitHub App Routes
 *
 * Handles GitHub App installation lifecycle, webhooks, and repo introspection
 * for the AiVIS Cite Ledger Auto Score Fix PR app.
 *
 * Webhook endpoint is unauthenticated (verified via HMAC-SHA256 signature).
 * All other endpoints require user authentication.
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import express from 'express';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireWorkspacePermission } from '../middleware/workspacePermission.js';
import {
  isGitHubAppConfigured,
  getGitHubAppMetadata,
  verifyWebhookSignature,
  saveInstallation,
  getInstallationForUser,
  getInstallationForWorkspace,
  getInstallationById,
  suspendInstallation,
  removeInstallation,
  unsuspendInstallation,
  listInstallationRepos,
  listInstallationBranches,
  listInstallationTree,
  getInstallationFileContent,
  createPRViaApp,
} from '../services/githubAppService.js';
import { logWorkspaceActivity } from '../services/workspaceActivityService.js';

// ─── Signed state for install callback (mirrors authRoutes OAuth pattern) ────

interface GitHubAppState {
  userId: string;
  workspaceId?: string | null;
  nonce: string;
  ts: number;
}

function getStateSecret(): string {
  const secret = String(process.env.JWT_SECRET || process.env.SESSION_SECRET || '').trim();
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('GitHub App state secret missing: set JWT_SECRET or SESSION_SECRET');
    }
    return 'aivis-github-app-state-dev-only';
  }
  return secret;
}

function encodeAppState(payload: GitHubAppState): string {
  const json = JSON.stringify(payload);
  const base = Buffer.from(json, 'utf8').toString('base64url');
  const sig = createHmac('sha256', getStateSecret()).update(base).digest('base64url');
  return `${base}.${sig}`;
}

function decodeAppState(raw: string): GitHubAppState | null {
  const [base, sig] = String(raw || '').split('.');
  if (!base || !sig) return null;
  const expected = createHmac('sha256', getStateSecret()).update(base).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(base, 'base64url').toString('utf8')) as GitHubAppState;
    if (!parsed?.userId || !parsed?.nonce || typeof parsed?.ts !== 'number') return null;
    // 15 min expiry - GitHub App installation flow can take a while
    if (new Date().getTime() - parsed.ts > 15 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTALL_CLAIM_WINDOW_MS = 15 * 60 * 1000;

/**
 * An AiVIS user id is a UUID; the webhook stores GitHub's numeric sender id
 * as a placeholder until the installer returns through /callback.
 */
export function canClaimInstallation(
  existing: { user_id?: string | null; created_at?: string | Date | null } | null | undefined,
  userId: string,
  now: number = Date.now(),
): boolean {
  if (!existing) return true;
  const owner = String(existing.user_id || '');
  if (owner === userId) return true;
  if (UUID_RE.test(owner)) return false;
  const created = existing.created_at ? new Date(existing.created_at).getTime() : NaN;
  return Number.isFinite(created) && now - created <= INSTALL_CLAIM_WINDOW_MS;
}

const router = Router();

// ─── Webhook (unauthenticated - signature-verified) ──────────────────────────

/**
 * POST /api/github-app/webhook
 *
 * GitHub sends events here when installations are created, deleted, suspended,
 * unsuspended, or when PRs are merged.
 *
 * Body must be raw for HMAC verification.
 */
router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  async (req: Request, res: Response) => {
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    if (!signature) {
      return res.status(401).json({ error: 'Missing signature header' });
    }

    const rawBody = req.body instanceof Buffer ? req.body : Buffer.from(String(req.body || ''));
    if (!verifyWebhookSignature(rawBody, signature)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }

    const event = req.headers['x-github-event'] as string;
    const action = payload?.action as string;

    try {
      if (event === 'installation') {
        const installationId = payload.installation?.id;
        const accountLogin = payload.installation?.account?.login || '';
        const accountType = payload.installation?.account?.type || 'User';
        const permissions = payload.installation?.permissions || {};
        const repoSelection = payload.installation?.repository_selection || 'all';
        const senderId = String(payload.sender?.id || '');

        if (!installationId) {
          return res.status(400).json({ error: 'Missing installation id' });
        }

        if (action === 'created') {
          // Note: senderId from GitHub is the GitHub user ID, not our user ID.
          // The actual association happens in the /callback route when the user
          // returns to our app after installing. We store with a placeholder
          // user_id that gets updated on callback. For webhook-first flows,
          // we save with the GitHub sender ID as a lookup key.
          await saveInstallation(
            senderId, // temporary - updated when user hits /callback
            null,
            installationId,
            accountLogin,
            accountType,
            permissions,
            repoSelection,
          );
          console.log(`[GitHubApp] Installation created: ${installationId} (${accountLogin})`);
        } else if (action === 'deleted') {
          await removeInstallation(installationId);
          console.log(`[GitHubApp] Installation removed: ${installationId}`);
        } else if (action === 'suspend') {
          await suspendInstallation(installationId);
          console.log(`[GitHubApp] Installation suspended: ${installationId}`);
        } else if (action === 'unsuspend') {
          await unsuspendInstallation(installationId);
          console.log(`[GitHubApp] Installation unsuspended: ${installationId}`);
        }
      }

      // PR merge events - trigger post-merge verification rescan
      if (event === 'pull_request' && action === 'closed' && payload.pull_request?.merged) {
        const prNumber = payload.pull_request?.number;
        const repoFullName = payload.repository?.full_name || '';
        console.log(`[GitHubApp] PR #${prNumber} merged in ${repoFullName} - post-merge rescan will pick this up`);
        // The existing startAutoScoreFixPostMergeLoop() polls for merged PRs,
        // so we don't need to trigger anything extra here. This log confirms delivery.
      }

      return res.status(200).json({ ok: true });
    } catch (err: any) {
      console.error('[GitHubApp] Webhook processing error:', err?.message || err);
      return res.status(500).json({ error: 'Webhook processing failed' });
    }
  }
);

// ─── Authenticated routes ────────────────────────────────────────────────────

// Callback MUST be before authRequired - it's a browser redirect from GitHub
// with no Bearer token. User identity comes from the HMAC-signed state param.

/**
 * GET /api/github-app/callback
 *
 * After the user installs the GitHub App, GitHub redirects here with
 * ?installation_id=<id>&setup_action=install&state=<signed>.
 * We decode the state to identify the user (no auth header in browser redirects).
 */
router.get('/callback', async (req: Request, res: Response) => {
  const installationId = Number(req.query.installation_id);
  const setupAction = String(req.query.setup_action || '');
  const stateRaw = String(req.query.state || '');

  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

  if (!installationId || isNaN(installationId)) {
    return res.redirect(`${frontendUrl}/scorefix?github_app=error&reason=missing_installation`);
  }

  const appState = decodeAppState(stateRaw);
  if (!appState) {
    return res.redirect(`${frontendUrl}/scorefix?github_app=error&reason=invalid_state`);
  }

  if (setupAction === 'install' || setupAction === 'update') {
    try {
      // The webhook may have already saved the installation with a placeholder user.
      // Update it with the real user ID from the signed state.
      const existing = await getInstallationById(installationId);
      // installation_id comes from the query string, so anyone holding a valid
      // state for their own account could name another customer's installation
      // and take over its repo access. Only claim an installation that has no
      // AiVIS owner yet (missing, or the webhook's GitHub-id placeholder) and
      // was created within the state window, or one this user already owns.
      if (!canClaimInstallation(existing, appState.userId)) {
        console.warn(
          `[GitHubApp] Refused to associate installation ${installationId} with user ${appState.userId}: owned by another account or too old to claim`,
        );
        return res.redirect(`${frontendUrl}/scorefix?github_app=error&reason=installation_not_claimable`);
      }
      await saveInstallation(
        appState.userId,
        appState.workspaceId || null,
        installationId,
        existing?.account_login || '',
        existing?.account_type || 'User',
        existing?.permissions || {},
        existing?.repo_selection || 'all',
      );
      if (appState.workspaceId) {
        await logWorkspaceActivity({
          workspaceId: appState.workspaceId,
          userId: appState.userId,
          type: 'integration.github.connected',
          metadata: {
            installationId,
            accountLogin: existing?.account_login || null,
            setupAction,
          },
        });
      }
      console.log(`[GitHubApp] Installation ${installationId} associated with user ${appState.userId}`);

      return res.redirect(`${frontendUrl}/scorefix?github_app=installed`);
    } catch (err: any) {
      console.error('[GitHubApp] Callback error:', err?.message);
      return res.redirect(`${frontendUrl}/scorefix?github_app=error&reason=save_failed`);
    }
  }

  return res.redirect(`${frontendUrl}/scorefix?github_app=error&reason=unsupported_action`);
});

router.use(authRequired);
router.use(workspaceRequired);

/**
 * GET /api/github-app/status
 *
 * Returns whether the GitHub App is configured and the user's installation status.
 */
router.get('/status', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const configured = isGitHubAppConfigured();
  const app = getGitHubAppMetadata();

  if (!configured) {
    return res.json({ configured: false, installed: false, installation: null, app });
  }

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    return res.json({
      configured: true,
      installed: !!installation,
      workspace_id: workspaceId,
      app,
      installation: installation
        ? {
          workspace_id: installation.workspace_id ?? null,
          installation_id: installation.installation_id,
          account_login: installation.account_login,
          account_type: installation.account_type,
          repo_selection: installation.repo_selection,
          created_at: installation.created_at,
        }
        : null,
    });
  } catch (err: any) {
    console.error('[GitHubApp] Status check error:', err?.message);
    return res.status(500).json({ error: 'Failed to check installation status' });
  }
});

/**
 * GET /api/github-app/install-url
 *
 * Returns the URL the user should visit to install the GitHub App on their account/org.
 * Encodes a signed state param so the callback can identify the user without auth.
 */
router.get('/install-url', requireWorkspacePermission('integrations:manage'), (req: Request, res: Response) => {
  const app = getGitHubAppMetadata();
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const state = encodeAppState({ userId, workspaceId, nonce: randomUUID(), ts: new Date().getTime() });
  return res.json({
    configured: isGitHubAppConfigured(),
    app,
    url: `${app.installUrl}?state=${encodeURIComponent(state)}`,
  });
});

/**
 * GET /api/github-app/repos
 *
 * List repos accessible to the user's GitHub App installation.
 */
router.get('/repos', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const page = Math.max(1, Number(req.query.page) || 1);

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No GitHub App installation found. Install the app first.' });
    }

    const result = await listInstallationRepos(installation.installation_id, page);
    return res.json(result);
  } catch (err: any) {
    console.error('[GitHubApp] List repos error:', err?.message);
    return res.status(500).json({ error: 'Failed to list repositories' });
  }
});

/**
 * GET /api/github-app/branches?owner=…&repo=…
 *
 * List branches for a specific repo via the user's GitHub App installation.
 */
router.get('/branches', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();

  if (!owner || !repo) {
    return res.status(400).json({ error: 'owner and repo query params are required' });
  }

  // Basic validation to prevent path traversal
  if (/[^a-zA-Z0-9._-]/.test(owner) || /[^a-zA-Z0-9._-]/.test(repo)) {
    return res.status(400).json({ error: 'Invalid owner or repo name' });
  }

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No GitHub App installation found. Install the app first.' });
    }

    const branches = await listInstallationBranches(installation.installation_id, owner, repo);
    return res.json({ branches });
  } catch (err: any) {
    console.error('[GitHubApp] List branches error:', err?.message);
    return res.status(500).json({ error: 'Failed to list branches' });
  }
});

/**
 * GET /api/github-app/tree?owner=…&repo=…&branch=…
 *
 * Returns the recursive file tree (blob paths only, max 500) for a repo branch.
 */
router.get('/tree', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();
  const branch = String(req.query.branch || 'main').trim();

  if (!owner || !repo) {
    return res.status(400).json({ error: 'owner and repo query params are required' });
  }
  if (/[^a-zA-Z0-9._-]/.test(owner) || /[^a-zA-Z0-9._-]/.test(repo)) {
    return res.status(400).json({ error: 'Invalid owner or repo name' });
  }

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No GitHub App installation found. Install the app first.' });
    }
    const result = await listInstallationTree(installation.installation_id, owner, repo, branch);
    return res.json(result);
  } catch (err: any) {
    console.error('[GitHubApp] File tree error:', err?.message);
    return res.status(500).json({ error: 'Failed to fetch repository tree' });
  }
});

/**
 * GET /api/github-app/file?owner=…&repo=…&path=…&branch=…
 *
 * Returns the decoded content + SHA of a single file.
 * SHA is required when updating the file later (PUT to GitHub Contents API).
 */
router.get('/file', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const owner = String(req.query.owner || '').trim();
  const repo = String(req.query.repo || '').trim();
  const filePath = String(req.query.path || '').trim();
  const branch = String(req.query.branch || '').trim() || undefined;

  if (!owner || !repo || !filePath) {
    return res.status(400).json({ error: 'owner, repo, and path query params are required' });
  }
  if (/[^a-zA-Z0-9._-]/.test(owner) || /[^a-zA-Z0-9._-]/.test(repo)) {
    return res.status(400).json({ error: 'Invalid owner or repo name' });
  }
  // Prevent path traversal
  const normalized = filePath.replace(/\\/g, '/').replace(/\/\.\.?\//g, '/');
  if (normalized !== filePath || filePath.startsWith('/') || filePath.includes('..')) {
    return res.status(400).json({ error: 'Invalid file path' });
  }

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No GitHub App installation found. Install the app first.' });
    }
    const file = await getInstallationFileContent(installation.installation_id, owner, repo, filePath, branch);
    return res.json(file);
  } catch (err: any) {
    console.error('[GitHubApp] File read error:', err?.message);
    return res.status(500).json({ error: 'Failed to read file content' });
  }
});

/**
 * POST /api/github-app/create-pr
 *
 * Creates a fix branch, commits one or more files, and opens a PR.
 * Body: { owner, repo, baseBranch, title, body, files: [{path, content, operation, justification}] }
 */
router.post('/create-pr', requireWorkspacePermission('fix:execute'), async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');
  const { owner, repo, baseBranch, title, body, files } = req.body as {
    owner?: string;
    repo?: string;
    baseBranch?: string;
    title?: string;
    body?: string;
    files?: Array<{ path: string; content: string; operation: 'create' | 'update'; justification: string }>;
  };

  if (!owner || !repo || !baseBranch || !title || !Array.isArray(files) || files.length === 0) {
    return res.status(400).json({ error: 'owner, repo, baseBranch, title, and files[] are required' });
  }
  if (/[^a-zA-Z0-9._-]/.test(owner) || /[^a-zA-Z0-9._-]/.test(repo)) {
    return res.status(400).json({ error: 'Invalid owner or repo name' });
  }
  if (files.length > 20) {
    return res.status(400).json({ error: 'Maximum 20 files per PR' });
  }

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No GitHub App installation found. Install the app first.' });
    }

    const result = await createPRViaApp({
      installationId: installation.installation_id,
      owner,
      repo,
      baseBranch,
      title,
      body: body || '',
      files,
    });

    await logWorkspaceActivity({
      workspaceId,
      userId,
      type: 'scorefix.pr.created',
      metadata: { owner, repo, baseBranch, prNumber: result.pr_number, prUrl: result.pr_url, branch: result.branch },
    });

    return res.status(201).json(result);
  } catch (err: any) {
    console.error('[GitHubApp] Create PR error:', err?.message);
    return res.status(500).json({ error: err?.message || 'Failed to create pull request' });
  }
});

/**
 * DELETE /api/github-app/installation
 *
 * Remove the user's GitHub App installation record (does NOT uninstall from GitHub).
 * User must uninstall via GitHub Settings separately.
 */
router.delete('/installation', requireWorkspacePermission('integrations:manage'), async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const workspaceId = String(req.workspace?.id || '');

  try {
    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      return res.status(404).json({ error: 'No installation found' });
    }

    await removeInstallation(installation.installation_id);
    await logWorkspaceActivity({
      workspaceId,
      userId,
      type: 'integration.github.disconnected',
      metadata: { installationId: installation.installation_id, accountLogin: installation.account_login },
    });
    return res.json({ ok: true, message: 'Installation record removed. Uninstall the app from GitHub Settings to revoke access.' });
  } catch (err: any) {
    console.error('[GitHubApp] Remove installation error:', err?.message);
    return res.status(500).json({ error: 'Failed to remove installation' });
  }
});

export default router;

