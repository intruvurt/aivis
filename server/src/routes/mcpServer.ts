/**
 * MCP (Model Context Protocol) Server Endpoint
 *
 * Exposes AiVIS Cite Ledger audit and analytics tools to AI agents via MCP-style
 * JSON-RPC 2.0 over HTTP. Authentication via Bearer avis_* API key or
 * OAuth avist_* access token.
 *
 * Routes:
 *   GET  /api/mcp           - Server metadata and capabilities
 *   GET  /api/mcp/tools     - List available tools
 *   POST /api/mcp/call      - Execute a tool
 */
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
const uuidv4 = () => crypto.randomUUID();
import { getPool } from '../services/postgresql.js';
import { validateApiKey } from '../services/apiKeyService.js';
import { getRequestAuthToken } from '../lib/authSession.js';
import { normalizePublicHttpUrl, isPrivateOrLocalHost } from '../lib/urlSafety.js';
import { TIER_LIMITS, uiTierFromCanonical, meetsMinimumTier } from '@aivis/shared-types/server';
import { checkCitationTrialQuota } from '../services/citationTrialLimit.js';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import { verifyUserToken } from '../lib/utils/jwt.js';
import { getUserById } from '../models/User.js';
import { enforceEffectiveTier } from '../services/entitlementGuard.js';
import { processQueuedAudit } from '../services/mcpAuditProcessor.js';
import { ensureDefaultWorkspaceForUser } from '../services/tenantService.js';
import { computeCitationRankScore } from '../services/citationRankScoreService.js';
import { sendAiError } from '../utils/aiErrorResponse.js';
import {
  type McpExecutionEnvelope,
  verifyMcpExecutionEnvelope,
  claimMcpIdempotency,
  completeMcpIdempotency,
  failMcpIdempotency,
  buildQuotaSnapshotHash,
  getOrCreateTraceId,
  computeDeterministicHash,
} from '../services/controlPlane.js';
import { supervisorIntercept } from '../services/executionContract.js';
import {
  openAgentRequest,
  closeAgentRequest,
  listAgentRequests,
  getAgentRequestUsageSummary,
  getPlatformAgentRequestUsageSummary,
  type AgentRequestSource,
} from '../services/agentRequestLog.js';
import {
  checkMcpCredits,
  deductToolCredits,
  getMcpCreditSummary,
  getToolCreditCost,
} from '../services/mcpBillingService.js';
import { getScoreFixAiGenerationReadiness } from '../services/scoreFixReadiness.js';
import { generateFixPlan, submitAutoScoreFixJob } from '../services/autoScoreFixService.js';
import type { AutoScoreFixJobInput } from '../services/autoScoreFixService.js';
import { getInstallationForUser, getInstallationForWorkspace, listInstallationTree, isGitHubAppConfigured } from '../services/githubAppService.js';

const router = Router();

// ── Rate limiting for failed auth attempts ──────────────────────────────────

interface FailedAuthAttempt {
  count: number;
  resetAt: number;
}

const failedAuthAttempts = new Map<string, FailedAuthAttempt>();

// Prune expired entries every 10 minutes to prevent unbounded growth
setInterval(() => {
  const now = Date.now();
  for (const [key, attempt] of failedAuthAttempts) {
    if (attempt.resetAt < now) failedAuthAttempts.delete(key);
  }
}, 10 * 60 * 1000).unref();

type McpResponseStatus = 'success' | 'failed';

type McpResponseContextOptions = {
  status: McpResponseStatus;
  toolName?: string;
  canonicalToolName?: string;
  idempotencyKey?: string;
  errorCode?: string;
};

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function getRequestExecutionContext(req: Request): Record<string, any> {
  const context = (req.body || {}).execution_context || (req.body || {}).executionContext || {};
  return context && typeof context === 'object' && !Array.isArray(context) ? context : {};
}

function buildMcpResponseExecutionContext(req: Request, opts: McpResponseContextOptions) {
  const incomingContext = getRequestExecutionContext(req);
  const traceId = String((req as any).traceId || getOrCreateTraceId(req)).trim();
  const userId = (req as any).mcpUserId ? String((req as any).mcpUserId) : '';
  const workspaceId = (req as any).mcpWorkspaceId ? String((req as any).mcpWorkspaceId) : '';
  const idempotencyKey = firstString(
    opts.idempotencyKey,
    incomingContext.idempotency_key,
    incomingContext.idempotencyKey,
    req.headers['x-idempotency-key'],
  );
  const toolCallId = firstString(
    (req.body || {}).toolCallId,
    (req.body || {}).tool_call_id,
    incomingContext.toolCallId,
    incomingContext.tool_call_id,
    idempotencyKey,
    traceId,
  );
  const sessionId = firstString(
    (req.body || {}).sessionId,
    (req.body || {}).session_id,
    incomingContext.sessionId,
    incomingContext.session_id,
    workspaceId ? `workspace:${workspaceId}` : '',
    userId ? `user:${userId}` : '',
    `trace:${traceId}`,
  );
  const messages = Array.isArray((req.body || {}).messages)
    ? (req.body || {}).messages
    : Array.isArray(incomingContext.messages)
      ? incomingContext.messages
      : [];

  return {
    toolCallId,
    sessionId,
    messages,
    metadata: {
      source: 'aivis-cite-ledger',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      traceId,
      status: opts.status,
      tool: opts.toolName || firstString((req.body || {}).name, (req.body || {}).tool) || undefined,
      canonicalTool: opts.canonicalToolName,
      idempotencyKey: idempotencyKey || undefined,
      errorCode: opts.errorCode,
    },
  };
}

function withMcpExecutionContext<T extends Record<string, any>>(
  req: Request,
  payload: T,
  opts: McpResponseContextOptions,
): T & { execution_context: ReturnType<typeof buildMcpResponseExecutionContext> } {
  return {
    ...payload,
    execution_context: buildMcpResponseExecutionContext(req, opts),
  };
}

function mcpErrorPayload(
  req: Request,
  error: string,
  opts: Omit<McpResponseContextOptions, 'status'> & { code?: string; extra?: Record<string, unknown> } = {},
) {
  return withMcpExecutionContext(
    req,
    {
      error,
      ...(opts.code ? { code: opts.code } : {}),
      ...(opts.extra || {}),
      isError: true,
    },
    {
      status: 'failed',
      toolName: opts.toolName,
      canonicalToolName: opts.canonicalToolName,
      idempotencyKey: opts.idempotencyKey,
      errorCode: opts.code,
    },
  );
}

