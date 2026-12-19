/**
 * Auto Score Fix Service
 *
 * Generates evidence-backed code fixes from audit data using LLM analysis,
 * then creates real pull requests on GitHub, GitLab, or Bitbucket via REST API.
 * No git binary required - all PR operations use provider REST APIs.
 *
 * Credit model:
 *   - Cost: AUTO_SCORE_FIX_CREDIT_COST credits per job
 *   - Minimum balance required: AUTO_SCORE_FIX_CREDIT_COST
 *   - PR expires after 48 hours
 *   - No refund after confirmed PR or code push
 *   - Full refund only for technical failures before code reaches VCS
 */

import crypto from 'crypto';
import { getPool, executeTransaction, isDatabaseAvailable } from './postgresql.js';
import { CROSS_SITE_KEY, ledgerSiteKeySql } from './patternSiteSchema.js';
import { consumePackCredits } from './scanPackCredits.js';
import { appendCreditLedgerEvent, getCreditLedgerBalance } from './creditLedger.js';
import {
  computeLatentPriority,
  computeQueueDelayMs,
  normalizeFairnessBoost,
  type AgentExecutionProfile,
  type ExecutionRequest,
} from './executionExchange.js';
import {
  callAIProvider,
  SCOREFIX_CODE_GEN_CHAIN,
  SIGNAL_AI1,
  normalizeAiProvider,
  type AiProviderInput,
} from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';
import { resolveScoreFixModelChoice, scoreFixModelChoiceById } from './scoreFixModelChoices.js';
import { isGitHubAppConfigured, getInstallationForUser, getInstallationForWorkspace, getInstallationToken, createPRViaApp } from './githubAppService.js';
import { mapRuleResultsToIntents, getDeterministicIntents } from './fixIntentMapper.js';
import { buildDeterministicPatches } from './deterministicPatchBuilder.js';
import { generateLineDiff, type FileDiff } from './fixDiffService.js';
import { uiTierFromCanonical } from '@aivis/shared-types/server';
import type { SSFRRuleResult, SSFREvidenceItem } from '@aivis/shared-types';
import type { AutofixInput } from '../types/bragContract.js';
import { publishCCPREvent } from './citationControlPlane.js';
import { fetchScreenshot } from './geekflareService.js';
import { persistRemoteScreenshot } from './screenshotArtifactStore.js';
import { workerRetryBackoff, sleep } from './workerRetryBackoff.js';

// ─── Constants ────────────────────────────────────────────────────────────────

export const AUTO_SCORE_FIX_CREDIT_COST = 10;
export const FIX_LEARNING_PATTERN_THRESHOLD_ATTEMPTS = 3;
export const FIX_LEARNING_PATTERN_THRESHOLD_SUCCESS_RATE = 0.6; // 60%
export const FIX_JOB_LOCK_TTL_SECONDS = 3600; // 1 hour max lock hold
export const AUTO_SCORE_FIX_EXPIRY_HOURS = 48;
export const AUTO_SCORE_FIX_REFUND_PERCENT = 0;
export const AUTO_SCORE_FIX_FEE_PERCENT = 0;

/**
 * Ledger Watch Mode, ScoreFix tier always-on configuration.
 *
 * The background worker uses these values when operating in continuous
 * evidence repair mode for Score Fix subscribers.
 *
 * continuousMonitoring, enables the always-on repair loop
 * intervalHours       , how often to evaluate ledger drift (default: 6h)
 * autoFixThreshold    , minimum visibility score below which a repair PR
 *                        is auto-queued without manual trigger (0–100)
 * maxPRsPerWeek       , hard cap on auto-generated PRs per user per week;
 *                        prevents runaway spend and merge noise
 */
// No scheduled loop reads intervalHours or autoFixThreshold yet, so
// continuousMonitoring stays false until a watch worker exists. Only
// maxPRsPerWeek is enforced today.
export const LEDGER_WATCH_CONFIG = {
  continuousMonitoring: false,
  intervalHours: 6,
  autoFixThreshold: 70,
  maxPRsPerWeek: 5,
} as const;

/**
 * AutoFix execution mode, must be explicitly escalated to production_pr.
 *
 * dry_run      , generate fix plan + diff preview, no VCS write. Default.
 * review_pr    , open a pull request against the branch the user picked in
 *                the ScoreFix wizard. Nothing is merged: the user reviews and
 *                merges the PR in their own repo. This is the paid ScoreFix
 *                job the /api/auto-score-fix/jobs route submits.
 * staging_pr   , create PR on a staging/preview branch; no main-branch write.
 * production_pr, create PR targeting the actual base branch.
 *                 Requires alignment+ tier AND a manual override token.
 */
export type AutoFixMode = 'dry_run' | 'review_pr' | 'staging_pr' | 'production_pr';

/** Minimum tier required to escalate to production_pr */
export const PRODUCTION_PR_MIN_TIER = 'alignment' as const;

export type VcsProvider = 'github' | 'gitlab' | 'bitbucket';
export type ScreenshotMode = 'off' | 'on' | 'auto';
export type JobStatus =
  | 'pending'
  | 'generating'
  | 'creating_pr'
  | 'pending_approval'
  | 'cancelled'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'failed';

export interface AutoScoreFixJobInput {
  userId: string;
  workspaceId: string;
  auditId?: string;
  targetUrl: string;
  vcsProvider: VcsProvider;
  repoOwner: string;
  repoName: string;
  repoBranch: string;
  encryptedToken: string;
  repoTree?: string[];
  /**
   * Execution mode. Defaults to 'dry_run' when omitted.
   * 'production_pr' requires alignment+ tier + productionOverrideToken.
   */
  mode?: AutoFixMode;
  /**
   * Required when mode = 'production_pr'.
   * Must be a server-side token stored in the users table (production_override_token).
   * Prevents accidental production PR creation from the UI default path.
   */
  productionOverrideToken?: string;
  screenshotMode?: ScreenshotMode;
  /**
   * Score Fix model picker choice id (scoreFixModelChoices.ts), already
   * checked against the user's tier by the route. null/undefined means the
   * default chain. The picked model runs first; the default chain follows.
   */
  modelChoice?: string | null;
  /**
   * BRAG-validated evidence bundle, produced by buildAutofixContext().
   * When present, Autofix uses ONLY BRAG-approved findings.
   * Takes precedence over auditEvidence for fix generation when supplied.
   */
  bragContext?: AutofixInput;
  auditEvidence: {
    visibility_score: number;
    recommendations: Array<{
      title: string;
      description: string;
      priority: string;
      category: string;
      implementation?: string;
      evidence_ids?: string[];
    }>;
    technical_signals?: Record<string, unknown>;
    schema_markup?: Record<string, unknown>;
    content_analysis?: Record<string, unknown>;
    private_exposure_scan?: {
      summary?: {
        exposure_surface_score?: number;
        score_band?: string;
        verdict?: string;
        top_priorities?: string[];
      };
      findings?: Array<{
        title?: string;
        domain?: string;
        severity?: string;
        what_was_observed?: string;
        fix_path?: string[];
      }>;
    };
  };
}

export interface FileChange {
  path: string;
  content: string;
  operation: 'create' | 'update';
  justification: string;
  /** Line-level diff (populated during PR creation when before-content is available) */
  diff?: FileDiff;
  /** True when this patch was generated deterministically without LLM */
  is_deterministic?: boolean;
  /** Non-fatal validation warnings from the patch validator */
  validation_warnings?: string[];
}

export interface AutoScoreFixPlan {
  summary: string;
  score_before: number;
  projected_score_lift: string;
  evidence_count: number;
  file_changes: FileChange[];
  pr_title: string;
  pr_body: string;
  /** Number of file changes generated without LLM (deterministic engine) */
  deterministic_patches_count?: number;
  /** Model traceability for deterministic/explorable generation paths */
  model_trace?: {
    codegen_model: string;
    attempted_models: string[];
    cross_reference_models?: string[];
    cross_reference_status?: 'not_run' | 'validated' | 'degraded';
  };
}

const SCOREFIX_CODE_GEN_PRIMARY_CHAIN = [
  ...SCOREFIX_CODE_GEN_CHAIN,
  normalizeAiProvider(SIGNAL_AI1.model),
];

/** The default chain, with the user's picked model (if any) tried first. */
export function codeGenChainFor(modelChoice: string | null | undefined): Array<AiProviderInput> {
  const choice = scoreFixModelChoiceById(modelChoice);
  if (!choice) return [...SCOREFIX_CODE_GEN_PRIMARY_CHAIN];
  const rest = SCOREFIX_CODE_GEN_PRIMARY_CHAIN.filter(
    (m) => normalizeAiProvider(m).model !== choice.model,
  );
  return [choice.model, ...rest];
}

const SCOREFIX_CROSS_REFERENCE_MODELS = [
  'anthropic/claude-sonnet-4.5',
  'openai/gpt-5.1',
];

function shouldRunScoreFixCrossReference(): boolean {
  const raw = String(process.env.SCOREFIX_ENABLE_CROSS_REFERENCE ?? 'true').toLowerCase().trim();
  return raw !== '0' && raw !== 'false' && raw !== 'off' && raw !== 'no';
}

function parseFixPlanPayload(raw: string): AutoScoreFixPlan {
  try {
    return JSON.parse(raw) as AutoScoreFixPlan;
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('LLM did not return parseable JSON for fix plan');
    return JSON.parse(match[0]) as AutoScoreFixPlan;
  }
}

async function runScoreFixCrossReference(
  input: AutoScoreFixJobInput,
  plan: AutoScoreFixPlan,
): Promise<{ models: string[]; status: 'validated' | 'degraded' }> {
  const validators = SCOREFIX_CROSS_REFERENCE_MODELS.slice();
  if (!validators.length) return { models: [], status: 'degraded' };

  const prompt = [
    'You are validating an evidence-backed code fix plan for traceability and safety.',
    'Respond with compact JSON only: {"verdict":"accept|revise","issues":["..."],"notes":"..."}.',
    'Reject if the plan invents files not implied by repo_tree, lacks evidence linkage, or has risky unstated assumptions.',
    `TARGET_URL: ${input.targetUrl}`,
    `REPO: ${input.repoOwner}/${input.repoName}@${input.repoBranch}`,
    `PLAN_JSON: ${JSON.stringify(plan)}`,
  ].join('\n\n');

  let validated = false;
  for (const validator of validators) {
    try {
      const raw = await callAIProvider({
        providerInput: validator,
        prompt,
        apiKey: process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '',
        opts: {
          max_tokens: 800,
          temperature: 0.0,
          responseFormat: 'json_object',
          timeoutMs: 20_000,
        },
      });
      const parsed = JSON.parse(raw) as { verdict?: string };
      if (String(parsed?.verdict || '').toLowerCase() === 'accept') {
        validated = true;
        break;
      }
    } catch {
      // Best-effort validator path; generation remains non-blocking.
    }
  }

  return {
    models: validators,
    status: validated ? 'validated' : 'degraded',
  };
}

type JobExecutionRow = {
  id: string;
  user_id: string;
  workspace_id: string;
  audit_id: string | null;
  target_url: string;
  vcs_provider: VcsProvider;
  repo_owner: string;
  repo_name: string;
  repo_branch: string;
  pr_number: number | null;
  status: JobStatus;
  fix_plan: AutoScoreFixPlan | null;
  evidence_snapshot: AutoScoreFixJobInput['auditEvidence'];
  encrypted_token: string | null;
  user_tier: string;
  screenshot_mode: ScreenshotMode;
  before_screenshot_url: string | null;
  after_screenshot_url: string | null;
  /** Score Fix model picker choice id, or null for the default chain. */
  codegen_model_choice: string | null;
  created_at: string;
};

