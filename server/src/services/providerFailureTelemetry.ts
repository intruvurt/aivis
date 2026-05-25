type ProviderStage = 'ai1' | 'ai2' | 'ai3' | 'unknown';

export type ProviderFailureEvent = {
  stage: ProviderStage;
  provider: string;
  model: string;
  reason: string;
  requestId?: string;
  route?: string;
  workspaceId?: string;
};

type ProviderFailureAggregate = {
  stage: ProviderStage;
  provider: string;
  model: string;
  reason: string;
  count: number;
  last_failure_at: string;
  last_request_id?: string;
  last_route?: string;
  last_workspace_id?: string;
};

const providerFailureCounters = new Map<string, ProviderFailureAggregate>();

function keyFor(event: ProviderFailureEvent): string {
  const stage = String(event.stage || 'unknown').trim().toLowerCase();
  const provider = String(event.provider || 'unknown').trim().toLowerCase();
  const model = String(event.model || 'unknown').trim().toLowerCase();
  const reason = String(event.reason || 'unknown').trim().toLowerCase();
  return `${stage}|${provider}|${model}|${reason}`;
}

export function recordProviderFailure(event: ProviderFailureEvent): void {
  const key = keyFor(event);
  const now = new Date().toISOString();
  const existing = providerFailureCounters.get(key);
  if (existing) {
    existing.count += 1;
    existing.last_failure_at = now;
    if (event.requestId) existing.last_request_id = event.requestId;
    if (event.route) existing.last_route = event.route;
    if (event.workspaceId) existing.last_workspace_id = event.workspaceId;
    return;
  }

  providerFailureCounters.set(key, {
    stage: event.stage,
    provider: event.provider,
    model: event.model,
    reason: event.reason,
    count: 1,
    last_failure_at: now,
    ...(event.requestId ? { last_request_id: event.requestId } : {}),
    ...(event.route ? { last_route: event.route } : {}),
    ...(event.workspaceId ? { last_workspace_id: event.workspaceId } : {}),
  });
}

export function getProviderFailureSnapshot(limit = 100): {
  total_events: number;
  unique_failure_keys: number;
  counters: ProviderFailureAggregate[];
} {
  const counters = Array.from(providerFailureCounters.values())
    .sort((a, b) => b.count - a.count || b.last_failure_at.localeCompare(a.last_failure_at))
    .slice(0, Math.max(1, limit));

  const totalEvents = Array.from(providerFailureCounters.values()).reduce((sum, item) => sum + item.count, 0);
  return {
    total_events: totalEvents,
    unique_failure_keys: providerFailureCounters.size,
    counters,
  };
}

export function resetProviderFailureTelemetry(): void {
  providerFailureCounters.clear();
}

export function classifyProviderFailureReason(message: unknown): string {
  const msg = String(message || '').toLowerCase();
  if (!msg) return 'unknown';
  if (msg.includes('rate limit') || msg.includes('429')) return 'rate_limit';
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('deadline') || msg.includes('canceled') || msg.includes('abort') || msg.includes('aborted')) return 'timeout';
  if (msg.includes('json parse')) return 'json_parse';
  if (msg.includes('payload incomplete')) return 'invalid_payload';
  if (msg.includes('returned null') || msg.includes('empty response')) return 'empty_response';
  if (msg.includes('backoff')) return 'backoff';
  if (msg.includes('budget exhausted')) return 'budget_exhausted';
  if (msg.includes('provider') || msg.includes('openrouter')) return 'provider_error';
  return 'other';
}
