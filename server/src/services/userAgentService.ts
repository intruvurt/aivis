import { z } from 'zod';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import {
  agentBlueprints,
  isAgentBlueprintKey,
  listAgentBlueprints,
  type AgentBlueprint,
  type AgentBlueprintKey,
  type AgentFrequency,
} from '../agents/blueprints.js';
import { normalizeAndResolvePublicHttpUrl } from '../lib/urlSafety.js';
import { sanitizeInput } from '../utils/sanitize.js';
import { getPool } from './postgresql.js';
import { assertScanIdsOwned, assertWorkspaceOwned, COMMITTED_SCAN_STATUSES } from './crewEvidenceAccess.js';
import { createTask } from './agentTaskService.js';
import { createUserNotification } from './notificationService.js';
import { openrouterPrompt } from '../config/aiProviders.js';

// Per-agent reasoning: each team agent performs a real LLM pass grounded ONLY in
// its cite-bound citation_ledger evidence. Toggle/model via env. Best-effort,
// failure or absent evidence falls back to the deterministic stage output.
const AGENT_REASONING_ENABLED = String(process.env.AGENT_TEAM_REASONING_ENABLED ?? 'true').toLowerCase() !== 'false';
const AGENT_REASONING_MODEL = process.env.AGENT_TEAM_MODEL || 'google/gemini-2.5-flash-lite';