async function refundFailureCredits(userId: string, jobId: string, amount: number): Promise<void> {
  const pool = getPool();
  const refundAmount = Math.round(Math.max(0, Number(amount || 0)) * 100) / 100;
  if (refundAmount <= 0) return;

  await executeTransaction(async (client: any) => {
    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + $2)::numeric, 2),
             updated_at = NOW()`,
      [userId, refundAmount]
    );

    const { rows } = await client.query(
      'SELECT credits_remaining FROM scan_pack_credits WHERE user_id = $1',
      [userId]
    );
    await appendCreditLedgerEvent({
      userId,
      type: 'refund',
      delta: refundAmount,
      source: 'system',
      requestId: `asf-refund-failure:${jobId}`,
      metadata: { jobId, reason: 'auto_score_fix_refund_failure' },
      client,
    });

    const balanceAfter = await getCreditLedgerBalance(userId, client);

    await client.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userId,
        refundAmount,
        balanceAfter,
        'auto_score_fix_refund_failure',
        JSON.stringify({ jobId, reason: 'Job failed - full refund' }),
      ]
    );
  });
}

// ─── Token Encryption ─────────────────────────────────────────────────────────

const ENCRYPTION_KEY_MATERIAL = (() => {
  const key = (process.env.JWT_SECRET || '').trim();
  if (!key && process.env.NODE_ENV === 'production') {
    throw new Error('VCS token encryption requires JWT_SECRET in production');
  }
  return key || 'aivis-default-key-dev-only';
})();

function deriveKey(): Buffer {
  return crypto.createHash('sha256').update(ENCRYPTION_KEY_MATERIAL).digest();
}

export function encryptVcsToken(plainToken: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainToken, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':');
}

export function decryptVcsToken(stored: string): string {
  const parts = stored.split(':');
  if (parts.length !== 3) throw new Error('Invalid token format');
  const [ivHex, authTagHex, encryptedHex] = parts;
  const key = deriveKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function tokenHint(plain: string): string {
  if (plain.length <= 8) return '****';
  return plain.slice(0, 4) + '****' + plain.slice(-4);
}

// ─── VCS Token Store ─────────────────────────────────────────────────────────

export async function saveVcsToken(
  userId: string,
  provider: VcsProvider,
  plainToken: string
): Promise<void> {
  const pool = getPool();
  const enc = encryptVcsToken(plainToken);
  const hint = tokenHint(plainToken);
  const scopeHint = provider === 'github' ? ['repo', 'pull_request'] : ['api', 'merge_request'];
  await pool.query(
    `INSERT INTO vcs_tokens (user_id, provider, encrypted_token, token_hint, scopes, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (user_id, provider) DO UPDATE
       SET encrypted_token = $3, token_hint = $4, scopes = $5, updated_at = NOW()`,
    [userId, provider, enc, hint, scopeHint]
  );
}

export async function getVcsToken(
  userId: string,
  provider: VcsProvider
): Promise<{ encrypted: string; hint: string } | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    'SELECT encrypted_token, token_hint FROM vcs_tokens WHERE user_id = $1 AND provider = $2',
    [userId, provider]
  );
  if (!rows.length) return null;
  return { encrypted: rows[0].encrypted_token, hint: rows[0].token_hint };
}

export async function listVcsTokens(
  userId: string
): Promise<Array<{ provider: string; hint: string; updated_at: string }>> {
  const pool = getPool();
  const { rows } = await pool.query(
    'SELECT provider, token_hint, updated_at FROM vcs_tokens WHERE user_id = $1 ORDER BY provider',
    [userId]
  );
  return rows.map((r) => ({ provider: r.provider, hint: r.token_hint, updated_at: r.updated_at }));
}

export async function deleteVcsToken(userId: string, provider: VcsProvider): Promise<void> {
  const pool = getPool();
  await pool.query('DELETE FROM vcs_tokens WHERE user_id = $1 AND provider = $2', [userId, provider]);
}

// ─── Repo Tree Fetch ──────────────────────────────────────────────────────────

export async function fetchRepoTreePaths(
  token: string,
  owner: string,
  repo: string,
  branch: string
): Promise<string[]> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
    },
  });
  if (!res.ok) return [];
  const data = await res.json() as any;
  return Array.isArray(data?.tree)
    ? data.tree
      .filter((item: any) => item.type === 'blob')
      .slice(0, 300)
      .map((item: any) => String(item.path))
    : [];
}

// ─── LLM Fix Plan Generation ──────────────────────────────────────────────────

export async function generateFixPlan(input: AutoScoreFixJobInput): Promise<AutoScoreFixPlan> {
  const topRecs = (input.auditEvidence.recommendations || [])
    .filter((r) => r.priority === 'high' || r.priority === 'medium')
    .slice(0, 8);

  const evidenceJson = JSON.stringify(
    {
      target_url: input.targetUrl,
      current_score: input.auditEvidence.visibility_score,
      top_recommendations: topRecs,
      technical_signals: input.auditEvidence.technical_signals || {},
      schema_markup: input.auditEvidence.schema_markup || {},
      private_exposure_scan: input.auditEvidence.private_exposure_scan
        ? {
          summary: input.auditEvidence.private_exposure_scan.summary || {},
          findings: Array.isArray(input.auditEvidence.private_exposure_scan.findings)
            ? input.auditEvidence.private_exposure_scan.findings.slice(0, 15)
            : [],
        }
        : null,
    },
    null,
    2
  );

  const repoTreeSection = input.repoTree?.length
    ? `\nREPOSITORY FILE STRUCTURE (actual file paths in ${input.repoOwner}/${input.repoName}@${input.repoBranch}):\n${input.repoTree.join('\n')}\n\nIMPORTANT: Only create or update files at paths that follow the conventions visible in the repository structure above. Match the existing directory layout, naming conventions, and framework patterns. Do NOT invent paths that conflict with or ignore the repo structure.`
    : '';

  const promptConfig = renderPrompt('scorefix.fix_plan', {
    evidenceJson,
    repoTreeSection,
    repoTreeShown: Boolean(input.repoTree?.length),
    scoreBefore: input.auditEvidence.visibility_score,
    targetUrl: input.targetUrl,
  });

  let parsed: AutoScoreFixPlan | null = null;
  const attemptedModels: string[] = [];
  let selectedModel = '';
  let lastError: unknown = null;

  for (const modelConfig of codeGenChainFor(input.modelChoice)) {
    const normalized = normalizeAiProvider(modelConfig);
    attemptedModels.push(normalized.model);
    try {
      const raw = await callAIProvider({
        providerInput: normalized,
        prompt: promptConfig.prompt,
        apiKey: process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '',
        opts: {
          systemPrompt: promptConfig.systemPrompt,
          max_tokens: 4000,
          temperature: 0.15,
          responseFormat: 'json_object',
          timeoutMs: 45_000,
        },
      });

      parsed = parseFixPlanPayload(raw);
      selectedModel = normalized.model;
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!parsed) {
    const reason = lastError instanceof Error ? lastError.message : 'Unknown model chain error';
    throw new Error(`ScoreFix code-gen chain failed: ${reason}`);
  }

  if (!parsed.file_changes || !Array.isArray(parsed.file_changes)) {
    throw new Error('Fix plan missing file_changes array');
  }

  parsed.model_trace = {
    codegen_model: selectedModel || attemptedModels[0] || SIGNAL_AI1.model,
    attempted_models: attemptedModels,
    cross_reference_status: 'not_run',
  };

  if (shouldRunScoreFixCrossReference()) {
    const validation = await runScoreFixCrossReference(input, parsed);
    parsed.model_trace = {
      ...parsed.model_trace,
      cross_reference_models: validation.models,
      cross_reference_status: validation.status,
    };
  }

  return parsed;
}

// ─── Hybrid Fix Plan (deterministic first, LLM second) ───────────────────────

/**
 * Load SSFR rule results and evidence for an audit from the database.
 * Returns empty arrays when the audit has no SSFR data.
 */
async function loadSsfrDataForAudit(auditId: string): Promise<{
  ruleResults: SSFRRuleResult[];
  evidence: SSFREvidenceItem[];
}> {
  const pool = getPool();

  const [rrRes, evRes] = await Promise.all([
    pool.query<{
      rule_id: string; family: string; title: string; passed: boolean;
      severity: string; is_hard_blocker: boolean; score_cap: number | null;
      evidence_ids: unknown; details: unknown;
    }>(
      `SELECT rule_id, COALESCE(family,'source') AS family, COALESCE(title,'') AS title,
              passed, COALESCE(severity,'medium') AS severity,
              COALESCE(is_hard_blocker, false) AS is_hard_blocker,
              score_cap,
              COALESCE(evidence_ids, '[]'::jsonb)::jsonb AS evidence_ids,
              details
       FROM audit_rule_results
       WHERE audit_id = $1`,
      [auditId],
    ),
    pool.query<{
      family: string; evidence_key: string; value: unknown;
      source: string; confidence: string; notes: unknown;
    }>(
      `SELECT COALESCE(family,'source') AS family, COALESCE(evidence_key,'') AS evidence_key,
              value, COALESCE(source,'scraper') AS source,
              COALESCE(confidence, 1.0) AS confidence,
              notes
       FROM audit_evidence
       WHERE audit_id = $1`,
      [auditId],
    ),
  ]);

  const ruleResults: SSFRRuleResult[] = rrRes.rows.map(r => ({
    family: r.family as SSFRRuleResult['family'],
    rule_id: r.rule_id,
    title: r.title,
    passed: r.passed,
    severity: (r.severity ?? 'medium') as SSFRRuleResult['severity'],
    is_hard_blocker: r.is_hard_blocker,
    score_cap: r.score_cap ?? undefined,
    evidence_ids: Array.isArray(r.evidence_ids) ? (r.evidence_ids as string[]) : [],
    details: r.details ? (r.details as Record<string, unknown>) : undefined,
  }));

  const evidence: SSFREvidenceItem[] = evRes.rows.map(e => ({
    family: e.family as SSFREvidenceItem['family'],
    evidence_key: e.evidence_key,
    value: e.value,
    source: e.source,
    status: 'present' as const,
    confidence: parseFloat(String(e.confidence)),
    notes: e.notes,
  }));

  return { ruleResults, evidence };
}

/**
 * Hybrid plan generation:
 *  1. Load SSFR rule results from DB (if auditId present)
 *  2. Build deterministic patches for auto-generatable rules
 *  3. Fall back to LLM only for non-deterministic issues
 *
 * The returned plan has `is_deterministic` flagged per file change.
 * Diffs are generated from empty "before" at this stage, they are
 * enriched with real repo content later in processAutoScoreFixJob().
 */
export async function generateHybridFixPlan(
  input: AutoScoreFixJobInput,
): Promise<AutoScoreFixPlan> {
  // Step 1, Load SSFR data from DB if we have an audit_id
  let ruleResults: SSFRRuleResult[] = [];
  let evidence: SSFREvidenceItem[] = [];

  if (input.auditId) {
    try {
      ({ ruleResults, evidence } = await loadSsfrDataForAudit(input.auditId));
    } catch (err: unknown) {
      console.warn('[AutoScoreFix] Failed to load SSFR data for hybrid plan:', (err as Error).message);
    }
  }

  // Step 2, Build deterministic patches
  const intents = mapRuleResultsToIntents(ruleResults, evidence, input.targetUrl);
  const deterministicIntents = getDeterministicIntents(intents);
  const deterministicPatches = buildDeterministicPatches(
    deterministicIntents,
    evidence,
    input.targetUrl,
    {}, // before-content populated later from GitHub
  );

  const deterministicChanges: FileChange[] = deterministicPatches.map(p => ({
    path: p.targetFile,
    content: p.content,
    operation: p.operation,
    justification: p.justification,
    diff: p.diff,
    is_deterministic: true,
    validation_warnings: p.validation.warnings,
  }));

  // Step 3, If no/few deterministic patches, supplement with LLM plan
  // Always call LLM for content rewrites and non-deterministic issues
  const llmPlan = await generateFixPlan(input);

  // Merge: deterministic patches take priority; LLM fills the gaps
  // Deduplicate by target path, deterministic wins
  const deterministicPaths = new Set(deterministicChanges.map(c => c.path));
  const llmChanges = llmPlan.file_changes.filter(c => !deterministicPaths.has(c.path));

  const allChanges = [
    ...deterministicChanges,
    ...llmChanges.map(c => ({ ...c, is_deterministic: false })),
  ].slice(0, 8); // cap at 8 file changes

  return {
    summary: deterministicChanges.length > 0
      ? `${deterministicChanges.length} deterministic fix(es) + ${llmChanges.length} AI-assisted fix(es). ${llmPlan.summary}`
      : llmPlan.summary,
    score_before: llmPlan.score_before,
    projected_score_lift: llmPlan.projected_score_lift,
    evidence_count: llmPlan.evidence_count + deterministicChanges.length,
    file_changes: allChanges,
    pr_title: llmPlan.pr_title,
    pr_body: llmPlan.pr_body,
    deterministic_patches_count: deterministicChanges.length,
  };
}

// ─── GitHub PR Creation (REST only) ──────────────────────────────────────────

async function createGitHubPR(
  token: string,
  repoOwner: string,
  repoName: string,
  baseBranch: string,
  plan: AutoScoreFixPlan
): Promise<{ pr_number: number; pr_url: string }> {
  const baseUrl = `https://api.github.com/repos/${repoOwner}/${repoName}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
  };

  // 1. Get base branch SHA
  const refRes = await fetch(`${baseUrl}/git/refs/heads/${baseBranch}`, { headers });
  if (!refRes.ok) {
    const err = await refRes.text();
    throw new Error(`GitHub: failed to get base branch ref: ${err.slice(0, 200)}`);
  }
  const refData = await refRes.json() as any;
  const baseSha = refData.object?.sha;
  if (!baseSha) throw new Error('GitHub: could not read base branch SHA');

  // 2. Create fix branch
  const fixBranch = `aivis-scorefix-${new Date().getTime()}`;
  const createBranchRes = await fetch(`${baseUrl}/git/refs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ref: `refs/heads/${fixBranch}`, sha: baseSha }),
  });
  if (!createBranchRes.ok) {
    const err = await createBranchRes.text();
    throw new Error(`GitHub: failed to create fix branch: ${err.slice(0, 200)}`);
  }

  // 3. Commit each file
  for (const change of plan.file_changes) {
    const contentB64 = Buffer.from(change.content, 'utf8').toString('base64');
    // Check if file exists for SHA (needed for update)
    let existingSha: string | undefined;
    try {
      const existRes = await fetch(`${baseUrl}/contents/${change.path}?ref=${fixBranch}`, { headers });
      if (existRes.ok) {
        const existData = await existRes.json() as any;
        existingSha = existData.sha;
      }
    } catch {
      // file doesn't exist - create
    }

    const body: Record<string, unknown> = {
      message: `fix(aivis): ${change.justification.slice(0, 72)}`,
      content: contentB64,
      branch: fixBranch,
    };
    if (existingSha) body.sha = existingSha;

    const putRes = await fetch(`${baseUrl}/contents/${change.path}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    if (!putRes.ok) {
      const err = await putRes.text();
      throw new Error(`GitHub: failed to commit ${change.path}: ${err.slice(0, 200)}`);
    }
  }

  // 4. Create PR
  const prRes = await fetch(`${baseUrl}/pulls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: plan.pr_title,
      body: plan.pr_body,
      head: fixBranch,
      base: baseBranch,
      draft: false,
    }),
  });
  if (!prRes.ok) {
    const err = await prRes.text();
    throw new Error(`GitHub: failed to create PR: ${err.slice(0, 300)}`);
  }
  const prData = await prRes.json() as any;
  return { pr_number: prData.number, pr_url: prData.html_url };
}

// ─── GitLab MR Creation (REST only) ──────────────────────────────────────────

async function createGitLabMR(
  token: string,
  repoOwner: string,
  repoName: string,
  baseBranch: string,
  plan: AutoScoreFixPlan
): Promise<{ pr_number: number; pr_url: string }> {
  const projectPath = encodeURIComponent(`${repoOwner}/${repoName}`);
  const baseUrl = `https://gitlab.com/api/v4/projects/${projectPath}`;
  const headers = {
    'PRIVATE-TOKEN': token,
    'Content-Type': 'application/json',
    'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
  };

  const fixBranch = `aivis-scorefix-${new Date().getTime()}`;

  // Create branch first
  const branchRes = await fetch(`${baseUrl}/repository/branches`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ branch: fixBranch, ref: baseBranch }),
  });
  if (!branchRes.ok) {
    const err = await branchRes.text();
    throw new Error(`GitLab: failed to create branch: ${err.slice(0, 200)}`);
  }

  // Commit all files in a single API call (GitLab supports multi-file commits)
  const actions = plan.file_changes.map((change) => ({
    action: change.operation === 'create' ? 'create' : 'update',
    file_path: change.path,
    content: change.content,
    encoding: 'text',
  }));

  const commitRes = await fetch(`${baseUrl}/repository/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      branch: fixBranch,
      commit_message: `fix(aivis): Auto Score Fix - evidence-backed visibility improvements\n\n${plan.summary}`,
      actions,
    }),
  });
  if (!commitRes.ok) {
    const err = await commitRes.text();
    throw new Error(`GitLab: failed to commit files: ${err.slice(0, 200)}`);
  }

  // Create MR
  const mrRes = await fetch(`${baseUrl}/merge_requests`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source_branch: fixBranch,
      target_branch: baseBranch,
      title: plan.pr_title,
      description: plan.pr_body,
      remove_source_branch: true,
    }),
  });
  if (!mrRes.ok) {
    const err = await mrRes.text();
    throw new Error(`GitLab: failed to create MR: ${err.slice(0, 300)}`);
  }
  const mrData = await mrRes.json() as any;
  return { pr_number: mrData.iid, pr_url: mrData.web_url };
}

// ─── Bitbucket PR Creation (REST only) ───────────────────────────────────────

async function createBitbucketPR(
  token: string,
  repoOwner: string,
  repoName: string,
  baseBranch: string,
  plan: AutoScoreFixPlan
): Promise<{ pr_number: number; pr_url: string }> {
  const baseUrl = `https://api.bitbucket.org/2.0/repositories/${repoOwner}/${repoName}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
  };

  const fixBranch = `aivis-scorefix-${new Date().getTime()}`;

  // Bitbucket: create branch + files via /src with form-data
  const formData = new FormData();
  formData.append('branch', fixBranch);
  formData.append('message', `fix(aivis): Auto Score Fix - ${plan.summary}`);
  formData.append('parents', baseBranch);

  for (const change of plan.file_changes) {
    formData.append(change.path, new Blob([change.content], { type: 'text/plain' }), change.path);
  }

  const srcRes = await fetch(`${baseUrl}/src`, {
    method: 'POST',
    headers,
    body: formData,
  });
  if (!srcRes.ok) {
    const err = await srcRes.text();
    throw new Error(`Bitbucket: failed to create branch/files: ${err.slice(0, 200)}`);
  }

  // Create PR
  const prRes = await fetch(`${baseUrl}/pullrequests`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: plan.pr_title,
      description: plan.pr_body,
      source: { branch: { name: fixBranch } },
      destination: { branch: { name: baseBranch } },
      close_source_branch: true,
    }),
  });
  if (!prRes.ok) {
    const err = await prRes.text();
    throw new Error(`Bitbucket: failed to create PR: ${err.slice(0, 300)}`);
  }
  const prData = await prRes.json() as any;
  return { pr_number: prData.id, pr_url: prData.links?.html?.href || '' };
}

