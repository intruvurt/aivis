/**
 * WebMCP - Browser-native agent tool surface for AiVIS Cite Ledger
 *
 * Exposes structured, typed tools so AI browser agents can discover and
 * invoke AiVIS Cite Ledger workflows without relying on DOM scraping.
 *
 * Discovery:  GET  /.well-known/webmcp.json
 * Metadata:   GET  /api/webmcp
 * Tool list:  GET  /api/webmcp/tools
 * Invoke:     POST /api/webmcp/tools/:toolName
 */
import { Router, Request, Response, NextFunction } from 'express';
import { checkCitationTrialQuota } from '../services/citationTrialLimit.js';
import crypto from 'node:crypto';
import { getPool } from '../services/postgresql.js';
import { validateApiKey } from '../services/apiKeyService.js';
import { getRequestAuthToken } from '../lib/authSession.js';
import { normalizePublicHttpUrl, isPrivateOrLocalHost } from '../lib/urlSafety.js';
import {
  TIER_LIMITS,
  uiTierFromCanonical,
  meetsMinimumTier,
  type CanonicalTier,
  type LegacyTier,
} from '@aivis/shared-types';
import { verifyUserToken } from '../lib/utils/jwt.js';
import { getUserById } from '../models/User.js';
import { enforceEffectiveTier } from '../services/entitlementGuard.js';
import { processQueuedAudit } from '../services/mcpAuditProcessor.js';
import { ensureDefaultWorkspaceForUser } from '../services/tenantService.js';
import {
  submitAutoScoreFixJob,
  getVcsToken,
  decryptVcsToken,
  type VcsProvider,
} from '../services/autoScoreFixService.js';
import { getScoreFixAiGenerationReadiness } from '../services/scoreFixReadiness.js';
import {
  isGitHubAppConfigured,
  getInstallationForWorkspace,
  getInstallationForUser,
  getInstallationToken,
} from '../services/githubAppService.js';
import { sendAlert } from '../services/alertService.js';

const router = Router();

// ── WebMCP quota controls ───────────────────────────────────────────────────

type WebMcpAction = 'audit' | 'pr_creation' | 'issue_read' | 'issue_comment' | 'competitor_analysis' | 'citation_test';

type TierQuota = { daily: number; monthly: number };

const WEBMCP_AGENT_QUOTAS: Record<WebMcpAction, Record<CanonicalTier, TierQuota>> = {
  audit: {
    observer: { daily: 3, monthly: 90 },
    starter: { daily: 8, monthly: 240 },
    alignment: { daily: 10, monthly: 300 },
    signal: { daily: 30, monthly: 900 },
    agency: { daily: 50, monthly: 1500 },
    scorefix: { daily: 30, monthly: 900 },
  },
  pr_creation: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 1, monthly: 8 },
    signal: { daily: 3, monthly: 40 },
    agency: { daily: 5, monthly: 100 },
    scorefix: { daily: 3, monthly: 40 },
  },
  issue_read: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 40, monthly: 1200 },
    signal: { daily: 80, monthly: 2400 },
    agency: { daily: 150, monthly: 5000 },
    scorefix: { daily: 80, monthly: 2400 },
  },
  issue_comment: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 10, monthly: 300 },
    signal: { daily: 20, monthly: 600 },
    agency: { daily: 50, monthly: 1500 },
    scorefix: { daily: 20, monthly: 600 },
  },
  competitor_analysis: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 5, monthly: 50 },
    alignment: { daily: 15, monthly: 200 },
    signal: { daily: 50, monthly: 600 },
    agency: { daily: 100, monthly: 2000 },
    scorefix: { daily: 50, monthly: 600 },
  },
  citation_test: {
    // Citation testing starts at Alignment (owner rule, 17 Dec 2026).
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 10, monthly: 150 },
    signal: { daily: 30, monthly: 400 },
    agency: { daily: 60, monthly: 1200 },
    scorefix: { daily: 30, monthly: 400 },
  },
};

const WEBMCP_HUMAN_QUOTAS: Record<WebMcpAction, Record<CanonicalTier, TierQuota>> = {
  audit: {
    observer: { daily: 3, monthly: 3 },
    starter: { daily: 5, monthly: 15 },
    alignment: { daily: 15, monthly: 60 },
    signal: { daily: 30, monthly: 200 },
    agency: { daily: 120, monthly: 1500 },
    scorefix: { daily: 40, monthly: 250 },
  },
  pr_creation: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 1, monthly: 5 },
    signal: { daily: 3, monthly: 20 },
    agency: { daily: 5, monthly: 60 },
    scorefix: { daily: 5, monthly: 80 },
  },
  issue_read: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 100, monthly: 3000 },
    signal: { daily: 200, monthly: 6000 },
    agency: { daily: 500, monthly: 15000 },
    scorefix: { daily: 200, monthly: 6000 },
  },
  issue_comment: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 20, monthly: 600 },
    signal: { daily: 40, monthly: 1200 },
    agency: { daily: 80, monthly: 2400 },
    scorefix: { daily: 40, monthly: 1200 },
  },
  competitor_analysis: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 5, monthly: 20 },
    alignment: { daily: 20, monthly: 100 },
    signal: { daily: 50, monthly: 300 },
    agency: { daily: 200, monthly: 2000 },
    scorefix: { daily: 50, monthly: 300 },
  },
  citation_test: {
    observer: { daily: 0, monthly: 0 },
    starter: { daily: 0, monthly: 0 },
    alignment: { daily: 15, monthly: 80 },
    signal: { daily: 40, monthly: 200 },
    agency: { daily: 120, monthly: 1500 },
    scorefix: { daily: 40, monthly: 200 },
  },
};

const WEBMCP_COST_SPIKE_THRESHOLDS: Record<WebMcpAction, number> = {
  audit: Number(process.env.WEBMCP_AGENT_COST_SPIKE_AUDITS_PER_DAY || 2500),
  pr_creation: Number(process.env.WEBMCP_AGENT_COST_SPIKE_PRS_PER_DAY || 120),
  issue_read: Number(process.env.WEBMCP_AGENT_COST_SPIKE_ISSUE_READS_PER_DAY || 10000),
  issue_comment: Number(process.env.WEBMCP_AGENT_COST_SPIKE_ISSUE_COMMENTS_PER_DAY || 800),
  competitor_analysis: 0,
  citation_test: 0,
};

const AGENT_DETECT_RE = /(bot|agent|automation|headless|playwright|puppeteer|webmcp|mcp-client|cursor|claude)/i;

let webMcpUsageTableReady = false;

interface AgentDetection {
  isAgent: boolean;
  reasons: string[];
  userAgent: string;
}

interface UsageRow {
  human_requests: number;
  agent_requests: number;
  alerted_70: boolean;
}

function parseBooleanFlag(value: unknown): boolean {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function detectAgentRequest(req: Request): AgentDetection {
  const userAgent = String(req.headers['user-agent'] || '');
  const reasons: string[] = [];
  if (parseBooleanFlag(req.headers['x-webmcp'])) reasons.push('x-webmcp');
  if (parseBooleanFlag(req.headers['x-aivis-agent'])) reasons.push('x-aivis-agent');
  if (String(req.headers['x-aivis-agent-key'] || '').trim()) reasons.push('x-aivis-agent-key');
  if (String(req.headers['x-mcp-client'] || '').trim()) reasons.push('x-mcp-client');
  if (AGENT_DETECT_RE.test(userAgent)) reasons.push('user-agent-pattern');
  return { isAgent: reasons.length > 0, reasons, userAgent };
}

async function ensureWebMcpUsageTable(): Promise<void> {
  if (webMcpUsageTableReady) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS webmcp_usage_daily (
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      action TEXT NOT NULL,
      human_requests INT NOT NULL DEFAULT 0,
      agent_requests INT NOT NULL DEFAULT 0,
      alerted_70 BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, date, action)
    )`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_webmcp_usage_daily_action_date
     ON webmcp_usage_daily (action, date)`,
  );
  webMcpUsageTableReady = true;
}

function getWindowBounds(now = new Date()): {
  monthStart: string;
  monthEnd: string;
} {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return {
    monthStart: monthStart.toISOString().slice(0, 10),
    monthEnd: monthEnd.toISOString().slice(0, 10),
  };
}

