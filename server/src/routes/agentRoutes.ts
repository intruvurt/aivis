// server/src/routes/agentRoutes.ts
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import {
  createTask,
  getUserTasks,
  cancelTask,
  type AgentTaskType,
} from '../services/agentTaskService.js';
import type { CanonicalTier } from '@aivis/shared-types';
import {
  deployUserAgent,
  getAgentExecutions,
  getBlueprintsForTier,
  listUserAgents,
  updateUserAgentStatus,
} from '../services/userAgentService.js';
import { getCreditLedgerBalance } from '../services/creditLedger.js';
import { getStripeInstance } from '../lib/utils/stripe.js';
import { addClient } from '../services/sseHub.js';
import { AGENT_SUITE_PLANS } from '../middleware/agentMeteringGate.js';
import { loadAgentDefinitions, getAgentDefinitionById } from '../services/agentRegistry.js';
import { runAgent } from '../services/agentRunner.js';
import { getRedis } from '../infra/redis.js';
import { reserveCredits, commitReservedUsage, releaseReservation } from '../services/creditLedger.js';
import { recordAgentRun } from '../services/agentTelemetry.js';
import { randomUUID } from 'crypto';
import validator from 'validator';
import { isPrivateOrLocalHost } from '../lib/urlSafety.js';
import { SIGNAL_AI1 } from '../services/aiProviders.js';

const VALID_TASK_TYPES: AgentTaskType[] = [
  'schedule_audits',
  'run_citation_test',
  'add_competitor',
  'scan_mentions',
  'schedule_rescan',
];

const deployAgentSchema = z.object({
  blueprintKey: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  config: z.unknown().optional(),
});

const updateAgentStatusSchema = z.object({
  status: z.enum(['active', 'paused']),
});

const router = Router();

// In-memory fallback rate limiter (per-process only). Prefer Redis-based limiter.
const IN_MEMORY_RATE_LIMIT = new Map<string, { expiresAt: number; count: number }>();

// GET /api/agent/blueprints - list deployable persistent agent blueprints for the authenticated tier.
router.get('/blueprints', authRequired, async (req: Request, res: Response) => {
  try {
    const tier = ((req as any).user?.tier || 'observer') as CanonicalTier;
    const blueprints = getBlueprintsForTier(tier).map((blueprint) => ({
      key: blueprint.key,
      name: blueprint.name,
      description: blueprint.description,
      workerType: blueprint.workerType,
      minimumTier: blueprint.minimumTier,
      defaultConfig: blueprint.defaultConfig,
      evidenceContract: blueprint.evidenceContract,
    }));
    return res.json({ blueprints });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to fetch agent blueprints' });
  }
});

// GET /api/agent/deployments - list the authenticated workspace member's deployed agents.
router.get('/deployments', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const agents = await listUserAgents(userId);
    return res.json({ agents });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to fetch deployed agents' });
  }
});

// POST /api/agent/deploy - deploy a persistent goal-driven agent from a governed blueprint.
router.post('/deploy', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const tier = ((req as any).user?.tier || 'observer') as CanonicalTier;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const parsed = deployAgentSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid agent deployment payload', issues: parsed.error.flatten() });
    }

    const agent = await deployUserAgent({
      userId,
      tier,
      blueprintKey: parsed.data.blueprintKey,
      name: parsed.data.name,
      description: parsed.data.description,
      config: parsed.data.config ?? {},
    });

    return res.status(201).json({
      agent,
      traceability: {
        execution_state: 'queued',
        evidence_state: 'pending_ledger_commit',
      },
    });
  } catch (err: any) {
    const message = err?.message || 'Failed to deploy agent';
    const status = /requires|tier/i.test(message) ? 403 : /Unknown|Invalid|supports|targetUrls|competitorUrls/i.test(message) ? 400 : 500;
    return res.status(status).json({ error: message });
  }
});

// PATCH /api/agent/deployments/:id/status - pause or resume a deployed agent.
router.patch('/deployments/:id/status', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const parsed = updateAgentStatusSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid agent status payload', issues: parsed.error.flatten() });
    }

    const agent = await updateUserAgentStatus(userId, String(req.params.id), parsed.data.status);
    if (!agent) return res.status(404).json({ error: 'Agent deployment not found' });
    return res.json({ agent });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to update deployed agent status' });
  }
});

// GET /api/agent/deployments/:id/executions - inspect runtime executions without claiming results before evidence exists.
router.get('/deployments/:id/executions', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 20), 50);
    const executions = await getAgentExecutions(userId, String(req.params.id), limit);
    return res.json({ executions });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to fetch agent executions' });
  }
});