// ─── Main Job Submission ──────────────────────────────────────────────────────

export async function submitAutoScoreFixJob(input: AutoScoreFixJobInput): Promise<string> {
  const pool = getPool();
  const screenshotMode: ScreenshotMode = input.screenshotMode ?? 'auto';

  // ── Mode enforcement ─────────────────────────────────────────────────────
  // Default to dry_run when mode is omitted.
  const mode: AutoFixMode = input.mode ?? 'dry_run';

  if (mode === 'production_pr') {
    // Require alignment+ tier
    const { meetsMinimumTier, uiTierFromCanonical } = await import('@aivis/shared-types');
    const { rows: userRows } = await pool.query(
      `SELECT tier, production_override_token FROM users WHERE id = $1`,
      [input.userId],
    );
    const userTier = uiTierFromCanonical(userRows[0]?.tier ?? 'observer');
    if (!meetsMinimumTier(userTier, PRODUCTION_PR_MIN_TIER)) {
      throw new Error(
        `production_pr mode requires ${PRODUCTION_PR_MIN_TIER}+ tier. ` +
        `Current tier: ${userTier}. Use mode='dry_run' or upgrade your plan.`,
      );
    }
    // Require override token
    const storedToken = userRows[0]?.production_override_token;
    if (!storedToken || storedToken !== input.productionOverrideToken) {
      throw new Error(
        'production_pr mode requires a valid productionOverrideToken. ' +
        'Obtain your token from Settings → Operator Mode → AutoFix.',
      );
    }
  }

  // dry_run: generate plan + diff, skip VCS write entirely, return plan output only
  if (mode === 'dry_run') {
    const plan = await generateHybridFixPlan(input);
    return JSON.stringify({ dry_run: true, plan });
  }

  // staging_pr: target a dedicated staging branch instead of the user's base branch
  const effectiveBranch =
    mode === 'staging_pr' ? `staging/aivis-preview-${new Date().getTime()}` : input.repoBranch;

  const adjustedInput: AutoScoreFixJobInput = { ...input, repoBranch: effectiveBranch, mode };

  // 1. Deduct credits upfront (atomic)
  const { consumed } = await consumePackCredits(
    input.userId,
    AUTO_SCORE_FIX_CREDIT_COST,
    'auto_score_fix',
    { targetUrl: input.targetUrl, vcsProvider: input.vcsProvider }
  );
  if (!consumed) {
    throw new Error(
      `Insufficient credits. Auto Score Fix requires ${AUTO_SCORE_FIX_CREDIT_COST} credits.`
    );
  }

  // 2. Create job record (using adjusted branch for staging_pr)
  const expiresAt = new Date(new Date().getTime() + AUTO_SCORE_FIX_EXPIRY_HOURS * 60 * 60 * 1000);
  const { rows } = await pool.query(
    `INSERT INTO auto_score_fix_jobs
       (user_id, workspace_id, audit_id, target_url, vcs_provider, repo_owner, repo_name, repo_branch,
        status, credits_spent, expires_at, evidence_snapshot, screenshot_mode, codegen_model_choice)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'generating',$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      adjustedInput.userId,
      adjustedInput.workspaceId,
      adjustedInput.auditId || null,
      adjustedInput.targetUrl,
      adjustedInput.vcsProvider,
      adjustedInput.repoOwner,
      adjustedInput.repoName,
      adjustedInput.repoBranch,
      AUTO_SCORE_FIX_CREDIT_COST,
      expiresAt.toISOString(),
      JSON.stringify(adjustedInput.auditEvidence),
      screenshotMode,
      scoreFixModelChoiceById(adjustedInput.modelChoice)?.id ?? null,
    ]
  );
  const jobId: string = rows[0].id;

  // 3. Attempt immediate execution; durable worker loop will retry/resume if interrupted.
  void processAutoScoreFixJob(jobId).catch((err: any) => {
    console.error(`[AutoScoreFix] Immediate execution failed for ${jobId}:`, err?.message || err);
  });

  return jobId;
}

async function loadJobExecutionRow(jobId: string): Promise<JobExecutionRow | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT j.id, j.user_id, j.workspace_id, j.audit_id, j.target_url, j.vcs_provider, j.repo_owner, j.repo_name, j.repo_branch,
            j.pr_number, j.status, j.fix_plan, j.evidence_snapshot, j.created_at, t.encrypted_token,
            COALESCE(u.tier, 'observer') AS user_tier,
            COALESCE(j.screenshot_mode, 'auto') AS screenshot_mode,
            j.before_screenshot_url,
            j.after_screenshot_url,
            j.codegen_model_choice
     FROM auto_score_fix_jobs j
     LEFT JOIN vcs_tokens t ON t.user_id = j.user_id AND t.provider = j.vcs_provider
     LEFT JOIN users u ON u.id = j.user_id
     WHERE j.id = $1
     LIMIT 1`,
    [jobId]
  );
  if (!rows.length) return null;

  const raw = rows[0] as any;
  return {
    id: raw.id,
    user_id: raw.user_id,
    workspace_id: raw.workspace_id,
    audit_id: raw.audit_id || null,
    target_url: raw.target_url,
    vcs_provider: raw.vcs_provider,
    repo_owner: raw.repo_owner,
    repo_name: raw.repo_name,
    repo_branch: raw.repo_branch,
    pr_number: raw.pr_number != null ? Number(raw.pr_number) : null,
    status: raw.status,
    fix_plan: raw.fix_plan || null,
    evidence_snapshot: raw.evidence_snapshot || { visibility_score: 0, recommendations: [] },
    encrypted_token: raw.encrypted_token || null,
    user_tier: String(raw.user_tier || 'observer'),
    screenshot_mode: (raw.screenshot_mode || 'auto') as ScreenshotMode,
    before_screenshot_url: raw.before_screenshot_url || null,
    after_screenshot_url: raw.after_screenshot_url || null,
    codegen_model_choice: raw.codegen_model_choice || null,
    created_at: raw.created_at,
  };
}

async function resolveGitHubJobAccess(row: Pick<JobExecutionRow, 'user_id' | 'workspace_id' | 'vcs_provider' | 'encrypted_token'>): Promise<{
  token: string;
  installationId: number | null;
  source: 'vcs_token' | 'github_app' | null;
}> {
  if (row.vcs_provider !== 'github') {
    return { token: '', installationId: null, source: null };
  }

  if (row.encrypted_token) {
    return {
      token: decryptVcsToken(row.encrypted_token),
      installationId: null,
      source: 'vcs_token',
    };
  }

  if (isGitHubAppConfigured()) {
    const installation =
      (row.workspace_id ? await getInstallationForWorkspace(String(row.workspace_id)) : null)
      || await getInstallationForUser(row.user_id);

    if (installation) {
      return {
        token: await getInstallationToken(installation.installation_id),
        installationId: installation.installation_id,
        source: 'github_app',
      };
    }
  }

  return { token: '', installationId: null, source: null };
}

