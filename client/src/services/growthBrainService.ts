import apiFetch from '../utils/api.js';
import { useAuthStore } from '../stores/authStore.js';

function hasAuthenticatedSessionSignal(): boolean {
  const auth = useAuthStore.getState();
  return Boolean(auth.token || (auth.isAuthenticated && auth.user));
}

export type GrowthBrainEventType =
  | 'page_land'
  | 'audit_start'
  | 'audit_complete'
  | 'finding_viewed'
  | 'upgrade_prompt_seen'
  | 'upgrade_clicked'
  | 'upgrade_converted'
  | 'scorefix_viewed'
  | 'scorefix_purchased'
  | 'tier_changed'
  | 'portfolio_project_created'
  | 'portfolio_task_created'
  | 'portfolio_daily_run'
  | 'pipeline_fix_executed'
  | 'pipeline_status_viewed'
  | 'tam_scan_started'
  | 'tam_scan_completed'
  | 'outreach_generated'
  | 'signup_completed'
  | 'login_completed'
  | 'first_audit';

export type GrowthBrainSummary = {
  success: boolean;
  windowDays: number;
  totals: {
    auditStarts: number;
    auditCompletions: number;
    upgrades: number;
    scorefixPurchases: number;
  };
  bySource: Array<{
    source: string;
    auditStarts: number;
    upgrades: number;
    scorefixPurchases: number;
    upgradeRate: number;
  }>;
};

export async function emitGrowthBrainEvent(params: {
  eventType: GrowthBrainEventType;
  source: string;
  tier?: string;
  value?: number;
  scanId?: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
  dedupeSessionKey?: string;
}): Promise<void> {
  if (!hasAuthenticatedSessionSignal()) return;

  const dedupeKey = params.dedupeSessionKey?.trim();
  if (dedupeKey && typeof window !== 'undefined') {
    try {
      const storageKey = `aivis.growthBrain.dedupe.${dedupeKey}`;
      const alreadySent = window.sessionStorage.getItem(storageKey);
      if (alreadySent === '1') return;
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // If sessionStorage is unavailable, continue sending the event.
    }
  }

  const { dedupeSessionKey: _dedupeSessionKey, ...payload } = params;
  try {
    await apiFetch('/api/growth/brain/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 15000,
    });
  } catch {
    // Non-blocking telemetry path; never interrupt UX.
  }
}

export async function fetchGrowthBrainSummary(days = 30): Promise<GrowthBrainSummary> {
  const res = await apiFetch(`/api/growth/brain/summary?days=${encodeURIComponent(String(days))}`);
  if (!res.ok) {
    throw new Error(`Failed to load growth summary (${res.status})`);
  }
  return (await res.json()) as GrowthBrainSummary;
}