async function getUsageRow(userId: string, action: WebMcpAction): Promise<UsageRow> {
  await ensureWebMcpUsageTable();
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT human_requests, agent_requests, alerted_70
     FROM webmcp_usage_daily
     WHERE user_id = $1 AND date = CURRENT_DATE AND action = $2`,
    [userId, action],
  );
  return {
    human_requests: Number(rows[0]?.human_requests || 0),
    agent_requests: Number(rows[0]?.agent_requests || 0),
    alerted_70: Boolean(rows[0]?.alerted_70 || false),
  };
}

async function getMonthlyWebMcpUsage(
  userId: string,
  action: WebMcpAction,
  mode: 'human' | 'agent',
): Promise<number> {
  await ensureWebMcpUsageTable();
  const pool = getPool();
  const { monthStart, monthEnd } = getWindowBounds();
  const col = mode === 'agent' ? 'agent_requests' : 'human_requests';
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(${col}), 0) AS used
     FROM webmcp_usage_daily
     WHERE user_id = $1
       AND action = $2
       AND date >= $3::date
       AND date < $4::date`,
    [userId, action, monthStart, monthEnd],
  );
  return Number(rows[0]?.used || 0);
}

async function getMonthlyHumanAuditUsage(userId: string): Promise<number> {
  const pool = getPool();
  const { monthStart, monthEnd } = getWindowBounds();
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(requests), 0) AS used
     FROM usage_daily
     WHERE user_id = $1
       AND date >= $2::date
       AND date < $3::date`,
    [userId, monthStart, monthEnd],
  );
  return Number(rows[0]?.used || 0);
}

async function incrementWebMcpUsage(userId: string, action: WebMcpAction, isAgent: boolean): Promise<void> {
  await ensureWebMcpUsageTable();
  const pool = getPool();
  await pool.query(
    `INSERT INTO webmcp_usage_daily (user_id, date, action, human_requests, agent_requests, updated_at)
     VALUES ($1, CURRENT_DATE, $2, $3, $4, NOW())
     ON CONFLICT (user_id, date, action)
     DO UPDATE SET
       human_requests = webmcp_usage_daily.human_requests + $3,
       agent_requests = webmcp_usage_daily.agent_requests + $4,
       updated_at = NOW()`,
    [userId, action, isAgent ? 0 : 1, isAgent ? 1 : 0],
  );

  if (!isAgent && action === 'audit') {
    await pool.query(
      `INSERT INTO usage_daily (user_id, date, requests)
       VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (user_id, date)
       DO UPDATE SET requests = usage_daily.requests + 1`,
      [userId],
    );
  }
}

async function markAlerted70(userId: string, action: WebMcpAction): Promise<void> {
  await ensureWebMcpUsageTable();
  const pool = getPool();
  await pool.query(
    `UPDATE webmcp_usage_daily
     SET alerted_70 = TRUE, updated_at = NOW()
     WHERE user_id = $1 AND date = CURRENT_DATE AND action = $2`,
    [userId, action],
  );
}

async function getGlobalAgentUsageForToday(action: WebMcpAction): Promise<number> {
  await ensureWebMcpUsageTable();
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(agent_requests), 0) AS used
     FROM webmcp_usage_daily
     WHERE action = $1 AND date = CURRENT_DATE`,
    [action],
  );
  return Number(rows[0]?.used || 0);
}

function quotaForAction(action: WebMcpAction, tier: CanonicalTier, isAgent: boolean): TierQuota {
  return isAgent ? WEBMCP_AGENT_QUOTAS[action][tier] : WEBMCP_HUMAN_QUOTAS[action][tier];
}

async function enforceWebMcpQuota(
  userId: string,
  tier: CanonicalTier,
  action: WebMcpAction,
  detection: AgentDetection,
): Promise<
  | {
    ok: true;
    isAgent: boolean;
    dailyUsed: number;
    monthlyUsed: number;
    dailyLimit: number;
    monthlyLimit: number;
  }
  | {
    ok: false;
    status: number;
    code: string;
    message: string;
    isAgent: boolean;
    dailyUsed: number;
    monthlyUsed: number;
    dailyLimit: number;
    monthlyLimit: number;
  }
> {
  const isAgent = detection.isAgent;
  const quota = quotaForAction(action, tier, isAgent);

  if (quota.daily <= 0 || quota.monthly <= 0) {
    return {
      ok: false,
      status: 403,
      code: 'FEATURE_NOT_AVAILABLE',
      message: `Your ${tier} plan does not include this WebMCP action.`,
      isAgent,
      dailyUsed: 0,
      monthlyUsed: 0,
      dailyLimit: quota.daily,
      monthlyLimit: quota.monthly,
    };
  }

  const usage = await getUsageRow(userId, action);
  const dailyUsed = isAgent ? usage.agent_requests : usage.human_requests;
  let monthlyUsed = await getMonthlyWebMcpUsage(userId, action, isAgent ? 'agent' : 'human');

  if (!isAgent && action === 'audit') {
    monthlyUsed = await getMonthlyHumanAuditUsage(userId);
  }

  if (dailyUsed >= quota.daily || monthlyUsed >= quota.monthly) {
    return {
      ok: false,
      status: 429,
      code: 'WEBMCP_QUOTA_EXCEEDED',
      message: 'Quota exceeded for this session. Upgrade or try again later.',
      isAgent,
      dailyUsed,
      monthlyUsed,
      dailyLimit: quota.daily,
      monthlyLimit: quota.monthly,
    };
  }

  if (isAgent) {
    const globalUsed = await getGlobalAgentUsageForToday(action);
    const threshold = WEBMCP_COST_SPIKE_THRESHOLDS[action];
    if (threshold > 0 && globalUsed >= threshold) {
      return {
        ok: false,
        status: 503,
        code: 'WEBMCP_CIRCUIT_OPEN',
        message: 'Agent traffic circuit breaker is active due to cost spike threshold.',
        isAgent,
        dailyUsed,
        monthlyUsed,
        dailyLimit: quota.daily,
        monthlyLimit: quota.monthly,
      };
    }
  }

  const postIncrementDaily = dailyUsed + 1;
  const shouldAlert70 =
    isAgent &&
    !usage.alerted_70 &&
    quota.daily > 0 &&
    postIncrementDaily >= Math.ceil(quota.daily * 0.7);

  await incrementWebMcpUsage(userId, action, isAgent);

  if (shouldAlert70) {
    await markAlerted70(userId, action);
    await sendAlert(userId, {
      type: 'opportunity',
      title: 'WebMCP agent quota reached 70% daily threshold',
      body: `Action ${action} reached ${postIncrementDaily}/${quota.daily} requests today from agent traffic.`,
      metadata: {
        source: 'webmcp',
        action,
        quota_daily: quota.daily,
        used_today: postIncrementDaily,
      },
    }).catch((err: any) => {
      console.warn('[webmcp] 70% alert dispatch failed:', err?.message || err);
    });
  }

  return {
    ok: true,
    isAgent,
    dailyUsed: postIncrementDaily,
    monthlyUsed: monthlyUsed + 1,
    dailyLimit: quota.daily,
    monthlyLimit: quota.monthly,
  };
}

async function resolveGithubAccessContext(userId: string, workspaceId: string): Promise<
  | { token: string; source: 'github_app' | 'oauth' }
  | null
> {
  if (isGitHubAppConfigured()) {
    const installation =
      (workspaceId ? await getInstallationForWorkspace(workspaceId) : null) ||
      (await getInstallationForUser(userId));

    if (installation?.installation_id) {
      const token = await getInstallationToken(Number(installation.installation_id));
      return { token, source: 'github_app' };
    }
  }

  const fallback = await getVcsToken(userId, 'github' as VcsProvider);
  if (!fallback?.encrypted) return null;
  return { token: decryptVcsToken(fallback.encrypted), source: 'oauth' };
}

async function assertGithubRepoAccess(token: string, owner: string, repo: string): Promise<{ defaultBranch: string }> {
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AiVIS Cite Ledger-WebMCP/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (response.status === 404 || response.status === 403) {
    throw new Error('No access to this repository');
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`GitHub repo access check failed: ${response.status} ${body.slice(0, 120)}`);
  }

  const payload = await response.json() as any;
  return { defaultBranch: String(payload?.default_branch || 'main') };
}

// ── Auth rate limiting (mirrors mcpServer.ts pattern) ────────────────────────

const failedAuthAttempts = new Map<string, { count: number; firstAt: number; lastAt: number }>();
const RATE_WINDOW_MS = 60_000;
const MAX_FAILURES = 10;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

function recordAuthFailure(ip: string) {
  const now = new Date().getTime();
  const entry = failedAuthAttempts.get(ip);
  if (!entry) {
    failedAuthAttempts.set(ip, { count: 1, firstAt: now, lastAt: now });
    return;
  }
  if (now - entry.firstAt > RATE_WINDOW_MS) {
    failedAuthAttempts.set(ip, { count: 1, firstAt: now, lastAt: now });
    return;
  }
  entry.count++;
  entry.lastAt = now;
}