/**
 * Fetch before-content for each file change from GitHub and populate diffs.
 * This gives reviewers a real before/after view of what the PR will change.
 * Failures are non-fatal, the plan is returned as-is if fetching fails.
 */
async function populateDiffsFromGitHub(
  plan: AutoScoreFixPlan,
  token: string,
  repoOwner: string,
  repoName: string,
  branch: string,
): Promise<AutoScoreFixPlan> {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'AiVIS Cite Ledger-AutoScoreFix/1.0',
  };
  const baseUrl = `https://api.github.com/repos/${repoOwner}/${repoName}`;

  const enriched = await Promise.all(
    plan.file_changes.map(async (change): Promise<FileChange> => {
      // Skip creates that already have a diff (e.g. from deterministic builder)
      if (change.operation === 'create' && change.diff?.has_changes) return change;
      // Skip if diff already fully populated from a deterministic patch
      if (change.is_deterministic && change.diff) return change;

      try {
        const res = await fetch(`${baseUrl}/contents/${change.path}?ref=${branch}`, { headers });
        if (!res.ok) {
          // File doesn't exist yet, diff is already an all-additions diff from content
          if (!change.diff) {
            return { ...change, diff: generateLineDiff('', change.content) };
          }
          return change;
        }
        const data = await res.json() as { content?: string };
        const beforeContent = data.content
          ? Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8')
          : '';
        return { ...change, diff: generateLineDiff(beforeContent, change.content) };
      } catch {
        return change;
      }
    })
  );

  return { ...plan, file_changes: enriched };
}

async function markJobFailedWithRefund(jobId: string, userId: string, reason: string): Promise<void> {
  const pool = getPool();
  const safeReason = String(reason || 'Unknown error').slice(0, 500);

  const { rows } = await pool.query(
    `UPDATE auto_score_fix_jobs
     SET status='failed',
         error_message=$1,
         updated_at=NOW()
     WHERE id=$2
       AND status IN ('pending', 'generating', 'creating_pr')
     RETURNING id, refund_processed_at`,
    [safeReason, jobId]
  );

  if (!rows.length) return;
  const alreadyRefunded = Boolean(rows[0]?.refund_processed_at);
  if (alreadyRefunded) return;

  await refundFailureCredits(userId, jobId, AUTO_SCORE_FIX_CREDIT_COST);
  await pool.query(
    `UPDATE auto_score_fix_jobs
     SET refund_processed_at = NOW(),
         refund_credits = $1,
         updated_at = NOW()
     WHERE id = $2 AND refund_processed_at IS NULL`,
    [AUTO_SCORE_FIX_CREDIT_COST, jobId]
  );
}

async function processAutoScoreFixJob(jobId: string): Promise<void> {
  const pool = getPool();
  const row = await loadJobExecutionRow(jobId);
  if (!row) return;
  if (!['pending', 'generating', 'creating_pr'].includes(row.status)) return;

  // ─── Acquire exclusive lock to prevent concurrent execution ───────────────────
  const lockToken = await acquireJobLock({
    jobId,
    userId: row.user_id,
    workspaceId: '',
    instanceId: process.env.HOSTNAME || process.env.COMPUTERNAME || 'unknown',
  });

  if (!lockToken) {
    console.log(`[AutoScoreFix] Job ${jobId} is already being processed elsewhere; skipping`);
    return;
  }

  try {
    const screenshotEnabled = shouldCaptureScoreFixScreenshots(row.screenshot_mode, row.user_tier);
    const githubAccess = await resolveGitHubJobAccess(row);
    if (screenshotEnabled && !row.before_screenshot_url) {
      try {
        const beforeScreenshotUrl = await captureScoreFixScreenshotArtifact({
          jobId,
          targetUrl: row.target_url,
          stage: 'before',
        });
        if (beforeScreenshotUrl) {
          await pool.query(
            `UPDATE auto_score_fix_jobs
             SET before_screenshot_url = $2,
                 before_screenshot_captured_at = NOW(),
                 screenshot_capture_status = 'before_captured',
                 screenshot_capture_error = NULL,
                 updated_at = NOW()
             WHERE id = $1`,
            [jobId, beforeScreenshotUrl],
          );
        }
      } catch (err: any) {
        await pool.query(
          `UPDATE auto_score_fix_jobs
           SET screenshot_capture_status = CASE
                 WHEN screenshot_capture_status = 'after_captured' THEN screenshot_capture_status
                 ELSE 'failed'
               END,
               screenshot_capture_error = COALESCE($2, screenshot_capture_error),
               updated_at = NOW()
           WHERE id = $1`,
          [jobId, String(err?.message || 'before screenshot capture failed').slice(0, 300)],
        );
      }
    }

    let plan = row.fix_plan;

    if (!plan || row.status === 'pending' || row.status === 'generating') {
      await pool.query(
        `UPDATE auto_score_fix_jobs SET status='generating', updated_at=NOW() WHERE id=$1`,
        [jobId]
      );

      // Fetch actual repo file tree so the AI knows the real structure
      let repoTree: string[] = [];
      if (githubAccess.token && row.vcs_provider === 'github') {
        try {
          repoTree = await fetchRepoTreePaths(githubAccess.token, row.repo_owner, row.repo_name, row.repo_branch);
        } catch (err: any) {
          console.warn(`[AutoScoreFix] Failed to fetch repo tree for ${jobId}:`, err?.message);
        }
      }

      const planInput: AutoScoreFixJobInput = {
        userId: row.user_id,
        workspaceId: '',
        auditId: row.audit_id ?? undefined,
        targetUrl: row.target_url,
        vcsProvider: row.vcs_provider,
        repoOwner: row.repo_owner,
        repoName: row.repo_name,
        repoBranch: row.repo_branch,
        encryptedToken: row.encrypted_token || '',
        repoTree,
        auditEvidence: row.evidence_snapshot,
        // Re-check against the tier at run time: a plan downgraded after the
        // job was queued falls back to the default chain.
        modelChoice: (() => {
          const r = resolveScoreFixModelChoice(row.user_tier, row.codegen_model_choice);
          return r.ok ? r.choice?.id ?? null : null;
        })(),
      };

      const { rows: userRows } = await pool.query(
        `SELECT tier FROM users WHERE id = $1 LIMIT 1`,
        [row.user_id]
      );
      const userTier = uiTierFromCanonical(userRows[0]?.tier ?? 'observer');

      // ─── Pre-generation pattern lookup gate ────────────────────────────────────
      // Check if we've seen this issue signature before with high confidence
      const issueSignature = crypto.createHash('sha256')
        .update(JSON.stringify({
          category: planInput.auditEvidence.recommendations?.[0]?.category || 'unknown',
          url: planInput.targetUrl,
          framework: planInput.auditEvidence.schema_markup ? 'has_schema' : 'no_schema',
        }))
        .digest('hex');

      const knownPattern = await lookupFixPattern({
        issueSignature,
        routeKey: new URL(planInput.targetUrl).pathname,
        viewportBucket: 'desktop',
        platform: planInput.vcsProvider,
        userTier,
      });

      let generatedPlan: AutoScoreFixPlan;

      if (knownPattern && knownPattern.confidence >= FIX_LEARNING_PATTERN_THRESHOLD_SUCCESS_RATE) {
        console.log(`[FixLearning] Reusing known pattern for ${issueSignature} (confidence: ${knownPattern.confidence})`);
        // Reuse the known patch hash instead of regenerating
        // This will be applied directly without LLM generation
        generatedPlan = {
          summary: `Deterministic patch reuse from ${knownPattern.confidence * 100}% confidence pattern`,
          score_before: planInput.auditEvidence.visibility_score,
          projected_score_lift: `+${Math.round(knownPattern.confidence * 10)}%`,
          evidence_count: planInput.auditEvidence.recommendations?.length || 0,
          file_changes: [
            {
              path: 'PATCH_FROM_KNOWN_PATTERN',
              content: knownPattern.patchHash,
              operation: 'update',
              justification: `Reused known successful patch for ${knownPattern.patchType}`,
              is_deterministic: true,
            },
          ],
          pr_title: `[AutoScoreFix] Deterministic patch from pattern registry`,
          pr_body: `Applied reusable fix pattern with ${(knownPattern.confidence * 100).toFixed(0)}% success rate`,
          deterministic_patches_count: 1,
        };
      } else {
        // Use hybrid plan when audit_id is present (deterministic first, LLM second),
        // otherwise fall back to pure LLM plan.
        generatedPlan = row.audit_id
          ? await generateHybridFixPlan(planInput)
          : await generateFixPlan(planInput);
      }

      plan = generatedPlan;

      // Phase 3: Embed evidence receipts from fixpack_status if audit_id present
      if (planInput.auditId) {
        try {
          const { getEvidenceReceipt, formatEvidenceReceiptForPR } = await import(
            './evidenceRemediationService.js'
          );
          const { rows: fixpackStatusRows } = await pool.query(
            `SELECT id FROM fixpack_status WHERE user_id = $1 AND audit_id = $2 LIMIT 20`,
            [row.user_id, planInput.auditId],
          );

          if (fixpackStatusRows.length > 0) {
            const allReceipts: any[] = [];
            for (const fixpackRow of fixpackStatusRows) {
              const receipts = await getEvidenceReceipt(String(fixpackRow.id));
              allReceipts.push(...receipts);
            }

            if (allReceipts.length > 0) {
              const evidenceSection = formatEvidenceReceiptForPR(allReceipts);
              plan.pr_body = `${plan.pr_body}\n\n${evidenceSection}`;
            }
          }
        } catch (err: unknown) {
          console.warn(
            `[AutoScoreFix] Failed to embed evidence receipts for ${jobId}:`,
            (err as Error).message,
          );
        }
      }

      // Record the generation event to the ledger
      await recordFixLearningEvent({
        jobId,
        userId: row.user_id,
        url: planInput.targetUrl,
        routeKey: new URL(planInput.targetUrl).pathname,
        issueSignature,
        patchHash: knownPattern?.patchHash,
        patchType: knownPattern?.patchType || 'llm_generated',
        evidenceIds: planInput.auditEvidence.recommendations?.[0]?.evidence_ids || [],
        lifecycleEvent: 'generated',
        scoreBefore: planInput.auditEvidence.visibility_score,
      });

      // Populate real before/after diffs from the GitHub repo (best-effort)
      if (row.vcs_provider === 'github' && githubAccess.token && plan) {
        try {
          plan = await populateDiffsFromGitHub(
            plan, githubAccess.token, row.repo_owner, row.repo_name, row.repo_branch,
          );
        } catch (err: unknown) {
          console.warn(`[AutoScoreFix] Diff population failed for ${jobId}:`, (err as Error).message);
        }
      }

      await pool.query(
        `UPDATE auto_score_fix_jobs
         SET status='creating_pr', fix_plan=$1, pr_title=$2, pr_body=$3,
             deterministic_patches_count=$4, updated_at=NOW()
         WHERE id=$5`,
        [
          JSON.stringify(plan),
          plan.pr_title,
          plan.pr_body,
          plan.deterministic_patches_count ?? 0,
          jobId,
        ]
      );
    }

    let prResult: { pr_number: number; pr_url: string };
    if (row.vcs_provider === 'github') {
      if (githubAccess.source === 'github_app' && githubAccess.installationId) {
        const appResult = await createPRViaApp({
          installationId: githubAccess.installationId,
          owner: row.repo_owner,
          repo: row.repo_name,
          baseBranch: row.repo_branch,
          title: plan!.pr_title,
          body: plan!.pr_body,
          files: plan!.file_changes.map(f => ({
            path: f.path,
            content: f.content,
            operation: f.operation as 'create' | 'update',
            justification: f.justification,
          })),
        });
        prResult = { pr_number: appResult.pr_number, pr_url: appResult.pr_url };
      } else if (githubAccess.source === 'vcs_token') {
        prResult = await createGitHubPR(githubAccess.token, row.repo_owner, row.repo_name, row.repo_branch, plan!);
      } else {
        throw new Error('No GitHub token or GitHub App installation found for this job owner.');
      }
    } else if (row.vcs_provider === 'gitlab') {
      const plainToken = decryptVcsToken(row.encrypted_token || '');
      prResult = await createGitLabMR(plainToken, row.repo_owner, row.repo_name, row.repo_branch, plan!);
    } else {
      const plainToken = decryptVcsToken(row.encrypted_token || '');
      prResult = await createBitbucketPR(plainToken, row.repo_owner, row.repo_name, row.repo_branch, plan!);
    }

    await pool.query(
      `UPDATE auto_score_fix_jobs
       SET status='pending_approval', pr_number=$1, pr_url=$2,
           implementation_duration_minutes = COALESCE(
             implementation_duration_minutes,
             GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - created_at)) / 60)::INT)
           ),
           score_before = COALESCE(
             score_before,
             CASE
               WHEN COALESCE(evidence_snapshot->>'visibility_score', '') ~ '^[0-9]+(\\.[0-9]+)?$'
                 THEN (evidence_snapshot->>'visibility_score')::numeric
               ELSE NULL
             END
           ),
           updated_at=NOW()
       WHERE id=$3`,
      [prResult.pr_number, prResult.pr_url, jobId]
    );

    console.log(`[AutoScoreFix] Job ${jobId}: PR created - ${prResult.pr_url}`);

    // Notify CCPR, domain enters REPAIRING state
    publishCCPREvent('PR_OPENED', String(row.target_url ?? ''), String(row.user_id ?? ''), {
      jobId,
      prNumber: prResult.pr_number,
      prUrl: prResult.pr_url,
    });
  } catch (err: any) {
    const msg = String(err?.message || 'Unknown error');
    console.error(`[AutoScoreFix] Job ${jobId} failed:`, msg);
    await markJobFailedWithRefund(jobId, row.user_id, msg);
  } finally {
    // ─── Release the job lock to allow other instances to retry ───────────────
    if (lockToken) {
      await releaseJobLock(jobId, lockToken);
    }
  }
}

