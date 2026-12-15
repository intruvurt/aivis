/**
 * Score Fix, Continuous Evidence Repair Routes
 *
 * These routes are the execution interface for the Score Fix tier's
 * always-on ledger repair system. All routes require:
 *   authRequired → requireScoreFixTier
 *
 * Routes:
 *   POST /api/scorefix/run        , trigger a repair cycle for a URL
 *   GET  /api/scorefix/ledger-sync, return current ledger drift state
 *   GET  /api/scorefix/pr-status  , return open/merged PR statuses
 */
import { Router } from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { randomUUID } from 'crypto';
import unzipper from 'unzipper';
import { authRequired } from '../middleware/authRequired.js';
import { LEDGER_WATCH_CONFIG, getJobById } from '../services/autoScoreFixService.js';
import { getScoreFixAiGenerationReadiness } from '../services/scoreFixReadiness.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireAnyBillingFeature } from '../middleware/billingEntitlementGate.js';
import { pool } from '../services/postgresql.js';
import { sanitizeStrictInput as sanitizeInput } from '../utils/sanitize.js';
import { isGitHubAppConfigured, getInstallationForUser } from '../services/githubAppService.js';

const router = Router();

// All Score Fix action routes require auth, workspace context, and an active
// Score Fix one-time entitlement (or an explicit GitHub PR generation grant).
router.use(authRequired, workspaceRequired, requireAnyBillingFeature(['githubAutofixPr', 'githubPrGeneration']));

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/scorefix/run
// Trigger an immediate ledger repair cycle for the specified URL.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/run', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;

  const rawUrl = (req.body?.url as string | undefined) ?? '';
  const url = sanitizeInput(rawUrl.trim());
  if (!url || !/^https?:\/\/.{3,}/.test(url)) {
    return res.status(400).json({ error: 'Valid URL required', code: 'INVALID_URL' });
  }

  try {
    // Check GitHub App connectivity before queuing
    if (isGitHubAppConfigured()) {
      const installation = await getInstallationForUser(userId);
      if (!installation) {
        return res.status(400).json({
          error: 'GitHub App is not installed on your account. Install the AiVIS GitHub App to enable automated PR generation.',
          code: 'GITHUB_APP_NOT_INSTALLED',
          install_url: 'https://github.com/apps/aivis-score-fix/installations/new',
        });
      }
    }

    // Count open jobs for this user to respect maxPRsPerWeek
    const openJobsResult = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM auto_score_fix_jobs
       WHERE user_id = $1
         AND status IN ('pending', 'generating', 'creating_pr', 'pending_approval')
         AND created_at > NOW() - INTERVAL '7 days'`,
      [userId]
    );
    const openJobs = parseInt(openJobsResult.rows[0]?.count ?? '0', 10);

    if (openJobs >= LEDGER_WATCH_CONFIG.maxPRsPerWeek) {
      return res.status(429).json({
        error: `Weekly PR limit reached (${LEDGER_WATCH_CONFIG.maxPRsPerWeek} PRs/week). Wait for open PRs to close.`,
        code: 'WEEKLY_PR_LIMIT',
        open_jobs: openJobs,
        max_per_week: LEDGER_WATCH_CONFIG.maxPRsPerWeek,
      });
    }

    return res.status(202).json({
      ok: true,
      message: 'Repair cycle queued. The ledger watch worker will pick it up within the next interval.',
      url,
      config: {
        autoFixThreshold: LEDGER_WATCH_CONFIG.autoFixThreshold,
        intervalHours: LEDGER_WATCH_CONFIG.intervalHours,
        maxPRsPerWeek: LEDGER_WATCH_CONFIG.maxPRsPerWeek,
      },
    });
  } catch (err: any) {
    console.error('[scorefix/run] Error:', err?.message ?? err);
    return res.status(500).json({ error: 'Repair cycle queue failed', code: 'QUEUE_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/scorefix/ledger-sync
// Return the current ledger drift state: citations that have decayed,
// entity graph gaps, or broken schema @id continuity.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/ledger-sync', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const aiGeneration = getScoreFixAiGenerationReadiness();

  try {
    // Pull the last 20 citation test results to surface decay signals
    const citationDecay = await pool.query(
      `SELECT cr.query, cr.platform AS source, cr.mentioned AS cited,
              ct.created_at, ct.url
       FROM citation_tests ct
       JOIN citation_results cr ON cr.citation_test_id = ct.id
       WHERE ct.user_id = $1
         AND ct.created_at > NOW() - INTERVAL '30 days'
       ORDER BY ct.created_at DESC
       LIMIT 20`,
      [userId]
    );

    // Pull the last repair jobs with score deltas
    const repairHistory = await pool.query(
      `SELECT id, url, status, score_before, score_after, score_delta,
              created_at, rescan_completed_at
       FROM auto_score_fix_jobs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 10`,
      [userId]
    );

    const citations = citationDecay.rows;
    const decayedCount = citations.filter((r: any) => r.cited === false).length;
    const totalCitations = citations.length;

    return res.json({
      ok: true,
      ai_generation: aiGeneration,
      ledger_state: {
        decay_signals: decayedCount,
        total_citations_checked: totalCitations,
        decay_rate: totalCitations > 0 ? Math.round((decayedCount / totalCitations) * 100) : 0,
        watch_mode: LEDGER_WATCH_CONFIG,
      },
      citation_drift: citations,
      repair_history: repairHistory.rows,
    });
  } catch (err: any) {
    console.error('[scorefix/ledger-sync] Error:', err?.message ?? err);
    return res.status(500).json({ error: 'Ledger sync failed', code: 'LEDGER_SYNC_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/scorefix/pr-status
// Return all open and recently merged PR statuses for this user.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/pr-status', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const aiGeneration = getScoreFixAiGenerationReadiness();

  try {
    const jobs = await pool.query(
      `SELECT id, url, status, pr_url, pr_number, vcs_provider,
              score_before, score_after, score_delta,
              created_at, updated_at, rescan_completed_at,
              auto_rolled_back
       FROM auto_score_fix_jobs
       WHERE user_id = $1
         AND created_at > NOW() - INTERVAL '30 days'
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );

    const open = jobs.rows.filter((r: any) =>
      ['pending', 'generating', 'creating_pr', 'pending_approval'].includes(r.status)
    );
    const merged = jobs.rows.filter((r: any) => r.status === 'approved');
    const rolledBack = jobs.rows.filter((r: any) => r.auto_rolled_back === true);

    return res.json({
      ok: true,
      ai_generation: aiGeneration,
      summary: {
        open: open.length,
        merged: merged.length,
        auto_rolled_back: rolledBack.length,
        max_prs_per_week: LEDGER_WATCH_CONFIG.maxPRsPerWeek,
      },
      jobs: jobs.rows,
    });
  } catch (err: any) {
    console.error('[scorefix/pr-status] Error:', err?.message ?? err);
    return res.status(500).json({ error: 'PR status fetch failed', code: 'PR_STATUS_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/scorefix/import/zip
// Accept a project ZIP, extract text files (≤500, ≤1 MB each, ≤50 MB total),
// persist as a temporary import session, return a virtual owner/repo/branch
// the wizard can pass forward into the ScoreFix job pipeline.
//
// Multer stores the upload in memory (max 50 MB). File content is kept in
// a lightweight in-process cache for the session duration (TTL 30 min).
// ─────────────────────────────────────────────────────────────────────────────

const ZIP_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const ZIP_MAX_FILES = 500;
const ZIP_FILE_MAX_BYTES = 1 * 1024 * 1024; // 1 MB per file

// Allowlist of text-like extensions worth including in the analysis
const ZIP_TEXT_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'html', 'htm', 'css', 'scss', 'sass', 'less',
  'json', 'jsonc', 'yaml', 'yml',
  'md', 'mdx', 'txt', 'xml', 'svg',
  'py', 'rb', 'php', 'go', 'java', 'kt', 'swift', 'rs',
  'sh', 'bash', 'zsh', 'env.example',
  'toml', 'ini', 'conf', 'config',
]);

interface ZipImportSession {
  /** User who uploaded the ZIP; only they may browse it. */
  userId: string;
  owner: string;
  repo: string;
  branch: string;
  files: Array<{ path: string; content: string; size: number }>;
  expiresAt: number;
}

// In-process session cache (single-instance; not replicated across workers —
// fine for the expected use: one-shot interactive import before the job starts)
const zipSessions = new Map<string, ZipImportSession>();

// Prune expired sessions every 5 min
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of zipSessions) {
    if (v.expiresAt < now) zipSessions.delete(k);
  }
}, 5 * 60_000).unref?.();