function checkAuthRateLimit(ip: string): { blocked: boolean; retryAfterSeconds: number } {
  const entry = failedAuthAttempts.get(ip);
  if (!entry) return { blocked: false, retryAfterSeconds: 0 };
  const now = new Date().getTime();
  if (now - entry.firstAt > RATE_WINDOW_MS) return { blocked: false, retryAfterSeconds: 0 };
  if (entry.count < MAX_FAILURES) return { blocked: false, retryAfterSeconds: 0 };
  const backoff = Math.min(BASE_BACKOFF_MS * 2 ** (entry.count - MAX_FAILURES), MAX_BACKOFF_MS);
  return { blocked: true, retryAfterSeconds: Math.ceil(backoff / 1000) };
}

// Periodic cleanup to prevent memory leak from abandoned entries
setInterval(() => {
  const now = new Date().getTime();
  for (const [ip, entry] of failedAuthAttempts) {
    if (now - entry.firstAt > RATE_WINDOW_MS * 2) failedAuthAttempts.delete(ip);
  }
}, RATE_WINDOW_MS).unref();

// ── Types ────────────────────────────────────────────────────────────────────

interface WebMcpTool {
  name: string;
  description: string;
  phase: 1 | 2 | 3;
  minimumTier: CanonicalTier;
  inputSchema: Record<string, unknown>;
  outputDescription: string;
}

type ToolExecutor = (
  params: Record<string, any>,
  userId: string,
  workspaceId: string,
  tier: CanonicalTier,
) => Promise<Record<string, any>>;

// ── Auth (shared pattern with MCP) ───────────────────────────────────────────

async function webMcpAuth(req: Request, res: Response, next: NextFunction) {
  const clientIp = String(req.ip || (req.socket as any)?.remoteAddress || '');
  const rateLimitCheck = checkAuthRateLimit(clientIp);
  if (rateLimitCheck.blocked) {
    return res.status(429).json({
      error: 'Too many failed auth attempts. Please try again later.',
      retryAfterSeconds: rateLimitCheck.retryAfterSeconds,
    });
  }

  const token = getRequestAuthToken(req);
  if (!token) {
    recordAuthFailure(clientIp);
    return res.status(401).json({ error: 'Missing Authorization header. Use Bearer avis_* or avist_*' });
  }
  const pool = getPool();

  if (token.startsWith('avis_')) {
    const result = await validateApiKey(token);
    if (!result.ok) {
      recordAuthFailure(clientIp);
      return res.status(result.reason === 'tier_blocked' ? 403 : 401).json({ error: result.reason === 'tier_blocked' ? 'Your plan does not include API access. Upgrade to Alignment or higher.' : 'Invalid API key', code: result.reason });
    }
    (req as any).mcpUserId = result.userId;
    (req as any).mcpWorkspaceId = result.workspaceId;
    (req as any).mcpScopes = result.scopes;

    const { rows } = await pool.query(`SELECT tier FROM users WHERE id = $1`, [result.userId]);
    (req as any).mcpTier = uiTierFromCanonical((rows[0]?.tier || 'observer') as CanonicalTier | LegacyTier);
    return next();
  }

  if (token.startsWith('avist_')) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const { rows } = await pool.query(
      `SELECT user_id, scopes, expires_at, revoked FROM oauth_tokens WHERE token_hash = $1`,
      [tokenHash],
    );
    if (!rows.length || rows[0].revoked || new Date(rows[0].expires_at) < new Date()) {
      recordAuthFailure(clientIp);
      return res.status(401).json({ error: 'Invalid or expired OAuth token' });
    }

    const { rows: userRows } = await pool.query(`SELECT tier FROM users WHERE id = $1`, [rows[0].user_id]);
    const tier = uiTierFromCanonical((userRows[0]?.tier || 'observer') as CanonicalTier | LegacyTier);
    if (!TIER_LIMITS[tier]?.hasApiAccess) {
      return res.status(403).json({ error: 'Your plan does not include API access. Upgrade to Alignment or higher.' });
    }

    const scopes: string[] = typeof rows[0].scopes === 'string' ? JSON.parse(rows[0].scopes) : rows[0].scopes;
    (req as any).mcpUserId = rows[0].user_id;
    (req as any).mcpScopes = scopes;
    (req as any).mcpTier = tier;

    const { rows: wsRows } = await pool.query(
      `SELECT w.id FROM workspaces w
        JOIN workspace_members wm ON wm.workspace_id = w.id
        WHERE wm.user_id = $1
        ORDER BY w.is_default DESC, w.created_at ASC
        LIMIT 1`,
      [rows[0].user_id],
    );
    if (wsRows[0]?.id) {
      (req as any).mcpWorkspaceId = wsRows[0].id;
    } else {
      const ctx = await ensureDefaultWorkspaceForUser(rows[0].user_id);
      (req as any).mcpWorkspaceId = ctx.workspaceId;
    }
    return next();
  }

  try {
    const decoded = verifyUserToken(token);
    const user = await getUserById(decoded.userId);
    if (!user) {
      recordAuthFailure(clientIp);
      return res.status(401).json({ error: 'User not found for JWT' });
    }

    const effectiveTier = await enforceEffectiveTier(user);
    const tier = uiTierFromCanonical((effectiveTier || 'observer') as CanonicalTier | LegacyTier);
    if (!TIER_LIMITS[tier]?.hasApiAccess) {
      return res.status(403).json({ error: 'Your plan does not include API access. Upgrade to Alignment or higher.' });
    }

    (req as any).mcpUserId = user.id;
    (req as any).mcpScopes = ['read:audits', 'write:audits', 'read:analytics', 'read:competitors'];
    (req as any).mcpTier = tier;

    const { rows: wsRows } = await pool.query(
      `SELECT w.id FROM workspaces w
        JOIN workspace_members wm ON wm.workspace_id = w.id
        WHERE wm.user_id = $1
        ORDER BY w.is_default DESC, w.created_at ASC
        LIMIT 1`,
      [user.id],
    );
    if (wsRows[0]?.id) {
      (req as any).mcpWorkspaceId = wsRows[0].id;
    } else {
      const ctx = await ensureDefaultWorkspaceForUser(user.id, user.name || user.email);
      (req as any).mcpWorkspaceId = ctx.workspaceId;
    }

    return next();
  } catch {
    recordAuthFailure(clientIp);
    return res.status(401).json({ error: 'Token must start with avis_ (API key), avist_ (OAuth token), or be a valid session JWT' });
  }
}

