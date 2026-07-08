import { upsertConsentRecord } from '../api.js';
import { useAuthStore } from '../stores/authStore.js';
import { secureRandomToken } from './secureRandom.js';

type AnalyticsConsentStatus = 'accepted' | 'declined' | 'revoked';
type AnalyticsConsentSurface = 'cookie_banner' | 'settings_privacy';

type QueueItem = {
  id: string;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  payload: {
    consentType: 'analytics';
    status: AnalyticsConsentStatus;
    source: 'web';
    metadata: {
      surface: AnalyticsConsentSurface;
    };
  };
};

const STORAGE_KEY = 'aivis_consent_retry_queue_v1';
const MAX_ITEMS = 40;
const MAX_ATTEMPTS = 12;
const BASE_RETRY_MS = 5000;
const MAX_RETRY_MS = 30 * 60 * 1000;

let flushInFlight: Promise<number> | null = null;

function nowMs(): number {
  return Date.now();
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage;
}

function randomId(): string {
  return `${secureRandomToken(10)}-${nowMs()}`;
}

function readQueue(): QueueItem[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === 'object') as QueueItem[];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueueItem[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(-MAX_ITEMS)));
  } catch {
    // Ignore storage write failures.
  }
}

function scheduleNextAttemptMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** exponent);
}

function hasAuthSignal(): boolean {
  const auth = useAuthStore.getState();
  return Boolean(auth.token || (auth.isAuthenticated && auth.user));
}

function enqueue(payload: QueueItem['payload']): void {
  const queue = readQueue();

  const deduped = queue.filter(
    (item) =>
      !(
        item.payload.consentType === payload.consentType
        && item.payload.status === payload.status
        && item.payload.metadata.surface === payload.metadata.surface
      ),
  );

  deduped.push({
    id: randomId(),
    createdAt: nowMs(),
    attempts: 0,
    nextAttemptAt: nowMs(),
    payload,
  });

  writeQueue(deduped);
}

async function postConsent(payload: QueueItem['payload']): Promise<void> {
  if (!hasAuthSignal()) {
    throw new Error('AUTH_REQUIRED');
  }
  await upsertConsentRecord(payload);
}

export async function flushQueuedConsentWrites(reason = 'manual'): Promise<number> {
  if (flushInFlight) return flushInFlight;

  flushInFlight = (async () => {
    if (!hasAuthSignal()) return 0;

    const queue = readQueue();
    if (queue.length === 0) return 0;

    let successCount = 0;
    const current = nowMs();
    const retained: QueueItem[] = [];

    for (const item of queue) {
      if (item.attempts >= MAX_ATTEMPTS) continue;
      if (item.nextAttemptAt > current) {
        retained.push(item);
        continue;
      }

      try {
        await postConsent(item.payload);
        successCount += 1;
      } catch {
        const attempts = item.attempts + 1;
        if (attempts < MAX_ATTEMPTS) {
          retained.push({
            ...item,
            attempts,
            nextAttemptAt: nowMs() + scheduleNextAttemptMs(attempts),
          });
        }
      }
    }

    writeQueue(retained);
    if (successCount > 0 && reason !== 'post-write') {
      // Opportunistically drain any follow-up items that were backoff-eligible.
      void flushQueuedConsentWrites('post-write');
    }
    return successCount;
  })();

  try {
    return await flushInFlight;
  } finally {
    flushInFlight = null;
  }
}

export async function persistAnalyticsConsentWithRetry(args: {
  status: AnalyticsConsentStatus;
  surface: AnalyticsConsentSurface;
}): Promise<void> {
  const payload: QueueItem['payload'] = {
    consentType: 'analytics',
    status: args.status,
    source: 'web',
    metadata: {
      surface: args.surface,
    },
  };

  try {
    await postConsent(payload);
    void flushQueuedConsentWrites('post-write');
  } catch {
    enqueue(payload);
  }
}