let workerRunning = false;

type AutoScoreFixClaimCandidate = {
  id: string;
  user_id: string;
  workspace_id: string | null;
  target_url: string;
  audit_id: string | null;
  status: JobStatus;
  created_at: string;
  evidence_snapshot: AutoScoreFixJobInput['auditEvidence'] | null;
};

function toUnitInterval(value: number): number {
  return Math.max(0, Math.min(1, Number(value || 0)));
}

function hashPayload(value: unknown): string {
  try {
    return crypto.createHash('sha256').update(JSON.stringify(value ?? {})).digest('hex');
  } catch {
    return crypto.randomUUID().replace(/-/g, '');
  }
}

async function loadAgentExecutionProfile(client: any, userId: string, workspaceId?: string | null): Promise<AgentExecutionProfile> {
  const scopeWorkspace = String(workspaceId || '').trim();
  const whereWorkspace = scopeWorkspace ? 'AND workspace_id = $2' : '';
  const params = scopeWorkspace ? [userId, scopeWorkspace] : [userId];

  const { rows } = await client.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status IN ('approved','pending_approval'))::int AS success_count,
       COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
       COUNT(*) FILTER (WHERE status IN ('cancelled','rejected','expired'))::int AS unstable_count,
       AVG(COALESCE(score_delta, 0))::float AS avg_score_delta,
       AVG(NULLIF(implementation_duration_minutes, 0))::float AS avg_minutes,
       MAX(EXTRACT(EPOCH FROM updated_at) * 1000)::bigint AS updated_at_ms
     FROM auto_score_fix_jobs
     WHERE user_id = $1
       ${whereWorkspace}
       AND status IN ('approved','pending_approval','failed','cancelled','rejected','expired')`,
    params,
  );

  const row = rows[0] || {};
  const total = Math.max(0, Number(row.total || 0));
  const successCount = Math.max(0, Number(row.success_count || 0));
  const failedCount = Math.max(0, Number(row.failed_count || 0));
  const unstableCount = Math.max(0, Number(row.unstable_count || 0));
  const avgScoreDelta = Number(row.avg_score_delta || 0);
  const avgMinutes = Number(row.avg_minutes || 0);
  const updatedAtMs = Number(row.updated_at_ms || new Date().getTime());

  const successRate = total > 0 ? toUnitInterval(successCount / total) : 0.5;
  const avgPipelineQuality = total > 0 ? toUnitInterval((Math.max(-30, Math.min(30, avgScoreDelta)) + 30) / 60) : 0.5;
  const retryFrequency = total > 0 ? toUnitInterval(failedCount / total) : 0.5;
  const requestStability = total > 0 ? toUnitInterval(1 - (unstableCount / total)) : 0.5;
  const resourceEfficiency = Number.isFinite(avgMinutes) && avgMinutes > 0
    ? toUnitInterval(1 - (Math.min(avgMinutes, 120) / 120))
    : 0.5;

  return {
    agentId: userId,
    tenantId: scopeWorkspace || userId,
    successRate,
    avgPipelineQuality,
    retryFrequency,
    requestStability,
    resourceEfficiency,
    updatedAtMs,
  };
}

async function computeTenantFairnessBoost(client: any, workspaceId?: string | null): Promise<number> {
  const tenantId = String(workspaceId || '').trim();
  if (!tenantId) return 1;

  const { rows } = await client.query(
    `SELECT
       COUNT(*)::int AS total_count,
       COUNT(*) FILTER (WHERE workspace_id = $1)::int AS tenant_count
     FROM auto_score_fix_jobs
     WHERE updated_at >= NOW() - INTERVAL '60 minutes'
       AND status IN ('generating', 'creating_pr', 'pending_approval', 'approved', 'failed')`,
    [tenantId],
  );

  const totalCount = Math.max(0, Number(rows?.[0]?.total_count || 0));
  const tenantCount = Math.max(0, Number(rows?.[0]?.tenant_count || 0));
  if (totalCount <= 0) return 1;

  const tenantShare = tenantCount / totalCount;
  const targetShare = 0.25;
  const rawBoost = 1 - ((tenantShare - targetShare) * 0.6);
  return normalizeFairnessBoost(rawBoost);
}

async function claimNextAutoScoreFixJobId(): Promise<string | null> {
  const exchangeDisabled = process.env.DISABLE_EXECUTION_EXCHANGE === 'true';
  const candidateWindow = Math.max(3, Math.min(20, Number(process.env.EXECUTION_EXCHANGE_CANDIDATE_WINDOW || 12)));

  return executeTransaction(async (client: any) => {
    const { rows } = await client.query(
      `SELECT id, user_id, workspace_id, target_url, audit_id, status, created_at, evidence_snapshot
       FROM auto_score_fix_jobs
       WHERE status IN ('pending', 'generating', 'creating_pr')
       ORDER BY created_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [candidateWindow],
    );
    if (!rows.length) return null;

    let chosen = rows[0] as AutoScoreFixClaimCandidate;

    if (!exchangeDisabled && rows.length > 1) {
      const nowMs = new Date().getTime();
      const profileCache = new Map<string, AgentExecutionProfile>();
      const fairnessCache = new Map<string, number>();

      let bestPriority = Number.NEGATIVE_INFINITY;

      for (const candidate of rows as AutoScoreFixClaimCandidate[]) {
        const tenantKey = String(candidate.workspace_id || '').trim() || String(candidate.user_id);
        const profileKey = `${candidate.user_id}:${tenantKey}`;

        let profile = profileCache.get(profileKey);
        if (!profile) {
          profile = await loadAgentExecutionProfile(client, String(candidate.user_id), candidate.workspace_id);
          profileCache.set(profileKey, profile);
        }

        let fairnessBoost = fairnessCache.get(tenantKey);
        if (fairnessBoost === undefined) {
          fairnessBoost = await computeTenantFairnessBoost(client, candidate.workspace_id);
          fairnessCache.set(tenantKey, fairnessBoost);
        }

        const ageMs = Math.max(0, nowMs - new Date(String(candidate.created_at)).getTime());
        const ageUrgency = toUnitInterval(ageMs / (30 * 60 * 1000));
        const jitterMs = computeQueueDelayMs(String(candidate.id));
        const urgencyWeight = toUnitInterval(ageUrgency + 0.15 - (jitterMs / 7000));

        const request: ExecutionRequest = {
          requestId: String(candidate.id),
          agentId: String(candidate.user_id),
          tenantId: tenantKey,
          pool: 'scorefix.run_pipeline',
          urgencyWeight,
          createdAtMs: new Date(String(candidate.created_at)).getTime(),
          estimatedCost: AUTO_SCORE_FIX_CREDIT_COST,
          payloadHash: hashPayload({
            targetUrl: candidate.target_url,
            auditId: candidate.audit_id,
            evidence: candidate.evidence_snapshot,
          }),
        };

        const priority = computeLatentPriority({
          request,
          profile,
          nowMs,
          fairnessBoost,
          jitterSeed: `${candidate.id}:${tenantKey}:${candidate.created_at}`,
        });

        if (priority > bestPriority) {
          bestPriority = priority;
          chosen = candidate;
        }
      }
    }

    const jobId = String(chosen.id);
    await client.query(
      `UPDATE auto_score_fix_jobs
       SET status = CASE WHEN status = 'pending' THEN 'generating' ELSE status END,
           updated_at = NOW()
       WHERE id = $1`,
      [jobId],
    );
    return jobId;
  });
}

export function startAutoScoreFixWorkerLoop(): void {
  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_AUTOSCOREFIX === 'true';
  if (globalDisable || loopDisable) {
    console.log('[AutoScoreFix] Worker loop disabled via env (DISABLE_AUTOSCOREFIX or DISABLE_BACKGROUND_JOBS)');
    return;
  }

  // Register worker with exponential backoff config: 1s to 60s with 2x multiplier
  workerRetryBackoff.registerWorker('autoscorefix_worker', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });

  const CHECK_INTERVAL_MS = 15 * 1000;

  const tick = async () => {
    if (workerRunning) return;
    // Skip silently while DB is unavailable — avoids flooding logs every 15 s.
    if (!isDatabaseAvailable()) return;

    // Check if we're in backoff period; if so, wait before retrying
    if (!workerRetryBackoff.canRetry('autoscorefix_worker')) {
      return;
    }

    workerRunning = true;
    try {
      while (true) {
        const jobId = await claimNextAutoScoreFixJobId();
        if (!jobId) break;
        await processAutoScoreFixJob(jobId);
      }
      // Success: reset backoff on completion of full cycle
      workerRetryBackoff.recordSuccess('autoscorefix_worker');
    } catch (err: any) {
      const delayMs = workerRetryBackoff.recordFailure('autoscorefix_worker');
      console.error('[AutoScoreFix] Worker loop error:', err?.message || err, `(backing off for ${Math.round(delayMs)}ms)`);
    } finally {
      workerRunning = false;
    }
  };

  void tick();
  _asfWorkerIntervalId = setInterval(() => {
    void tick();
  }, CHECK_INTERVAL_MS);
  console.log('[AutoScoreFix] Worker loop started (interval: 15s, exponential backoff enabled)');
}

let _asfWorkerIntervalId: ReturnType<typeof setInterval> | null = null;

// ─── Job Management ───────────────────────────────────────────────────────────

