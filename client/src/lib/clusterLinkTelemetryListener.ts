type ClusterLinkPromptFamilyId = 'definition' | 'comparison' | 'implementation' | 'proof';

type ClusterLinkClickDetail = {
  label?: string;
  path?: string;
  clusterTitle?: string;
  promptFamilyId?: ClusterLinkPromptFamilyId;
  telemetryTag?: string;
  telemetrySource?: string;
  pageContext?: string;
  timestamp?: string;
};

type ClusterLinkBatchEvent = {
  label: string;
  path: string;
  clusterTitle: string;
  promptFamilyId: string;
  telemetryTag: string;
  telemetrySource: string;
  pageContext: string;
  timestamp: string;
};

type ClusterBatchFlushRecord = {
  flushedAt: string;
  reason: 'interval' | 'size' | 'pagehide' | 'visibilitychange';
  batchSize: number;
  links: ClusterLinkBatchEvent[];
};

type ClusterBatchDebugHook = {
  getQueue: () => ClusterLinkBatchEvent[];
  getFlushHistory: () => ClusterBatchFlushRecord[];
  flushNow: () => void;
  clearHistory: () => void;
};

declare global {
  interface Window {
    AIVIS_CLUSTER_BATCH_DEBUG?: ClusterBatchDebugHook;
  }
}

const EVENT_NAME = 'aivis:cluster-link-click';
const BATCH_EVENT_NAME = 'cluster_link_click_batch';
const FLUSH_INTERVAL_MS = 8000;
const MAX_BATCH_SIZE = 8;
const MAX_DEBUG_FLUSH_HISTORY = 25;
const IS_DEV = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);

let initialized = false;
let queue: ClusterLinkBatchEvent[] = [];
let flushTimer: number | undefined;
let flushHistory: ClusterBatchFlushRecord[] = [];

function normalizeEvent(detail: ClusterLinkClickDetail): ClusterLinkBatchEvent {
  return {
    label: String(detail.label || 'unknown'),
    path: String(detail.path || ''),
    clusterTitle: String(detail.clusterTitle || 'unknown'),
    promptFamilyId: String(detail.promptFamilyId || 'unknown'),
    telemetryTag: String(detail.telemetryTag || ''),
    telemetrySource: String(detail.telemetrySource || 'cluster_rail'),
    pageContext: String(detail.pageContext || 'public_page'),
    timestamp: String(detail.timestamp || new Date().toISOString()),
  };
}

function clearTimer() {
  if (typeof window === 'undefined') return;
  if (flushTimer !== undefined) {
    window.clearTimeout(flushTimer);
    flushTimer = undefined;
  }
}

function scheduleFlush() {
  if (typeof window === 'undefined') return;
  if (flushTimer !== undefined) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = undefined;
    flushQueue('interval');
  }, FLUSH_INTERVAL_MS);
}

function flushQueue(reason: 'interval' | 'size' | 'pagehide' | 'visibilitychange') {
  if (typeof window === 'undefined') return;
  if (!queue.length) return;

  const batch = queue;
  queue = [];
  clearTimer();

  if (IS_DEV) {
    flushHistory.push({
      flushedAt: new Date().toISOString(),
      reason,
      batchSize: batch.length,
      links: batch,
    });
    if (flushHistory.length > MAX_DEBUG_FLUSH_HISTORY) {
      flushHistory = flushHistory.slice(flushHistory.length - MAX_DEBUG_FLUSH_HISTORY);
    }
  }

  const posthog = (
    window as Window & {
      posthog?: { capture: (event: string, properties?: Record<string, unknown>) => void };
    }
  ).posthog;

  if (!posthog || typeof posthog.capture !== 'function') {
    return;
  }

  // One event per flush keeps request count low and preserves click-level detail.
  posthog.capture(BATCH_EVENT_NAME, {
    source: 'cluster_link_listener',
    flushReason: reason,
    batchSize: batch.length,
    links: batch,
  });
}

function handleClusterLinkClick(evt: Event) {
  const customEvt = evt as CustomEvent<ClusterLinkClickDetail>;
  if (!customEvt.detail || typeof customEvt.detail !== 'object') return;

  queue.push(normalizeEvent(customEvt.detail));

  if (queue.length >= MAX_BATCH_SIZE) {
    flushQueue('size');
    return;
  }

  scheduleFlush();
}

function handleVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'hidden') {
    flushQueue('visibilitychange');
  }
}

function handlePageHide() {
  flushQueue('pagehide');
}

function installDebugHook() {
  if (!IS_DEV || typeof window === 'undefined') return;
  window.AIVIS_CLUSTER_BATCH_DEBUG = {
    getQueue: () => [...queue],
    getFlushHistory: () => [...flushHistory],
    flushNow: () => flushQueue('interval'),
    clearHistory: () => {
      flushHistory = [];
    },
  };
}

export function initClusterLinkTelemetryListener(): void {
  if (initialized || typeof window === 'undefined') return;

  window.addEventListener(EVENT_NAME, handleClusterLinkClick as EventListener);
  window.addEventListener('pagehide', handlePageHide);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  installDebugHook();

  initialized = true;
}