async function hasActiveAgentSuiteEntitlement(userId: string): Promise<boolean> {
  const pool = getPool();
  try {
    const { rows } = await pool.query(
      `SELECT 1
       FROM payments
       WHERE user_id = $1
         AND tier LIKE 'agent_suite_%'
         AND (
           status = 'completed'
           OR (
             subscription_status IN ('active', 'trialing')
             AND (current_period_end IS NULL OR current_period_end >= NOW())
           )
         )
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId],
    );
    return rows.length > 0;
  } catch (err) {
    console.warn('[mcp/auth] agent-suite entitlement lookup failed:', (err as Error).message);
    return false;
  }
}

async function resolveMcpEffectiveTier(userId: string, rawTier: string): Promise<{ tier: CanonicalTier; agentSuiteEntitled: boolean }> {
  const resolvedTier = uiTierFromCanonical((rawTier || 'observer') as CanonicalTier | LegacyTier);
  if (meetsMinimumTier(resolvedTier, MCP_BASE_TIER)) {
    return { tier: resolvedTier as CanonicalTier, agentSuiteEntitled: false };
  }

  const hasAgentSuite = await hasActiveAgentSuiteEntitlement(userId);
  if (hasAgentSuite) {
    return { tier: MCP_BASE_TIER, agentSuiteEntitled: true };
  }

  return { tier: resolvedTier as CanonicalTier, agentSuiteEntitled: false };
}

function recordAuthFailure(clientIp: string): void {
  const key = `failed_${clientIp}`;
  const now = new Date().getTime();
  const attempt = failedAuthAttempts.get(key);

  if (!attempt || now > attempt.resetAt) {
    failedAuthAttempts.set(key, { count: 1, resetAt: now + 60_000 });
  } else {
    attempt.count++;
  }
}

function checkAuthRateLimit(clientIp: string): { allowed: boolean; retryAfterMs: number } {
  const key = `failed_${clientIp}`;
  const attempt = failedAuthAttempts.get(key);
  const now = new Date().getTime();

  if (!attempt || now > attempt.resetAt) {
    return { allowed: true, retryAfterMs: 0 };
  }

  if (attempt.count > 10) {
    const waitMs = Math.min(attempt.count * 500, 30_000);
    return { allowed: false, retryAfterMs: waitMs };
  }

  return { allowed: true, retryAfterMs: 0 };
}

// ── Auth: accept both API key and OAuth token ────────────────────────────────

async function mcpAuth(req: Request, res: Response, next: NextFunction) {
  const clientIp = req.ip || 'unknown';
  const rateLimitCheck = checkAuthRateLimit(clientIp);

  if (!rateLimitCheck.allowed) {
    res.set('Retry-After', String(Math.ceil(rateLimitCheck.retryAfterMs / 1000)));
    return res.status(429).json(mcpErrorPayload(req, 'Too many failed authentication attempts', {
      code: 'MCP_AUTH_RATE_LIMITED',
      extra: { retryAfterMs: rateLimitCheck.retryAfterMs },
    }));
  }

  const token = getRequestAuthToken(req);
  if (!token) {
    recordAuthFailure(clientIp);
    return res.status(401).json(mcpErrorPayload(req, 'Missing Authorization header. Use Bearer avis_* or avist_*', { code: 'MCP_AUTH_MISSING' }));
  }
  const pool = getPool();

  // API key path
  if (token.startsWith('avis_')) {
    const result = await validateApiKey(token, { skipTierGate: true });
    if (!result.ok) {
      recordAuthFailure(clientIp);
      return res.status(401).json(mcpErrorPayload(req, 'Invalid API key', { code: String(result.reason || 'MCP_AUTH_INVALID_API_KEY') }));
    }
    // Starter+ gate for baseline MCP access. Per-tool tier gates are enforced per call.
    const { rows: tierRows } = await pool.query(`SELECT tier FROM users WHERE id = $1`, [result.userId]);
    const resolved = await resolveMcpEffectiveTier(String(result.userId), String(tierRows[0]?.tier || 'observer'));
    if (!meetsMinimumTier(resolved.tier, MCP_BASE_TIER)) {
      return res.status(403).json(mcpErrorPayload(req, 'MCP Server requires Starter or higher plan, or an active external agent suite.', { code: 'FEATURE_LOCKED' }));
    }
    (req as any).mcpUserId = result.userId;
    (req as any).mcpWorkspaceId = result.workspaceId;
    (req as any).mcpScopes = result.scopes;
    (req as any).mcpTier = resolved.tier;
    (req as any).mcpAgentSuiteEntitled = resolved.agentSuiteEntitled;
    (req as any).mcpAuthType = 'api_key';
    (req as any).mcpApiKeyId = result.keyId || null;
    return next();
  }

  // OAuth token path
  if (token.startsWith('avist_')) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const { rows } = await pool.query(
      `SELECT user_id, scopes, expires_at, revoked FROM oauth_tokens WHERE token_hash = $1`,
      [tokenHash]
    );
    if (!rows.length || rows[0].revoked || new Date(rows[0].expires_at) < new Date()) {
      recordAuthFailure(clientIp);
      return res.status(401).json(mcpErrorPayload(req, 'Invalid or expired OAuth token', { code: 'MCP_AUTH_INVALID_OAUTH' }));
    }
    // Enforce tier gate on OAuth token path - same check as API key validation
    const { rows: userRows } = await pool.query(
      `SELECT tier FROM users WHERE id = $1`, [rows[0].user_id]
    );
    const resolved = await resolveMcpEffectiveTier(String(rows[0].user_id), String(userRows[0]?.tier || 'observer'));
    if (!meetsMinimumTier(resolved.tier, MCP_BASE_TIER)) {
      return res.status(403).json(mcpErrorPayload(req, 'MCP Server requires Starter or higher plan, or an active external agent suite.', { code: 'FEATURE_LOCKED' }));
    }

    const scopes: string[] = typeof rows[0].scopes === 'string' ? JSON.parse(rows[0].scopes) : rows[0].scopes;
    (req as any).mcpUserId = rows[0].user_id;
    (req as any).mcpScopes = scopes;
    (req as any).mcpTier = resolved.tier;
    (req as any).mcpAgentSuiteEntitled = resolved.agentSuiteEntitled;
    (req as any).mcpAuthType = 'oauth';
    (req as any).mcpApiKeyId = null;

    // Look up default workspace for OAuth user (auto-create if missing)
    const { rows: wsRows } = await pool.query(
      `SELECT w.id FROM workspaces w
       JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE wm.user_id = $1 AND w.is_default = TRUE
       LIMIT 1`,
      [rows[0].user_id]
    );
    if (wsRows[0]?.id) {
      (req as any).mcpWorkspaceId = wsRows[0].id;
    } else {
      const ctx = await ensureDefaultWorkspaceForUser(rows[0].user_id);
      (req as any).mcpWorkspaceId = ctx.workspaceId;
    }
    return next();
  }

  // JWT path - allows the in-app MCP Console (which sends the session JWT)
  try {
    const decoded = verifyUserToken(token);
    const user = await getUserById(decoded.userId);
    if (!user) {
      return res.status(401).json(mcpErrorPayload(req, 'User not found for JWT', { code: 'MCP_AUTH_USER_NOT_FOUND' }));
    }
    const effectiveTier = await enforceEffectiveTier(user);
    const resolved = await resolveMcpEffectiveTier(String(user.id), String(effectiveTier || 'observer'));
    if (!meetsMinimumTier(resolved.tier, MCP_BASE_TIER)) {
      return res.status(403).json(mcpErrorPayload(req, 'MCP Server requires Starter or higher plan, or an active external agent suite.', { code: 'FEATURE_LOCKED' }));
    }
    (req as any).mcpUserId = user.id;
    (req as any).mcpScopes = ['read:audits', 'write:audits', 'read:analytics', 'read:competitors'];
    (req as any).mcpTier = resolved.tier;
    (req as any).mcpAgentSuiteEntitled = resolved.agentSuiteEntitled;
    (req as any).mcpAuthType = 'jwt';
    (req as any).mcpApiKeyId = null;
    const { rows: wsRows } = await pool.query(
      `SELECT w.id FROM workspaces w
       JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE wm.user_id = $1 AND w.is_default = TRUE
       LIMIT 1`,
      [user.id]
    );
    if (wsRows[0]?.id) {
      (req as any).mcpWorkspaceId = wsRows[0].id;
    } else {
      const ctx = await ensureDefaultWorkspaceForUser(user.id, user.name || user.email);
      (req as any).mcpWorkspaceId = ctx.workspaceId;
    }
    return next();
  } catch {
    return res.status(401).json(mcpErrorPayload(req, 'Invalid token. Use avis_* API key, avist_* OAuth token, or a valid session JWT.', { code: 'MCP_AUTH_INVALID_TOKEN' }));
  }
}

// ── Public tool catalogue, NO auth required (discovery / agent bootstrap) ──────
router.get('/tools', (_req: Request, res: Response) => {
  res.json({
    server: 'AiVIS Cite Ledger MCP Server',
    protocol: 'mcp-http-v1',
    tools: listToolCatalog(),
    auth_required_for_execution: true,
    auth_docs: 'https://aivis.biz/api-docs',
    get_api_key: 'https://aivis.biz/pricing',
  });
});

router.use(mcpAuth);

// ── Tool definitions ─────────────────────────────────────────────────────────

interface MCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredScope: string;
}

const MCP_BASE_TIER: CanonicalTier = 'starter';

const TOOL_MIN_TIERS: Record<string, CanonicalTier> = {
  run_audit: 'starter',
  list_audits: 'alignment',
  get_audit: 'alignment',
  get_analytics: 'alignment',
  get_evidence: 'alignment',
  get_usage: 'alignment',
  run_citation_test: 'alignment',
  list_competitors: 'signal',
  validate_queries_evidence: 'signal',
  run_page_validation: 'scorefix',
  create_remediation_plan: 'alignment',
  submit_scorefix_job: 'scorefix',
  'scorefix.scan_repository': 'scorefix',
  'scorefix.generate_patch': 'scorefix',
  'scorefix.create_pull_request': 'scorefix',
};

const TOOL_ALIASES: Record<string, string> = {
  aivis_audit: 'run_audit',
  aivis_list_audits: 'list_audits',
  aivis_get_audit: 'get_audit',
  aivis_analytics: 'get_analytics',
  aivis_evidence: 'get_evidence',
  aivis_usage: 'get_usage',
  aivis_citations: 'run_citation_test',
  aivis_competitors: 'list_competitors',
  aivis_query_validation: 'validate_queries_evidence',
  aivis_page_validation: 'run_page_validation',
  aivis_remediation_plan: 'create_remediation_plan',
  aivis_scorefix_job: 'submit_scorefix_job',
};

/**
 * Quota units consumed per canonical tool invocation.
 * 0 = read-only (no usage_daily increment).
 * 1 = one scan unit.
 */
const TOOL_QUOTA_COST: Record<string, number> = {
  run_audit: 1,
  run_citation_test: 1,
  validate_queries_evidence: 1,
  run_page_validation: 1,
  create_remediation_plan: 1,
  submit_scorefix_job: 2,
  'scorefix.scan_repository': 1,
  'scorefix.generate_patch': 2,
  'scorefix.create_pull_request': 2,
  list_audits: 0,
  get_audit: 0,
  get_analytics: 0,
  get_evidence: 0,
  get_usage: 0,
  list_competitors: 0,
};

function resolveToolName(toolName: string): string {
  return TOOL_ALIASES[toolName] || toolName;
}

function listToolCatalog() {
  const legacyTools = TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    min_tier: TOOL_MIN_TIERS[t.name] || 'signal',
    alias_of: null as string | null,
    credit_cost: getToolCreditCost(t.name),
  }));

  const aliasTools = Object.entries(TOOL_ALIASES)
    .map(([alias, canonical]) => {
      const base = TOOLS.find((t) => t.name === canonical);
      if (!base) return null;
      return {
        name: alias,
        description: `${base.description} (alias for ${canonical})`,
        inputSchema: base.inputSchema,
        min_tier: TOOL_MIN_TIERS[canonical] || 'signal',
        alias_of: canonical,
        credit_cost: getToolCreditCost(canonical),
      };
    })
    .filter(Boolean);

  return [...legacyTools, ...aliasTools];
}

function getToolMinTier(toolName: string): CanonicalTier {
  const canonical = resolveToolName(toolName);
  return TOOL_MIN_TIERS[canonical] || 'signal';
}

function canAccessTool(toolName: string, tier: CanonicalTier): boolean {
  return meetsMinimumTier(tier, getToolMinTier(toolName));
}

const MCP_METERING_SENTINELS: Record<string, string> = {
  oauth: '00000000-0000-0000-0000-000000000001',
  jwt: '00000000-0000-0000-0000-000000000002',
  unknown: '00000000-0000-0000-0000-000000000003',
};

const STRICT_MCP_EXECUTION_CONTEXT =
  String(process.env.STRICT_MCP_EXECUTION_CONTEXT || (process.env.NODE_ENV === 'production' ? 'true' : 'false')).toLowerCase() === 'true';

let ensuredMcpReservationsTable = false;

async function getMonthlyMcpUsage(
  userId: string,
  workspaceId: string,
  monthStart: string,
  monthEnd: string,
): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(requests), 0)::int AS total
     FROM mcp_usage_daily
     WHERE user_id = $1 AND workspace_id = $2 AND date >= $3 AND date <= $4`,
    [userId, workspaceId, monthStart, monthEnd],
  );
  return Number(rows[0]?.total || 0);
}

async function incrementMcpUsage(params: {
  userId: string;
  workspaceId: string;
  authType: string;
  apiKeyId: string;
}): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO mcp_usage_daily (user_id, workspace_id, auth_type, api_key_id, date, requests)
     VALUES ($1, $2, $3, $4, CURRENT_DATE, 1)
     ON CONFLICT (user_id, workspace_id, auth_type, api_key_id, date)
     DO UPDATE SET requests = mcp_usage_daily.requests + 1`,
    [params.userId, params.workspaceId, params.authType, params.apiKeyId],
  );
}

async function ensureMcpReservationsTable(): Promise<void> {
  if (ensuredMcpReservationsTable) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS mcp_usage_reservations (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL,
      workspace_id UUID NOT NULL,
      auth_type TEXT NOT NULL,
      api_key_id UUID NOT NULL,
      date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'reserved',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      committed_at TIMESTAMPTZ,
      cancelled_at TIMESTAMPTZ
    )`,
  );
  ensuredMcpReservationsTable = true;
}

async function reserveMcpQuotaSlot(args: {
  userId: string;
  workspaceId: string;
  authType: string;
  apiKeyId: string;
  quotaLimit: number;
}): Promise<string> {
  await ensureMcpReservationsTable();
  const pool = getPool();
  const client = await pool.connect();
  const reservationId = crypto.randomUUID();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [args.userId]);
    const { rows } = await client.query(
      `SELECT COALESCE(SUM(requests), 0)::int AS total
       FROM mcp_usage_daily
       WHERE user_id = $1
         AND workspace_id = $2
         AND date >= date_trunc('month', CURRENT_DATE)::date
         AND date < (date_trunc('month', CURRENT_DATE) + interval '1 month')::date`,
      [args.userId, args.workspaceId],
    );
    const used = Number(rows[0]?.total || 0);
    if (used >= args.quotaLimit) {
      await client.query('ROLLBACK');
      throw new Error(`Monthly MCP quota exceeded (${used}/${args.quotaLimit})`);
    }

    await client.query(
      `INSERT INTO mcp_usage_reservations (id, user_id, workspace_id, auth_type, api_key_id, date, status)
       VALUES ($1, $2, $3, $4, $5, CURRENT_DATE, 'reserved')`,
      [reservationId, args.userId, args.workspaceId, args.authType, args.apiKeyId],
    );
    await client.query('COMMIT');
    return reservationId;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // no-op
    }
    throw err;
  } finally {
    client.release();
  }
}