export async function getJobsForUser(
  userId: string,
  workspaceId: string,
  limit = 20
): Promise<unknown[]> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, target_url, vcs_provider, repo_owner, repo_name, repo_branch,
            status, credits_spent, pr_number, pr_url, pr_title,
            fix_plan, error_message, expires_at, approved_at, rejected_at,
            refund_processed_at, refund_credits,
            implementation_duration_minutes, checks_status, github_pr_merged_at,
            rescan_status, rescan_scheduled_for, rescan_started_at, rescan_completed_at,
            rescan_audit_id, score_before, score_after, score_delta,
                 screenshot_mode, screenshot_capture_status, screenshot_capture_error,
                 before_screenshot_url, before_screenshot_captured_at,
                 after_screenshot_url, after_screenshot_captured_at,
            created_at, updated_at
     FROM auto_score_fix_jobs
     WHERE user_id = $1 AND workspace_id = $2
     ORDER BY created_at DESC
     LIMIT $3`,
    [userId, workspaceId, limit]
  );
  return rows;
}

type PostMergeRescanRunner = (userId: string, workspaceId: string, url: string) => Promise<string | null>;

type PostMergeHooks = {
  onScheduled?: (payload: { userId: string; workspaceId: string; jobId: string; url: string; runAt: string }) => Promise<void> | void;
  onCompleted?: (payload: {
    userId: string;
    workspaceId: string;
    jobId: string;
    url: string;
    auditId: string;
    scoreBefore: number;
    scoreAfter: number;
    scoreDelta: number;
  }) => Promise<void> | void;
  onFailed?: (payload: { userId: string; workspaceId: string; jobId: string; url: string; reason: string }) => Promise<void> | void;
};

async function fetchGitHubPrState(
  owner: string,
  repo: string,
  prNumber: number,
  token: string
): Promise<{ mergedAt: string | null; checksStatus: string }> {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'aivis-auto-score-fix',
    },
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`GitHub PR check failed (${res.status}): ${String(err).slice(0, 180)}`);
  }

  const data = (await res.json()) as any;
  const mergedAt = data?.merged_at ? String(data.merged_at) : null;
  const mergeableState = String(data?.mergeable_state || '').toLowerCase();
  const state = String(data?.state || '').toLowerCase();

  let checksStatus = 'pending';
  if (mergedAt) checksStatus = 'passed';
  else if (state === 'closed') checksStatus = 'closed_unmerged';
  else if (mergeableState === 'clean' || mergeableState === 'has_hooks') checksStatus = 'checks_ready';
  else if (mergeableState) checksStatus = mergeableState;

  return { mergedAt, checksStatus };
}

function inferScoreBefore(row: any): number {
  const direct = Number(row?.score_before);
  if (Number.isFinite(direct) && direct >= 0) return direct;

  const snapshot = row?.evidence_snapshot as any;
  const fromSnapshot = Number(snapshot?.visibility_score);
  if (Number.isFinite(fromSnapshot) && fromSnapshot >= 0) return fromSnapshot;

  return 0;
}

function shouldCaptureScoreFixScreenshots(mode: ScreenshotMode, userTier: string): boolean {
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  const normalizedTier = uiTierFromCanonical(userTier as any);
  return normalizedTier === 'signal' || normalizedTier === 'agency' || normalizedTier === 'scorefix';
}

async function captureScoreFixScreenshotArtifact(params: {
  jobId: string;
  targetUrl: string;
  stage: 'before' | 'after';
}): Promise<string | null> {
  const screenshot = await fetchScreenshot(params.targetUrl);
  if (!screenshot?.screenshot_url) return null;

  try {
    const persisted = await persistRemoteScreenshot({
      remoteUrl: screenshot.screenshot_url,
      jobId: params.jobId,
      stage: params.stage,
      targetUrl: params.targetUrl,
    });
    return persisted?.url || screenshot.screenshot_url;
  } catch {
    return screenshot.screenshot_url;
  }
}

let postMergeLoopRunning = false;

export function startAutoScoreFixPostMergeLoop(
  runRescan: PostMergeRescanRunner,
  hooks?: PostMergeHooks
): void {
  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_AUTOSCOREFIX === 'true';
  if (globalDisable || loopDisable) {
    console.log('[AutoScoreFix] Post-merge loop disabled via env (DISABLE_AUTOSCOREFIX or DISABLE_BACKGROUND_JOBS)');
    return;
  }

  const CHECK_INTERVAL_MS = 60 * 1000;

  const tick = async () => {
    if (postMergeLoopRunning) return;
    // Skip silently while DB is unavailable — avoids flooding logs every 60 s.
    if (!isDatabaseAvailable()) return;
    postMergeLoopRunning = true;
    const pool = getPool();

    try {
      const { rows } = await pool.query(
        `SELECT j.id, j.user_id, j.workspace_id, j.target_url, j.repo_owner, j.repo_name,
                j.pr_number, j.status, j.checks_status, j.github_pr_merged_at,
            j.rescan_status, j.rescan_scheduled_for, j.rescan_started_at,
          j.score_before, j.evidence_snapshot, t.encrypted_token,
          COALESCE(j.screenshot_mode, 'auto') AS screenshot_mode,
          j.before_screenshot_url,
          j.after_screenshot_url,
            COALESCE(u.tier, 'observer') AS user_tier
         FROM auto_score_fix_jobs j
         LEFT JOIN vcs_tokens t ON t.user_id = j.user_id AND t.provider = j.vcs_provider
          LEFT JOIN users u ON u.id = j.user_id
         WHERE j.vcs_provider = 'github'
           AND j.status = 'approved'
           AND j.pr_number IS NOT NULL
           AND COALESCE(j.rescan_status, 'not_scheduled') IN ('not_scheduled', 'scheduled', 'running', 'failed')
         ORDER BY j.updated_at ASC
         LIMIT 25`
      );

      for (const row of rows as any[]) {
        const jobId = String(row.id);
        const userId = String(row.user_id);
        const workspaceId = String(row.workspace_id || '');
        const targetUrl = String(row.target_url || '');
        const prNumber = Number(row.pr_number || 0);
        const githubAccess = await resolveGitHubJobAccess({
          user_id: userId,
          workspace_id: row.workspace_id,
          vcs_provider: 'github',
          encrypted_token: row.encrypted_token ? String(row.encrypted_token) : null,
        });

        if (!workspaceId || !targetUrl || !prNumber || !githubAccess.token) continue;

        if (!row.github_pr_merged_at) {
          try {
            const prState = await fetchGitHubPrState(String(row.repo_owner), String(row.repo_name), prNumber, githubAccess.token);

            if (!prState.mergedAt) {
              await pool.query(
                `UPDATE auto_score_fix_jobs
                 SET checks_status = $1,
                     updated_at = NOW()
                 WHERE id = $2`,
                [prState.checksStatus, jobId]
              );
              continue;
            }

            const mergedAt = new Date(prState.mergedAt);
            const runAt = new Date(mergedAt.getTime() + 5 * 60 * 1000);
            await pool.query(
              `UPDATE auto_score_fix_jobs
               SET checks_status = $1,
                   github_pr_merged_at = $2,
                   rescan_status = 'scheduled',
                   rescan_scheduled_for = $3,
                   updated_at = NOW()
               WHERE id = $4`,
              ['passed', mergedAt.toISOString(), runAt.toISOString(), jobId]
            );

            await hooks?.onScheduled?.({
              userId,
              workspaceId,
              jobId,
              url: targetUrl,
              runAt: runAt.toISOString(),
            });
          } catch (err: any) {
            const reason = String(err?.message || 'Failed to check GitHub PR state').slice(0, 300);
            await pool.query(
              `UPDATE auto_score_fix_jobs
               SET checks_status = 'check_error',
                   error_message = COALESCE(error_message, $1),
                   updated_at = NOW()
               WHERE id = $2`,
              [reason, jobId]
            );
          }
          continue;
        }

        const scheduledFor = row.rescan_scheduled_for ? new Date(String(row.rescan_scheduled_for)).getTime() : 0;
        if (!scheduledFor || new Date().getTime() < scheduledFor) continue;

        const claimed = await pool.query(
          `UPDATE auto_score_fix_jobs
           SET rescan_status = 'running',
               rescan_started_at = COALESCE(rescan_started_at, NOW()),
               updated_at = NOW()
           WHERE id = $1
             AND COALESCE(rescan_status, 'not_scheduled') IN ('scheduled', 'failed', 'running')
           RETURNING id`,
          [jobId]
        );
        if (!claimed.rowCount) continue;

        const auditId = await runRescan(userId, workspaceId, targetUrl);
        if (!auditId) {
          const reason = 'Post-fix verification rescan did not return an audit ID';
          await pool.query(
            `UPDATE auto_score_fix_jobs
             SET rescan_status = 'failed',
                 error_message = COALESCE(error_message, $2),
                 updated_at = NOW()
             WHERE id = $1`,
            [jobId, reason]
          );
          await hooks?.onFailed?.({ userId, workspaceId, jobId, url: targetUrl, reason });
          continue;
        }

        const scoreRow = await pool.query(
          `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
          [auditId]
        );
        const scoreAfter = Number(scoreRow.rows[0]?.visibility_score || 0);
        const scoreBefore = inferScoreBefore(row);
        const scoreDelta = Math.round((scoreAfter - scoreBefore) * 100) / 100;

        // Phase 3: Verify evidence remediation outcome after post-merge rescan
        try {
          const { recordEvidenceRemediationOutcome, markRemediationVerified } = await import(
            './evidenceRemediationService.js'
          );
          const { rows: fixpackRows } = await pool.query(
            `SELECT id, evidence_ids FROM fixpack_status
             WHERE user_id = $1 AND status != 'closed'
             ORDER BY created_at DESC LIMIT 10`,
            [userId],
          );

          for (const fixpackRow of fixpackRows) {
            const evidenceIds = Array.isArray(fixpackRow.evidence_ids) ? fixpackRow.evidence_ids : [];
            if (evidenceIds.length === 0) continue;

            // Mark evidence as 'fixed' if score improved, 'not_fixed' if score regressed or stayed same
            const outcome = scoreAfter > scoreBefore ? 'applied' : 'failed';
            await recordEvidenceRemediationOutcome(auditId, fixpackRow.id, evidenceIds, outcome);

            // If score improved, mark remediation as verified
            if (scoreAfter > scoreBefore) {
              await markRemediationVerified(fixpackRow.id, new Date());
            }

            console.log(
              `[Phase 3] Evidence remediation verified for fixpack ${fixpackRow.id}: ` +
              `${evidenceIds.length} items marked as ${outcome}`,
            );
          }
        } catch (evidenceErr: unknown) {
          console.warn(
            `[Phase 3] Evidence remediation verification failed for job ${jobId}:`,
            (evidenceErr as Error).message,
          );
        }
        const screenshotEnabled = shouldCaptureScoreFixScreenshots(
          (row.screenshot_mode || 'auto') as ScreenshotMode,
          String(row.user_tier || 'observer'),
        );

        let afterScreenshotUrl: string | null = null;
        let screenshotCaptureError: string | null = null;
        if (screenshotEnabled && !row.after_screenshot_url) {
          try {
            afterScreenshotUrl = await captureScoreFixScreenshotArtifact({
              jobId,
              targetUrl,
              stage: 'after',
            });
          } catch (err: any) {
            screenshotCaptureError = String(err?.message || 'after screenshot capture failed').slice(0, 300);
          }
        }

        // ── Trust moat: rollback PRs that caused a score regression ──────────
        // If the post-merge rescan shows the visibility score is worse than
        // before the PR was merged, flag the job as auto-rolled-back in the
        // ledger. The caller (ScoreFix routes) surfaces this to the user
        // and the webhook can trigger a revert PR if desired.
        const didRegress = scoreAfter < scoreBefore;
        if (didRegress) {
          console.warn(
            `[AutoScoreFix] Score regression detected on job ${jobId}: ` +
            `${scoreBefore} → ${scoreAfter} (Δ${scoreDelta}). Flagging for rollback.`
          );
        }

        await pool.query(
          `UPDATE auto_score_fix_jobs
           SET rescan_status = 'completed',
               rescan_completed_at = NOW(),
               rescan_audit_id = $2,
               score_before = COALESCE(score_before, $3),
               score_after = $4,
               score_delta = $5,
               auto_rolled_back = $6,
               after_screenshot_url = COALESCE($7, after_screenshot_url),
               after_screenshot_captured_at = CASE
                 WHEN $7 IS NOT NULL THEN NOW()
                 ELSE after_screenshot_captured_at
               END,
               screenshot_capture_status = CASE
                 WHEN $7 IS NOT NULL THEN 'after_captured'
                 WHEN screenshot_capture_status = 'before_captured' THEN 'before_captured'
                 WHEN screenshot_capture_status = 'after_captured' THEN 'after_captured'
                 WHEN $8 IS NOT NULL THEN 'failed'
                 ELSE screenshot_capture_status
               END,
               screenshot_capture_error = COALESCE($8, screenshot_capture_error),
               updated_at = NOW()
           WHERE id = $1`,
          [jobId, auditId, scoreBefore, scoreAfter, scoreDelta, didRegress, afterScreenshotUrl, screenshotCaptureError]
        );

        // ─── Record rescan completion to learning ledger ────────────────────────
        const issueSignature = crypto.createHash('sha256')
          .update(JSON.stringify({
            url: targetUrl,
            scoreBefore,
            framework: 'rescan',
          }))
          .digest('hex');

        await recordFixLearningEvent({
          jobId,
          userId,
          workspaceId,
          auditIdAfter: auditId,
          url: targetUrl,
          issueSignature,
          lifecycleEvent: didRegress ? 'regressed' : 'rescan_completed',
          scoreBefore,
          scoreAfter,
          scoreDelta,
        });

        // Upsert pattern registry with new observations
        await upsertFixPatternRegistry({
          issueSignature,
          routeKey: new URL(targetUrl).pathname,
          viewportBucket: 'desktop',
          platform: 'github',
          tier: uiTierFromCanonical(String(row.user_tier || 'observer') as any),
        });

        await hooks?.onCompleted?.({
          userId,
          workspaceId,
          jobId,
          url: targetUrl,
          auditId,
          scoreBefore,
          scoreAfter,
          scoreDelta,
        });

        // Notify CCPR, rescan result drives IMPROVED or DEGRADED state transition
        publishCCPREvent('RESCAN_COMPLETED', targetUrl, userId, {
          jobId,
          auditId,
          scoreBefore,
          scoreAfter,
          scoreDelta,
          didRegress,
        });
      }
    } catch (err: any) {
      console.error('[AutoScoreFix] Post-merge loop error:', err?.message || err);
    } finally {
      postMergeLoopRunning = false;
    }
  };

  void tick();
  _asfPostMergeIntervalId = setInterval(() => {
    void tick();
  }, CHECK_INTERVAL_MS);
  console.log('[AutoScoreFix] Post-merge rescan loop started (interval: 60s)');
}