// GET /api/agent/tasks - list user's tasks
router.get('/tasks', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const limit = Math.min(Math.max(1, Number(req.query.limit) || 20), 50);
    const tasks = await getUserTasks(userId, limit);
    return res.json({ tasks });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

// GET /api/agent/tasks/stream - SSE stream of real task-state transitions.
// On reconnect, the client must load durable state from GET /api/agent/tasks.
router.get('/tasks/stream', authRequired, async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: 'Not authenticated' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Send an initial snapshot so the client can hydrate durable state.
  try {
    const tasks = await getUserTasks(userId, 20);
    res.write(`event: invocation.accepted\ndata: ${JSON.stringify({ tasks, timestamp: new Date().toISOString() })}\n\n`);
  } catch {
    res.write(`event: invocation.accepted\ndata: ${JSON.stringify({ tasks: [], timestamp: new Date().toISOString() })}\n\n`);
  }

  const cleanup = addClient(userId, res);

  req.on('close', () => {
    cleanup();
    res.end();
  });
});

// POST /api/agent/tasks - create a new task
router.post('/tasks', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const tier = ((req as any).user?.tier || 'observer') as CanonicalTier;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { task_type, payload } = req.body || {};
    if (!task_type || !VALID_TASK_TYPES.includes(task_type)) {
      return res.status(400).json({ error: `Invalid task_type. Must be one of: ${VALID_TASK_TYPES.join(', ')}` });
    }

    const task = await createTask(userId, task_type, payload || {}, tier);
    return res.status(201).json({ task });
  } catch (err: any) {
    const status = err.message?.includes('limit reached') ? 429 : 500;
    return res.status(status).json({ error: 'Failed to create task' });
  }
});

// DELETE /api/agent/tasks/:id - cancel a pending task
router.delete('/tasks/:id', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const cancelled = await cancelTask(userId, String(req.params.id));
    if (!cancelled) {
      return res.status(404).json({ error: 'Task not found or not cancellable' });
    }
    return res.json({ cancelled: true });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to cancel task' });
  }
});

// ── Agent credit balance ──────────────────────────────────────────────────────

// GET /api/agent/credits/balance - returns persistent credit balance from creditLedger
router.get('/credits/balance', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const balance = await getCreditLedgerBalance(userId);
    return res.json({
      balance,
      credit_rate_usd: 0.01,
      purchase_url: '/api/agent/credits/checkout',
    });
  } catch (_err: any) {
    return res.status(500).json({ error: 'Failed to fetch credit balance' });
  }
});

// POST /api/agent/credits/checkout - create Stripe checkout for agent credit top-up
const checkoutSchema = z.object({
  plan: z.enum(['starter', 'builder', 'pro']).optional().default('starter'),
});

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0].trim();

router.post('/credits/checkout', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const userEmail = (req as any).user?.email;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const parsed = checkoutSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid plan key' });

    const planKey = parsed.data.plan;
    const plan = AGENT_SUITE_PLANS.find((p) => p.key === planKey);
    if (!plan) return res.status(400).json({ error: 'Unknown plan' });

    if (!plan.stripe_price_id || !/^price_[A-Za-z0-9]{14,}$/.test(plan.stripe_price_id)) {
      return res.status(500).json({
        error: `Stripe price not configured for agent plan '${planKey}'. Set env var: ${plan.stripe_price_env}`,
      });
    }

    const stripe = getStripeInstance();
    const stripePrice = await stripe.prices.retrieve(plan.stripe_price_id);
    const mode: 'subscription' | 'payment' = stripePrice.recurring ? 'subscription' : 'payment';

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode,
      line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
      success_url: `${FRONTEND_URL}/app/mcp?agent_credits=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/app/mcp?agent_credits=cancel`,
      customer_email: userEmail,
      client_reference_id: userId,
      metadata: {
        userId,
        purchase_type: 'agent_suite_credits',
        agent_suite_plan: plan.key,
        monthly_credits: String(plan.monthly_credits),
        tools_access: String(plan.tools_access),
      },
    });

    return res.json({
      checkout_url: session.url,
      session_id: session.id,
      plan: {
        key: plan.key,
        name: plan.name,
        monthly_credits: plan.monthly_credits,
        monthly_usd: plan.monthly_usd,
      },
    });
  } catch (err: any) {
    console.error('[agentRoutes] credits checkout error:', err?.message);
    return res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// -------------------------
// Lightweight SKILL agent catalog & runner
// -------------------------

// GET /api/agents - list available SKILL-based agents (catalog)
router.get('/', authRequired, async (_req: Request, res: Response) => {
  try {
    const agents = await loadAgentDefinitions();
    return res.json({ agents });
  } catch (err: any) {
    console.error('[agentRoutes] list agents error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to list agents' });
  }
});

// GET /api/agents/:id - inspect agent definition
router.get('/:id', authRequired, async (req: Request, res: Response) => {
  try {
    const agent = await getAgentDefinitionById(String(req.params.id));
    if (!agent) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch agent definition' });
  }
});