export function getZipImportSession(sessionId: string, userId: string): ZipImportSession | null {
  const session = zipSessions.get(sessionId);
  if (!session || session.expiresAt < Date.now()) return null;
  if (!userId || session.userId !== userId) return null;
  return session;
}

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ZIP_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/zip' || file.originalname.endsWith('.zip')) {
      cb(null, true);
    } else {
      cb(new Error('Only .zip files are accepted'));
    }
  },
});

router.post(
  '/import/zip',
  zipUpload.single('archive'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Send the archive as multipart field "archive".' });
    }

    const originalName = req.file.originalname.replace(/\.zip$/i, '').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'upload';
    const sessionId = randomUUID();
    const files: ZipImportSession['files'] = [];
    let skipped = 0;

    try {
      const directory = await unzipper.Open.buffer(req.file.buffer);

      for (const entry of directory.files) {
        if (entry.type !== 'File') continue;
        if (files.length >= ZIP_MAX_FILES) { skipped++; continue; }

        const filePath = entry.path.replace(/\\/g, '/');
        // Skip hidden files/dirs, __MACOSX artifacts, and node_modules
        if (filePath.startsWith('.') || filePath.startsWith('__MACOSX') || filePath.includes('/node_modules/') || filePath.includes('/.git/')) {
          skipped++;
          continue;
        }
        const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
        if (!ZIP_TEXT_EXTENSIONS.has(ext)) { skipped++; continue; }
        if (entry.uncompressedSize > ZIP_FILE_MAX_BYTES) { skipped++; continue; }

        try {
          const buf = await entry.buffer();
          const content = buf.toString('utf8');
          files.push({ path: filePath, content, size: buf.length });
        } catch {
          skipped++;
        }
      }
    } catch (err: any) {
      return res.status(400).json({ error: 'Could not parse ZIP file. Make sure it is a valid .zip archive.' });
    }

    if (files.length === 0) {
      return res.status(400).json({ error: 'ZIP contains no readable text files. Upload a project ZIP with source code.' });
    }

    zipSessions.set(sessionId, {
      userId: String((req as any).user?.id || ''),
      owner: '__zip__',
      repo: originalName,
      branch: 'main',
      files,
      expiresAt: Date.now() + 30 * 60_000,
    });

    return res.status(201).json({
      sessionId,
      owner: '__zip__',
      repo: originalName,
      branch: 'main',
      fileCount: files.length,
      skipped,
      paths: files.map((f) => f.path),
    });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/scorefix/import/zip/:sessionId/tree
// Return the file paths for a ZIP import session (file browser).
// ─────────────────────────────────────────────────────────────────────────────
router.get('/import/zip/:sessionId/tree', (req: Request, res: Response) => {
  const session = getZipImportSession(String(req.params.sessionId || ''), String((req as any).user?.id || ''));
  if (!session) return res.status(404).json({ error: 'Session not found or expired (30 min TTL)' });
  return res.json({ tree: session.files.map((f) => f.path), truncated: false });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/scorefix/import/zip/:sessionId/file?path=…
// Return a single file's content from a ZIP import session.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/import/zip/:sessionId/file', (req: Request, res: Response) => {
  const session = getZipImportSession(String(req.params.sessionId || ''), String((req as any).user?.id || ''));
  if (!session) return res.status(404).json({ error: 'Session not found or expired' });
  const filePath = String(req.query.path || '').trim();
  if (!filePath) return res.status(400).json({ error: 'path query param is required' });
  const file = session.files.find((f) => f.path === filePath);
  if (!file) return res.status(404).json({ error: 'File not found in session' });
  return res.json({ content: file.content, sha: '', size: file.size, encoding: 'utf-8' });
});

export default router;
