/**
 * AgentCrewOrchestrator — multi-agent task routing and lifecycle manager.
 *
 * Manages a crew of specialized agents (brand integrity monitor, supervisor,
 * evidence validator, hallucination detector, etc.) and routes incoming tasks
 * to the appropriate agent based on task type and priority.
 *
 * This is the control plane; individual agent implementations live under
 * ./supervisor/ and ./brandIntegrity/. The orchestrator provides:
 *
 *   1. Agent registration & health tracking
 *   2. Task dispatch with priority queuing
 *   3. Dead-letter handling for failed agent tasks
 *   4. Graceful shutdown coordination
 *
 * Lifecycle:
 *   AgentCrewOrchestrator.start()    — register agents, begin polling
 *   AgentCrewOrchestrator.dispatch() — route a task to the right agent
 *   AgentCrewOrchestrator.stop()     — drain in-flight, stop polling
 */

import { getRedis } from '../infra/redis.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type AgentRole =
  | 'supervisor'
  | 'brand_integrity'
  | 'evidence_validator'
  | 'hallucination_detector'
  | 'remediation'
  | 'consistency_monitor';

export interface AgentTask {
  id: string;
  role: AgentRole;
  payload: Record<string, unknown>;
  priority: 'critical' | 'high' | 'normal' | 'low';
  createdAt: string;
  attempts: number;
  maxAttempts: number;
}

export interface AgentRegistration {
  role: AgentRole;
  handler: (task: AgentTask) => Promise<Record<string, unknown>>;
  concurrency: number;
  enabled: boolean;
}

interface AgentHealth {
  role: AgentRole;
  tasksProcessed: number;
  tasksFailed: number;
  lastActivityAt: string | null;
  status: 'idle' | 'busy' | 'degraded' | 'stopped';
}

// ── State ─────────────────────────────────────────────────────────────────────

const _agents = new Map<AgentRole, AgentRegistration>();
const _health = new Map<AgentRole, AgentHealth>();
const _inFlight = new Map<string, Promise<unknown>>();
let _started = false;
let _pollTimer: ReturnType<typeof setInterval> | null = null;

const POLL_INTERVAL_MS = 5_000;
const REDIS_QUEUE_KEY = 'agent_crew:task_queue';
const REDIS_DLQ_KEY = 'agent_crew:dead_letter';

// ── Helpers ───────────────────────────────────────────────────────────────────

function initHealth(role: AgentRole): AgentHealth {
  return {
    role,
    tasksProcessed: 0,
    tasksFailed: 0,
    lastActivityAt: null,
    status: 'idle',
  };
}

async function pollRedisQueue(): Promise<void> {
  // Skip poll cycle if no agents are registered yet (supervisor loads async —
  // agents will be present by the second or third poll tick).
  if (_agents.size === 0) return;

  const redis = getRedis();
  if (!redis) return;

  try {
    const raw = await redis.lpop(REDIS_QUEUE_KEY);
    if (!raw) return;

    let task: AgentTask;
    try {
      task = JSON.parse(raw) as AgentTask;
    } catch {
      console.warn('[AgentCrew] Malformed task in queue, discarding');
      return;
    }

    await dispatchTask(task);
  } catch (err: any) {
    console.warn('[AgentCrew] Poll error:', err?.message?.slice(0, 120));
  }
}

async function dispatchTask(task: AgentTask): Promise<void> {
  const agent = _agents.get(task.role);
  if (!agent || !agent.enabled) {
    console.warn(`[AgentCrew] No agent registered for role=${task.role}, sending to DLQ`);
    await sendToDlq(task, 'no_agent_registered');
    return;
  }

  const health = _health.get(task.role) ?? initHealth(task.role);
  health.status = 'busy';
  health.lastActivityAt = new Date().toISOString();
  _health.set(task.role, health);

  const promise = agent.handler(task)
    .then(() => {
      health.tasksProcessed++;
      health.status = 'idle';
    })
    .catch(async (err: Error) => {
      health.tasksFailed++;
      health.status = 'degraded';
      console.error(`[AgentCrew] Task ${task.id} failed (role=${task.role}):`, err.message);

      if (task.attempts < task.maxAttempts) {
        task.attempts++;
        const redis = getRedis();
        if (redis) {
          await redis.rpush(REDIS_QUEUE_KEY, JSON.stringify(task)).catch((pushErr: unknown) => {
            console.error(
              `[AgentCrew] Failed to requeue task ${task.id} (role=${task.role}) after retry — task dropped:`,
              pushErr instanceof Error ? pushErr.message : String(pushErr),
            );
          });
        } else {
          console.error(
            `[AgentCrew] Redis unavailable — cannot requeue task ${task.id} (role=${task.role}), task dropped`,
          );
        }
      } else {
        await sendToDlq(task, err.message);
      }
    })
    .finally(() => {
      _inFlight.delete(task.id);
    });

  _inFlight.set(task.id, promise);
}

