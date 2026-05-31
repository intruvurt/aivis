import { z } from 'zod';
import { meetsMinimumTier, type CanonicalTier, type LegacyTier } from '../../../shared/types.js';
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
import { createTask } from './agentTaskService.js';
import { createUserNotification } from './notificationService.js';

export type UserAgentStatus = 'active' | 'paused' | 'error';
export type AgentExecutionStatus = 'queued' | 'completed' | 'failed';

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
});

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

  return {
    frequency: parsed.frequency ?? blueprint.defaultConfig.frequency,
    targetUrls,
    ...(parsed.brandName ? { brandName: sanitizeInput(parsed.brandName, 160) } : {}),
    ...(competitorUrls.length ? { competitorUrls } : {}),
    ...(parsed.prompts?.length ? { prompts: parsed.prompts.map((prompt) => sanitizeInput(prompt, 500)) } : {}),
    ...(parsed.goal ? { goal: sanitizeInput(parsed.goal, 1000) } : {}),
    ...(parsed.workspaceId ? { workspaceId: parsed.workspaceId } : {}),
  };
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
  if (!meetsMinimumTier(params.tier, blueprint.minimumTier)) {
    throw new Error(`${blueprint.name} requires the ${blueprint.minimumTier} tier or higher.`);
  }

  const config = await validateAgentDeploymentConfig(blueprint, params.config);
  const pool = getPool();
  const res = await pool.query(
    `INSERT INTO user_agents (user_id, name, blueprint_key, description, config, status, next_run_at, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'active', NOW(), $6::jsonb)
     RETURNING *`,
    [
      params.userId,
      sanitizeInput(params.name || blueprint.name, 120),
      blueprint.key,
      params.description ? sanitizeInput(params.description, 500) : blueprint.description,
      JSON.stringify(config),
      JSON.stringify({
        worker_type: blueprint.workerType,
        evidence_contract: blueprint.evidenceContract,
        runtime_boundary: 'agent_runtime',
        deployment_tier: params.tier,
      }),
    ],
  );

  return res.rows[0] as UserAgentRecord;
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
    void processDueUserAgent()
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