async function commitMcpQuotaSlot(reservationId: string): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT user_id, workspace_id, auth_type, api_key_id, status
       FROM mcp_usage_reservations
       WHERE id = $1
       FOR UPDATE`,
      [reservationId],
    );
    const row = rows[0];
    if (!row || row.status !== 'reserved') {
      await client.query('ROLLBACK');
      throw new Error('MCP reservation is missing or no longer reservable');
    }

    await client.query(
      `INSERT INTO mcp_usage_daily (user_id, workspace_id, auth_type, api_key_id, date, requests)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, 1)
       ON CONFLICT (user_id, workspace_id, auth_type, api_key_id, date)
       DO UPDATE SET requests = mcp_usage_daily.requests + 1`,
      [row.user_id, row.workspace_id, row.auth_type, row.api_key_id],
    );

    await client.query(
      `UPDATE mcp_usage_reservations
       SET status = 'committed', committed_at = NOW()
       WHERE id = $1`,
      [reservationId],
    );
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // no-op
    }
    throw err;
  } finally {
    client.release();
  }
}

async function cancelMcpQuotaSlot(reservationId: string): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE mcp_usage_reservations
     SET status = 'cancelled', cancelled_at = NOW()
     WHERE id = $1 AND status = 'reserved'`,
    [reservationId],
  );
}

const TOOLS: MCPTool[] = [
  {
    name: 'run_audit',
    description: 'Queue an AI visibility audit for a URL. Returns immediately with audit ID. Poll /api/mcp/async/{audit_id}/status to check completion.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to audit (must be public)' },
        goal: { type: 'string', description: 'Optional goal or context (1-200 chars)' },
        bypass_cache: { type: 'boolean', description: 'Force new audit (skip cache)' },
        platform_focus: {
          type: 'array',
          items: { enum: ['chatgpt', 'claude', 'gemini', 'perplexity'] },
          description: 'Platforms to emphasize in analysis',
        },
      },
      required: ['url'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'list_audits',
    description: 'List AI visibility audits with pagination. Returns audit IDs, URLs, scores, and timestamps.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Results per page (1–100, default 25)' },
        offset: { type: 'number', description: 'Pagination offset (default 0)' },
      },
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'get_audit',
    description: 'Get the full audit result for a specific audit ID, including visibility score, recommendations, content analysis, and AI platform scores.',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'UUID of the audit to retrieve' },
      },
      required: ['audit_id'],
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'get_analytics',
    description: 'Get score history grouped by URL with platform averages (ChatGPT, Perplexity, Google AI, Claude).',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Lookback window in days (1–365, default 90)' },
      },
    },
    requiredScope: 'read:analytics',
  },
  {
    name: 'get_evidence',
    description: 'Get evidence manifest & recommendation evidence for an audit, including content highlights and AI-graded recommendation strength.',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'UUID of the audit' },
      },
      required: ['audit_id'],
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'run_page_validation',
    description: 'Run a technical page validation check on a URL. Checks title, meta description, canonical, H1, JSON-LD, word count, and HTTPS.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public URL to validate' },
      },
      required: ['url'],
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'list_competitors',
    description: 'List all tracked competitors with their latest visibility scores.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'create_remediation_plan',
    description: 'Create an evidence-backed remediation plan from an audit and its recommendations. Returns ordered tasks and impact grouping.',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'Audit ID to base the plan on' },
        url: { type: 'string', description: 'Optional target URL for the remediation plan' },
        focus_categories: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional categories to prioritize (schema, content, technical, performance, trust)',
        },
      },
      required: ['audit_id'],
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'submit_scorefix_job',
    description: 'Submit a ScoreFix job for an audit. Defaults to a dry-run plan so it can be used safely from MCP clients.',
    inputSchema: {
      type: 'object',
      properties: {
        audit_id: { type: 'string', description: 'Audit ID to use as the evidence source' },
        url: { type: 'string', description: 'Target URL when no audit ID is available' },
        repo_owner: { type: 'string', description: 'GitHub repository owner for PR creation' },
        repo_name: { type: 'string', description: 'GitHub repository name for PR creation' },
        repo_branch: { type: 'string', description: 'Base branch for the generated patch' },
        mode: { type: 'string', enum: ['dry_run', 'staging_pr', 'production_pr'] },
        screenshot_mode: { type: 'string', enum: ['off', 'on', 'auto'] },
      },
      required: ['audit_id'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'get_usage',
    description: 'Get current-month metered API usage for this key and workspace.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'run_citation_test',
    description: 'Test whether a URL is cited by AI answer engines. Runs queries across platforms (ChatGPT, Perplexity, Claude, Google AI) and returns a citation presence matrix.',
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
          description: 'Specific queries to test. If omitted, queries must be provided via the citation test API.',
        },
      },
      required: ['url'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'validate_queries_evidence',
    description: 'Run a set of queries against live AI models and extract evidence IDs showing exactly where a brand appears (or doesn\'t) in each model response. Returns a probabilistic CitationRankScore, per-query model coverage, ranked positions, and signed evidence IDs for audit trails. Signal tier required.',
    inputSchema: {
      type: 'object',
      properties: {
        brand: {
          type: 'string',
          description: 'Brand name to search for in AI model responses (e.g. \'Acme Corp\')',
        },
        url: {
          type: 'string',
          description: 'Canonical brand URL, used for snapshot persistence and identity matching',
        },
        queries: {
          type: 'array',
          items: { type: 'string' },
          description: 'Test queries to run across AI models (1–20). Example: ["best project management tools", "alternatives to Notion"]',
        },
      },
      required: ['brand', 'url', 'queries'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'compare_audits',
    description: 'Compare citation readiness audit results across 2–10 URLs side-by-side. Returns the most recent audit score and top issues for each URL.',
    inputSchema: {
      type: 'object',
      properties: {
        urls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of 2–10 URLs to compare. Each must have at least one prior audit.',
          minItems: 2,
          maxItems: 10,
        },
      },
      required: ['urls'],
    },
    requiredScope: 'read:audits',
  },
  {
    name: 'scorefix.scan_repository',
    description: 'Inspect a GitHub repository through the existing GitHub App installation flow and return a deterministic repository scan summary for ScoreFix.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_owner: { type: 'string', description: 'GitHub repository owner' },
        repo_name: { type: 'string', description: 'GitHub repository name' },
        repo_branch: { type: 'string', description: 'Branch to inspect (default: main)' },
        path_filter: { type: 'string', description: 'Optional path prefix to limit the tree scan' },
      },
      required: ['repo_owner', 'repo_name'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'scorefix.generate_patch',
    description: 'Generate an evidence-backed ScoreFix patch plan for a repository using the existing backend autofix planner.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_owner: { type: 'string', description: 'GitHub repository owner' },
        repo_name: { type: 'string', description: 'GitHub repository name' },
        repo_branch: { type: 'string', description: 'Branch to inspect' },
        audit_id: { type: 'string', description: 'Optional audit ID to source evidence from' },
        target_url: { type: 'string', description: 'Optional target URL for the patch plan' },
        focus_categories: { type: 'array', items: { type: 'string' }, description: 'Optional categories to prioritize' },
      },
      required: ['repo_owner', 'repo_name'],
    },
    requiredScope: 'write:audits',
  },
  {
    name: 'scorefix.create_pull_request',
    description: 'Create a ScoreFix pull request through the existing GitHub App-backed autofix flow.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_owner: { type: 'string', description: 'GitHub repository owner' },
        repo_name: { type: 'string', description: 'GitHub repository name' },
        repo_branch: { type: 'string', description: 'Base branch for the PR' },
        audit_id: { type: 'string', description: 'Optional audit ID to source evidence from' },
        target_url: { type: 'string', description: 'Optional target URL for the PR context' },
        mode: { type: 'string', enum: ['staging_pr', 'production_pr'], description: 'PR creation mode' },
      },
      required: ['repo_owner', 'repo_name'],
    },
    requiredScope: 'write:audits',
  },
];

// ── Tool executors ───────────────────────────────────────────────────────────

type ToolExecutor = (params: Record<string, any>, userId: string, workspaceId: string) => Promise<any>;