let _asfPostMergeIntervalId: ReturnType<typeof setInterval> | null = null;

export async function getJobById(jobId: string, userId: string, workspaceId?: string): Promise<unknown | null> {
  const pool = getPool();
  const useWorkspaceScope = typeof workspaceId === 'string' && workspaceId.trim().length > 0;
  const query = useWorkspaceScope
    ? `SELECT * FROM auto_score_fix_jobs WHERE id = $1 AND user_id = $2 AND workspace_id = $3`
    : `SELECT * FROM auto_score_fix_jobs WHERE id = $1 AND user_id = $2`;
  const params = useWorkspaceScope ? [jobId, userId, workspaceId] : [jobId, userId];
  const { rows } = await pool.query(query, params);
  return rows[0] || null;
}

export async function approveJob(jobId: string, userId: string, workspaceId?: string): Promise<{ ok: boolean }> {
  const pool = getPool();
  const useWorkspaceScope = typeof workspaceId === 'string' && workspaceId.trim().length > 0;

  // Fetch job details before approval for ledger recording
  const selectQuery = useWorkspaceScope
    ? `SELECT target_url, workspace_id FROM auto_score_fix_jobs WHERE id=$1 AND user_id=$2 AND workspace_id=$3`
    : `SELECT target_url, workspace_id FROM auto_score_fix_jobs WHERE id=$1 AND user_id=$2`;
  const selectParams = useWorkspaceScope ? [jobId, userId, workspaceId] : [jobId, userId];
  const { rows: jobRows } = await pool.query(selectQuery, selectParams);

  const query = useWorkspaceScope
    ? `UPDATE auto_score_fix_jobs
       SET status='approved', approved_at=NOW(), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 AND workspace_id=$3 AND status='pending_approval'`
    : `UPDATE auto_score_fix_jobs
       SET status='approved', approved_at=NOW(), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 AND status='pending_approval'`;
  const params = useWorkspaceScope ? [jobId, userId, workspaceId] : [jobId, userId];
  const { rowCount } = await pool.query(query, params);

  // Record approval event to learning ledger
  if ((rowCount ?? 0) > 0 && jobRows.length) {
    const targetUrl = String(jobRows[0].target_url || '');
    const issueSignature = crypto.createHash('sha256')
      .update(JSON.stringify({
        url: targetUrl,
        event: 'approval',
      }))
      .digest('hex');

    await recordFixLearningEvent({
      jobId,
      userId,
      workspaceId: jobRows[0].workspace_id || undefined,
      url: targetUrl,
      issueSignature,
      lifecycleEvent: 'approved',
    }).catch(err => console.error('[FixLearning] Failed to record approval event:', err));
  }

  return { ok: (rowCount ?? 0) > 0 };
}

export async function rejectJob(jobId: string, userId: string, workspaceId?: string): Promise<{ ok: boolean; refund: number }> {
  const pool = getPool();
  const useWorkspaceScope = typeof workspaceId === 'string' && workspaceId.trim().length > 0;
  const selectQuery = useWorkspaceScope
    ? `SELECT credits_spent FROM auto_score_fix_jobs
       WHERE id=$1 AND user_id=$2 AND workspace_id=$3 AND status='pending_approval'`
    : `SELECT credits_spent FROM auto_score_fix_jobs
       WHERE id=$1 AND user_id=$2 AND status='pending_approval'`;
  const selectParams = useWorkspaceScope ? [jobId, userId, workspaceId] : [jobId, userId];
  const { rows } = await pool.query(selectQuery, selectParams);
  if (!rows.length) return { ok: false, refund: 0 };

  const creditsSpent = Number(rows[0].credits_spent || 0);
  const refundAmount = Math.round(creditsSpent * AUTO_SCORE_FIX_REFUND_PERCENT * 100) / 100;

  await executeTransaction(async (client: any) => {
    await client.query(
      `UPDATE auto_score_fix_jobs
       SET status='rejected', rejected_at=NOW(), refund_processed_at=NOW(),
           refund_credits=$1, updated_at=NOW()
       WHERE id=$2`,
      [refundAmount, jobId]
    );
    // Refund credits
    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + $2)::numeric, 2),
             updated_at = NOW()`,
      [userId, refundAmount]
    );
    await appendCreditLedgerEvent({
      userId,
      type: 'refund',
      delta: refundAmount,
      source: 'system',
      requestId: `asf-reject-refund:${jobId}`,
      metadata: { jobId, refundPercent: 0, reason: 'auto_score_fix_rejection_refund' },
      client,
    });
    const balanceAfter = await getCreditLedgerBalance(userId, client);
    await client.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, 'auto_score_fix_rejection_refund', $4)`,
      [userId, refundAmount, balanceAfter, JSON.stringify({ jobId, refund_percent: 0 })]
    );
  });

  return { ok: true, refund: refundAmount };
}

export async function cancelJob(
  jobId: string,
  userId: string,
  workspaceId?: string
): Promise<{ ok: boolean; refund: number; status: 'cancelled' | 'rejected' }> {
  const pool = getPool();
  const useWorkspaceScope = typeof workspaceId === 'string' && workspaceId.trim().length > 0;

  const selectQuery = useWorkspaceScope
    ? `SELECT status, credits_spent, refund_processed_at
       FROM auto_score_fix_jobs
       WHERE id = $1 AND user_id = $2 AND workspace_id = $3`
    : `SELECT status, credits_spent, refund_processed_at
       FROM auto_score_fix_jobs
       WHERE id = $1 AND user_id = $2`;
  const selectParams = useWorkspaceScope ? [jobId, userId, workspaceId] : [jobId, userId];
  const { rows } = await pool.query(selectQuery, selectParams);
  if (!rows.length) return { ok: false, refund: 0, status: 'cancelled' };

  const row = rows[0] as { status: JobStatus; credits_spent: string | number; refund_processed_at?: string | null };
  if (row.status === 'approved' || row.status === 'rejected' || row.status === 'expired' || row.status === 'failed' || row.status === 'cancelled') {
    return { ok: false, refund: 0, status: 'cancelled' };
  }

  if (row.status === 'pending_approval') {
    const rejected = await rejectJob(jobId, userId, workspaceId);
    return { ok: rejected.ok, refund: rejected.refund, status: 'rejected' };
  }

  const creditsSpent = Number(row.credits_spent || 0);
  const refundAmount = Math.round(creditsSpent * 100) / 100;

  await executeTransaction(async (client: any) => {
    const updateQuery = useWorkspaceScope
      ? `UPDATE auto_score_fix_jobs
         SET status='cancelled',
             error_message = 'Cancelled by user before PR approval',
             rejected_at=NOW(),
             refund_processed_at=NOW(),
             refund_credits=$1,
             updated_at=NOW()
         WHERE id=$2 AND user_id=$3 AND workspace_id=$4 AND status IN ('pending','generating','creating_pr')`
      : `UPDATE auto_score_fix_jobs
         SET status='cancelled',
             error_message = 'Cancelled by user before PR approval',
             rejected_at=NOW(),
             refund_processed_at=NOW(),
             refund_credits=$1,
             updated_at=NOW()
         WHERE id=$2 AND user_id=$3 AND status IN ('pending','generating','creating_pr')`;
    const updateParams = useWorkspaceScope
      ? [refundAmount, jobId, userId, workspaceId]
      : [refundAmount, jobId, userId];
    const updateResult = await client.query(updateQuery, updateParams);
    if ((updateResult.rowCount ?? 0) === 0) {
      throw new Error('Job is no longer cancelable');
    }

    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + $2)::numeric, 2),
             updated_at = NOW()`,
      [userId, refundAmount]
    );
    await appendCreditLedgerEvent({
      userId,
      type: 'refund',
      delta: refundAmount,
      source: 'system',
      requestId: `asf-cancel-refund:${jobId}`,
      metadata: { jobId, refundPercent: 1, reason: 'auto_score_fix_cancel_refund' },
      client,
    });
    const balanceAfter = await getCreditLedgerBalance(userId, client);
    await client.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, 'auto_score_fix_cancel_refund', $4)`,
      [userId, refundAmount, balanceAfter, JSON.stringify({ jobId, refund_percent: 100, reason: 'User cancelled before PR approval' })]
    );
  });

  return { ok: true, refund: refundAmount, status: 'cancelled' };
}

// ─── Expiry Loop (call once from server startup) ──────────────────────────────

export function startAutoScoreFixExpiryLoop(): void {
  const CHECK_INTERVAL_MS = 10 * 60 * 1000; // every 10 minutes

  const runExpiry = async () => {
    // Skip silently while DB is unavailable — avoids flooding logs every 10 min.
    if (!isDatabaseAvailable()) return;
    const pool = getPool();
    try {
      // Find jobs that have passed the 49-hour threshold (1 hour grace after 48hr expiry)
      const { rows: expired } = await pool.query(
        `SELECT id, user_id, credits_spent
         FROM auto_score_fix_jobs
         WHERE status = 'pending_approval'
           AND expires_at < (NOW() - INTERVAL '1 hour')
           AND refund_processed_at IS NULL`
      );

      for (const job of expired) {
        const creditsSpent = Number(job.credits_spent || 0);
        const refundAmount = Math.round(creditsSpent * AUTO_SCORE_FIX_REFUND_PERCENT * 100) / 100;
        try {
          await executeTransaction(async (client: any) => {
            await client.query(
              `UPDATE auto_score_fix_jobs
               SET status='expired', refund_processed_at=NOW(), refund_credits=$1, updated_at=NOW()
               WHERE id=$2`,
              [refundAmount, job.id]
            );
            await client.query(
              `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
               VALUES ($1, $2, NOW())
               ON CONFLICT (user_id) DO UPDATE
                 SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + $2)::numeric, 2),
                     updated_at = NOW()`,
              [job.user_id, refundAmount]
            );
            await appendCreditLedgerEvent({
              userId: String(job.user_id),
              type: 'refund',
              delta: refundAmount,
              source: 'system',
              requestId: `asf-expiry-refund:${job.id}`,
              metadata: {
                jobId: job.id,
                refundPercent: AUTO_SCORE_FIX_REFUND_PERCENT,
                feePercent: AUTO_SCORE_FIX_FEE_PERCENT,
                reason: 'auto_score_fix_expiry_refund',
              },
              client,
            });
            const balanceAfter = await getCreditLedgerBalance(String(job.user_id), client);
            await client.query(
              `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
               VALUES ($1, $2, $3, 'auto_score_fix_expiry_refund', $4)`,
              [
                job.user_id,
                refundAmount,
                balanceAfter,
                JSON.stringify({
                  jobId: job.id,
                  refund_percent: 0,
                  fee_percent: 0,
                  reason: 'No refund after confirmed PR or code push',
                }),
              ]
            );
          });
          console.log(`[AutoScoreFix] Job ${job.id} expired - ${refundAmount} credits refunded (80%)`);
        } catch (err: any) {
          console.error(`[AutoScoreFix] Expiry refund failed for job ${job.id}:`, err?.message);
        }
      }
    } catch (err: any) {
      console.error('[AutoScoreFix] Expiry loop error:', err?.message);
    }
  };

  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_AUTOSCOREFIX === 'true';
  if (globalDisable || loopDisable) {
    console.log('[AutoScoreFix] Expiry loop disabled via env (DISABLE_AUTOSCOREFIX or DISABLE_BACKGROUND_JOBS)');
    return;
  }

  // Run immediately and then on interval
  runExpiry();
  _asfExpiryIntervalId = setInterval(runExpiry, CHECK_INTERVAL_MS);
  console.log('[AutoScoreFix] Expiry loop started (interval: 10 min)');
}

let _asfExpiryIntervalId: ReturnType<typeof setInterval> | null = null;

/**
 * ─── Learning Ledger & Pattern Registry ───────────────────────────────────────
 *
 * Records fix attempts with their evidence and outcomes, then derives pattern
 * aggregates for pre-generation lookup. Enables evidence-backed pattern reuse
 * without guessing on fix generation.
 */