export type UserAgentStatus = 'active' | 'paused' | 'error';
export type UserAgentTeamStatus = 'active' | 'paused' | 'error' | 'completed';
export type AgentExecutionStatus = 'queued' | 'completed' | 'failed';
export type AgentOrchestrationStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type AgentExecutionStepStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface UserAgentRecord {
  id: string;
  user_id: string;
  name: string;
  blueprint_key: AgentBlueprintKey;
  description: string | null;
  config: AgentDeploymentConfig;
  status: UserAgentStatus;
  last_run_at: string | null;
  next_run_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface UserAgentTeamRecord {
  id: string;
  user_id: string;
  workspace_id: string | null;
  name: string;
  description: string | null;
  blueprint_key: AgentBlueprintKey;
  status: UserAgentTeamStatus;
  schedule: Record<string, unknown> | null;
  config: AgentDeploymentConfig;
  metadata: Record<string, unknown>;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TeamAgentRecord {
  id: string;
  team_id: string;
  agent_key: string;
  name: string;
  role: string;
  order_index: number;
  system_prompt: string | null;
  config: Record<string, unknown>;
  status: 'active' | 'paused' | 'error';
}

interface CitationEvidenceRecord {
  cite_ledger_id: string;
  scan_id: string;
  evidence_hash: string;
  model: string;
  cited: boolean;
  mentioned: boolean;
  confidence: number | null;
  source_url: string | null;
  context: string | null;
}

export interface AgentExecutionRecord {
  id: string;
  user_agent_id: string;
  audit_id: string | null;
  status: AgentExecutionStatus;
  output_summary: string | null;
  evidence_hashes: string[];
  ran_at: string;
  completed_at: string | null;
  metadata: Record<string, unknown>;
}

export interface AgentDeploymentConfig {
  frequency: AgentFrequency;
  targetUrls: string[];
  brandName?: string;
  competitorUrls?: string[];
  prompts?: string[];
  goal?: string;
  workspaceId?: string;
  scanIds?: string[];
}

const frequencyToInterval: Record<AgentFrequency, string> = {
  '6h': "INTERVAL '6 hours'",
  daily: "INTERVAL '1 day'",
  weekly: "INTERVAL '7 days'",
};

const deploymentSchema = z.object({
  frequency: z.enum(['6h', 'daily', 'weekly']).optional(),
  targetUrls: z.array(z.string().min(1).max(2048)).min(1).max(25),
  brandName: z.string().max(160).optional(),
  competitorUrls: z.array(z.string().min(1).max(2048)).max(25).optional(),
  prompts: z.array(z.string().min(1).max(500)).max(25).optional(),
  goal: z.string().max(1000).optional(),
  workspaceId: z.string().uuid().optional(),
  scanIds: z.array(z.string().uuid()).max(25).optional(),
});


const teamStageByWorkerType: Record<AgentBlueprint['workerType'], Array<{ agentKey: string; name: string; role: string }>> = {
  'competitor-autopilot': [
    { agentKey: 'scope', name: 'Scope Planner', role: 'stage_scope' },
    { agentKey: 'competitor_mapper', name: 'Competitor Mapper', role: 'stage_competitive_mapping' },
    { agentKey: 'audit_scheduler', name: 'Audit Scheduler', role: 'stage_audit_scheduling' },
    { agentKey: 'evidence_guard', name: 'Evidence Guard', role: 'stage_citation_binding' },
  ],
  'citation-revalidation': [
    { agentKey: 'scope', name: 'Scope Planner', role: 'stage_scope' },
    { agentKey: 'prompt_runner', name: 'Prompt Runner', role: 'stage_prompt_revalidation' },
    { agentKey: 'gap_classifier', name: 'Gap Classifier', role: 'stage_uncited_gap_labeling' },
    { agentKey: 'evidence_guard', name: 'Evidence Guard', role: 'stage_citation_binding' },
  ],
  'scheduled-deep-audit': [
    { agentKey: 'scope', name: 'Scope Planner', role: 'stage_scope' },
    { agentKey: 'discovery_sampler', name: 'Discovery Sampler', role: 'stage_discovery_sampling' },
    { agentKey: 'audit_scheduler', name: 'Audit Scheduler', role: 'stage_deep_audit_scheduling' },
    { agentKey: 'evidence_guard', name: 'Evidence Guard', role: 'stage_citation_binding' },
  ],
};

function getTeamStages(blueprint: AgentBlueprint): Array<{ agentKey: string; name: string; role: string }> {
  return teamStageByWorkerType[blueprint.workerType];
}

function buildStagePrompt(blueprint: AgentBlueprint, stage: { name: string; role: string }): string {
  return `${blueprint.systemPrompt}\n\nRuntime stage: ${stage.name} (${stage.role}). The agent runtime must not create visibility, authority, or presence claims unless the step output references committed citation ledger evidence, a scan lifecycle event, or a registry-derived aggregate.`;
}

function serializeEvidence(evidence: CitationEvidenceRecord[]): Array<Record<string, unknown>> {
  return evidence.map((row) => ({
    cite_ledger_id: row.cite_ledger_id,
    scan_id: row.scan_id,
    evidence_hash: row.evidence_hash,
    model: row.model,
    cited: row.cited,
    mentioned: row.mentioned,
    confidence: row.confidence,
    source_url: row.source_url,
  }));
}

export function getBlueprintsForTier(tier: CanonicalTier | LegacyTier): AgentBlueprint[] {
  return listAgentBlueprints().filter((blueprint) => meetsMinimumTier(tier, blueprint.minimumTier));
}

async function normalizeUrlList(urls: string[] | undefined, label: string): Promise<string[]> {
  const normalized: string[] = [];
  for (const rawUrl of urls ?? []) {
    const result = await normalizeAndResolvePublicHttpUrl(rawUrl);
    if (!result.ok) {
      throw new Error(`${label}: ${result.error}`);
    }
    if (!normalized.includes(result.url)) normalized.push(result.url);
  }
  return normalized;
}

export async function validateAgentDeploymentConfig(
  blueprint: AgentBlueprint,
  inputConfig: unknown,
  userId: string,
): Promise<AgentDeploymentConfig> {
  const merged = {
    ...blueprint.defaultConfig,
    ...(typeof inputConfig === 'object' && inputConfig !== null ? inputConfig : {}),
  };
  const parsed = deploymentSchema.parse(merged);
  const targetUrls = await normalizeUrlList(parsed.targetUrls, 'targetUrls');
  const competitorUrls = await normalizeUrlList(parsed.competitorUrls, 'competitorUrls');

  if (targetUrls.length > blueprint.defaultConfig.maxTargets) {
    throw new Error(`${blueprint.name} supports up to ${blueprint.defaultConfig.maxTargets} target URL(s).`);
  }
  if (competitorUrls.length > blueprint.defaultConfig.maxTargets) {
    throw new Error(`${blueprint.name} supports up to ${blueprint.defaultConfig.maxTargets} competitor URL(s).`);
  }

  // Tenant boundary: client-supplied scan and workspace ids must belong to this user.
  if (parsed.scanIds?.length) await assertScanIdsOwned(userId, parsed.scanIds);
  if (parsed.workspaceId) await assertWorkspaceOwned(userId, parsed.workspaceId);

  return {
    frequency: parsed.frequency ?? blueprint.defaultConfig.frequency,
    targetUrls,
    ...(parsed.brandName ? { brandName: sanitizeInput(parsed.brandName, 160) } : {}),
    ...(competitorUrls.length ? { competitorUrls } : {}),
    ...(parsed.prompts?.length ? { prompts: parsed.prompts.map((prompt) => sanitizeInput(prompt, 500)) } : {}),
    ...(parsed.goal ? { goal: sanitizeInput(parsed.goal, 1000) } : {}),
    ...(parsed.workspaceId ? { workspaceId: parsed.workspaceId } : {}),
    ...(parsed.scanIds?.length ? { scanIds: parsed.scanIds } : {}),
  };
}


async function createRuntimeTeamForDeployment(params: {
  userId: string;
  blueprint: AgentBlueprint;
  name: string;
  description: string;
  config: AgentDeploymentConfig;
  tier: CanonicalTier;
  legacyAgentId?: string;
}): Promise<UserAgentTeamRecord> {
  const pool = getPool();
  const schedule = {
    frequency: params.config.frequency,
    scheduler: 'agent_runtime',
  };
  const teamRes = await pool.query(
    `INSERT INTO user_agent_teams (user_id, workspace_id, name, description, blueprint_key, status, schedule, config, metadata, next_run_at)
     VALUES ($1, $2, $3, $4, $5, 'active', $6::jsonb, $7::jsonb, $8::jsonb, NOW())
     RETURNING *`,
    [
      params.userId,
      params.config.workspaceId ?? null,
      params.name,
      params.description,
      params.blueprint.key,
      JSON.stringify(schedule),
      JSON.stringify(params.config),
      JSON.stringify({
        worker_type: params.blueprint.workerType,
        evidence_contract: params.blueprint.evidenceContract,
        runtime_boundary: 'agent_runtime',
        deployment_tier: params.tier,
        legacy_user_agent_id: params.legacyAgentId ?? null,
        stage_count: getTeamStages(params.blueprint).length,
      }),
    ],
  );

  const team = teamRes.rows[0] as UserAgentTeamRecord;
  const stages = getTeamStages(params.blueprint);
  for (const [index, stage] of stages.entries()) {
    await pool.query(
      `INSERT INTO team_agents (team_id, agent_key, name, role, order_index, system_prompt, config, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'active')
       ON CONFLICT (team_id, agent_key) DO UPDATE
       SET name = EXCLUDED.name,
           role = EXCLUDED.role,
           order_index = EXCLUDED.order_index,
           system_prompt = EXCLUDED.system_prompt,
           config = EXCLUDED.config,
           status = 'active'`,
      [
        team.id,
        stage.agentKey,
        stage.name,
        stage.role,
        index,
        buildStagePrompt(params.blueprint, stage),
        JSON.stringify({ stage_role: stage.role, evidence_contract: params.blueprint.evidenceContract }),
      ],
    );
  }

  return team;
}

export async function deployUserAgent(params: {
  userId: string;
  tier: CanonicalTier;
  blueprintKey: string;
  name: string;
  config: unknown;
  description?: string;
}): Promise<UserAgentRecord> {
  if (!isAgentBlueprintKey(params.blueprintKey)) {
    throw new Error('Unknown agent blueprint.');
  }

  const blueprint = agentBlueprints[params.blueprintKey];
  // Hard floor: the agent runtime (team orchestration + per-step LLM reasoning,
  // which incurs model cost on every scheduled run) is a Signal-tier+ capability.
  // Enforced here regardless of blueprint config so lower tiers can never deploy.
  if (!meetsMinimumTier(params.tier, 'signal')) {
    throw new Error('Agent deployment requires the Signal tier or higher.');
  }
  if (!meetsMinimumTier(params.tier, blueprint.minimumTier)) {
    throw new Error(`${blueprint.name} requires the ${blueprint.minimumTier} tier or higher.`);
  }

  const config = await validateAgentDeploymentConfig(blueprint, params.config, params.userId);
  const pool = getPool();
  const sanitizedName = sanitizeInput(params.name || blueprint.name, 120);
  const sanitizedDescription = params.description ? sanitizeInput(params.description, 500) : blueprint.description;
  const res = await pool.query(
    `INSERT INTO user_agents (user_id, name, blueprint_key, description, config, status, next_run_at, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'active', NOW(), $6::jsonb)
     RETURNING *`,
    [
      params.userId,
      sanitizedName,
      blueprint.key,
      sanitizedDescription,
      JSON.stringify(config),
      JSON.stringify({
        worker_type: blueprint.workerType,
        evidence_contract: blueprint.evidenceContract,
        runtime_boundary: 'agent_runtime_legacy_bridge',
        deployment_tier: params.tier,
      }),
    ],
  );

  const agent = res.rows[0] as UserAgentRecord;
  try {
    const team = await createRuntimeTeamForDeployment({
      userId: params.userId,
      blueprint,
      name: sanitizedName,
      description: sanitizedDescription,
      config,
      tier: params.tier,
      legacyAgentId: agent.id,
    });
    const runtimeMetadata = {
      runtime_team_id: team.id,
      runtime_boundary: 'agent_runtime_team',
    };
    await pool.query(
      `UPDATE user_agents
       SET metadata = metadata || $2::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [agent.id, JSON.stringify(runtimeMetadata)],
    );
    agent.metadata = {
      ...(agent.metadata ?? {}),
      ...runtimeMetadata,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/does not exist|undefined column|relation .* does not exist/i.test(message)) {
      throw error;
    }
  }

  return agent;
}

export async function listUserAgents(userId: string): Promise<UserAgentRecord[]> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT * FROM user_agents
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  );
  return res.rows as UserAgentRecord[];
}

export async function updateUserAgentStatus(
  userId: string,
  agentId: string,
  status: UserAgentStatus,
): Promise<UserAgentRecord | null> {
  const pool = getPool();
  const res = await pool.query(
    `UPDATE user_agents
     SET status = $3,
         next_run_at = CASE WHEN $3 = 'active' THEN COALESCE(next_run_at, NOW()) ELSE next_run_at END,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [agentId, userId, status],
  );
  return (res.rows[0] as UserAgentRecord | undefined) ?? null;
}

export async function getAgentExecutions(userId: string, agentId: string, limit = 20): Promise<AgentExecutionRecord[]> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT ae.*
     FROM agent_executions ae
     JOIN user_agents ua ON ua.id = ae.user_agent_id
     WHERE ua.user_id = $1 AND ua.id = $2
     ORDER BY ae.ran_at DESC
     LIMIT $3`,
    [userId, agentId, Math.min(Math.max(limit, 1), 50)],
  );
  return res.rows as AgentExecutionRecord[];
}

async function createExecution(agentId: string, status: AgentExecutionStatus, metadata: Record<string, unknown>): Promise<string> {
  const pool = getPool();
  const res = await pool.query(
    `INSERT INTO agent_executions (user_agent_id, status, output_summary, evidence_hashes, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id`,
    [agentId, status, null, [], JSON.stringify(metadata)],
  );
  return String(res.rows[0]?.id);
}

async function completeExecution(
  executionId: string,
  status: AgentExecutionStatus,
  outputSummary: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE agent_executions
     SET status = $2, output_summary = $3, metadata = $4::jsonb, completed_at = NOW()
     WHERE id = $1`,
    [executionId, status, outputSummary, JSON.stringify(metadata)],
  );
}

async function runAgent(agent: UserAgentRecord): Promise<Record<string, unknown>> {
  const blueprint = agentBlueprints[agent.blueprint_key];
  const config = agent.config;
  const createdTasks: string[] = [];
  const executionTier = (agent.metadata?.deployment_tier as CanonicalTier | undefined) ?? 'observer';

  if (blueprint.workerType === 'competitor-autopilot') {
    for (const targetUrl of config.targetUrls) {
      for (const competitorUrl of config.competitorUrls ?? []) {
        const task = await createTask(agent.user_id, 'add_competitor', {
          target_url: targetUrl,
          competitor_url: competitorUrl,
          workspace_id: config.workspaceId,
          source: 'user_agent',
          user_agent_id: agent.id,
        }, executionTier);
        createdTasks.push(task.id);
      }
      const task = await createTask(agent.user_id, 'schedule_rescan', {
        url: targetUrl,
        frequency: config.frequency === '6h' ? 'daily' : config.frequency,
        workspace_id: config.workspaceId,
        source: 'user_agent',
        user_agent_id: agent.id,
      }, executionTier);
      createdTasks.push(task.id);
    }
  }

  if (blueprint.workerType === 'citation-revalidation') {
    for (const prompt of config.prompts ?? []) {
      const task = await createTask(agent.user_id, 'run_citation_test', {
        query: prompt,
        brand_name: config.brandName ?? '',
        url: config.targetUrls[0] ?? '',
        source: 'user_agent',
        user_agent_id: agent.id,
      }, executionTier);
      createdTasks.push(task.id);
    }
  }

  if (blueprint.workerType === 'scheduled-deep-audit') {
    const task = await createTask(agent.user_id, 'schedule_audits', {
      urls: config.targetUrls,
      workspace_id: config.workspaceId,
      source: 'user_agent',
      user_agent_id: agent.id,
      goal: config.goal,
    }, executionTier);
    createdTasks.push(task.id);
  }

  return {
    blueprint_key: agent.blueprint_key,
    worker_type: blueprint.workerType,
    task_ids: createdTasks,
    traceability: {
      pending_task_ids: createdTasks,
      evidence_hashes: [],
      evidence_state: 'pending_ledger_commit',
    },
  };
}


async function getTeamAgents(teamId: string): Promise<TeamAgentRecord[]> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT * FROM team_agents
     WHERE team_id = $1 AND status = 'active'
     ORDER BY order_index ASC, created_at ASC`,
    [teamId],
  );
  return res.rows as TeamAgentRecord[];
}

async function loadCitationEvidence(team: UserAgentTeamRecord): Promise<CitationEvidenceRecord[]> {
  const scanIds = team.config.scanIds ?? [];
  if (!scanIds.length) return [];

  const pool = getPool();
  const res = await pool.query(
    `SELECT cl.id AS cite_ledger_id,
            cl.scan_id,
            cl.evidence_hash,
            cl.model,
            cl.cited,
            cl.mentioned,
            cl.confidence,
            s.url AS source_url,
            cl.context
     FROM citation_ledger cl
     JOIN scan_runs sr ON sr.id = cl.scan_id
     JOIN audits a ON a.id = sr.audit_id
     LEFT JOIN sources s ON s.id = cl.source_id
     WHERE cl.scan_id = ANY($1::uuid[])
       AND a.user_id = $2
       AND sr.status = ANY($3::text[])
     ORDER BY cl.created_at DESC
     LIMIT 25`,
    [scanIds, team.user_id, COMMITTED_SCAN_STATUSES],
  );
  return res.rows as CitationEvidenceRecord[];
}

async function resolveOrchestrationScanId(scanIds: string[] | undefined): Promise<string | null> {
  if (!scanIds?.length) return null;
  const pool = getPool();
  const res = await pool.query(
    `SELECT id FROM scans WHERE id = ANY($1::uuid[]) ORDER BY created_at DESC LIMIT 1`,
    [scanIds],
  );
  return (res.rows[0]?.id as string | undefined) ?? null;
}

async function createOrchestration(team: UserAgentTeamRecord, triggerType: 'scheduled' | 'manual' | 'webhook' | 'event'): Promise<string> {
  const pool = getPool();
  const scanId = await resolveOrchestrationScanId(team.config.scanIds);
  const res = await pool.query(
    `INSERT INTO agent_orchestrations (team_id, scan_id, status, trigger_type, input_context, metadata)
     VALUES ($1, $2, 'running', $3, $4::jsonb, $5::jsonb)
     RETURNING id`,
    [
      team.id,
      scanId,
      triggerType,
      JSON.stringify({
        target_urls: team.config.targetUrls,
        competitor_urls: team.config.competitorUrls ?? [],
        prompts: team.config.prompts ?? [],
        brand_name: team.config.brandName ?? null,
        goal: team.config.goal ?? null,
        scan_ids: team.config.scanIds ?? [],
      }),
      JSON.stringify({
        runtime_boundary: 'agent_runtime',
        blueprint_key: team.blueprint_key,
        workspace_id: team.workspace_id,
        evidence_contract: team.metadata?.evidence_contract ?? null,
      }),
    ],
  );
  return String(res.rows[0]?.id);
}

async function createExecutionStep(params: {
  orchestrationId: string;
  teamAgentId: string;
  scanId: string | null;
  prompt: string;
  evidence: CitationEvidenceRecord[];
  metadata: Record<string, unknown>;
}): Promise<string> {
  const pool = getPool();
  const primaryEvidence = params.evidence[0];
  const res = await pool.query(
    `INSERT INTO agent_execution_steps (
       orchestration_id, team_agent_id, cite_ledger_id, scan_id, step_status, started_at,
       input_prompt, evidence_hashes, citations_used, metadata
     )
     VALUES ($1, $2, $3, $4, 'running', NOW(), $5, $6, $7::jsonb, $8::jsonb)
     RETURNING id`,
    [
      params.orchestrationId,
      params.teamAgentId,
      primaryEvidence?.cite_ledger_id ?? null,
      params.scanId,
      params.prompt,
      params.evidence.map((row) => row.evidence_hash),
      JSON.stringify(serializeEvidence(params.evidence)),
      JSON.stringify(params.metadata),
    ],
  );
  return String(res.rows[0]?.id);
}

async function completeExecutionStep(params: {
  stepId: string;
  status: AgentExecutionStepStatus;
  output: string;
  evidence: CitationEvidenceRecord[];
  metadata: Record<string, unknown>;
  modelUsed?: string;
  tokensUsed?: number;
}): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE agent_execution_steps
     SET step_status = $2,
         completed_at = NOW(),
         output_content = $3,
         tokens_used = $4,
         model_used = $5,
         evidence_hashes = $6,
         citations_used = $7::jsonb,
         metadata = metadata || $8::jsonb
     WHERE id = $1`,
    [
      params.stepId,
      params.status,
      params.output,
      params.tokensUsed ?? Math.ceil(params.output.length / 4),
      params.modelUsed ?? 'aivis-deterministic-runtime',
      params.evidence.map((row) => row.evidence_hash),
      JSON.stringify(serializeEvidence(params.evidence)),
      JSON.stringify(params.metadata),
    ],
  );

  for (const row of params.evidence) {
    await pool.query(
      `INSERT INTO agent_execution_step_citations (step_id, cite_ledger_id, evidence_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (step_id, cite_ledger_id) DO NOTHING`,
      [params.stepId, row.cite_ledger_id, row.evidence_hash],
    );
  }
}