async function resolveRequestedWorkspaceForUser(
  userId: string,
  currentWorkspaceId: string | undefined,
  requestedWorkspaceId: unknown,
): Promise<string> {
  const requested = String(requestedWorkspaceId || '').trim();
  if (!requested) {
    if (!currentWorkspaceId) {
      throw new Error('No workspace context available for this request');
    }
    return currentWorkspaceId;
  }

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT w.id
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE w.id = $1 AND wm.user_id = $2
     LIMIT 1`,
    [requested, userId],
  );

  if (!rows.length) {
    throw new Error('Requested workspace is not accessible for this user');
  }

  return requested;
}

// ── Tool registry ────────────────────────────────────────────────────────────

const TOOLS: WebMcpTool[] = [
  // ── Phase 1 ──
  {
    name: 'scan_url',
    description:
      'Run an AI visibility audit on a public URL. Returns audit ID, visibility score, category scores, status, and report URL. Use this as the primary entry point for any visibility analysis.',
    phase: 1,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public URL to audit' },
        project_id: { type: 'string', description: 'Workspace ID to scope the audit (optional)' },
        scan_mode: {
          type: 'string',
          enum: ['standard', 'force_refresh'],
          description: 'standard uses cache; force_refresh bypasses it (alignment+ only)',
        },
        findability_goals: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target topics or entities to evaluate against (optional)',
        },
      },
      required: ['url'],
    },
    outputDescription:
      'audit_id, visibility_score, category_scores, status, report_url, triple_check_enabled, model_count',
  },
  {
    name: 'get_audit_report',
    description:
      'Retrieve the full evidence-backed audit report for a completed audit. Includes visibility score, category grades, recommendations with evidence IDs, content analysis, AI platform scores, keyword intelligence, and timestamped metadata.',
    phase: 1,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'UUID of the audit to retrieve' },
      },
      required: ['audit_id'],
    },
    outputDescription:
      'Full dual-layer; AI + Python systematic analysis report with visibility_score, category_grades, recommendations, content_analysis, ai_platform_scores, keyword_intelligence, technical_signals, schema_markup, evidence_manifest, triple_check_summary, analyzed_at',
  },
  {
    name: 'export_report',
    description:
      'Export an audit report in the specified format. JSON returns the full structured payload. CSV returns tabular recommendation and score data.',
    phase: 1,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'UUID of the audit to export' },
        format: {
          type: 'string',
          enum: ['json', 'csv'],
          description: 'Export format (default: json)',
        },
      },
      required: ['audit_id'],
    },
    outputDescription: 'Structured export payload or CSV text with report metadata, scores, and recommendations',
  },

  // ── Phase 2 ──
  {
    name: 'reanalyze_url',
    description:
      'Re-run an audit on a URL, bypassing any cached result. If previous_audit_id is provided, the response includes a delta comparison showing score changes and category movement.',
    phase: 2,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public URL to re-audit' },
        previous_audit_id: {
          type: 'string',
          description: 'Prior audit ID for delta comparison (optional)',
        },
      },
      required: ['url'],
    },
    outputDescription:
      'New audit_id, visibility_score, status, plus delta object (score_change, category_changes) if previous_audit_id was provided',
  },
  {
    name: 'get_visibility_history',
    description:
      'Retrieve the audit timeline and score trend for a URL or project. Returns chronological score history, category trends, and any detected score drops.',
    phase: 2,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Filter history to this URL (optional)' },
        project_id: { type: 'string', description: 'Filter history to this workspace (optional)' },
        days: { type: 'number', description: 'Lookback window in days (1-365, default 90)' },
      },
    },
    outputDescription:
      'Audit timeline with score_history, category_trends, summary (total, avg, best, worst), drop_alerts',
  },
  {
    name: 'compare_competitors',
    description:
      'Compare a primary URL against tracked competitors. Returns category-level deltas, gap analysis, largest opportunity areas, and prioritized recommendations.',
    phase: 2,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        primary_url: { type: 'string', description: 'Your URL to compare from' },
        competitor_urls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific competitor URLs to compare (optional - defaults to all tracked competitors)',
        },
      },
      required: ['primary_url'],
    },
    outputDescription:
      'your_url, your_score, competitors array with scores and gaps, category_comparison, opportunities, your_advantages',
  },

  // ── Phase 3 ──
  {
    name: 'run_citation_test',
    description:
      'Test whether a URL is cited by AI answer engines. Runs queries across platforms (ChatGPT, Perplexity, Claude, Google AI) and returns a citation presence matrix with evidence.',
    phase: 3,
    // Citation testing starts at Alignment (owner rule, 17 Dec 2026).
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Brand URL to test citation presence for' },
        platforms: {
          type: 'array',
          items: { type: 'string', enum: ['chatgpt', 'perplexity', 'claude', 'google_ai'] },
          description: 'Platforms to test (default: all four)',
        },
        queries: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific queries to test. If omitted, generate queries automatically.',
        },
      },
      required: ['url'],
    },
    outputDescription:
      'test_id, status, citation results per platform, mention_rate, query evidence, platform matrix',
  },
  {
    name: 'create_remediation_plan',
    description:
      'Generate an ordered implementation plan from audit findings. Tasks are grouped by likely impact and scored by difficulty. Optionally constrain to a target score or specific focus areas.',
    phase: 3,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'UUID of the audit to base the plan on' },
        target_score: {
          type: 'number',
          description: 'Desired visibility score to reach (optional, 0-100)',
        },
        constraints: {
          type: 'array',
          items: { type: 'string' },
          description: 'Focus areas or constraints, e.g. ["schema_markup", "content_depth"] (optional)',
        },
      },
      required: ['audit_id'],
    },
    outputDescription:
      'Ordered task list grouped by impact tier (high/medium/low), each with title, category, difficulty, implementation guidance, projected score lift, and evidence IDs',
  },

  // ── Supporting ──
  {
    name: 'get_methodology',
    description:
      'Retrieve AiVIS Cite Ledger scoring methodology, including category weights, grading logic, and interpretation notes. Optionally filter to a specific category.',
    phase: 1,
    minimumTier: 'observer',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Specific category to describe (optional)',
        },
      },
    },
    outputDescription: 'Scoring categories, weights, grade thresholds, interpretation guidance',
  },
  {
    name: 'list_projects',
    description: 'List workspaces (projects) the authenticated user belongs to, with metadata and audit counts.',
    phase: 1,
    minimumTier: 'alignment',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    outputDescription: 'Array of project objects with id, name, is_default, member_count, audit_count',
  },
];

// ── Tool executors ───────────────────────────────────────────────────────────

const executors: Record<string, ToolExecutor> = {
  // ── Phase 1 ──

  async scan_url(params, userId, workspaceId, tier) {
    const normalized = normalizePublicHttpUrl(String(params.url));
    if (!normalized.ok) throw new Error(normalized.error);
    if (isPrivateOrLocalHost(new URL(normalized.url).hostname)) {
      throw new Error('Private and localhost URLs are not allowed');
    }

    const pool = getPool();
    const auditId = crypto.randomUUID();
    const forceRefresh = params.scan_mode === 'force_refresh';
    const targetWs = await resolveRequestedWorkspaceForUser(
      userId,
      workspaceId,
      params.project_id,
    );

    await pool.query(
      `INSERT INTO audits (id, user_id, workspace_id, url, status, goal, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW()) ON CONFLICT DO NOTHING`,
      [auditId, userId, targetWs, normalized.url, 'queued', null],
    );

    // Fire off background processing
    processQueuedAudit(auditId, userId, targetWs, normalized.url).catch((err) => {
      console.error(`[webmcp] Background scan_url ${auditId} failed:`, err?.message);
    });

    return {
      audit_id: auditId,
      url: normalized.url,
      status: 'queued',
      status_endpoint: `/api/mcp/async/${auditId}/status`,
      report_url: `/api/webmcp/tools/get_audit_report`,
      estimated_wait_seconds: 30,
      queued_at: new Date().toISOString(),
    };
  },

  async get_audit_report(params, userId, workspaceId) {
    if (!params.audit_id) throw new Error('audit_id is required');
    const pool = getPool();

    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [params.audit_id, userId, workspaceId],
    );
    if (!rows.length) throw new Error('Audit not found');

    const audit = rows[0];
    const r = audit.result || {};

    return {
      audit_id: audit.id,
      url: audit.url,
      analyzed_at: audit.created_at,
      visibility_score: audit.visibility_score,
      category_grades: r.category_grades || [],
      ai_platform_scores: r.ai_platform_scores || {},
      recommendations: r.recommendations || [],
      content_analysis: r.content_analysis || {},
      keyword_intelligence: r.keyword_intelligence || [],
      technical_signals: r.technical_signals || {},
      schema_markup: r.schema_markup || {},
      evidence_manifest: r.evidence_manifest || {},
      triple_check_enabled: r.triple_check_enabled || false,
      model_count: r.model_count || 1,
      triple_check_summary: r.triple_check_summary || null,
      summary: r.summary || '',
      key_takeaways: r.key_takeaways || [],
      exports_available: ['json', 'csv'],
    };
  },

  async export_report(params, userId, workspaceId) {
    if (!params.audit_id) throw new Error('audit_id is required');
    const format = (params.format || 'json').toLowerCase();
    if (format !== 'json' && format !== 'csv') throw new Error('format must be json or csv');

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [params.audit_id, userId, workspaceId],
    );
    if (!rows.length) throw new Error('Audit not found');

    const audit = rows[0];
    const r = audit.result || {};

    if (format === 'json') {
      return {
        format: 'json',
        export_timestamp: new Date().toISOString(),
        audit_id: audit.id,
        url: audit.url,
        analyzed_at: audit.created_at,
        visibility_score: audit.visibility_score,
        category_grades: r.category_grades || [],
        ai_platform_scores: r.ai_platform_scores || {},
        recommendations: r.recommendations || [],
        content_analysis: r.content_analysis || {},
        keyword_intelligence: r.keyword_intelligence || [],
        technical_signals: r.technical_signals || {},
        schema_markup: r.schema_markup || {},
        evidence_manifest: r.evidence_manifest || {},
        summary: r.summary || '',
        goal_alignment: r.goal_alignment || null,
      };
    }

    // CSV: tabular recommendations + category scores
    const recs: any[] = r.recommendations || [];
    const grades: any[] = r.category_grades || [];
    const lines: string[] = [
      `"AiVIS Cite Ledger Audit Export"`,
      `"URL","${escapeCsv(audit.url)}"`,
      `"Analyzed","${escapeCsv(String(audit.created_at))}"`,
      `"Visibility Score","${audit.visibility_score}"`,
      ``,
      `"Category","Grade","Score","Summary"`,
      ...grades.map((g: any) => `"${escapeCsv(g.label)}","${g.grade}","${g.score}","${escapeCsv(g.summary)}"`),
      ``,
      `"Priority","Category","Title","Description","Difficulty","Impact"`,
      ...recs.map(
        (rec: any) =>
          `"${rec.priority}","${escapeCsv(rec.category)}","${escapeCsv(rec.title)}","${escapeCsv(rec.description)}","${rec.difficulty}","${escapeCsv(rec.impact)}"`,
      ),
    ];

    return {
      format: 'csv',
      export_timestamp: new Date().toISOString(),
      audit_id: audit.id,
      filename: `aivis-audit-${audit.id.slice(0, 8)}.csv`,
      content: lines.join('\n'),
    };
  },

  // ── Phase 2 ──

  async reanalyze_url(params, userId, workspaceId) {
    const normalized = normalizePublicHttpUrl(String(params.url));
    if (!normalized.ok) throw new Error(normalized.error);
    if (isPrivateOrLocalHost(new URL(normalized.url).hostname)) {
      throw new Error('Private and localhost URLs are not allowed');
    }

    const pool = getPool();
    const auditId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO audits (id, user_id, workspace_id, url, status, created_at)
       VALUES ($1, $2, $3, $4, 'queued', NOW()) ON CONFLICT DO NOTHING`,
      [auditId, userId, workspaceId, normalized.url],
    );

    // Fire off background processing
    processQueuedAudit(auditId, userId, workspaceId, normalized.url).catch((err) => {
      console.error(`[webmcp] Background reanalyze_url ${auditId} failed:`, err?.message);
    });

    const result: Record<string, any> = {
      audit_id: auditId,
      url: normalized.url,
      status: 'queued',
      status_endpoint: `/api/mcp/async/${auditId}/status`,
      estimated_wait_seconds: 30,
      queued_at: new Date().toISOString(),
    };

    // If a previous audit was referenced, prepare delta context
    if (params.previous_audit_id) {
      const { rows: prior } = await pool.query(
        `SELECT id, visibility_score, result, created_at FROM audits
         WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
        [params.previous_audit_id, userId, workspaceId],
      );
      if (prior.length) {
        result.previous = {
          audit_id: prior[0].id,
          visibility_score: prior[0].visibility_score,
          analyzed_at: prior[0].created_at,
        };
        result.delta_available = true;
        result.delta_note =
          'Once the new audit completes, call get_audit_report for both audit IDs to compute category-level deltas.';
      }
    }

    return result;
  },

  async get_visibility_history(params, userId, workspaceId) {
    const days = Math.min(Math.max(parseInt(params.days) || 90, 1), 365);
    const pool = getPool();
    const targetWs = await resolveRequestedWorkspaceForUser(
      userId,
      workspaceId,
      params.project_id,
    );

    let query = `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE user_id = $1 AND workspace_id = $2 AND created_at >= NOW() - INTERVAL '1 day' * $3`;
    const qParams: any[] = [userId, targetWs, days];

    if (params.url) {
      const normalized = normalizePublicHttpUrl(String(params.url));
      if (normalized.ok) {
        query += ` AND (url = $4 OR lower(regexp_replace(url, '/+$', '')) = lower(regexp_replace($4, '/+$', '')))`;
        qParams.push(normalized.url);
      }
    }
    query += ` ORDER BY created_at DESC`;

    const { rows } = await pool.query(query, qParams);

    // Build score history timeline
    const timeline = rows.map((r: any) => ({
      audit_id: r.id,
      url: r.url,
      visibility_score: r.visibility_score,
      analyzed_at: r.created_at,
      category_grades: r.result?.category_grades?.map((g: any) => ({
        label: g.label,
        grade: g.grade,
        score: g.score,
      })) || [],
    }));

    // Detect score drops (>5 point decline between consecutive audits for same URL)
    const dropAlerts: any[] = [];
    const byUrl: Record<string, any[]> = {};
    for (const entry of timeline) {
      if (!byUrl[entry.url]) byUrl[entry.url] = [];
      byUrl[entry.url].push(entry);
    }
    for (const [url, entries] of Object.entries(byUrl)) {
      for (let i = 0; i < entries.length - 1; i++) {
        const delta = entries[i].visibility_score - entries[i + 1].visibility_score;
        if (delta < -5) {
          dropAlerts.push({
            url,
            from_score: entries[i + 1].visibility_score,
            to_score: entries[i].visibility_score,
            change: delta,
            detected_at: entries[i].analyzed_at,
          });
        }
      }
    }

    const flat = rows.map((r: any) => Number(r.visibility_score)).filter(Number.isFinite);

    return {
      timeline,
      summary: {
        total_audits: rows.length,
        avg_score: flat.length ? Math.round(flat.reduce((a: number, b: number) => a + b, 0) / flat.length) : 0,
        best: flat.length ? Math.max(...flat) : 0,
        worst: flat.length ? Math.min(...flat) : 0,
      },
      drop_alerts: dropAlerts,
      period_days: days,
    };
  },

  async compare_competitors(params, userId, workspaceId) {
    const normalized = normalizePublicHttpUrl(String(params.primary_url));
    if (!normalized.ok) throw new Error(normalized.error);

    const pool = getPool();

    // Get your latest audit
    const { rows: yourAudits } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE user_id = $1
         AND (url = $2 OR lower(regexp_replace(url, '/+$', '')) = lower(regexp_replace($2, '/+$', '')))
       ORDER BY created_at DESC LIMIT 1`,
      [userId, normalized.url],
    );
    if (!yourAudits.length) throw new Error('No audit found for this URL. Run scan_url first.');

    const yourAudit = yourAudits[0];
    const yourResult = yourAudit.result || {};

    // Get competitors
    let compQuery = `SELECT ct.id, ct.competitor_url, ct.nickname, ct.latest_score, a.result as analysis
       FROM competitor_tracking ct
       LEFT JOIN audits a ON ct.latest_audit_id = a.id
       WHERE ct.user_id = $1`;
    const compParams: any[] = [userId];

    if (params.competitor_urls?.length) {
      const safeUrls = (params.competitor_urls as string[]).slice(0, 20);
      const placeholders = safeUrls.map((_: any, i: number) => `$${i + 2}`).join(', ');
      compQuery += ` AND ct.competitor_url IN (${placeholders})`;
      compParams.push(...safeUrls);
    }

    const { rows: competitors } = await pool.query(compQuery, compParams);

    const competitorData = competitors.map((c: any) => ({
      url: c.competitor_url,
      nickname: c.nickname,
      score: c.latest_score || 0,
      gap: (c.latest_score || 0) - (yourAudit.visibility_score || 0),
    }));

    // Category comparison
    const yourCategories: any[] = yourResult.category_grades || [];
    const categoryComparison = yourCategories.map((cat: any) => {
      const compScores: Record<string, number> = {};
      for (const comp of competitors) {
        const compGrades: any[] = comp.analysis?.category_grades || [];
        const match = compGrades.find((g: any) => g.label === cat.label);
        compScores[comp.competitor_url] = match?.score ?? 0;
      }
      return { category: cat.label, your_score: cat.score, competitor_scores: compScores };
    });

    // Identify opportunities (categories where competitors outscore you)
    const opportunities: any[] = [];
    const advantages: any[] = [];
    for (const cat of categoryComparison) {
      const compAvg =
        Object.values(cat.competitor_scores).length > 0
          ? Object.values(cat.competitor_scores).reduce((a, b) => a + b, 0) / Object.values(cat.competitor_scores).length
          : 0;
      if (compAvg > cat.your_score + 5) {
        opportunities.push({ category: cat.category, your_score: cat.your_score, competitor_avg: Math.round(compAvg), gap: Math.round(compAvg - cat.your_score) });
      } else if (cat.your_score > compAvg + 5) {
        advantages.push({ category: cat.category, your_score: cat.your_score, competitor_avg: Math.round(compAvg), lead: Math.round(cat.your_score - compAvg) });
      }
    }

    return {
      your_url: yourAudit.url,
      your_score: yourAudit.visibility_score,
      competitors: competitorData,
      category_comparison: categoryComparison,
      opportunities,
      your_advantages: advantages,
    };
  },

  // ── Phase 3 ──

  async run_citation_test(params, userId, workspaceId) {
    const normalized = normalizePublicHttpUrl(String(params.url));
    if (!normalized.ok) throw new Error(normalized.error);

    const platforms = params.platforms || ['chatgpt', 'perplexity', 'claude', 'google_ai'];
    const queries: string[] = params.queries || [];

    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) throw new Error(trialQuota.error);

    const pool = getPool();

    // If no queries provided, caller should generate them first - but we still accept empty
    // to allow the async test infrastructure to handle query generation
    const { rows: created } = await pool.query(
      `INSERT INTO citation_tests (user_id, url, queries, status)
       VALUES ($1, $2, $3, 'pending') RETURNING id`,
      [userId, normalized.url, JSON.stringify(queries)],
    );

    const testId = created[0].id;

    return {
      test_id: testId,
      url: normalized.url,
      status: 'pending',
      platforms,
      query_count: queries.length,
      status_endpoint: `/api/citations/test/${testId}`,
      message: queries.length
        ? 'Citation test started. Poll the status_endpoint for results.'
        : 'Citation test created. Provide queries via the citation test API to execute.',
    };
  },

  async create_remediation_plan(params, userId, workspaceId) {
    if (!params.audit_id) throw new Error('audit_id is required');

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [params.audit_id, userId, workspaceId],
    );
    if (!rows.length) throw new Error('Audit not found');

    const audit = rows[0];
    const r = audit.result || {};
    const recommendations: any[] = r.recommendations || [];
    const categoryGrades: any[] = r.category_grades || [];
    const targetScore = params.target_score ?? 100;

    // Build remediation tasks from recommendations, ordered by impact
    const priorityWeight: Record<string, number> = { high: 3, medium: 2, low: 1 };
    const difficultyWeight: Record<string, number> = { easy: 3, medium: 2, hard: 1 };

    // Filter by constraints if provided
    let filteredRecs = recommendations;
    if (params.constraints?.length) {
      const constraintSet = new Set(params.constraints.map((c: string) => c.toLowerCase()));
      filteredRecs = recommendations.filter(
        (rec: any) =>
          constraintSet.has(rec.category?.toLowerCase()) ||
          constraintSet.has(rec.scorefix_category?.toLowerCase()),
      );
      // If constraints filtered out everything, fall back to all
      if (!filteredRecs.length) filteredRecs = recommendations;
    }

    const tasks = filteredRecs
      .map((rec: any, idx: number) => ({
        order: idx + 1,
        title: rec.title,
        category: rec.category,
        priority: rec.priority,
        difficulty: rec.difficulty,
        impact_score: (priorityWeight[rec.priority] || 1) * (difficultyWeight[rec.difficulty] || 1),
        implementation: rec.implementation || rec.description,
        evidence_ids: rec.evidence_ids || [],
        projected_lift: rec.priority === 'high' ? '3-8 points' : rec.priority === 'medium' ? '1-4 points' : '0-2 points',
      }))
      .sort((a: any, b: any) => b.impact_score - a.impact_score)
      .map((t: any, i: number) => ({ ...t, order: i + 1 }));

    // Group by impact tier
    const high = tasks.filter((t: any) => t.priority === 'high');
    const medium = tasks.filter((t: any) => t.priority === 'medium');
    const low = tasks.filter((t: any) => t.priority === 'low');

    // Weakest categories
    const weakCategories = categoryGrades
      .filter((g: any) => g.score < 70)
      .sort((a: any, b: any) => a.score - b.score)
      .map((g: any) => ({ category: g.label, score: g.score, grade: g.grade }));

    return {
      audit_id: audit.id,
      url: audit.url,
      current_score: audit.visibility_score,
      target_score: targetScore,
      score_gap: Math.max(0, targetScore - (audit.visibility_score || 0)),
      total_tasks: tasks.length,
      impact_groups: {
        high: { count: high.length, tasks: high },
        medium: { count: medium.length, tasks: medium },
        low: { count: low.length, tasks: low },
      },
      weakest_categories: weakCategories,
      constraints_applied: params.constraints || [],
    };
  },

  // ── Supporting ──

  async get_methodology(params) {
    const METHODOLOGY = {
      version: '2.1',
      description:
        'AiVIS Cite Ledger scores evidence-backed AI citation readiness. The model separates retrieval authority and entity confidence from extraction quality, answer precision, citation behavior, query consistency, knowledge compression, semantic clarity, and replacement risk.',
      scoring_range: { min: 0, max: 100 },
      categories: [
        {
          key: 'content_quality',
          label: 'Content Quality & Answer Precision',
          weight: 0.25,
          description:
            'Evaluates topical authority, semantic richness, heading structure, direct-answer formatting, answer precision, and knowledge compression.',
          grades: { A: '90-100', B: '75-89', C: '60-74', D: '40-59', F: '0-39' },
        },
        {
          key: 'schema_structured_data',
          label: 'Schema & Structured Data',
          weight: 0.18,
          description:
            'JSON-LD presence (hard blocker if absent), schema type coverage, entity references, relationship completeness, syntax validity. Hard-blocker: 1 blocker caps composite at 79; 3+ at 59.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'entity_heading_signals',
          label: 'Entity & Heading Signals',
          weight: 0.14,
          description:
            'Single H1 (hard blocker if absent), H2 section structure, title-to-OG semantic consistency, entity declaration clarity.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'authority_eeat',
          label: 'Authority & E-E-A-T',
          weight: 0.12,
          description:
            'Knowledge Graph entity record, SERP organic presence, featured snippet or knowledge panel ownership, external citations on-page.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'meta_tags_open_graph',
          label: 'Meta Tags & Open Graph',
          weight: 0.10,
          description:
            'Title tag (hard blocker if missing), meta description, OG title, OG description, OG image, HTML lang attribute.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'content_depth',
          label: 'Content Depth',
          weight: 0.10,
          description:
            'Word count ≥ 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'crawlability_bot_access',
          label: 'Crawlability & Bot Access',
          weight: 0.08,
          description:
            'robots.txt accessible, AI crawlers not blocked (hard blocker if blocked), llms.txt advisory file.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'renderability_page_speed',
          label: 'Renderability & Page Speed',
          weight: 0.08,
          description:
            'Page load under 3 s, LCP under 2500 ms, images present, image alt text coverage ≥ 80%.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'citation_signal_quality',
          label: 'Citation Signal Quality',
          weight: 0.08,
          description:
            'Meta description length 25–160 chars, meta/OG description consistency, TL;DR positioned at top.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'indexability_link_graph',
          label: 'Indexability & Link Graph',
          weight: 0.06,
          description:
            'Canonical URL set, internal links present, external links present, XML sitemap accessible.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
        {
          key: 'security_trust_signals',
          label: 'Security & Trust Signals',
          weight: 0.06,
          description:
            'HTTPS canonical URL, language/hreflang targeting, zero evidence contradictions.',
          grades: { A: '85-100', B: '70-84', C: '50-69', D: '30-49', F: '0-29' },
        },
      ],
      diagnostic_dimensions: [
        { key: 'retrieval_authority', label: 'Retrieval Authority' },
        { key: 'entity_confidence', label: 'Entity Confidence' },
        { key: 'citation_frequency', label: 'Citation Frequency' },
        { key: 'answer_precision', label: 'Answer Precision' },
        { key: 'query_consistency', label: 'Query Consistency' },
        { key: 'knowledge_compression', label: 'Knowledge Compression' },
        { key: 'semantic_clarity', label: 'Semantic Clarity' },
        { key: 'competitive_replacement_risk', label: 'Competitive Replacement Risk' },
      ],
      enterprise_scale_note:
        'For large domains, a lower composite score can mean structural dilution or answer abstraction loss inside the tested query set, not low brand awareness. Authority and extractability should be interpreted as separate evidence dimensions.',
      interpretation: {
        '90-100': 'Excellent - strong evidence-backed citation readiness across tested dimensions.',
        '75-89': 'Strong - solid citation-readiness foundation with specific structural improvement opportunities.',
        '60-74': 'Mixed - baseline visibility exists, but semantic clarity, query consistency, or citation preference can improve.',
        '40-59': 'Below average - significant gaps in AI readability, extractability, answer precision, or citation matching.',
        '0-39': 'Critical citation-readiness gap - ledger evidence indicates weak extraction, citation, or entity resolution for the tested query set.',
      },
    };

    if (params.category) {
      const cat = METHODOLOGY.categories.find(
        (c) => c.key === params.category || c.label.toLowerCase().includes(String(params.category).toLowerCase()),
      );
      if (cat) return { category: cat, scoring_range: METHODOLOGY.scoring_range, interpretation: METHODOLOGY.interpretation };
      throw new Error(`Unknown category: ${params.category}. Available: ${METHODOLOGY.categories.map((c) => c.key).join(', ')}`);
    }

    return METHODOLOGY;
  },

  async list_projects(_params, userId) {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT w.id, w.name, w.is_default, w.created_at,
              (SELECT COUNT(*)::int FROM workspace_members wm WHERE wm.workspace_id = w.id) AS member_count,
              (SELECT COUNT(*)::int FROM audits a WHERE a.workspace_id = w.id) AS audit_count
       FROM workspaces w
       JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE wm.user_id = $1
       ORDER BY w.is_default DESC, w.created_at ASC`,
      [userId],
    );
    return { projects: rows };
  },
};

// ── CSV helper ───────────────────────────────────────────────────────────────

function escapeCsv(value: string): string {
  return String(value || '').replace(/"/g, '""');
}

// ── Routes ───────────────────────────────────────────────────────────────────

// Discovery: unauthenticated
router.get('/manifest', (_req: Request, res: Response) => {
  res.json({
    schema_version: '0.1.0',
    name: 'aivis',
    display_name: 'AiVIS Cite Ledger, AI visibility audit and fix platform',
    description:
      'Audit, measure, and improve how AI answer engines see your website. Structured tools for visibility scoring, citation testing, competitor comparison, and remediation planning.',
    logo_url: 'https://aivis.biz/icon-512.png',
    contact_email: 'support@aivis.biz',
    auth: {
      type: 'bearer',
      instructions:
        'Obtain an API key (avis_*) from your AiVIS Cite Ledger dashboard under Settings → API Keys, or use an OAuth token (avist_*).',
    },
    tools_endpoint: '/api/webmcp/tools',
    invoke_endpoint: '/api/webmcp/tools/{tool_name}',
    tools: TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    })),
  });
});

// Authenticated routes below
router.use('/tools', webMcpAuth);

router.post('/audit', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'alignment')) {
      return res.status(403).json({
        error: 'WebMCP audit requires Alignment tier or higher.',
        code: 'TIER_INSUFFICIENT',
      });
    }

    const url = String(req.body?.url || '').trim();
    const forceRefresh = Boolean(req.body?.forceRefresh);
    if (!url) {
      return res.status(400).json({ error: 'url is required' });
    }

    const quota = await enforceWebMcpQuota(userId, tier, 'audit', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        quota: {
          is_agent: quota.isAgent,
          daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
          monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
        },
      });
    }

    const result = await executors.scan_url(
      {
        url,
        scan_mode: forceRefresh ? 'force_refresh' : 'standard',
      },
      userId,
      workspaceId,
      tier,
    );

    return res.status(202).json({
      success: true,
      ...result,
      detection: { is_agent: detection.isAgent, reasons: detection.reasons },
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
    });
  } catch (err: any) {
    console.error('[webmcp] /audit failed:', err?.message || err);
    return res.status(500).json({ error: 'Audit failed' });
  }
});

router.post('/create-pr', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'alignment')) {
      return res.status(403).json({
        error: 'Auto PR requires Alignment tier or higher.',
        code: 'TIER_INSUFFICIENT',
      });
    }

    const auditId = String(req.body?.auditId || '').trim();
    const repoOwner = String(req.body?.repoOwner || '').trim();
    const repoName = String(req.body?.repoName || '').trim();
    const branch = String(req.body?.branch || '').trim();

    if (!auditId || !repoOwner || !repoName) {
      return res.status(400).json({
        error: 'auditId, repoOwner, and repoName are required',
      });
    }

    const quota = await enforceWebMcpQuota(userId, tier, 'pr_creation', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        quota: {
          is_agent: quota.isAgent,
          daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
          monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
        },
      });
    }

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result
       FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3
       LIMIT 1`,
      [auditId, userId, workspaceId],
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Audit not found' });
    }

    const audit = rows[0];
    const auditResult = audit.result || {};
    const github = await resolveGithubAccessContext(userId, workspaceId);
    if (!github) {
      return res.status(400).json({
        error: 'GitHub is not connected. Connect GitHub OAuth or install the GitHub App first.',
        code: 'GITHUB_NOT_CONNECTED',
      });
    }

    const repoMeta = await assertGithubRepoAccess(github.token, repoOwner, repoName);
    const repoBranch = branch || repoMeta.defaultBranch || 'main';

    const encryptedToken = await getVcsToken(userId, 'github' as VcsProvider);
    const jobId = await submitAutoScoreFixJob({
      userId,
      workspaceId,
      auditId,
      targetUrl: String(audit.url || ''),
      vcsProvider: 'github',
      repoOwner,
      repoName,
      repoBranch,
      encryptedToken: encryptedToken?.encrypted || '',
      auditEvidence: {
        visibility_score: Number(audit.visibility_score || 0),
        recommendations: Array.isArray(auditResult.recommendations) ? auditResult.recommendations : [],
        technical_signals: auditResult.technical_signals || {},
        schema_markup: auditResult.schema_markup || {},
        content_analysis: auditResult.content_analysis || {},
      },
    });

    return res.status(202).json({
      success: true,
      job_id: jobId,
      status_endpoint: `/api/auto-score-fix/jobs/${jobId}`,
      source: github.source,
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
      message: 'Auto PR job queued. Poll status_endpoint for completion.',
    });
  } catch (err: any) {
    const message = String(err?.message || 'Failed to create PR');
    const status = /No access to this repository/i.test(message) ? 403 : 500;
    return res.status(status).json({ error: status === 403 ? 'No repository access' : 'Failed to create PR' });
  }
});