async function sendToDlq(task: AgentTask, reason: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.rpush(REDIS_DLQ_KEY, JSON.stringify({ ...task, dlqReason: reason, dlqAt: new Date().toISOString() }));
  } catch {
    // swallow
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

export const AgentCrewOrchestrator = {
  /**
   * Register an agent handler for a specific role.
   * Call before .start().
   */
  register(registration: AgentRegistration): void {
    _agents.set(registration.role, registration);
    _health.set(registration.role, initHealth(registration.role));
  },

  /**
   * Start the orchestrator: begin polling Redis for queued tasks.
   */
  start(): void {
    if (_started) return;
    _started = true;

    // Register built-in agents via async import (circular-dep safe).
    // The log below fires synchronously before this import resolves, so agent
    // count will read 0 here — that is expected. By the second poll tick
    // (~5s) agents are registered and the poll guard above will pass.
    void import('./supervisor/index.js')
      .then((mod: Record<string, unknown>) => {
        if (typeof mod.registerSupervisorAgent === 'function') {
          (mod.registerSupervisorAgent as (o: typeof AgentCrewOrchestrator) => void)(AgentCrewOrchestrator);
          console.log(`[AgentCrew] Supervisor agent registered (${_agents.size} total)`);
        }
      })
      .catch(() => {
        console.warn('[AgentCrew] Supervisor agent module not available — crew running without supervisor');
      });

    const redis = getRedis();
    if (!redis) {
      console.log('[AgentCrew] Started (no Redis — dispatch-only mode, no queue polling)');
      return;
    }

    _pollTimer = setInterval(() => {
      void pollRedisQueue();
    }, POLL_INTERVAL_MS);
    if (_pollTimer && typeof _pollTimer === 'object' && 'unref' in _pollTimer) {
      _pollTimer.unref();
    }

    // Agent count reads 0 here because supervisor registration is async above.
    // This is normal — agents self-register within the first poll interval.
    console.log(`[AgentCrew] Started (polling every ${POLL_INTERVAL_MS / 1000}s, agents loading async)`);
  },

  /**
   * Dispatch a task directly (bypasses Redis queue).
   * Use for synchronous in-process routing.
   */
  async dispatch(task: Omit<AgentTask, 'createdAt' | 'attempts' | 'maxAttempts'> & Partial<Pick<AgentTask, 'maxAttempts'>>): Promise<void> {
    const fullTask: AgentTask = {
      ...task,
      createdAt: new Date().toISOString(),
      attempts: 0,
      maxAttempts: task.maxAttempts ?? 3,
    };
    await dispatchTask(fullTask);
  },

  /**
   * Enqueue a task via Redis for cross-instance routing.
   */
  async enqueue(task: Omit<AgentTask, 'createdAt' | 'attempts' | 'maxAttempts'> & Partial<Pick<AgentTask, 'maxAttempts'>>): Promise<boolean> {
    const redis = getRedis();
    if (!redis) return false;

    const fullTask: AgentTask = {
      ...task,
      createdAt: new Date().toISOString(),
      attempts: 0,
      maxAttempts: task.maxAttempts ?? 3,
    };

    try {
      await redis.rpush(REDIS_QUEUE_KEY, JSON.stringify(fullTask));
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Graceful shutdown: drain in-flight tasks, stop polling.
   */
  async stop(): Promise<void> {
    if (_pollTimer) {
      clearInterval(_pollTimer);
      _pollTimer = null;
    }
    _started = false;

    // Wait for in-flight tasks (with timeout)
    if (_inFlight.size > 0) {
      console.log(`[AgentCrew] Draining ${_inFlight.size} in-flight tasks...`);
      await Promise.race([
        Promise.allSettled([..._inFlight.values()]),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
    }

    for (const h of _health.values()) {
      h.status = 'stopped';
    }
    console.log('[AgentCrew] Stopped');
  },

  /** Health snapshot for /api/health or /api/system/agents */
  health(): AgentHealth[] {
    return [..._health.values()];
  },

  /** Whether the orchestrator is running */
  get running(): boolean {
    return _started;
  },
};