function buildStepOutput(params: {
  team: UserAgentTeamRecord;
  teamAgent: TeamAgentRecord;
  createdTaskIds: string[];
  evidence: CitationEvidenceRecord[];
}): string {
  const evidenceState = params.evidence.length > 0 ? 'citation_bound' : 'pending_ledger_commit';
  const citedCount = params.evidence.filter((row) => row.cited).length;
  return JSON.stringify({
    runtime_actor: 'agent_runtime',
    stage: params.teamAgent.role,
    blueprint_key: params.team.blueprint_key,
    evidence_state: evidenceState,
    evidence_hashes: params.evidence.map((row) => row.evidence_hash),
    cite_ledger_ids: params.evidence.map((row) => row.cite_ledger_id),
    cited_evidence_count: citedCount,
    uncited_gap_count: Math.max(params.evidence.length - citedCount, 0),
    queued_task_ids: params.createdTaskIds,
    note: evidenceState === 'citation_bound'
      ? 'Stage output is bound to committed citation_ledger rows.'
      : 'Stage queued scan-lifecycle work only; no visibility or authority claim is emitted until ledger evidence exists.',
  });
}

async function executeTeamStage(params: {
  team: UserAgentTeamRecord;
  teamAgent: TeamAgentRecord;
  blueprint: AgentBlueprint;
  orchestrationId: string;
  evidence: CitationEvidenceRecord[];
  tier: CanonicalTier;
}): Promise<string[]> {
  const createdTaskIds: string[] = [];
  const config = params.team.config;
  const basePayload = {
    workspace_id: config.workspaceId,
    source: 'user_agent_team',
    user_agent_team_id: params.team.id,
    orchestration_id: params.orchestrationId,
    stage_role: params.teamAgent.role,
  };

  if (params.teamAgent.role === 'stage_scope') return createdTaskIds;

  if (params.teamAgent.role === 'stage_competitive_mapping') {
    for (const targetUrl of config.targetUrls) {
      for (const competitorUrl of config.competitorUrls ?? []) {
        const task = await createTask(params.team.user_id, 'add_competitor', {
          ...basePayload,
          target_url: targetUrl,
          competitor_url: competitorUrl,
        }, params.tier);
        createdTaskIds.push(task.id);
      }
    }
  }

  if (params.teamAgent.role === 'stage_audit_scheduling' || params.teamAgent.role === 'stage_deep_audit_scheduling') {
    const task = await createTask(params.team.user_id, 'schedule_audits', {
      ...basePayload,
      urls: config.targetUrls,
      goal: config.goal,
    }, params.tier);
    createdTaskIds.push(task.id);
  }

  if (params.teamAgent.role === 'stage_prompt_revalidation') {
    for (const prompt of config.prompts ?? []) {
      const task = await createTask(params.team.user_id, 'run_citation_test', {
        ...basePayload,
        query: prompt,
        brand_name: config.brandName ?? '',
        url: config.targetUrls[0] ?? '',
      }, params.tier);
      createdTaskIds.push(task.id);
    }
  }

  return createdTaskIds;
}