// POST /api/agents/:id/run - run an agent with the provided JSON body as input
router.post('/:id/run', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const input = req.body || {};

    // Basic input sanitization / size limits
    const bodyStr = JSON.stringify(input || {});
    if (bodyStr.length > 20000) return res.status(413).json({ error: 'Input too large' });
    if (typeof bodyStr === 'string' && /<script\b/i.test(bodyStr)) return res.status(400).json({ error: 'Suspicious input' });

    // If input contains a url field, validate and block private/localhost hosts
    const maybeUrl = (input && (input.url || input.targetUrl || input.pageUrl)) || null;
    if (maybeUrl && typeof maybeUrl === 'string') {
      if (!validator.isURL(maybeUrl, { require_protocol: true })) {
        return res.status(400).json({ error: 'Invalid URL' });
      }
      if (isPrivateOrLocalHost(maybeUrl)) return res.status(400).json({ error: 'Private or local host URLs are not allowed' });
    }

    // Per-user rate limiting (Redis preferred)
    const redis = getRedis();
    const limitWindowSec = 60; // 60s window
    const limitPerWindow = 10; // allow 10 agent runs per minute by default
    if (redis) {
      const key = `ratelimit:agent:user:${userId}`;
      const current = await redis.incr(key);
      if (current === 1) await redis.expire(key, limitWindowSec);
      if (current > limitPerWindow) return res.status(429).json({ error: 'Rate limit exceeded' });
    } else {
      const now = Date.now();
      const bucket = IN_MEMORY_RATE_LIMIT.get(userId) || { expiresAt: now + limitWindowSec * 1000, count: 0 };
      if (now > bucket.expiresAt) {
        bucket.expiresAt = now + limitWindowSec * 1000;
        bucket.count = 0;
      }
      bucket.count += 1;
      IN_MEMORY_RATE_LIMIT.set(userId, bucket);
      if (bucket.count > limitPerWindow) return res.status(429).json({ error: 'Rate limit exceeded' });
    }

    // Reserve credits before executing the run
    const requestId = randomUUID();
    // Cost per run: configurable via env `AGENT_COST_PER_RUN`, falls back to 1 credit.
    // Future: support per-agent pricing in agent definitions / blueprints.
    const costPerRun = Math.max(0, Number(process.env.AGENT_COST_PER_RUN ?? '1'));
    const reserve = await reserveCredits({ userId, amount: costPerRun, requestId, source: 'api', ttlSeconds: 300 });
    if (!reserve.reserved) {
      return res.status(402).json({ error: 'Insufficient credits', availableBalance: reserve.availableBalance });
    }

    const startedAt = Date.now();
    let reservationId = reserve.reservationId;
    try {
      const providerInput = (req.body && (req.body.providerInput || req.body.provider)) || undefined;
      const result = await runAgent(String(req.params.id), input, { userId, providerInput });
      const duration = Date.now() - startedAt;

      // Commit reserved credits on success
      try {
        if (reservationId) {
          await commitReservedUsage({ reservationId, userId, requestId, reason: 'agent_run', metadata: { agentId: String(req.params.id) } });
        }
      } catch (e) {
        console.warn('[agentRoutes] commitReservedUsage failed:', (e as any)?.message || e);
      }

      // Record telemetry (best-effort)
      try {
        const providerName = providerInput || SIGNAL_AI1.model || 'unknown';
        await recordAgentRun({
          userId,
          agentId: String(req.params.id),
          provider: providerName,
          model: providerName,
          promptHash: null,
          durationMs: duration,
          success: true,
          reservationId,
          rawOutput: typeof result.raw === 'string' ? (result.raw.length > 10000 ? result.raw.slice(0, 10000) : result.raw) : null,
        });
      } catch (e) {
        // no-op
      }

      return res.json({ ok: true, result });
    } catch (err: any) {
      // On failure, release the reservation
      try {
        if (reservationId) await releaseReservation(reservationId);
      } catch (e) {
        console.warn('[agentRoutes] releaseReservation failed:', (e as any)?.message || e);
      }

      // If this is a validation failure from the runner, return 422 with details
      if (err && String(err.message) === 'AgentValidationFailed') {
        return res.status(422).json({ error: 'Agent output did not conform to the SKILL contract', details: (err as any).validationErrors || null });
      }

      console.error('[agentRoutes] run agent error:', err?.message || err);
      return res.status(500).json({ error: String(err?.message || 'Agent run failed') });
    }
  } catch (err: any) {
    console.error('[agentRoutes] run agent error:', err?.message || err);
    return res.status(500).json({ error: String(err?.message || 'Agent run failed') });
  }
});

export default router;
