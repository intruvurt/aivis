/**
 * systemStatusService.ts — builds the public /status snapshot.
 *
 * Covers three surfaces a customer cares about when a result looks wrong:
 *   1. API      — this process is serving requests.
 *   2. Database — Postgres answers `SELECT 1` within budget.
 *   3. AI       — OpenRouter (primary) and the native fallbacks (Anthropic,
 *                 DeepSeek, Ollama) answer a zero-token auth/listing probe.
 *
 * Every probe is a free metadata call (no completions, no credits spent).
 * The snapshot is cached in-process for STATUS_CACHE_TTL_MS so an
 * unauthenticated public endpoint can never be used to amplify traffic
 * against the database or the AI providers.
 *
 * Public-safety rules: no raw error messages, no hostnames, no model ids, no
 * key material. Failures are reduced to a fixed reason vocabulary.
 */

export type ComponentState = 'operational' | 'degraded' | 'outage' | 'not_configured';

export type ProbeReason =
  | 'ok'
  | 'slow'
  | 'auth_rejected'
  | 'rate_limited'
  | 'upstream_error'
  | 'timeout'
  | 'unreachable'
  | 'not_configured'
  | 'models_in_backoff';

export interface ComponentStatus {
  id: string;
  name: string;
  role: string;
  state: ComponentState;
  reason: ProbeReason;
  latency_ms: number | null;
  checked_at: string;
  detail?: string;
}

export interface SystemStatusSnapshot {
  overall: Exclude<ComponentState, 'not_configured'>;
  summary: string;
  generated_at: string;
  cache_ttl_seconds: number;
  api: ComponentStatus;
  database: ComponentStatus;
  ai: {
    state: Exclude<ComponentState, 'not_configured'>;
    summary: string;
    /** True when no AI provider can serve: new audits fall back to deterministic results labeled SYNTHETIC. */
    synthetic_fallback_active: boolean;
    providers: ComponentStatus[];
  };
}

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

export interface StatusDeps {
  env: Record<string, string | undefined>;
  fetch: FetchLike;
  /** Resolves when the database answers; throws otherwise. Null when no DATABASE_URL. */
  pingDatabase: (() => Promise<void>) | null;
  backoffSnapshot: () => Record<string, { modelsInBackoff: number }>;
  now: () => number;
  uptimeSeconds: () => number;
}

export const STATUS_CACHE_TTL_MS = 30_000;
export const PROBE_TIMEOUT_MS = 4_000;
export const DB_SLOW_MS = 1_000;
export const PROVIDER_SLOW_MS = 2_500;

const SEVERITY: Record<ComponentState, number> = {
  not_configured: -1,
  operational: 0,
  degraded: 1,
  outage: 2,
};