router.post('/github/issues/list', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'alignment')) {
      return res.status(403).json({ error: 'GitHub issue access requires Alignment tier or higher.' });
    }

    const repoOwner = String(req.body?.repoOwner || '').trim();
    const repoName = String(req.body?.repoName || '').trim();
    const state = String(req.body?.state || 'open').trim().toLowerCase();
    const perPage = Math.min(100, Math.max(1, Number(req.body?.perPage || 30)));

    if (!repoOwner || !repoName) {
      return res.status(400).json({ error: 'repoOwner and repoName are required' });
    }

    const quota = await enforceWebMcpQuota(userId, tier, 'issue_read', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
      });
    }

    const github = await resolveGithubAccessContext(userId, workspaceId);
    if (!github) {
      return res.status(400).json({ error: 'GitHub is not connected', code: 'GITHUB_NOT_CONNECTED' });
    }

    await assertGithubRepoAccess(github.token, repoOwner, repoName);
    const endpoint = `https://api.github.com/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/issues?state=${encodeURIComponent(state)}&per_page=${perPage}`;
    const response = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${github.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AiVIS Cite Ledger-WebMCP/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'Failed to fetch GitHub issues' });
    }

    const payload = await response.json() as any[];
    const issues = (Array.isArray(payload) ? payload : [])
      .filter((item) => !item?.pull_request)
      .map((item) => ({
        number: item.number,
        title: item.title,
        state: item.state,
        html_url: item.html_url,
        updated_at: item.updated_at,
        user: item.user?.login || null,
      }));

    return res.json({
      success: true,
      issues,
      count: issues.length,
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to list GitHub issues' });
  }
});