/**
 * Real per-agent reasoning pass, grounded ONLY in the agent's cite-bound
 * citation_ledger evidence. Returns null (caller falls back to deterministic
 * stage output) when reasoning is disabled, there is no evidence to ground a
 * claim, or the model call fails. Never throws.
 */
async function runAgentReasoningPass(params: {
  team: UserAgentTeamRecord;
  teamAgent: TeamAgentRecord;
  blueprint: AgentBlueprint;
  evidence: CitationEvidenceRecord[];
  systemPrompt: string;
}): Promise<{ content: string; model: string; tokens: number } | null> {
  if (!AGENT_REASONING_ENABLED) return null;
  const ev = params.evidence.slice(0, 12);
  if (ev.length === 0) return null; // cite-bound only: no evidence → no claim

  const evidenceBlock = ev
    .map((r, i) =>
      `[E${i + 1}] ${r.cited ? 'CITED' : r.mentioned ? 'MENTIONED' : 'NOT-CITED'} by ${r.model || 'model'} ` +
      `(confidence ${r.confidence ?? 'n/a'}) source=${r.source_url || 'n/a'} :: ${String(r.context || '').slice(0, 240)}`,
    )
    .join('\n');
  const goal = params.team.config.goal || params.blueprint.description;
  const brand = params.team.config.brandName || '';

  const prompt =
    `${params.systemPrompt}\n\n` +
    `You are the "${params.teamAgent.name}" agent (role: ${params.teamAgent.role}) on the "${params.team.name}" team.\n` +
    `Team goal: ${goal}\n` +
    (brand ? `Brand: ${brand}\n` : '') +
    `Base EVERY statement only on the evidence below, each line is a committed citation_ledger row. ` +
    `Do not invent facts, scores, or sources. If the evidence is insufficient for this stage, say so plainly.\n\n` +
    `EVIDENCE:\n${evidenceBlock}\n\n` +
    `Produce a concise, stage-specific analysis (≤120 words): what the evidence shows, the single biggest gap, ` +
    `and one concrete next action. No preamble.`;

  try {
    const out = await openrouterPrompt(prompt, {}, 0, AGENT_REASONING_MODEL, 320, undefined, 0.3, 'text');
    const content = String(out || '').trim();
    if (!content) return null;
    return { content, model: AGENT_REASONING_MODEL, tokens: Math.ceil((prompt.length + content.length) / 4) };
  } catch (err: any) {
    console.warn(`[agent-runtime] reasoning pass failed (non-fatal): ${err?.message || err}`);
    return null;
  }
}

