/**
 * Navigation Telemetry
 *
 * Enterprise-grade observability for navigation orchestration
 *
 * Tracks:
 * - Route latency
 * - Aborted AI sessions
 * - Evidence hydration timing
 * - Navigation failure chains
 * - User flow replay data
 */

export type NavigationEventType =
  | 'init_success'
  | 'init_error'
  | 'init_fallback'
  | 'init_already_active'
  | 'navigate_start'
  | 'navigate_success'
  | 'navigate_error'
  | 'navigate_aborted'
  | 'navigate_guard_blocked'
  | 'navigate_not_interceptable'
  | 'navigate_external_skip'
  | 'navigate_no_handler'
  | 'navigatesuccess'
  | 'navigateerror'
  | 'currententrychange'
  | 'loader_start'
  | 'loader_success'
  | 'loader_error'
  | 'loader_aborted';

export interface NavigationEvent {
  type: NavigationEventType;
  timestamp: number;
  data: Record<string, any>;
  sessionId: string;
}

// Session tracking
const SESSION_ID = generateSessionId();
const navigationEvents: NavigationEvent[] = [];
const MAX_EVENTS = 1000; // Keep last 1000 events in memory

function generateSessionId(): string {
  return `nav_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Track a navigation event
 */
export function trackNavigationEvent(
  type: NavigationEventType,
  data: Record<string, any> = {}
): void {
  const event: NavigationEvent = {
    type,
    timestamp: Date.now(),
    data,
    sessionId: SESSION_ID,
  };

  // Store in memory
  navigationEvents.push(event);

  // Keep buffer size reasonable
  if (navigationEvents.length > MAX_EVENTS) {
    navigationEvents.shift();
  }

  // Send to external telemetry if available
  sendToTelemetry(event);

  // Log to console in development
  if (import.meta.env.DEV) {
    console.log(`[Navigation Telemetry] ${type}`, data);
  }
}

/**
 * Send event to external telemetry systems
 */
function sendToTelemetry(event: NavigationEvent): void {
  try {
    // PostHog integration
    if (typeof window !== 'undefined' && (window as any).posthog) {
      (window as any).posthog.capture(`navigation_${event.type}`, {
        ...event.data,
        session_id: event.sessionId,
        timestamp: event.timestamp,
      });
    }

    // Custom analytics endpoint
    if (typeof window !== 'undefined' && (window as any).__AIVIS_ANALYTICS) {
      (window as any).__AIVIS_ANALYTICS.track('navigation', event);
    }

    // Sentry breadcrumb for errors
    if (
      (event.type.includes('error') || event.type.includes('aborted')) &&
      typeof window !== 'undefined' &&
      (window as any).Sentry
    ) {
      (window as any).Sentry.addBreadcrumb({
        category: 'navigation',
        message: event.type,
        level: event.type.includes('error') ? 'error' : 'info',
        data: event.data,
      });
    }
  } catch (error) {
    // Silently fail - telemetry should never break app
    console.warn('[Navigation Telemetry] Failed to send event:', error);
  }
}

/**
 * Get navigation events for debugging/replay
 */
export function getNavigationEvents(
  filter?: Partial<{
    type: NavigationEventType;
    since: number;
    limit: number;
  }>
): NavigationEvent[] {
  let events = [...navigationEvents];

  if (filter?.type) {
    events = events.filter((e) => e.type === filter.type);
  }

  if (filter?.since) {
    const since = filter.since;
    events = events.filter((e) => e.timestamp >= since);
  }

  if (filter?.limit) {
    events = events.slice(-filter.limit);
  }

  return events;
}

/**
 * Get navigation analytics summary
 */
export function getNavigationAnalytics(): {
  totalNavigations: number;
  successRate: number;
  averageLatency: number;
  abortRate: number;
  errorRate: number;
  guardBlockRate: number;
} {
  const starts = navigationEvents.filter((e) => e.type === 'navigate_start');
  const successes = navigationEvents.filter((e) => e.type === 'navigate_success');
  const errors = navigationEvents.filter((e) => e.type === 'navigate_error');
  const aborts = navigationEvents.filter((e) => e.type === 'navigate_aborted');
  const guardBlocks = navigationEvents.filter(
    (e) => e.type === 'navigate_guard_blocked'
  );

  const totalNavigations = starts.length;

  // Calculate latencies
  const latencies: number[] = [];
  for (const success of successes) {
    const start = starts.find(
      (s) =>
        s.data.to === success.data.url &&
        s.timestamp < success.timestamp &&
        success.timestamp - s.timestamp < 30000 // Within 30s
    );
    if (start) {
      latencies.push(success.timestamp - start.timestamp);
    }
  }

  const averageLatency =
    latencies.length > 0
      ? latencies.reduce((a, b) => a + b, 0) / latencies.length
      : 0;

  return {
    totalNavigations,
    successRate: totalNavigations > 0 ? successes.length / totalNavigations : 0,
    averageLatency,
    abortRate: totalNavigations > 0 ? aborts.length / totalNavigations : 0,
    errorRate: totalNavigations > 0 ? errors.length / totalNavigations : 0,
    guardBlockRate: totalNavigations > 0 ? guardBlocks.length / totalNavigations : 0,
  };
}

/**
 * Clear navigation events (for testing/debugging)
 */
export function clearNavigationEvents(): void {
  navigationEvents.length = 0;
}

/**
 * Export navigation events as JSON (for debugging/support)
 */
export function exportNavigationEvents(): string {
  return JSON.stringify(
    {
      sessionId: SESSION_ID,
      exportedAt: Date.now(),
      events: navigationEvents,
      analytics: getNavigationAnalytics(),
    },
    null,
    2
  );
}

// Expose telemetry API for debugging
if (typeof window !== 'undefined' && import.meta.env.DEV) {
  (window as any).__AIVIS_NAV_TELEMETRY = {
    getEvents: getNavigationEvents,
    getAnalytics: getNavigationAnalytics,
    export: exportNavigationEvents,
    clear: clearNavigationEvents,
  };
}