router.post('/github/issues/comment', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'alignment')) {
      return res.status(403).json({ error: 'GitHub issue comments require Alignment tier or higher.' });
    }

    const repoOwner = String(req.body?.repoOwner || '').trim();
    const repoName = String(req.body?.repoName || '').trim();
    const issueNumber = Number(req.body?.issueNumber || 0);
    const comment = String(req.body?.comment || '').trim();

    if (!repoOwner || !repoName || !Number.isFinite(issueNumber) || issueNumber <= 0 || !comment) {
      return res.status(400).json({
        error: 'repoOwner, repoName, issueNumber, and comment are required',
      });
    }

    const quota = await enforceWebMcpQuota(userId, tier, 'issue_comment', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
      });
    }

    const github = await resolveGithubAccessContext(userId, workspaceId);
    if (!github) {
      return res.status(400).json({ error: 'GitHub is not connected', code: 'GITHUB_NOT_CONNECTED' });
    }

    await assertGithubRepoAccess(github.token, repoOwner, repoName);

    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/issues/${issueNumber}/comments`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${github.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'AiVIS Cite Ledger-WebMCP/1.0',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: comment }),
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return res.status(502).json({ error: `Failed to add issue comment: ${body.slice(0, 180)}` });
    }

    const payload = await response.json() as any;
    return res.json({
      success: true,
      comment_id: payload?.id,
      html_url: payload?.html_url,
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
    });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to post GitHub comment' });
  }
});

router.post('/competitor-analysis', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'starter')) {
      return res.status(403).json({
        error: 'Competitor analysis requires Starter tier or higher.',
        code: 'TIER_INSUFFICIENT',
      });
    }

    const primaryUrl = String(req.body?.targetUrl || req.body?.primary_url || '').trim();
    if (!primaryUrl) {
      return res.status(400).json({ error: 'targetUrl is required' });
    }

    const competitorUrls: string[] | undefined = Array.isArray(req.body?.competitors)
      ? req.body.competitors.map((c: any) => String(c).trim()).filter(Boolean)
      : undefined;

    const quota = await enforceWebMcpQuota(userId, tier, 'competitor_analysis', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        quota: {
          is_agent: quota.isAgent,
          daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
          monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
        },
      });
    }

    const result = await executors.compare_competitors(
      { primary_url: primaryUrl, competitor_urls: competitorUrls },
      userId,
      workspaceId,
      tier,
    );

    return res.json({
      success: true,
      ...result,
      detection: { is_agent: detection.isAgent, reasons: detection.reasons },
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
    });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('No audit found')) {
      return res.status(404).json({ error: msg, code: 'NO_AUDIT_FOR_URL' });
    }
    console.error('[webmcp] /competitor-analysis failed:', msg);
    return res.status(500).json({ error: 'Competitor analysis failed' });
  }
});

router.post('/citation-test', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const workspaceId = String((req as any).mcpWorkspaceId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    if (!meetsMinimumTier(tier, 'alignment')) {
      return res.status(403).json({
        error: 'Citation testing requires the Alignment plan or higher.',
        code: 'TIER_INSUFFICIENT',
      });
    }

    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) {
      return res.status(402).json({
        error: trialQuota.error,
        code: trialQuota.code,
        used: trialQuota.usedTotal,
        used_this_week: trialQuota.usedThisWeek,
        limit: trialQuota.totalLimit,
        weekly_limit: trialQuota.weeklyLimit,
      });
    }

    const brandName = String(req.body?.brandName || '').trim();
    if (!brandName) {
      return res.status(400).json({ error: 'brandName is required' });
    }

    const queries: string[] = Array.isArray(req.body?.queries)
      ? req.body.queries.map((q: any) => String(q).trim()).filter(Boolean)
      : [];

    const quota = await enforceWebMcpQuota(userId, tier, 'citation_test', detection);
    if (!quota.ok) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        quota: {
          is_agent: quota.isAgent,
          daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
          monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
        },
      });
    }

    // Derive a URL from brandName for the executor (it expects a URL)
    const brandUrl = brandName.startsWith('http') ? brandName : `https://${brandName}`;
    const result = await executors.run_citation_test(
      { url: brandUrl, queries },
      userId,
      workspaceId,
      tier,
    );

    return res.json({
      success: true,
      brand_name: brandName,
      ...result,
      detection: { is_agent: detection.isAgent, reasons: detection.reasons },
      quota: {
        daily: { used: quota.dailyUsed, limit: quota.dailyLimit },
        monthly: { used: quota.monthlyUsed, limit: quota.monthlyLimit },
      },
    });
  } catch (err: any) {
    console.error('[webmcp] /citation-test failed:', err?.message || err);
    return res.status(500).json({ error: 'Citation test failed' });
  }
});