async function runAgentTeam(team: UserAgentTeamRecord, orchestrationId: string): Promise<Record<string, unknown>> {
  const blueprint = agentBlueprints[team.blueprint_key];
  const tier = (team.metadata?.deployment_tier as CanonicalTier | undefined) ?? 'observer';
  const evidence = await loadCitationEvidence(team);
  const teamAgents = await getTeamAgents(team.id);
  const stepIds: string[] = [];
  const taskIds: string[] = [];
  const scanId = await resolveOrchestrationScanId(team.config.scanIds);

  for (const teamAgent of teamAgents) {
    const prompt = teamAgent.system_prompt ?? buildStagePrompt(blueprint, { name: teamAgent.name, role: teamAgent.role });
    const stepId = await createExecutionStep({
      orchestrationId,
      teamAgentId: teamAgent.id,
      scanId,
      prompt,
      evidence,
      metadata: {
        runtime_boundary: 'agent_runtime',
        stage_role: teamAgent.role,
        evidence_required: true,
      },
    });
    stepIds.push(stepId);

    try {
      // Real cite-bound reasoning + deterministic orchestration work, in parallel.
      const [reasoning, createdTaskIds] = await Promise.all([
        runAgentReasoningPass({ team, teamAgent, blueprint, evidence, systemPrompt: prompt }),
        executeTeamStage({ team, teamAgent, blueprint, orchestrationId, evidence, tier }),
      ]);
      taskIds.push(...createdTaskIds);

      const output = reasoning
        ? JSON.stringify({
          runtime_actor: 'agent_runtime',
          stage: teamAgent.role,
          blueprint_key: team.blueprint_key,
          analysis: reasoning.content,
          evidence_state: evidence.length ? 'citation_bound' : 'pending_ledger_commit',
          evidence_hashes: evidence.map((row) => row.evidence_hash),
          cite_ledger_ids: evidence.map((row) => row.cite_ledger_id),
          cited_evidence_count: evidence.filter((row) => row.cited).length,
          queued_task_ids: createdTaskIds,
        })
        : buildStepOutput({ team, teamAgent, createdTaskIds, evidence });

      await completeExecutionStep({
        stepId,
        status: 'completed',
        output,
        evidence,
        modelUsed: reasoning?.model,
        tokensUsed: reasoning?.tokens,
        metadata: {
          queued_task_ids: createdTaskIds,
          evidence_state: evidence.length ? 'citation_bound' : 'pending_ledger_commit',
          reasoning_applied: Boolean(reasoning),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await completeExecutionStep({
        stepId,
        status: 'failed',
        output: JSON.stringify({ runtime_actor: 'agent_runtime', stage: teamAgent.role, error: message.slice(0, 500) }),
        evidence,
        metadata: { error: message.slice(0, 500) },
      });
      throw error;
    }
  }

  return {
    blueprint_key: team.blueprint_key,
    worker_type: blueprint.workerType,
    orchestration_id: orchestrationId,
    step_ids: stepIds,
    task_ids: taskIds,
    traceability: {
      scan_ids: team.config.scanIds ?? [],
      evidence_hashes: evidence.map((row) => row.evidence_hash),
      cite_ledger_ids: evidence.map((row) => row.cite_ledger_id),
      evidence_state: evidence.length ? 'citation_bound' : 'pending_ledger_commit',
    },
  };
}

async function completeOrchestration(params: {
  orchestrationId: string;
  status: AgentOrchestrationStatus;
  output: Record<string, unknown>;
  errorMessage?: string;
}): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE agent_orchestrations
     SET status = $2,
         completed_at = NOW(),
         duration_ms = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::int),
         final_output = $3,
         final_score = $4,
         metadata = metadata || $5::jsonb,
         error_message = $6
     WHERE id = $1`,
    [
      params.orchestrationId,
      params.status,
      JSON.stringify(params.output),
      params.status === 'completed' ? 100 : null,
      JSON.stringify({ completed_by: 'agent_runtime_worker' }),
      params.errorMessage ?? null,
    ],
  );
}

export async function processDueUserAgentTeam(): Promise<boolean> {
  const pool = getPool();
  const claimRes = await pool.query(
    `UPDATE user_agent_teams
     SET last_run_at = NOW(), next_run_at = NULL, updated_at = NOW(), metadata = metadata || $1::jsonb
     WHERE id = (
       SELECT id FROM user_agent_teams
       WHERE status = 'active' AND next_run_at <= NOW()
       ORDER BY next_run_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [JSON.stringify({ last_claimed_by: 'agent_runtime_worker' })],
  );

  if (!claimRes.rows.length) return false;
  const team = claimRes.rows[0] as UserAgentTeamRecord;
  const orchestrationId = await createOrchestration(team, 'scheduled');

  try {
    const result = await runAgentTeam(team, orchestrationId);
    const nextInterval = frequencyToInterval[team.config.frequency] ?? frequencyToInterval.weekly;
    await pool.query(
      `UPDATE user_agent_teams
       SET status = 'active', next_run_at = NOW() + ${nextInterval}, updated_at = NOW()
       WHERE id = $1`,
      [team.id],
    );
    await completeOrchestration({ orchestrationId, status: 'completed', output: result });
    await createUserNotification({
      userId: team.user_id,
      eventType: 'user_agent_queued',
      title: `Agent team queued: ${team.name}`,
      message: 'Agent runtime stages completed. Any emitted evidence remains tied to citation ledger rows or pending scan lifecycle work.',
      metadata: { user_agent_team_id: team.id, orchestration_id: orchestrationId, blueprint_key: team.blueprint_key },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await pool.query(
      `UPDATE user_agent_teams
       SET status = 'error', next_run_at = NOW() + INTERVAL '1 day', updated_at = NOW(), metadata = metadata || $2::jsonb
       WHERE id = $1`,
      [team.id, JSON.stringify({ last_error: message.slice(0, 500) })],
    );
    await completeOrchestration({
      orchestrationId,
      status: 'failed',
      output: { error: message.slice(0, 500), runtime_actor: 'agent_runtime' },
      errorMessage: message.slice(0, 500),
    });
    return true;
  }
}

export async function processDueUserAgent(): Promise<boolean> {
  const pool = getPool();
  const claimRes = await pool.query(
    `UPDATE user_agents
     SET status = 'active', last_run_at = NOW(), next_run_at = NULL, updated_at = NOW()
     WHERE id = (
       SELECT id FROM user_agents
       WHERE status = 'active' AND next_run_at <= NOW()
       ORDER BY next_run_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
  );

  if (!claimRes.rows.length) return false;
  const agent = claimRes.rows[0] as UserAgentRecord;
  const executionId = await createExecution(agent.id, 'queued', {
    blueprint_key: agent.blueprint_key,
    runtime_boundary: 'agent_runtime',
  });

  try {
    const result = await runAgent(agent);
    const nextInterval = frequencyToInterval[agent.config.frequency] ?? frequencyToInterval.weekly;
    await pool.query(
      `UPDATE user_agents
       SET status = 'active', next_run_at = NOW() + ${nextInterval}, updated_at = NOW()
       WHERE id = $1`,
      [agent.id],
    );
    await completeExecution(
      executionId,
      'completed',
      'Agent runtime queued evidence-producing work. Insights remain pending until scan lifecycle events commit ledger or registry records.',
      result,
    );
    await createUserNotification({
      userId: agent.user_id,
      eventType: 'user_agent_queued',
      title: `Agent queued: ${agent.name}`,
      message: 'Evidence-producing tasks were queued. Results remain tied to downstream audit and citation ledger records.',
      metadata: { user_agent_id: agent.id, execution_id: executionId, blueprint_key: agent.blueprint_key },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await pool.query(
      `UPDATE user_agents
       SET status = 'error', next_run_at = NOW() + INTERVAL '1 day', updated_at = NOW(), metadata = metadata || $2::jsonb
       WHERE id = $1`,
      [agent.id, JSON.stringify({ last_error: message.slice(0, 500) })],
    );
    await completeExecution(executionId, 'failed', message.slice(0, 500), { error: message.slice(0, 500) });
    return true;
  }
}

let userAgentWorkerInterval: ReturnType<typeof setInterval> | null = null;
let processing = false;

export function startUserAgentWorker(): void {
  if (userAgentWorkerInterval) return;
  console.log('[UserAgentService] Starting user agent runtime worker');
  userAgentWorkerInterval = setInterval(() => {
    if (processing) return;
    processing = true;
    void processDueUserAgentTeam()
      .then((processedTeam) => (processedTeam ? true : processDueUserAgent()))
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        if (!/does not exist|undefined column|relation .* does not exist/i.test(message)) {
          console.error('[UserAgentService] Worker error:', message);
        }
      })
      .finally(() => {
        processing = false;
      });
  }, 15_000);
}

export function stopUserAgentWorker(): void {
  if (!userAgentWorkerInterval) return;
  clearInterval(userAgentWorkerInterval);
  userAgentWorkerInterval = null;
  console.log('[UserAgentService] Stopped user agent runtime worker');
}