const executors: Record<string, ToolExecutor> = {
  async run_audit(params, userId, workspaceId) {
    if (!workspaceId) throw new Error('No workspace found. Please sign out and back in, or contact support.');
    const { url, goal, bypass_cache, platform_focus } = params;

    // Validate and normalize URL
    const normalized = normalizePublicHttpUrl(String(url));
    if (!normalized.ok) throw new Error(normalized.error);
    if (isPrivateOrLocalHost(new URL(normalized.url).hostname)) {
      throw new Error('Private and localhost URLs are not allowed');
    }

    // Create audit record with queued status
    const auditId = uuidv4();
    const pool = getPool();

    // Insert with core columns first, then try adding goal/platform_focus if columns exist
    await pool.query(
      `INSERT INTO audits (id, user_id, workspace_id, url, status, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT DO NOTHING`,
      [auditId, userId, workspaceId, normalized.url, 'queued'],
    );
    // Best-effort: update goal/platform_focus if migration has added those columns
    if (goal || (platform_focus && platform_focus.length)) {
      pool.query(
        `UPDATE audits SET goal = COALESCE($2, goal), platform_focus = COALESCE($3, platform_focus) WHERE id = $1 AND user_id = $4 AND workspace_id IS NOT DISTINCT FROM $5`,
        [auditId, goal || null, JSON.stringify(platform_focus || []), userId, workspaceId],
      ).catch(() => { /* columns may not exist yet, safe to ignore */ });
    }

    // Fire off background processing (don't await - return immediately)
    processQueuedAudit(auditId, userId, workspaceId, normalized.url).catch((err) => {
      console.error(`[mcp] Background audit ${auditId} failed:`, err?.message);
    });

    return {
      audit_id: auditId,
      status: 'queued',
      status_endpoint: `/api/mcp/async/${auditId}/status`,
      estimated_wait_seconds: 30,
      queued_at: new Date().toISOString(),
    };
  },

  async list_audits(params, userId, workspaceId) {
    const limit = Math.min(Math.max(parseInt(params.limit) || 25, 1), 100);
    const offset = Math.max(parseInt(params.offset) || 0, 0);
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, created_at FROM audits
       WHERE user_id = $1 AND workspace_id = $2
       ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
      [userId, workspaceId, limit, offset]
    );
    const { rows: countRows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM audits WHERE user_id = $1 AND workspace_id = $2`,
      [userId, workspaceId]
    );
    return { audits: rows, total: countRows[0]?.total || 0, limit, offset };
  },

  async get_audit(params, userId, workspaceId) {
    if (!params.audit_id) throw new Error('audit_id is required');
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [params.audit_id, userId, workspaceId]
    );
    if (!rows.length) throw new Error('Audit not found');
    return rows[0];
  },

  async get_analytics(params, userId, workspaceId) {
    const days = Math.min(Math.max(parseInt(params.days) || 90, 1), 365);
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT url, visibility_score, created_at FROM audits
       WHERE user_id = $1 AND workspace_id = $2 AND created_at >= NOW() - INTERVAL '1 day' * $3
       ORDER BY created_at DESC`,
      [userId, workspaceId, days]
    );

    const byUrl: Record<string, { url: string; scores: { score: number; date: string }[] }> = {};
    for (const row of rows) {
      if (!byUrl[row.url]) byUrl[row.url] = { url: row.url, scores: [] };
      byUrl[row.url].scores.push({ score: row.visibility_score, date: row.created_at });
    }
    const flat = rows.map((r) => Number(r.visibility_score)).filter(Number.isFinite);
    return {
      urls: Object.values(byUrl),
      summary: {
        total: rows.length,
        avg_score: flat.length ? Math.round(flat.reduce((a, b) => a + b, 0) / flat.length) : 0,
        best: flat.length ? Math.max(...flat) : 0,
        worst: flat.length ? Math.min(...flat) : 0,
      },
      period_days: days,
    };
  },

  async get_evidence(params, userId, workspaceId) {
    if (!params.audit_id) throw new Error('audit_id is required');
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [params.audit_id, userId, workspaceId]
    );
    if (!rows.length) throw new Error('Audit not found');
    const result = rows[0].result;
    return {
      audit_id: rows[0].id,
      url: rows[0].url,
      scanned_at: rows[0].created_at,
      evidence_fields: result?.evidence_manifest || result?.evidenceManifest || {},
      content_highlights: result?.content_highlights || [],
      recommendations: (result?.recommendations || []).map((r: any) => ({
        title: r.title,
        priority: r.priority,
        category: r.category,
      })),
    };
  },

  async run_page_validation(params, userId, workspaceId) {
    const urlInput = String(params.url || '');
    const normalized = normalizePublicHttpUrl(urlInput);
    if (!normalized.ok) throw new Error(normalized.error);

    if (isPrivateOrLocalHost(new URL(normalized.url).hostname)) {
      throw new Error('Private and localhost URLs are not allowed');
    }

    const response = await fetch(normalized.url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'AiVIS Cite Ledger-MCP/1.0 (+https://aivis.biz)', Accept: 'text/html' },
    });
    const html = await response.text();

    // Dynamic import cheerio
    const cheerio = await import('cheerio');
    const $ = cheerio.load(html);

    const title = ($('title').first().text() || '').trim();
    const meta = ($('meta[name="description"]').attr('content') || '').trim();
    const canonical = ($('link[rel="canonical"]').attr('href') || '').trim();
    const h1Count = $('h1').length;
    const jsonLdCount = $('script[type="application/ld+json"]').length;
    const words = ($('body').text().replace(/\s+/g, ' ').trim()).split(' ').length;

    const checks = {
      hasTitle: title.length > 0,
      hasMetaDescription: meta.length > 0,
      hasCanonical: canonical.length > 0,
      hasSingleH1: h1Count === 1,
      hasJsonLd: jsonLdCount > 0,
      minWordCount300: words >= 300,
      usesHttps: normalized.url.startsWith('https://'),
    };
    const passed = Object.values(checks).filter(Boolean).length;

    // Persist result
    const pool = getPool();
    const validationResult = { checks, metrics: { title_length: title.length, meta_description_length: meta.length, h1_count: h1Count, json_ld_count: jsonLdCount, word_count: words }, summary: { passed, total: 7, score_percent: Math.round((passed / 7) * 100) } };
    await pool.query(
      `INSERT INTO api_page_validations (user_id, workspace_id, url, result)
       VALUES ($1, $2, $3, $4)`,
      [userId, workspaceId, normalized.url, validationResult]
    );

    return {
      url: normalized.url,
      checks,
      score_percent: Math.round((passed / 7) * 100),
      metrics: { title_length: title.length, meta_description_length: meta.length, h1_count: h1Count, json_ld_count: jsonLdCount, word_count: words },
    };
  },

  async list_competitors(_params, userId, workspaceId) {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, competitor_url, nickname, latest_score, created_at, updated_at
       FROM competitor_tracking WHERE user_id = $1 AND workspace_id = $2 ORDER BY created_at DESC`,
      [userId, workspaceId]
    );
    return { competitors: rows };
  },

  async get_usage(_params, userId, workspaceId) {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
    const requestsThisMonth = await getMonthlyMcpUsage(userId, workspaceId, monthStart, monthEnd);
    const pool = getPool();
    const { rows: tierRows } = await pool.query(`SELECT tier FROM users WHERE id = $1`, [userId]);
    const userTier: string = tierRows[0]?.tier || 'observer';
    const creditSummary = await getMcpCreditSummary(userId, userTier);
    return { month_start: monthStart, month_end: monthEnd, requests_this_month: requestsThisMonth, ...creditSummary };
  },

  async create_remediation_plan(params, userId, workspaceId) {
    const auditId = String(params.audit_id || '').trim();
    if (!auditId) throw new Error('audit_id is required');

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [auditId, userId, workspaceId],
    );
    if (!rows.length) throw new Error('Audit not found');

    const audit = rows[0];
    const result = audit.result || {};
    const recommendations = Array.isArray(result.recommendations) ? result.recommendations : [];
    const focusCategories = Array.isArray(params.focus_categories) ? params.focus_categories : [];
    const filteredRecs = focusCategories.length
      ? recommendations.filter((rec: any) => {
        const category = String(rec?.category || '').toLowerCase();
        const scorefixCategory = String(rec?.scorefix_category || '').toLowerCase();
        return focusCategories.some((entry: string) => category.includes(String(entry).toLowerCase()) || scorefixCategory.includes(String(entry).toLowerCase()));
      })
      : recommendations;

    const tasks = (filteredRecs.length ? filteredRecs : recommendations)
      .map((rec: any, idx: number) => ({
        order: idx + 1,
        title: rec.title || 'Improvement recommendation',
        category: rec.category || 'general',
        priority: rec.priority || 'medium',
        difficulty: rec.difficulty || 'medium',
        implementation: rec.implementation || rec.description || '',
        evidence_ids: Array.isArray(rec.evidence_ids) ? rec.evidence_ids : [],
      }))
      .sort((a: any, b: any) => {
        const priorityOrder: Record<'high' | 'medium' | 'low', number> = {
          high: 3,
          medium: 2,
          low: 1,
        };
        const aPriority = String(a.priority).toLowerCase() as 'high' | 'medium' | 'low';
        const bPriority = String(b.priority).toLowerCase() as 'high' | 'medium' | 'low';
        return (priorityOrder[bPriority] || 1) - (priorityOrder[aPriority] || 1);
      });

    return {
      audit_id: audit.id,
      url: audit.url,
      current_score: audit.visibility_score || 0,
      total_tasks: tasks.length,
      tasks,
      readiness: getScoreFixAiGenerationReadiness(),
    };
  },

  async submit_scorefix_job(params, userId, workspaceId) {
    const auditId = String(params.audit_id || '').trim();
    const targetUrl = String(params.url || '').trim();
    if (!auditId && !targetUrl) throw new Error('audit_id or url is required');

    let auditUrl = targetUrl;
    let auditEvidence: AutoScoreFixJobInput['auditEvidence'] | null = null;
    if (auditId) {
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT url, visibility_score, result FROM audits WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
        [auditId, userId, workspaceId],
      );
      if (!rows.length) throw new Error('Audit not found');
      const audit = rows[0];
      auditUrl = audit.url;
      auditEvidence = {
        visibility_score: Number(audit.visibility_score || 0),
        recommendations: Array.isArray(audit.result?.recommendations) ? audit.result.recommendations : [],
        technical_signals: audit.result?.technical_signals || {},
        schema_markup: audit.result?.schema_markup || {},
        content_analysis: audit.result?.content_analysis || {},
      };
    }

    const response = await submitAutoScoreFixJob({
      userId,
      workspaceId,
      auditId: auditId || undefined,
      targetUrl: auditUrl || 'https://example.com',
      vcsProvider: 'github',
      repoOwner: String(params.repo_owner || 'aivis').trim() || 'aivis',
      repoName: String(params.repo_name || 'site').trim() || 'site',
      repoBranch: String(params.repo_branch || 'main').trim() || 'main',
      encryptedToken: '',
      mode: (params.mode || 'dry_run') as any,
      screenshotMode: (params.screenshot_mode || 'auto') as any,
      auditEvidence: auditEvidence || {
        visibility_score: 0,
        recommendations: [],
      },
    });

    if (typeof response === 'string') {
      try {
        return JSON.parse(response);
      } catch {
        return { raw: response };
      }
    }

    return response;
  },

  async 'scorefix.scan_repository'(params, userId, workspaceId) {
    const repoOwner = String(params.repo_owner || '').trim();
    const repoName = String(params.repo_name || '').trim();
    if (!repoOwner || !repoName) throw new Error('repo_owner and repo_name are required');

    if (!isGitHubAppConfigured()) {
      throw new Error('No GitHub App installation is configured for this workspace. Connect GitHub first.');
    }

    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      throw new Error('No GitHub App installation is available for this workspace or user. Connect GitHub first.');
    }

    const branch = String(params.repo_branch || 'main').trim() || 'main';
    const tree = await listInstallationTree(installation.installation_id, repoOwner, repoName, branch);

    return {
      repo: `${repoOwner}/${repoName}`,
      branch,
      auth_mode: 'github_app',
      installation_id: installation.installation_id,
      file_count: tree.tree.length,
      truncated: tree.truncated,
      sample_files: tree.tree.slice(0, 20),
    };
  },

  async 'scorefix.generate_patch'(params, userId, workspaceId) {
    const repoOwner = String(params.repo_owner || '').trim();
    const repoName = String(params.repo_name || '').trim();
    if (!repoOwner || !repoName) throw new Error('repo_owner and repo_name are required');

    const plan = await generateFixPlan({
      userId,
      workspaceId,
      auditId: String(params.audit_id || '').trim() || undefined,
      targetUrl: String(params.target_url || params.url || 'https://example.com').trim() || 'https://example.com',
      vcsProvider: 'github',
      repoOwner,
      repoName,
      repoBranch: String(params.repo_branch || 'main').trim() || 'main',
      encryptedToken: '',
      repoTree: Array.isArray(params.repo_tree) ? params.repo_tree : [],
      auditEvidence: {
        visibility_score: 0,
        recommendations: [],
      },
    }).catch(() => null);

    const focusCategories = Array.isArray(params.focus_categories) ? params.focus_categories : [];
    const fallbackPlan = {
      summary: `ScoreFix patch plan for ${repoOwner}/${repoName}`,
      score_before: 0,
      projected_score_lift: '+5%',
      evidence_count: 0,
      file_changes: [],
      pr_title: `[ScoreFix] Improve ${repoOwner}/${repoName}`,
      pr_body: 'Generated through the MCP repository-scoped ScoreFix workflow.',
      deterministic_patches_count: 0,
    };

    const resolvedPlan = plan || fallbackPlan;
    if (focusCategories.length && Array.isArray(resolvedPlan.file_changes)) {
      resolvedPlan.file_changes = resolvedPlan.file_changes.filter((file: any) => {
        const text = `${file.path || ''} ${file.justification || ''}`.toLowerCase();
        return focusCategories.every((category) => text.includes(String(category).toLowerCase()));
      });
    }

    return {
      repo: `${repoOwner}/${repoName}`,
      branch: String(params.repo_branch || 'main').trim() || 'main',
      plan: resolvedPlan,
      focus_categories: focusCategories,
    };
  },

  async 'scorefix.create_pull_request'(params, userId, workspaceId) {
    const repoOwner = String(params.repo_owner || '').trim();
    const repoName = String(params.repo_name || '').trim();
    if (!repoOwner || !repoName) throw new Error('repo_owner and repo_name are required');

    if (!isGitHubAppConfigured()) {
      throw new Error('No GitHub App installation is configured for this workspace. Connect GitHub first.');
    }

    const installation = await getInstallationForWorkspace(workspaceId) || await getInstallationForUser(userId);
    if (!installation) {
      throw new Error('No GitHub App installation is available for this workspace or user. Connect GitHub first.');
    }

    const response = await submitAutoScoreFixJob({
      userId,
      workspaceId,
      auditId: String(params.audit_id || '').trim() || undefined,
      targetUrl: String(params.target_url || 'https://example.com').trim() || 'https://example.com',
      vcsProvider: 'github',
      repoOwner,
      repoName,
      repoBranch: String(params.repo_branch || 'main').trim() || 'main',
      encryptedToken: '',
      mode: (params.mode || 'staging_pr') as any,
      screenshotMode: 'auto',
      auditEvidence: {
        visibility_score: 0,
        recommendations: [],
      },
    });

    return {
      repo: `${repoOwner}/${repoName}`,
      branch: String(params.repo_branch || 'main').trim() || 'main',
      auth_mode: 'github_app',
      installation_id: installation.installation_id,
      submission: response,
    };
  },

  async run_citation_test(params, userId, _workspaceId) {
    const normalized = normalizePublicHttpUrl(String(params.url));
    if (!normalized.ok) throw new Error(normalized.error);

    const platforms = params.platforms || ['chatgpt', 'perplexity', 'claude', 'google_ai'];
    const queries: string[] = params.queries || [];

    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) throw new Error(trialQuota.error);

    const pool = getPool();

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

  async validate_queries_evidence(params, userId, _workspaceId) {
    const { brand, url: rawUrl, queries } = params;

    if (!brand || typeof brand !== 'string' || brand.trim().length < 2) {
      throw new Error('brand is required (min 2 characters)');
    }
    if (!Array.isArray(queries) || queries.length === 0) {
      throw new Error('queries array is required (min 1 item)');
    }
    if (queries.length > 20) throw new Error('Maximum 20 queries per call');

    const normalized = normalizePublicHttpUrl(String(rawUrl));
    if (!normalized.ok) throw new Error(normalized.error);

    const pool = getPool();
    const { rows: userRows } = await pool.query(
      `SELECT tier FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    const tier = userRows[0]?.tier || 'alignment';
    const rankTier: 'alignment' | 'signal' =
      meetsMinimumTier(tier as CanonicalTier, 'signal') ? 'signal' : 'alignment';

    const apiKey =
      process.env.OPENROUTER_API_KEY ||
      process.env.OPEN_ROUTER_API_KEY ||
      null;
    if (!apiKey) throw new Error('AI provider not configured on the server');

    const cleanBrand = brand.trim().slice(0, 100);
    const cleanQueries: string[] = queries
      .map((q: any) => String(q || '').trim().slice(0, 200))
      .filter((q: string) => q.length > 3)
      .slice(0, 20);

    const result = await computeCitationRankScore(
      cleanBrand,
      normalized.url,
      cleanQueries,
      rankTier,
      apiKey,
    );

    return {
      brand: cleanBrand,
      url: normalized.url,
      citation_rank_score: result.citation_rank_score,
      queries_tested: result.queries_tested,
      models_tested: result.models_tested,
      found_count: result.found_count,
      evidence_results: result.evidence_results,
      computed_at: result.computed_at,
    };
  },

  async compare_audits(params, userId, workspaceId) {
    const { urls } = params;
    if (!Array.isArray(urls) || urls.length < 2 || urls.length > 10) {
      throw new Error('urls must be an array of 2–10 URLs');
    }
    const pool = getPool();
    const results: any[] = [];
    for (const rawUrl of urls) {
      const normalized = normalizePublicHttpUrl(String(rawUrl));
      if (!normalized.ok) {
        results.push({ url: rawUrl, error: normalized.error, visibility_score: null });
        continue;
      }
      const { rows } = await pool.query(
        `SELECT url, visibility_score, result, created_at FROM audits
         WHERE user_id = $1 AND workspace_id = $2 AND url = $3
         ORDER BY created_at DESC LIMIT 1`,
        [userId, workspaceId, normalized.url],
      );
      if (!rows.length) {
        results.push({ url: normalized.url, error: 'No audit found for this URL', visibility_score: null });
        continue;
      }
      const row = rows[0];
      const r = row.result || {};
      results.push({
        url: row.url,
        visibility_score: row.visibility_score,
        audited_at: row.created_at,
        top_issues: (r.categories || []).flatMap((c: any) => c.issues || []).slice(0, 3),
        summary: r.summary || null,
      });
    }
    return { compared: results.length, results };
  },
};