function iso(deps: StatusDeps): string {
  return new Date(deps.now()).toISOString();
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new Error('timeout'));
    }, ms);
  });
  try {
    return await Promise.race([fn(ac.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function classifyHttpStatus(status: number): ProbeReason {
  if (status === 401 || status === 403) return 'auth_rejected';
  if (status === 429) return 'rate_limited';
  return 'upstream_error';
}

function classifyThrown(err: unknown): ProbeReason {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('abort')) return 'timeout';
  return 'unreachable';
}

export async function checkDatabase(deps: StatusDeps): Promise<ComponentStatus> {
  const base = { id: 'database', name: 'Database', role: 'Postgres: audits, ledger, accounts' };
  if (!deps.pingDatabase) {
    return { ...base, state: 'outage', reason: 'not_configured', latency_ms: null, checked_at: iso(deps) };
  }
  const started = deps.now();
  try {
    await withTimeout(() => deps.pingDatabase!(), PROBE_TIMEOUT_MS);
    const latency = deps.now() - started;
    const slow = latency > DB_SLOW_MS;
    return {
      ...base,
      state: slow ? 'degraded' : 'operational',
      reason: slow ? 'slow' : 'ok',
      latency_ms: latency,
      checked_at: iso(deps),
    };
  } catch (err) {
    return { ...base, state: 'outage', reason: classifyThrown(err), latency_ms: deps.now() - started, checked_at: iso(deps) };
  }
}

interface ProviderProbe {
  id: string;
  name: string;
  role: string;
  /** Backoff map key used by aiProviders.callAIProvider. */
  backoffKey: string;
  configured: (env: StatusDeps['env']) => boolean;
  request: (env: StatusDeps['env']) => { url: string; headers: Record<string, string> };
}

function trimSlash(v: string): string {
  return v.replace(/\/+$/, '');
}

export const PROVIDER_PROBES: ProviderProbe[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    role: 'Primary AI provider',
    backoffKey: 'openrouter',
    configured: (env) => Boolean((env.OPENROUTER_API_KEY || env.OPEN_ROUTER_API_KEY || '').trim()),
    // GET /api/v1/key returns key metadata; validates auth, spends no credits.
    request: (env) => ({
      url: 'https://openrouter.ai/api/v1/key',
      headers: { Authorization: `Bearer ${(env.OPENROUTER_API_KEY || env.OPEN_ROUTER_API_KEY || '').trim()}` },
    }),
  },
  {
    id: 'anthropic',
    name: 'Anthropic (native)',
    role: 'Fallback AI provider',
    backoffKey: 'anthropic',
    // Only probed when actually in use: OpenRouter takes precedence when configured.
    configured: (env) =>
      Boolean((env.ANTHROPIC_API_KEY || '').trim()) &&
      (String(env.PREFER_DIRECT_AI_KEYS || '').toLowerCase() === 'true' ||
        !(env.OPENROUTER_API_KEY || env.OPEN_ROUTER_API_KEY || '').trim()),
    request: (env) => ({
      url: 'https://api.anthropic.com/v1/models?limit=1',
      headers: {
        'x-api-key': (env.ANTHROPIC_API_KEY || '').trim(),
        'anthropic-version': env.ANTHROPIC_API_VERSION || '2023-06-01',
      },
    }),
  },
  {
    id: 'deepseek',
    name: 'DeepSeek (native)',
    role: 'Fallback AI provider',
    backoffKey: 'deepseek',
    configured: (env) => Boolean((env.DEEPSEEK_API_KEY || '').trim()),
    request: (env) => ({
      url: 'https://api.deepseek.com/models',
      headers: { Authorization: `Bearer ${(env.DEEPSEEK_API_KEY || '').trim()}` },
    }),
  },
  {
    id: 'ollama',
    name: 'Ollama (self-hosted)',
    role: 'Fallback AI provider',
    backoffKey: 'ollama',
    configured: (env) => Boolean((env.OLLAMA_BASE_URL || '').trim()),
    request: (env) => ({ url: `${trimSlash((env.OLLAMA_BASE_URL || '').trim())}/api/tags`, headers: {} }),
  },
];

export async function checkProvider(probe: ProviderProbe, deps: StatusDeps): Promise<ComponentStatus> {
  const base = { id: probe.id, name: probe.name, role: probe.role };
  if (!probe.configured(deps.env)) {
    return { ...base, state: 'not_configured', reason: 'not_configured', latency_ms: null, checked_at: iso(deps) };
  }
  const { url, headers } = probe.request(deps.env);
  const started = deps.now();
  try {
    const res = await withTimeout((signal) => deps.fetch(url, { method: 'GET', headers, signal }), PROBE_TIMEOUT_MS);
    const latency = deps.now() - started;
    if (!res.ok) {
      const reason = classifyHttpStatus(res.status);
      return {
        ...base,
        state: reason === 'rate_limited' ? 'degraded' : 'outage',
        reason,
        latency_ms: latency,
        checked_at: iso(deps),
      };
    }
    const backoff = deps.backoffSnapshot()[probe.backoffKey]?.modelsInBackoff ?? 0;
    if (backoff > 0) {
      return {
        ...base,
        state: 'degraded',
        reason: 'models_in_backoff',
        latency_ms: latency,
        checked_at: iso(deps),
        detail: `${backoff} model${backoff === 1 ? '' : 's'} temporarily skipped after recent failures`,
      };
    }
    const slow = latency > PROVIDER_SLOW_MS;
    return { ...base, state: slow ? 'degraded' : 'operational', reason: slow ? 'slow' : 'ok', latency_ms: latency, checked_at: iso(deps) };
  } catch (err) {
    return { ...base, state: 'outage', reason: classifyThrown(err), latency_ms: deps.now() - started, checked_at: iso(deps) };
  }
}

/**
 * Roll provider results into one AI state.
 * - OpenRouter operational                    → operational
 * - OpenRouter impaired, any provider serving → degraded (fallback chain carrying load)
 * - nothing serving                           → outage; audits return deterministic results labeled SYNTHETIC
 */
export function rollUpAi(providers: ComponentStatus[]): SystemStatusSnapshot['ai'] {
  const configured = providers.filter((p) => p.state !== 'not_configured');
  const serving = configured.filter((p) => p.state === 'operational' || p.state === 'degraded');
  const primary = providers.find((p) => p.id === 'openrouter');

  if (serving.length === 0) {
    return {
      state: 'outage',
      summary:
        configured.length === 0
          ? 'No AI provider is configured. New audits return deterministic results labeled SYNTHETIC.'
          : 'No AI provider is responding. New audits return deterministic results labeled SYNTHETIC.',
      synthetic_fallback_active: true,
      providers,
    };
  }
  if (primary?.state === 'operational') {
    return { state: 'operational', summary: 'Primary AI provider is serving requests.', synthetic_fallback_active: false, providers };
  }
  return {
    state: 'degraded',
    summary:
      primary && primary.state !== 'not_configured' && primary.state !== 'outage'
        ? 'Primary AI provider is impaired. Requests may be slower or use fallback models.'
        : 'Primary AI provider is unavailable. Requests are served by fallback providers.',
    synthetic_fallback_active: false,
    providers,
  };
}

function overallSummary(state: SystemStatusSnapshot['overall']): string {
  if (state === 'operational') return 'All systems operational';
  if (state === 'degraded') return 'Some systems are degraded';
  return 'Service disruption';
}

export async function buildSystemStatus(deps: StatusDeps): Promise<SystemStatusSnapshot> {
  const [database, ...providers] = await Promise.all([
    checkDatabase(deps),
    ...PROVIDER_PROBES.map((probe) => checkProvider(probe, deps)),
  ]);

  const api: ComponentStatus = {
    id: 'api',
    name: 'API',
    role: 'api.aivis.biz request handling',
    state: 'operational',
    reason: 'ok',
    latency_ms: null,
    checked_at: iso(deps),
    detail: `Up ${Math.floor(deps.uptimeSeconds())}s on this instance`,
  };

  const ai = rollUpAi(providers);
  const worst = [api.state, database.state, ai.state].reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a), 'operational' as ComponentState);
  const overall = (worst === 'not_configured' ? 'operational' : worst) as SystemStatusSnapshot['overall'];

  return {
    overall,
    summary: overallSummary(overall),
    generated_at: iso(deps),
    cache_ttl_seconds: Math.round(STATUS_CACHE_TTL_MS / 1000),
    api,
    database,
    ai,
  };
}

/** Cached + de-duplicated accessor: at most one probe round per TTL per instance. */
export function createStatusCache(deps: StatusDeps, ttlMs = STATUS_CACHE_TTL_MS) {
  let cached: { at: number; value: SystemStatusSnapshot } | null = null;
  let inflight: Promise<SystemStatusSnapshot> | null = null;

  return async function getStatus(): Promise<SystemStatusSnapshot> {
    if (cached && deps.now() - cached.at < ttlMs) return cached.value;
    if (inflight) return inflight;
    inflight = buildSystemStatus(deps)
      .then((value) => {
        cached = { at: deps.now(), value };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };
}