/**
 * Record a fix learning event to the immutable ledger.
 * Called at each lifecycle transition (generated, approved, applied, rescan_completed, regressed).
 */
export async function recordFixLearningEvent(params: {
  jobId: string;
  userId: string;
  workspaceId?: string;
  auditIdBefore?: string;
  auditIdAfter?: string;
  url: string;
  routeKey?: string;
  viewportBucket?: string;
  issueSignature: string; // hash of issue type + context
  patchHash?: string; // hash of generated patch
  patchType?: string; // 'schema_markup', 'content_html', 'navigation', etc.
  evidenceIds?: string[]; // trace back to citation_ledger or audit results
  lifecycleEvent: 'generated' | 'approved' | 'applied' | 'rescan_completed' | 'regressed';
  scoreBefore?: number;
  scoreAfter?: number;
  scoreDelta?: number;
  citationBefore?: number;
  citationAfter?: number;
  citationDelta?: number;
}): Promise<void> {
  const pool = getPool();
  try {
    const scoreAfter = params.scoreAfter ?? params.scoreBefore;
    const scoreDelta = scoreAfter !== undefined && params.scoreBefore !== undefined
      ? scoreAfter - params.scoreBefore
      : undefined;

    await pool.query(
      `INSERT INTO fix_learning_ledger
       (tenant_id, user_id, workspace_id, job_id, audit_id_before, audit_id_after,
        url, route_key, viewport_bucket, issue_signature, patch_hash, patch_type,
        evidence_ids, lifecycle_event, score_before, score_after, score_delta,
        citation_before, citation_after, citation_delta, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, NOW(), NOW())`,
      [
        null, // tenant_id — intentionally null: single-tenant v1; wire from workspace if multi-tenancy introduced
        params.userId,
        params.workspaceId || null,
        params.jobId,
        params.auditIdBefore || null,
        params.auditIdAfter || null,
        params.url,
        params.routeKey || null,
        params.viewportBucket || null,
        params.issueSignature,
        params.patchHash || null,
        params.patchType || null,
        JSON.stringify(params.evidenceIds || []),
        params.lifecycleEvent,
        params.scoreBefore || null,
        scoreAfter || null,
        scoreDelta || null,
        params.citationBefore || null,
        params.citationAfter || null,
        params.citationDelta || null,
      ]
    );
  } catch (err) {
    console.error(`[FixLearning] Failed to record event for job ${params.jobId}:`, err);
    // Non-fatal, do not throw to avoid blocking the main fix flow
  }
}

/**
 * Query the pattern registry to determine if we can reuse a known fix.
 * Returns the best known patch if confidence is high, else returns null.
 */
export async function lookupFixPattern(params: {
  issueSignature: string;
  routeKey?: string;
  viewportBucket?: string;
  platform?: string;
  userTier?: string;
  /** Site host the pattern should be verified on. Omit for the cross-site aggregate. */
  siteKey?: string;
}): Promise<{ patchHash: string; patchType: string; confidence: number } | null> {
  const pool = getPool();
  try {
    const { rows } = await pool.query(
      `SELECT issue_signature, best_patch_hash, best_patch_type, success_rate, attempts
       FROM fix_pattern_registry
       WHERE issue_signature = $1
       AND route_key IS NOT DISTINCT FROM $2
       AND viewport_bucket IS NOT DISTINCT FROM $3
       AND platform IS NOT DISTINCT FROM $4
       AND tier IS NOT DISTINCT FROM $5
       AND (success_rate >= $6 AND attempts >= $7)
       AND site_key = $8
       ORDER BY success_rate DESC, attempts DESC
       LIMIT 1`,
      [
        params.issueSignature,
        params.routeKey || null,
        params.viewportBucket || null,
        params.platform || null,
        params.userTier || null,
        FIX_LEARNING_PATTERN_THRESHOLD_SUCCESS_RATE,
        FIX_LEARNING_PATTERN_THRESHOLD_ATTEMPTS,
        params.siteKey || CROSS_SITE_KEY,
      ]
    );

    if (!rows.length) return null;

    const row = rows[0] as any;
    return {
      patchHash: row.best_patch_hash,
      patchType: row.best_patch_type,
      confidence: Number(row.success_rate || 0),
    };
  } catch (err) {
    console.error(`[FixLearning] Failed to lookup pattern for signature ${params.issueSignature}:`, err);
    return null;
  }
}

/**
 * Upsert the fix pattern registry after recording a ledger event.
 * Aggregates success rate, regression rate, and median score deltas.
 * Called asynchronously after every fix lifecycle event.
 */
export async function upsertFixPatternRegistry(params: {
  issueSignature: string;
  routeKey?: string;
  viewportBucket?: string;
  platform?: string;
  tier?: string;
}): Promise<void> {
  const pool = getPool();
  try {
    // Sites that have ledger events for this pattern. Each gets its own row,
    // alongside the cross-site aggregate ('*'). Patch 077 added site_key.
    const { rows: siteRows } = await pool.query(
      `SELECT DISTINCT ${ledgerSiteKeySql('fix_learning_ledger')} AS site_key
         FROM fix_learning_ledger
        WHERE issue_signature = $1
          AND route_key IS NOT DISTINCT FROM $2
          AND viewport_bucket IS NOT DISTINCT FROM $3`,
      [params.issueSignature, params.routeKey || null, params.viewportBucket || null],
    );
    const siteKeys = new Set<string>([CROSS_SITE_KEY]);
    for (const row of siteRows as Array<{ site_key: string | null }>) {
      if (row.site_key) siteKeys.add(row.site_key);
    }
    for (const siteKey of siteKeys) {
      await upsertFixPatternScope(pool, params, siteKey);
    }
  } catch (err) {
    console.error(`[FixLearning] Failed to upsert pattern registry for signature ${params.issueSignature}:`, err);
    // Non-fatal
  }
}

/**
 * Aggregate ledger events for one scope and upsert that scope's row.
 * '*' aggregates every site (the cross-site row); a host aggregates that site only.
 */
async function upsertFixPatternScope(
  pool: ReturnType<typeof getPool>,
  params: {
    issueSignature: string;
    routeKey?: string;
    viewportBucket?: string;
    platform?: string;
    tier?: string;
  },
  siteKey: string,
): Promise<void> {
  // $4 = scope. '*' matches every row; otherwise only rows whose URL host is that site.
  const scopeWhere = `($4::text = '*' OR ${ledgerSiteKeySql('fix_learning_ledger')} = $4::text)`;
  const { rows: ledgerRows } = await pool.query(
    `SELECT
       COUNT(*) as total_events,
       SUM(CASE WHEN lifecycle_event = 'applied' THEN 1 ELSE 0 END)::int as successes,
       SUM(CASE WHEN lifecycle_event = 'regressed' THEN 1 ELSE 0 END)::int as regressions,
       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY score_delta) as median_score_delta,
       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY citation_delta) as median_citation_delta,
       (SELECT patch_hash FROM fix_learning_ledger
        WHERE issue_signature = $1 AND route_key IS NOT DISTINCT FROM $2
          AND viewport_bucket IS NOT DISTINCT FROM $3
          AND ${scopeWhere}
          AND lifecycle_event IN ('applied', 'rescan_completed')
        ORDER BY score_delta DESC NULLS LAST
        LIMIT 1) as best_patch_hash,
       (SELECT patch_type FROM fix_learning_ledger
        WHERE issue_signature = $1 AND route_key IS NOT DISTINCT FROM $2
          AND viewport_bucket IS NOT DISTINCT FROM $3
          AND ${scopeWhere}
          AND lifecycle_event IN ('applied', 'rescan_completed')
        ORDER BY score_delta DESC NULLS LAST
        LIMIT 1) as best_patch_type
     FROM fix_learning_ledger
     WHERE issue_signature = $1
       AND route_key IS NOT DISTINCT FROM $2
       AND viewport_bucket IS NOT DISTINCT FROM $3
       AND ${scopeWhere}`,
    [params.issueSignature, params.routeKey || null, params.viewportBucket || null, siteKey],
  );

  if (!ledgerRows.length) return;

  const stats = ledgerRows[0] as any;
  const totalEvents = Number(stats.total_events || 0);
  if (totalEvents === 0) return;
  const successes = Number(stats.successes || 0);
  const regressions = Number(stats.regressions || 0);
  const successRate = Number((successes / totalEvents).toFixed(4));
  const regressionRate = Number((regressions / totalEvents).toFixed(4));

  await pool.query(
    `INSERT INTO fix_pattern_registry
     (issue_signature, route_key, viewport_bucket, platform, tier, site_key, attempts, successes, regressions,
      median_score_delta, median_citation_delta, success_rate, regression_rate,
      best_patch_hash, best_patch_type, best_confidence, last_seen_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW(), NOW())
     ON CONFLICT (issue_signature, route_key, viewport_bucket, platform, tier, site_key) DO UPDATE SET
       attempts = $7,
       successes = $8,
       regressions = $9,
       median_score_delta = $10,
       median_citation_delta = $11,
       success_rate = $12,
       regression_rate = $13,
       best_patch_hash = $14,
       best_patch_type = $15,
       best_confidence = $16,
       last_seen_at = NOW(),
       updated_at = NOW()`,
    [
      params.issueSignature,
      params.routeKey || null,
      params.viewportBucket || null,
      params.platform || null,
      params.tier || null,
      siteKey,
      totalEvents,
      successes,
      regressions,
      stats.median_score_delta || null,
      stats.median_citation_delta || null,
      successRate,
      regressionRate,
      stats.best_patch_hash || null,
      stats.best_patch_type || null,
      successRate,
    ],
  );
}

/**
 * Acquire an exclusive lock on a job to prevent concurrent execution.
 * Returns a lock token on success, null if the lock is held by another process.
 */
export async function acquireJobLock(params: {
  jobId: string;
  userId: string;
  workspaceId?: string;
  instanceId?: string; // e.g., hostname or pod name
}): Promise<string | null> {
  const pool = getPool();
  const lockToken = crypto.randomBytes(64).toString('hex');
  const expiresAt = new Date(Date.now() + FIX_JOB_LOCK_TTL_SECONDS * 1000);

  try {
    const { rows } = await pool.query(
      `INSERT INTO fix_job_locks (job_id, user_id, workspace_id, lock_token, lock_expires_at, execution_instance)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (job_id) DO NOTHING
       RETURNING lock_token`,
      [
        params.jobId,
        params.userId,
        params.workspaceId || null,
        lockToken,
        expiresAt.toISOString(),
        params.instanceId || null,
      ]
    );

    if (!rows.length) {
      // Lock already exists; check if expired
      const { rows: existing } = await pool.query(
        `SELECT lock_expires_at FROM fix_job_locks WHERE job_id = $1`,
        [params.jobId]
      );
      if (existing.length && new Date(existing[0].lock_expires_at) > new Date()) {
        // Lock still valid; fail acquisition
        return null;
      }
      // Lock expired; delete and retry
      await pool.query(`DELETE FROM fix_job_locks WHERE job_id = $1`, [params.jobId]);
      return acquireJobLock(params);
    }

    return lockToken;
  } catch (err) {
    console.error(`[FixLock] Failed to acquire lock for job ${params.jobId}:`, err);
    return null;
  }
}

/**
 * Release a job lock by token.
 * Only the holder of the token can release the lock.
 */
export async function releaseJobLock(jobId: string, lockToken: string): Promise<void> {
  const pool = getPool();
  try {
    await pool.query(
      `DELETE FROM fix_job_locks WHERE job_id = $1 AND lock_token = $2`,
      [jobId, lockToken]
    );
  } catch (err) {
    console.error(`[FixLock] Failed to release lock for job ${jobId}:`, err);
  }
}

/**
 * Check if a job is currently locked by another process.
 */
export async function isJobLocked(jobId: string): Promise<boolean> {
  const pool = getPool();
  try {
    const { rows } = await pool.query(
      `SELECT lock_token FROM fix_job_locks
       WHERE job_id = $1 AND lock_expires_at > NOW()`,
      [jobId]
    );
    return rows.length > 0;
  } catch (err) {
    console.error(`[FixLock] Failed to check lock status for job ${jobId}:`, err);
    return false;
  }
}

export function stopAllAutoScoreFixLoops(): void {
  if (_asfWorkerIntervalId) { clearInterval(_asfWorkerIntervalId); _asfWorkerIntervalId = null; }
  if (_asfPostMergeIntervalId) { clearInterval(_asfPostMergeIntervalId); _asfPostMergeIntervalId = null; }
  if (_asfExpiryIntervalId) { clearInterval(_asfExpiryIntervalId); _asfExpiryIntervalId = null; }
  console.log('[AutoScoreFix] All loops stopped');
}

