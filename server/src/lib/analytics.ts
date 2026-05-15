// Server-side analytics - fire-and-forget event tracking
// Supports PostHog if POSTHOG_API_KEY env var is set

let posthog: any = null;
let initialized = false;
let enabled = false;

export async function initAnalytics() {
  if (initialized) return;
  initialized = true;

  const apiKey = process.env.POSTHOG_API_KEY;
  if (!apiKey) {
    enabled = false;
    return;
  }

  try {
    // ESM-compatible dynamic import of posthog-node
    const { PostHog } = await import('posthog-node');
    posthog = new PostHog(apiKey, {
      host: 'https://us.posthog.com',
      flushAt: 1,
      flushInterval: 0,
    });
    enabled = true;
  } catch (err: unknown) {
    enabled = false;
  }
}

export function trackEvent(
  eventName: string,
  eventData?: Record<string, unknown>,
  userId?: string,
) {
  if (!enabled || !posthog) {
    return; // Silent no-op in production if PostHog unavailable
  }

  try {
    const distinctId = userId || 'anonymous';
    const properties = { ...(eventData || {}) };

    posthog.capture({
      distinctId,
      event: eventName,
      properties,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Best-effort analytics only.
  }
}

// Ensure events are flushed on shutdown
export async function flushAnalytics(): Promise<void> {
  if (!enabled || !posthog) return;
  try {
    await posthog.shutdown();
  } catch {
    // Best-effort analytics only.
  }
}