router.post('/connect-github', webMcpAuth, async (req: Request, res: Response) => {
  const redirect = String(req.body?.redirect || '/app').trim() || '/app';
  return res.json({
    success: true,
    authorization_url: `/api/auth/github/connect?redirect=${encodeURIComponent(redirect)}`,
    message: 'Open authorization_url in browser to complete GitHub OAuth consent.',
  });
});

// Read-only billing status — safe for agent consumption
router.get('/billing-status', webMcpAuth, async (req: Request, res: Response) => {
  try {
    await ensureWebMcpUsageTable();

    const userId = String((req as any).mcpUserId || '');
    const tier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const detection = detectAgentRequest(req);

    const pool = getPool();
    const { rows: usageRows } = await pool.query(
      `SELECT COALESCE(SUM(requests), 0) AS used_this_month
       FROM usage_daily
       WHERE user_id = $1
         AND date >= date_trunc('month', CURRENT_DATE)`,
      [userId],
    );
    const monthlyUsed = Number(usageRows[0]?.used_this_month || 0);

    const { rows: agentRows } = await pool.query(
      `SELECT action, SUM(agent_requests) AS agent_used, SUM(human_requests) AS human_used
       FROM webmcp_usage_daily
       WHERE user_id = $1 AND date >= date_trunc('month', CURRENT_DATE)
       GROUP BY action`,
      [userId],
    );

    const agentBreakdown: Record<string, { agent: number; human: number }> = {};
    for (const row of agentRows) {
      agentBreakdown[row.action] = {
        agent: Number(row.agent_used || 0),
        human: Number(row.human_used || 0),
      };
    }

    const TIER_MONTHLY_AUDIT_LIMITS: Record<string, number> = {
      observer: 3, starter: 15, alignment: 60, signal: 200, agency: 1500, scorefix: 250,
    };
    const monthlyLimit = TIER_MONTHLY_AUDIT_LIMITS[tier] ?? 0;
    const aiGeneration = getScoreFixAiGenerationReadiness();

    return res.json({
      success: true,
      tier,
      plan_display: tier.charAt(0).toUpperCase() + tier.slice(1),
      audits: {
        used_this_month: monthlyUsed,
        limit_this_month: monthlyLimit,
        remaining: Math.max(0, monthlyLimit - monthlyUsed),
        pct_used: monthlyLimit > 0 ? Math.round((monthlyUsed / monthlyLimit) * 100) : 0,
      },
      agent_usage_this_month: agentBreakdown,
      ai_generation: aiGeneration,
      upgrade_url: 'https://aivis.biz/pricing',
      detection: { is_agent: detection.isAgent, reasons: detection.reasons },
    });
  } catch (err: any) {
    console.error('[webmcp] /billing-status failed:', err?.message || err);
    return res.status(500).json({ error: 'Failed to retrieve billing status' });
  }
});

