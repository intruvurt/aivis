import posthog from 'posthog-js';
import { hasConsent } from '../components/CookieConsent.js';

const POSTHOG_KEY =
    (import.meta.env.VITE_POSTHOG_PUBLIC_KEY as string | undefined) || '';

const POSTHOG_HOST =
    (import.meta.env.VITE_POSTHOG_API_HOST as string | undefined) ||
    'https://us.i.posthog.com';

let initialized = false;

function shouldDisablePostHog(): boolean {
    if (typeof window === 'undefined') return true;
    if (window.navigator?.onLine === false) return true;

    const explicitlyDisabled =
        (import.meta.env.VITE_POSTHOG_ENABLED as string | undefined) === 'false'
        || (import.meta.env.VITE_BROWSER_RUN_MODE as string | undefined) === 'true';
    if (explicitlyDisabled) return true;

    const path = window.location.pathname || '';
    const isAppOrAuthRoute =
        path === '/auth'
        || path.startsWith('/auth/')
        || path === '/app'
        || path.startsWith('/app/');
    const isPublicAuditShareRoute =
        path.startsWith('/audits/')
        || path.startsWith('/reports/public/')
        || path.startsWith('/report/public/')
        || path.startsWith('/entity/')
        || path.startsWith('/s/');
    if (isAppOrAuthRoute || isPublicAuditShareRoute) return true;

    const ua = String(window.navigator?.userAgent || '');
    const isSyntheticRun =
        !!(window.navigator as Navigator & { webdriver?: boolean })?.webdriver
        || /HeadlessChrome|Lighthouse|GTmetrix|Pingdom|UptimeRobot|crawler|spider|bot/i.test(ua);

    return isSyntheticRun;
}

export function initPostHog(): void {
    if (initialized || !POSTHOG_KEY || typeof window === 'undefined' || shouldDisablePostHog() || !hasConsent()) return;

    posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        person_profiles: 'identified_only',
        capture_pageview: false,        // manual pageview capture only
        persistence: 'localStorage',
        autocapture: false,             // no DOM event capture — reduces init work
        disable_session_recording: true,
        feature_flag_request_timeout_ms: 3000,
        // Bootstrap empty flags so the SDK skips the initial flag-fetch round-trip
        // that was blocking the main thread for 5+ seconds on first load.
        bootstrap: { featureFlags: {} },
    });

    // Keep compatibility with existing analytics helpers that read window.posthog.
    (window as any).posthog = posthog;
    initialized = true;
}

export function syncPostHogConsent(): void {
    if (typeof window === 'undefined' || !POSTHOG_KEY || shouldDisablePostHog()) return;

    if (!hasConsent()) {
        if (!initialized) return;
        try {
            posthog.opt_out_capturing();
            posthog.reset();
        } catch {
            // Ignore PostHog shutdown failures.
        }
        return;
    }

    if (!initialized) {
        initPostHog();
        return;
    }

    try {
        posthog.opt_in_capturing();
    } catch {
        // Ignore PostHog resume failures.
    }
}

export function syncPostHogForRouteChange(): void {
    if (typeof window === 'undefined' || !POSTHOG_KEY) return;

    if (shouldDisablePostHog()) {
        // Opt-out of capture on auth/app routes without resetting the SDK instance.
        // Resetting + reinitializing on every route change caused 4x init spam and
        // a 5+ second main-thread block from the feature-flag fetch round-trip.
        if (initialized) {
            try { posthog.opt_out_capturing(); } catch { /* ignore */ }
        }
        return;
    }

    syncPostHogConsent();
}

export { posthog };