// ── MCP Endpoints ────────────────────────────────────────────────────────────

router.get('/', (_req: Request, res: Response) => {
  res.json({
    name: 'aivis',
    version: '1.0.0',
    description: 'AiVIS Cite Ledger Evidence-backed site analysis for AI answers Platform - audit, evidence, analytics, and competitor tools for AI agents.',
    protocol: 'mcp-http-v1',
    auth: ['Bearer avis_* (API key)', 'Bearer avist_* (OAuth token)'],
    endpoints: {
      tools: '/api/mcp/tools',
      call: '/api/mcp/call',
    },
  });
});

async function handleMcpCall(req: Request, res: Response) {
  const traceId = getOrCreateTraceId(req, res);
  let idempotencyKey = '';
  let reservationId = '';
  let agentLogId = '';
  let execStartMs = 0;
  try {
    const requestedName = String(req.body?.name || req.body?.tool || '').trim();
    const args = req.body?.arguments ?? req.body?.input ?? {};
    if (!requestedName) {
      return res.status(400).json(mcpErrorPayload(req, 'Tool name is required in body.name', { code: 'MCP_TOOL_NAME_REQUIRED' }));
    }

    const canonicalName = resolveToolName(requestedName);
    const tool = TOOLS.find((t) => t.name === canonicalName);
    if (!tool) {
      return res.status(404).json(mcpErrorPayload(req, `Unknown tool: ${requestedName}`, { code: 'MCP_TOOL_UNKNOWN', toolName: requestedName }));
    }

    const scopes: string[] = ((req as any).mcpScopes) || [];
    if (!scopes.includes(tool.requiredScope)) {
      return res.status(403).json(mcpErrorPayload(req, `Missing scope: ${tool.requiredScope}`, {
        code: 'MCP_SCOPE_MISSING',
        toolName: requestedName,
        canonicalToolName: tool.name,
      }));
    }

    const tier: CanonicalTier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const requiredTier = getToolMinTier(tool.name);
    if (!canAccessTool(tool.name, tier)) {
      return res.status(403).json(mcpErrorPayload(req, `This tool requires ${requiredTier} tier or higher.`, {
        code: 'MCP_TOOL_TIER_LOCKED',
        toolName: requestedName,
        canonicalToolName: tool.name,
        extra: { requiredTier },
      }));
    }

    const executor = executors[tool.name];
    if (!executor) {
      return res.status(501).json(mcpErrorPayload(req, `Tool ${requestedName} has no executor`, {
        code: 'MCP_TOOL_EXECUTOR_MISSING',
        toolName: requestedName,
        canonicalToolName: tool.name,
      }));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const authType = String((req as any).mcpAuthType || 'unknown');
    const rawApiKeyId = ((req as any).mcpApiKeyId || null) as string | null;
    const meteringApiKeyId = rawApiKeyId || MCP_METERING_SENTINELS[authType] || MCP_METERING_SENTINELS.unknown;

    // Audit log for MCP tool invocations
    const clientIp = req.ip || '';
    console.log(`[mcp-audit] trace=${traceId} tool=${requestedName} canonical=${tool.name} uid=${userId} ws=${workspaceId} auth=${authType} ip=${clientIp} ua="${(req.headers['user-agent'] || '').slice(0, 120)}"`);

    // Write pending row to agent_request_log
    agentLogId = await openAgentRequest({
      traceId,
      userId: userId ? String(userId) : null,
      workspaceId: workspaceId ? String(workspaceId) : null,
      source: 'mcp',
      toolName: requestedName,
      canonicalTool: tool.name,
      authType,
      apiKeyId: rawApiKeyId,
      tier: String(tier),
      clientIp,
      userAgent: req.headers['user-agent'] as string | undefined,
    });

    // ── Monthly quota enforcement (parity with externalApiV1) ────────────────
    // tier is already declared above (used for canAccessTool gate)
    const quota = TIER_LIMITS[tier]?.maxApiRequestsPerMonth ?? 0;
    if (quota <= 0) {
      await closeAgentRequest(agentLogId, {
        status: 'rejected',
        errorCode: 'FEATURE_LOCKED',
        errorMessage: 'MCP tool access is not available for the current plan tier',
      });
      return res.status(403).json(mcpErrorPayload(req, 'MCP tool access is not available for the current plan tier', {
        code: 'FEATURE_LOCKED',
        toolName: requestedName,
        canonicalToolName: tool.name,
      }));
    }

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);

    const executionContext = getRequestExecutionContext(req) as Partial<McpExecutionEnvelope>;
    // The envelope is an optional client-supplied consistency check. Auth, scope,
    // tier and quota are enforced server-side above and below, and no public client
    // (MCP Console, CLI, stdio bridge, curl docs) sends one. Requiring it made every
    // production /call return 403 MCP_CONTEXT_INVALID. Verify it only when present.
    const hasExecutionContext = Object.keys(executionContext).length > 0;
    if (STRICT_MCP_EXECUTION_CONTEXT && hasExecutionContext) {
      const verified = verifyMcpExecutionEnvelope({
        envelope: executionContext as McpExecutionEnvelope,
        authenticatedUserId: String(userId),
        authenticatedPlanId: String(tier),
        quotaLimit: quota,
        monthStart,
        monthEnd,
      });
      if (!verified.ok) {
        await closeAgentRequest(agentLogId, {
          status: 'rejected',
          errorCode: verified.code,
          errorMessage: verified.error,
        });
        return res.status(403).json(mcpErrorPayload(req, verified.error, {
          code: verified.code,
          toolName: requestedName,
          canonicalToolName: tool.name,
          idempotencyKey: executionContext.idempotency_key,
        }));
      }
    }

    idempotencyKey = String(executionContext.idempotency_key || (executionContext as any).idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
    // /call is the documented endpoint (MCP Console, API docs, stdio bridge) and none
    // of those send a key, so give both call paths the same per-request fallback.
    if (!idempotencyKey && req.path.endsWith('/call')) {
      idempotencyKey = `compat-${crypto.randomUUID()}`;
    }
    if (!idempotencyKey) {
      await closeAgentRequest(agentLogId, {
        status: 'rejected',
        errorCode: 'MCP_IDEMPOTENCY_REQUIRED',
        errorMessage: 'idempotency_key is required',
      });
      return res.status(400).json(mcpErrorPayload(req, 'idempotency_key is required', {
        code: 'MCP_IDEMPOTENCY_REQUIRED',
        toolName: requestedName,
        canonicalToolName: tool.name,
      }));
    }

    const payloadHash = computeDeterministicHash({
      name: tool.name,
      args: args || {},
      userId,
      workspaceId,
      quota_snapshot_hash:
        executionContext.quota_snapshot_hash ||
        buildQuotaSnapshotHash({
          userId: String(userId),
          planId: String(tier),
          quotaLimit: quota,
          monthStart,
          monthEnd,
        }),
    });

    const claim = await claimMcpIdempotency({
      userId: String(userId),
      idempotencyKey,
      toolName: tool.name,
      traceId,
      payloadHash,
    });
    if (claim.status === 'completed') {
      await closeAgentRequest(agentLogId, {
        status: 'success',
        elapsedMs: 0,
        quotaConsumed: 0,
      });
      const completedPayload = claim.responseJson && typeof claim.responseJson === 'object' && !Array.isArray(claim.responseJson)
        ? claim.responseJson
        : { content: [{ type: 'text', text: JSON.stringify(claim.responseJson, null, 2) }] };
      return res.json(
        completedPayload.execution_context
          ? completedPayload
          : withMcpExecutionContext(req, completedPayload, {
            status: 'success',
            toolName: requestedName,
            canonicalToolName: tool.name,
            idempotencyKey,
          }),
      );
    }
    if (claim.status === 'in_progress') {
      await closeAgentRequest(agentLogId, {
        status: 'rejected',
        errorCode: 'MCP_DUPLICATE_IN_PROGRESS',
        errorMessage: 'Duplicate idempotency key is still in progress',
      });
      return res.status(409).json(mcpErrorPayload(req, 'Duplicate idempotency key is still in progress', {
        code: 'MCP_DUPLICATE_IN_PROGRESS',
        toolName: requestedName,
        canonicalToolName: tool.name,
        idempotencyKey,
      }));
    }
    try {
      const used = await getMonthlyMcpUsage(userId, workspaceId, monthStart, monthEnd);
      if (used >= quota) {
        await closeAgentRequest(agentLogId, {
          status: 'quota_exceeded',
          errorCode: 'QUOTA_EXCEEDED',
          errorMessage: `Monthly MCP quota exceeded (${used}/${quota})`,
        });
        return res.status(429).json(mcpErrorPayload(req, `Monthly MCP quota exceeded (${used}/${quota}). Upgrade your plan for increased limits.`, {
          code: 'QUOTA_EXCEEDED',
          toolName: requestedName,
          canonicalToolName: tool.name,
          idempotencyKey,
          extra: { usage: { used, limit: quota, resets: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString() } },
        }));
      }
    } catch (quotaErr) {
      console.error('[mcp/quota] quota check failed, failing closed:', quotaErr);
      await closeAgentRequest(agentLogId, {
        status: 'failed',
        errorCode: 'QUOTA_CHECK_FAILED',
        errorMessage: 'Service temporarily unavailable',
      });
      return res.status(503).json(mcpErrorPayload(req, 'Service temporarily unavailable', {
        code: 'QUOTA_CHECK_FAILED',
        toolName: requestedName,
        canonicalToolName: tool.name,
        idempotencyKey,
      }));
    }

    reservationId = await reserveMcpQuotaSlot({
      userId,
      workspaceId,
      authType,
      apiKeyId: meteringApiKeyId,
      quotaLimit: quota,
    });

    // ── Credit billing gate (402 for autonomous agents) ──────────────────────
    const creditGate = await checkMcpCredits({
      userId: String(userId),
      toolName: tool.name,
      tier: String(tier),
    });
    if (!creditGate.allowed) {
      await cancelMcpQuotaSlot(reservationId);
      reservationId = '';
      await closeAgentRequest(agentLogId, {
        status: 'quota_exceeded',
        errorCode: String((creditGate.payload as any)?.code || 'MCP_CREDITS_REQUIRED'),
        errorMessage: 'Insufficient credits for this tool call',
      });
      return res.status(402).json(withMcpExecutionContext(req, {
        ...creditGate.payload,
        isError: true,
      }, {
        status: 'failed',
        toolName: requestedName,
        canonicalToolName: tool.name,
        idempotencyKey,
        errorCode: String((creditGate.payload as any)?.code || 'MCP_CREDITS_REQUIRED'),
      }));
    }

    const supervisorDecision = await supervisorIntercept({
      traceId,
      userId: String(userId),
      workspaceId: String(workspaceId || ''),
      action: `mcp:${tool.name}`,
      source: 'mcp',
      payload: {
        url: (args || {}).url,
        rawLlmOutput: JSON.stringify(args || {}),
        models: ['mcp-tool'],
        crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
      },
      metadata: {
        tier,
        tool: tool.name,
      },
    });

    if (!supervisorDecision.approved) {
      await cancelMcpQuotaSlot(reservationId).catch(() => undefined);
      reservationId = '';
      await closeAgentRequest(agentLogId, {
        status: 'rejected',
        errorCode: 'SUPERVISOR_REJECTED',
        errorMessage: 'MCP execution rejected by supervisor policy',
      });
      return res.status(403).json(mcpErrorPayload(req, 'MCP execution rejected by supervisor policy', {
        code: 'SUPERVISOR_REJECTED',
        toolName: requestedName,
        canonicalToolName: tool.name,
        idempotencyKey,
        extra: { traceId, trustScore: supervisorDecision.trustScore },
      }));
    }

    execStartMs = Date.now();
    const result = await executor(args || {}, userId, workspaceId);

    try {
      await commitMcpQuotaSlot(reservationId);
    } catch (commitErr: any) {
      // Commit failure means the slot stays reserved indefinitely — log and cancel to avoid a leak.
      console.error('[mcp] commitMcpQuotaSlot failed, attempting cancel:', commitErr?.message ?? commitErr);
      await cancelMcpQuotaSlot(reservationId).catch((cancelErr: any) =>
        console.error('[mcp] cancelMcpQuotaSlot also failed after commit error:', cancelErr?.message ?? cancelErr),
      );
    }
    reservationId = '';

    // ── Deduct credits post-success (non-fatal) ───────────────────────────────
    if (!creditGate.isFreeCall && creditGate.creditCost > 0) {
      deductToolCredits({
        userId: String(userId),
        toolName: tool.name,
        creditCost: creditGate.creditCost,
        traceId,
        requestId: idempotencyKey,
      }).catch(() => undefined);
    }

    const responsePayload = withMcpExecutionContext(req, {
      result,
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      quotaConsumed: TOOL_QUOTA_COST[tool.name] || 0,
      traceId,
      elapsedMs: Date.now() - execStartMs,
      ...((req.body || {}).agentId ? { agentId: (req.body || {}).agentId } : {}),
    }, {
      status: 'success',
      toolName: requestedName,
      canonicalToolName: tool.name,
      idempotencyKey,
    });

    await completeMcpIdempotency({
      userId: String(userId),
      idempotencyKey,
      responseJson: responsePayload,
    });

    await closeAgentRequest(agentLogId, {
      status: 'success',
      elapsedMs: Date.now() - execStartMs,
      quotaConsumed: TOOL_QUOTA_COST[tool.name] || 0,
    });

    return res.json(responsePayload);
  } catch (err: any) {
    if (reservationId) {
      await cancelMcpQuotaSlot(reservationId).catch(() => undefined);
    }
    if (idempotencyKey) {
      await failMcpIdempotency({
        userId: String((req as any).mcpUserId || ''),
        idempotencyKey,
      }).catch(() => undefined);
    }
    console.error('[mcp] /call error:', err?.message, err?.stack);
    const status =
      String(err?.message || '').toLowerCase().includes('not found') ? 404 : 500;
    await closeAgentRequest(agentLogId, {
      status: 'failed',
      elapsedMs: execStartMs ? Date.now() - execStartMs : undefined,
      errorCode: status === 404 ? 'MCP_NOT_FOUND' : 'MCP_EXECUTION_FAILED',
      errorMessage: err?.message || 'Request failed',
    });
    return res.status(status).json(mcpErrorPayload(req, 'Request failed. Please try again.', {
      code: status === 404 ? 'MCP_NOT_FOUND' : 'MCP_EXECUTION_FAILED',
      idempotencyKey,
    }));
  }
}

router.post('/call', async (req: Request, res: Response) => {
  return handleMcpCall(req, res);
});

router.post('/tools/call', async (req: Request, res: Response) => {
  return handleMcpCall(req, res);
});

// ── Async audit status endpoint ──────────────────────────────────────────────

router.get('/async/:auditId/status', async (req: Request, res: Response) => {
  try {
    const { auditId } = req.params;
    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;

    if (!auditId) {
      return res.status(400).json(envFail('Audit ID is required'));
    }

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, status, created_at, updated_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [auditId, userId, workspaceId]
    );

    if (!rows.length) {
      return res.status(404).json(envFail('Audit not found'));
    }

    const audit = rows[0];
    const createdAt = new Date(audit.created_at);
    const updatedAt = new Date(audit.updated_at || audit.created_at);
    const elapsedMs = updatedAt.getTime() - createdAt.getTime();

    let estimatedRemainingSecs = 30;
    if (audit.status === 'scanning') estimatedRemainingSecs = 15;
    else if (audit.status === 'analyzing') estimatedRemainingSecs = 8;
    else if (audit.status === 'complete') estimatedRemainingSecs = 0;

    return res.json(envOk({
      audit_id: audit.id,
      status: audit.status,
      progress_percent:
        audit.status === 'queued'
          ? 10
          : audit.status === 'scanning'
            ? 40
            : audit.status === 'analyzing'
              ? 80
              : audit.status === 'complete'
                ? 100
                : 0,
      started_at: audit.created_at,
      estimated_completion_seconds: Math.max(0, estimatedRemainingSecs - Math.round(elapsedMs / 1000)),
      error: audit.status === 'error' ? 'Audit failed (see logs)' : null,
    }));
  } catch (err: any) {
    return sendAiError(res, err, err?.message || 'Scan request failed', 'MCP_SCAN_URL_FAILED', {
      ok: false,
      data: null,
      meta: { ts: new Date().toISOString() },
    });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// Envelope-based dedicated endpoints (v2)
//
// These are called by the standalone MCP server (server/src/mcp/index.ts) and
// return stable { ok, data, meta, error } envelopes.
// ═══════════════════════════════════════════════════════════════════════════════

// ── Envelope helpers ─────────────────────────────────────────────────────────

function envOk<T>(data: T, meta: Record<string, unknown> = {}) {
  return { ok: true, data, meta: { ts: new Date().toISOString(), ...meta }, error: null };
}

function envFail(error: string, meta: Record<string, unknown> = {}) {
  return { ok: false, data: null, meta: { ts: new Date().toISOString(), ...meta }, error };
}

// ── POST /api/mcp/scan-url ──────────────────────────────────────────────────

router.post('/scan-url', async (req: Request, res: Response) => {
  try {
    const { url, goal, bypass_cache, platform_focus } = req.body || {};
    if (!url || typeof url !== 'string') {
      return res.status(400).json(envFail('url is required'));
    }

    const normalized = normalizePublicHttpUrl(url);
    if (!normalized.ok) {
      return res.status(400).json(envFail(normalized.error));
    }
    if (isPrivateOrLocalHost(new URL(normalized.url).hostname)) {
      return res.status(400).json(envFail('Private and localhost URLs are not allowed'));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const tier: CanonicalTier = ((req as any).mcpTier || 'observer') as CanonicalTier;
    const authType = String((req as any).mcpAuthType || 'unknown');
    const apiKeyId = ((req as any).mcpApiKeyId || null) as string | null;
    const quota = TIER_LIMITS[tier]?.maxApiRequestsPerMonth ?? 0;

    // ── Quota reservation (same enforcement as /call) ─────────────────────────
    let reservationId = '';
    try {
      reservationId = await reserveMcpQuotaSlot({
        userId: String(userId),
        workspaceId: String(workspaceId || userId),
        authType,
        apiKeyId: apiKeyId || '',
        quotaLimit: quota,
      });
    } catch (quotaErr: any) {
      return res.status(429).json(envFail(quotaErr?.message || 'Monthly MCP quota exceeded', {
        code: 'MCP_QUOTA_EXCEEDED',
        upgrade_url: 'https://aivis.biz/pricing',
      }));
    }

    // ── Credit gate (mirrors /call enforcement) ───────────────────────────────
    const creditGate = await checkMcpCredits({
      userId: String(userId),
      toolName: 'run_audit',
      tier: String(tier),
    });
    if (!creditGate.allowed) {
      await cancelMcpQuotaSlot(reservationId).catch(() => { });
      return res.status(402).json({ ...creditGate.payload, isError: true });
    }

    const auditId = crypto.randomUUID();
    const pool = getPool();

    // Insert with core columns first, then try adding goal/platform_focus if columns exist
    await pool.query(
      `INSERT INTO audits (id, user_id, workspace_id, url, status, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT DO NOTHING`,
      [auditId, userId, workspaceId, normalized.url, 'queued'],
    );
    if (goal || (platform_focus && platform_focus.length)) {
      pool.query(
        `UPDATE audits SET goal = COALESCE($2, goal), platform_focus = COALESCE($3, platform_focus) WHERE id = $1 AND user_id = $4 AND workspace_id IS NOT DISTINCT FROM $5`,
        [auditId, goal || null, JSON.stringify(platform_focus || []), userId, workspaceId],
      ).catch(() => { /* columns may not exist yet */ });
    }

    // Commit quota slot now that the audit row is persisted
    commitMcpQuotaSlot(reservationId).catch(() => { });

    // Fire off background processing
    processQueuedAudit(auditId, userId, workspaceId, normalized.url).catch((err) => {
      console.error(`[mcp] Background scan-url ${auditId} failed:`, err?.message);
      cancelMcpQuotaSlot(reservationId).catch(() => { });
    });

    return res.json(envOk({
      audit_id: auditId,
      status: 'queued',
      poll_url: `/api/mcp/async/${auditId}/status`,
      estimated_wait_seconds: 30,
      queued_at: new Date().toISOString(),
    }));
  } catch (err: any) {
    return sendAiError(res, err, err?.message || 'Citation test failed', 'MCP_CITATION_TEST_FAILED', {
      ok: false,
      data: null,
      meta: { ts: new Date().toISOString() },
    });
  }
});

// ── GET /api/mcp/audits/:auditId ────────────────────────────────────────────

router.get('/audits/:auditId', async (req: Request, res: Response) => {
  try {
    const { auditId } = req.params;
    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, status, goal, created_at, updated_at
       FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`,
      [auditId, userId, workspaceId],
    );

    if (!rows.length) {
      return res.status(404).json(envFail('Audit not found'));
    }

    const audit = rows[0];
    if (audit.status !== 'complete') {
      return res.json(envOk({
        audit_id: audit.id,
        status: audit.status,
        message: 'Audit is not yet complete. Poll /api/mcp/async/:auditId/status for progress.',
      }, { complete: false }));
    }

    const result = audit.result || {};
    const recommendations = (result.recommendations || []).map((r: any, i: number) => ({
      code: r.code || `REC-${String(i + 1).padStart(3, '0')}`,
      title: r.title,
      priority: r.priority,
      category: r.category,
      description: r.description || r.details || null,
      finding_codes: r.finding_codes || [],
    }));

    const findings = (result.findings || result.evidence_manifest || []).map((f: any, i: number) => ({
      code: f.code || `FND-${String(i + 1).padStart(3, '0')}`,
      category: f.category,
      severity: f.severity || f.status || 'info',
      title: f.title || f.label || f.key,
      detail: f.detail || f.notes || null,
      evidence: f.evidence || f.value || null,
    }));

    return res.json(envOk({
      audit_id: audit.id,
      url: audit.url,
      visibility_score: audit.visibility_score,
      goal: audit.goal,
      scanned_at: audit.created_at,
      category_scores: {
        content: result.content_analysis?.score ?? result.category_scores?.content ?? null,
        technical: result.technical_signals?.score ?? result.category_scores?.technical ?? null,
        schema: result.schema_markup?.score ?? result.category_scores?.schema ?? null,
        trust: result.trust_signals?.score ?? result.category_scores?.trust ?? null,
        performance: result.performance?.score ?? result.category_scores?.performance ?? null,
      },
      findings,
      recommendations,
      ai_platform_scores: result.ai_platform_scores || null,
      content_analysis: result.content_analysis || null,
      technical_signals: result.technical_signals || null,
      schema_markup: result.schema_markup || null,
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── POST /api/mcp/export-report ─────────────────────────────────────────────

router.post('/export-report', async (req: Request, res: Response) => {
  try {
    const { audit_id, format } = req.body || {};
    if (!audit_id) return res.status(400).json(envFail('audit_id is required'));
    if (!format || !['json', 'pdf'].includes(format)) {
      return res.status(400).json(envFail('format must be "json" or "pdf"'));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const pool = getPool();

    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result, created_at FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3 AND status IN ('complete', 'completed')`,
      [audit_id, userId, workspaceId],
    );

    if (!rows.length) {
      return res.status(404).json(envFail('Completed audit not found'));
    }

    const audit = rows[0];
    // Generate a short-lived signed token for the download
    const token = crypto.randomUUID();
    const expiresAt = new Date(new Date().getTime() + 10 * 60 * 1000); // 10 minutes

    await pool.query(
      `INSERT INTO mcp_export_tokens (token, audit_id, user_id, format, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING`,
      [token, audit_id, userId, format, expiresAt],
    );

    return res.json(envOk({
      download_url: `/api/mcp/exports/${token}`,
      format,
      expires_at: expiresAt.toISOString(),
      audit_id: audit.id,
      url: audit.url,
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── GET /api/mcp/exports/:token (unauthenticated, token-gated) ─────────────

router.get('/exports/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    const pool = getPool();

    const { rows } = await pool.query(
      `SELECT et.audit_id, et.format, et.expires_at, a.url, a.visibility_score, a.result, a.created_at
       FROM mcp_export_tokens et
       JOIN audits a ON a.id = et.audit_id
       WHERE et.token = $1`,
      [token],
    );

    if (!rows.length) {
      return res.status(404).json(envFail('Export not found'));
    }

    const row = rows[0];
    if (new Date(row.expires_at) < new Date()) {
      return res.status(410).json(envFail('Export link has expired'));
    }

    if (row.format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="aivis-audit-${row.audit_id}.json"`);
      return res.json({
        audit_id: row.audit_id,
        url: row.url,
        visibility_score: row.visibility_score,
        scanned_at: row.created_at,
        exported_at: new Date().toISOString(),
        result: row.result,
      });
    }

    // PDF: return structured JSON as fallback (PDF generation can be added later)
    res.setHeader('Content-Type', 'application/json');
    return res.json(envOk({
      message: 'PDF export is not yet available via MCP. Use JSON format instead.',
      fallback_format: 'json',
      audit_id: row.audit_id,
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── GET /api/mcp/history ────────────────────────────────────────────────────

router.get('/history', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const url = String(req.query.url || '');
    const days = Math.min(Math.max(parseInt(String(req.query.days)) || 90, 1), 365);

    if (!url) {
      return res.status(400).json(envFail('url query parameter is required'));
    }

    const normalized = normalizePublicHttpUrl(url);
    if (!normalized.ok) {
      return res.status(400).json(envFail(normalized.error));
    }

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, visibility_score, created_at FROM audits
       WHERE user_id = $1 AND workspace_id = $2 AND url = $3
         AND created_at >= NOW() - INTERVAL '1 day' * $4
       ORDER BY created_at DESC`,
      [userId, workspaceId, normalized.url, days],
    );

    const scores = rows.map((r: any) => Number(r.visibility_score)).filter(Number.isFinite);
    return res.json(envOk({
      url: normalized.url,
      period_days: days,
      data_points: rows.map((r: any) => ({
        audit_id: r.id,
        score: r.visibility_score,
        scanned_at: r.created_at,
      })),
      summary: {
        count: rows.length,
        avg_score: scores.length ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length) : null,
        best: scores.length ? Math.max(...scores) : null,
        worst: scores.length ? Math.min(...scores) : null,
        trend: scores.length >= 2 ? (scores[0] > scores[scores.length - 1] ? 'improving' : scores[0] < scores[scores.length - 1] ? 'declining' : 'stable') : null,
      },
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── POST /api/mcp/compare ───────────────────────────────────────────────────

router.post('/compare', async (req: Request, res: Response) => {
  try {
    const { urls } = req.body || {};
    if (!Array.isArray(urls) || urls.length < 2 || urls.length > 10) {
      return res.status(400).json(envFail('urls must be an array of 2-10 URLs'));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const pool = getPool();

    const results: any[] = [];
    for (const rawUrl of urls) {
      const normalized = normalizePublicHttpUrl(String(rawUrl));
      if (!normalized.ok) {
        results.push({ url: rawUrl, error: normalized.error, visibility_score: null });
        continue;
      }

      const { rows } = await pool.query(
        `SELECT url, visibility_score, result, created_at FROM audits
         WHERE user_id = $1 AND workspace_id = $2 AND url = $3
         ORDER BY created_at DESC LIMIT 1`,
        [userId, workspaceId, normalized.url],
      );

      if (!rows.length) {
        results.push({ url: normalized.url, error: 'No audit found for this URL', visibility_score: null });
        continue;
      }

      const row = rows[0];
      const r = row.result || {};
      results.push({
        url: row.url,
        visibility_score: row.visibility_score,
        scanned_at: row.created_at,
        category_scores: {
          content: r.content_analysis?.score ?? r.category_scores?.content ?? null,
          technical: r.technical_signals?.score ?? r.category_scores?.technical ?? null,
          schema: r.schema_markup?.score ?? r.category_scores?.schema ?? null,
          trust: r.trust_signals?.score ?? r.category_scores?.trust ?? null,
        },
      });
    }

    // Sort by visibility score descending for ranking
    const ranked = [...results]
      .filter((r) => r.visibility_score != null)
      .sort((a, b) => (b.visibility_score || 0) - (a.visibility_score || 0))
      .map((r, i) => ({ ...r, rank: i + 1 }));

    return res.json(envOk({
      compared: ranked.length,
      results: ranked,
      errors: results.filter((r) => r.error),
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── POST /api/mcp/citation-test ─────────────────────────────────────────────

router.post('/citation-test', async (req: Request, res: Response) => {
  try {
    const { url, queries, platforms } = req.body || {};
    if (!url || typeof url !== 'string') {
      return res.status(400).json(envFail('url is required'));
    }
    if (!Array.isArray(queries) || queries.length < 1 || queries.length > 10) {
      return res.status(400).json(envFail('queries must be an array of 1-10 strings'));
    }

    const normalized = normalizePublicHttpUrl(url);
    if (!normalized.ok) {
      return res.status(400).json(envFail(normalized.error));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const testId = crypto.randomUUID();
    const pool = getPool();

    // Citation testing starts at Alignment (owner rule, 17 Dec 2026).
    const { rows: userRows } = await pool.query(`SELECT tier FROM users WHERE id = $1`, [userId]);
    const userTier = userRows[0]?.tier || 'observer';
    if (!meetsMinimumTier(userTier, 'alignment')) {
      return res.status(403).json(envFail('Citation testing requires the Alignment plan or higher.'));
    }
    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) {
      return res.status(402).json(envFail(trialQuota.error || 'Trial citation test limit reached.'));
    }
    const validPlatforms = ['chatgpt', 'claude', 'gemini', 'perplexity'];
    const requestedPlatforms = (platforms || validPlatforms).filter((p: string) => validPlatforms.includes(p));

    // Create the citation test record
    await pool.query(
      `INSERT INTO citation_tests (id, user_id, workspace_id, url, queries, platforms, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT DO NOTHING`,
      [testId, userId, workspaceId, normalized.url, JSON.stringify(queries), JSON.stringify(requestedPlatforms), 'pending'],
    );

    return res.json(envOk({
      test_id: testId,
      status: 'pending',
      url: normalized.url,
      query_count: queries.length,
      platforms: requestedPlatforms,
      message: 'Citation test queued. Results typically available within 30-60 seconds.',
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── POST /api/mcp/remediation-plan ──────────────────────────────────────────

router.post('/remediation-plan', async (req: Request, res: Response) => {
  try {
    const { audit_id, focus_categories } = req.body || {};
    if (!audit_id) {
      return res.status(400).json(envFail('audit_id is required'));
    }

    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const pool = getPool();

    const { rows } = await pool.query(
      `SELECT id, url, visibility_score, result FROM audits
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3 AND status IN ('complete', 'completed')`,
      [audit_id, userId, workspaceId],
    );

    if (!rows.length) {
      return res.status(404).json(envFail('Completed audit not found'));
    }

    const audit = rows[0];
    const result = audit.result || {};
    const recommendations = result.recommendations || [];
    const findings = result.findings || result.evidence_manifest || [];
    const validCategories = ['schema', 'content', 'technical', 'performance', 'trust'];
    const focusSet = new Set(
      (focus_categories || []).filter((c: string) => validCategories.includes(c))
    );

    // Build remediation plan from findings and recommendations
    const plan = recommendations.map((rec: any, i: number) => {
      const code = rec.code || `REC-${String(i + 1).padStart(3, '0')}`;
      const relatedFindings = findings.filter(
        (f: any) => f.category === rec.category || (rec.finding_codes || []).includes(f.code)
      );

      return {
        code,
        title: rec.title,
        priority: rec.priority,
        category: rec.category,
        description: rec.description || rec.details || null,
        effort: rec.effort || 'medium',
        related_findings: relatedFindings.map((f: any, fi: number) => ({
          code: f.code || `FND-${String(fi + 1).padStart(3, '0')}`,
          title: f.title || f.label || f.key,
          severity: f.severity || f.status || 'info',
        })),
        implementation_hint: rec.implementation_hint || rec.how_to_fix || null,
      };
    });

    // If focus_categories provided, filter and sort accordingly
    const filtered = focusSet.size > 0
      ? plan.filter((p: any) => focusSet.has(p.category))
      : plan;

    // Sort by priority: critical > high > medium > low
    const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    filtered.sort((a: any, b: any) =>
      (priorityOrder[a.priority] ?? 4) - (priorityOrder[b.priority] ?? 4)
    );

    return res.json(envOk({
      audit_id: audit.id,
      url: audit.url,
      current_score: audit.visibility_score,
      total_recommendations: plan.length,
      filtered_count: filtered.length,
      focus_categories: focusSet.size > 0 ? [...focusSet] : null,
      steps: filtered,
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── GET /api/mcp/methodology ────────────────────────────────────────────────

router.get('/methodology', async (_req: Request, res: Response) => {
  return res.json(envOk({
    name: 'AiVIS Cite Ledger Visibility Score',
    version: '2.1',
    description:
      'Measures evidence-backed AI citation readiness without collapsing every signal into a generic visibility claim. The score distinguishes retrieval authority, entity confidence, citation behavior, answer precision, query consistency, knowledge compression, semantic clarity, and replacement risk.',
    categories: {
      content: {
        weight: 0.30,
        description:
          'Answer precision, knowledge compression, topical depth, heading structure, FAQ presence, TL;DR blocks, and direct-answer formatting.',
      },
      technical: {
        weight: 0.25,
        description: 'HTTPS, response time, canonical tags, robots.txt, sitemap.xml, mobile-friendly, LCP',
      },
      schema: {
        weight: 0.25,
        description:
          'JSON-LD structured data, Open Graph tags, meta descriptions, completeness of schema markup, product taxonomy, and entity disambiguation anchors.',
      },
      trust: {
        weight: 0.15,
        description:
          'Retrieval authority, citation frequency, third-party footprint, author attribution, citation readiness, and entity confidence.',
      },
      performance: {
        weight: 0.05,
        description: 'Page load speed, core web vitals proxies, asset optimization',
      },
    },
    diagnostic_dimensions: [
      { key: 'retrieval_authority', description: 'How often authoritative web or SERP evidence supports the entity.' },
      { key: 'entity_confidence', description: 'How consistently the system resolves the canonical entity and its aliases.' },
      { key: 'citation_frequency', description: 'How often the entity is cited or matched to ledger-backed evidence across tested prompts.' },
      { key: 'answer_precision', description: 'How cleanly the page supports concise answers to intent-specific prompts.' },
      { key: 'query_consistency', description: 'How stable the entity remains across intent, comparative, and AI-style query families.' },
      { key: 'knowledge_compression', description: 'How well the product, category, and differentiators compress into model-readable summaries.' },
      { key: 'semantic_clarity', description: 'How little structural noise, duplicate intent, or taxonomy conflict appears in extraction.' },
      { key: 'competitive_replacement_risk', description: 'How often competitors or third-party explainers displace the entity in answer contexts.' },
    ],
    enterprise_scale_note:
      'High-authority enterprise domains may show strong retrieval authority and entity confidence while still exposing extraction noise, taxonomy fragmentation, or abstraction loss. Those findings indicate structural dilution, not a blanket claim that the brand is invisible.',
    score_range: { min: 0, max: 100 },
    interpretation: {
      '0-30': 'Critical citation-readiness gap - ledger evidence indicates weak extraction, citation, or entity resolution for the tested query set.',
      '31-55': 'Below average - material structural or citation gaps reduce answer precision for the tested query set.',
      '56-75': 'Mixed - baseline visibility exists, but semantic clarity, query consistency, or citation preference can improve.',
      '76-90': 'Strong - well-structured for AI extraction with targeted optimization opportunities.',
      '91-100': 'Excellent - strong evidence-backed citation readiness across tested dimensions.',
    },
  }));
});

// ── GET /api/mcp/usage ──────────────────────────────────────────────────────

router.get('/usage', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).mcpUserId;
    const workspaceId = (req as any).mcpWorkspaceId;
    const pool = getPool();

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);

    const used = await getMonthlyMcpUsage(userId, workspaceId, monthStart, monthEnd);

    const { rows: userRows } = await pool.query(
      `SELECT tier FROM users WHERE id = $1`,
      [userId],
    );

    const tier = (userRows[0]?.tier || 'observer') as CanonicalTier;
    const limits = TIER_LIMITS[uiTierFromCanonical(tier)];
    const aiGeneration = getScoreFixAiGenerationReadiness();

    return res.json(envOk({
      tier,
      month: monthStart,
      scans_used: used,
      scans_limit: limits?.scansPerMonth ?? 0,
      scans_remaining: Math.max(0, (limits?.scansPerMonth ?? 0) - used),
      has_api_access: limits?.hasApiAccess ?? false,
      ai_generation: aiGeneration,
    }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

// ── Agent request log observability endpoints ─────────────────────────────

router.get('/requests', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).mcpUserId;
    if (!userId) return res.status(401).json(envFail('Auth required'));
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
    const source = req.query.source as string | undefined;
    const tool = req.query.tool as string | undefined;
    const status = req.query.status as string | undefined;
    const daysBack = Number(req.query.days_back) || 30;
    const { rows, total } = await listAgentRequests(String(userId), {
      limit, offset,
      source: source as any,
      tool,
      status: status as any,
      daysBack,
    });
    return res.json(envOk(rows, { total, limit, offset }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

router.get('/requests/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).mcpUserId;
    if (!userId) return res.status(401).json(envFail('Auth required'));
    const rows = await getAgentRequestUsageSummary(String(userId));
    return res.json(envOk(rows));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

router.get('/admin/requests/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).mcpUserId;
    if (!userId) return res.status(401).json(envFail('Auth required'));

    const actor = await getUserById(String(userId));
    if (String(actor?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json(envFail('Platform owner admin role required'));
    }

    const source = req.query.source as AgentRequestSource | undefined;
    const status = req.query.status as any;
    const daysBack = Number(req.query.days_back) || 30;
    const summary = await getPlatformAgentRequestUsageSummary({ daysBack, source, status });
    return res.json(envOk(summary, { days_back: Math.min(Math.max(daysBack, 1), 365) }));
  } catch (err: any) {
    return res.status(500).json(envFail(err.message));
  }
});

export default router;