// Initiate a Stripe checkout session — returns URL for user to complete in browser
// Agents MUST surface this URL to the user; they must NOT complete payment autonomously.
router.post('/request-checkout', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).mcpUserId || '');
    const detection = detectAgentRequest(req);

    const plan = String(req.body?.plan || '').trim();
    const validPlans = ['starter', 'alignment', 'signal', 'agency'];
    if (!plan || !validPlans.includes(plan)) {
      return res.status(400).json({
        error: `plan is required and must be one of: ${validPlans.join(', ')}`,
      });
    }

    // Delegate to existing Stripe checkout endpoint via internal call
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT email FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    const email = rows[0]?.email || '';

    // Return a redirect URL — the user must complete payment themselves
    const checkoutUrl = `https://aivis.biz/pricing?plan=${encodeURIComponent(plan)}&prefill=${encodeURIComponent(email)}&source=agent`;

    return res.json({
      success: true,
      message: 'Surface checkout_url to the user. Payment must be completed by the user in their browser — agents cannot complete this step.',
      checkout_url: checkoutUrl,
      plan,
      user_action_required: true,
      detection: { is_agent: detection.isAgent, reasons: detection.reasons },
    });
  } catch (err: any) {
    console.error('[webmcp] /request-checkout failed:', err?.message || err);
    return res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// List tools (filtered by tier)
router.get('/tools', webMcpAuth, (req: Request, res: Response) => {
  const tier = (req as any).mcpTier as CanonicalTier;
  const available = TOOLS.filter((t) => meetsMinimumTier(tier, t.minimumTier));
  res.json({
    tools: available.map((t) => ({
      name: t.name,
      description: t.description,
      phase: t.phase,
      minimum_tier: t.minimumTier,
      input_schema: t.inputSchema,
      output_description: t.outputDescription,
    })),
    tier,
    total: available.length,
  });
});

// Invoke a tool
router.post('/tools/:toolName', webMcpAuth, async (req: Request, res: Response) => {
  try {
    const toolName = req.params.toolName as string;
    const tool = TOOLS.find((t) => t.name === toolName);
    if (!tool) return res.status(404).json({ error: `Unknown tool: ${toolName}` });

    const tier = (req as any).mcpTier as CanonicalTier;
    if (!meetsMinimumTier(tier, tool.minimumTier)) {
      return res.status(403).json({
        error: `Tool "${toolName}" requires ${tool.minimumTier} tier or higher. Current tier: ${tier}`,
      });
    }

    const executor = executors[toolName];
    if (!executor) return res.status(501).json({ error: `Tool ${toolName} has no executor` });

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const result = await executor(req.body || {}, userId, workspaceId, tier);

    return res.json({ tool: toolName, result });
  } catch (err: any) {
    return res.status(err.message?.includes('not found') ? 404 : 500).json({
      error: 'Request failed. Please try again.',
      tool: req.params.toolName,
    });
  }
});

export default router;

