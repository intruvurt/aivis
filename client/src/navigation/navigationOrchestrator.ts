/**
 * WHATWG Navigation API Orchestrator
 *
 * Next-generation deterministic navigation orchestration layer for AIVIS.BIZ
 *
 * Provides:
 * - Deterministic route transitions
 * - Abortable AI fetch pipelines
 * - Navigation-aware evidence hydration
 * - Streaming UI with cancellation semantics
 * - Transition telemetry
 * - Defensive loading/error handling
 *
 * Progressive enhancement: Falls back to legacy routing when Navigation API unavailable
 */

import { getRouteHandler, type RouteHandler } from './routeRegistry.js';
import { startTransition, completeTransition, failTransition } from './transitionManager.js';
import { trackNavigationEvent } from './navigationTelemetry.js';
import { checkRouteGuards } from './routeGuards.js';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

// Active abort controllers registry for cleanup
const activeControllers = new Map<string, AbortController>();
const NAVIGATION_BOOTSTRAP_KEY = '__AIVIS_NAVIGATION_ORCHESTRATOR_ACTIVE__';

declare global {
  interface Window {
    [NAVIGATION_BOOTSTRAP_KEY]?: boolean;
  }
}

let navigationInitialized = false;
// Set while a guard redirect does a full page load, so the navigate event that
// load fires is not intercepted (intercepting would only change the address bar).
let pendingGuardRedirect: string | null = null;

const handleNavigateSuccess = () => {
  trackNavigationEvent('navigatesuccess', {
    url: location.href,
  });
};

const handleNavigateError = (event: any) => {
  trackNavigationEvent('navigateerror', {
    url: location.href,
    error: event.error?.message,
  });
};

const handleCurrentEntryChange = () => {
  trackNavigationEvent('currententrychange', {
    url: location.href,
    state: getCurrentNavigationState(),
  });
};

// Browser support detection
export const supportsNavigationAPI = (): boolean => {
  if (typeof window === 'undefined') return false;

  try {
    return (
      'navigation' in window &&
      'navigate' in (window.navigation as any) &&
      'addEventListener' in (window.navigation as any)
    );
  } catch {
    return false;
  }
};

export const supportsNavigateEvent = (): boolean => {
  if (typeof window === 'undefined') return false;

  try {
    // Check for NavigateEvent with intercept method (constructor only exists at
    // runtime in Chromium; the global type declaration is type-only).
    const NavCtor = (window as unknown as Record<string, { prototype?: object } | undefined>)[
      'NavigateEvent'
    ];
    return 'NavigateEvent' in window && !!NavCtor && 'intercept' in (NavCtor.prototype ?? {});
  } catch {
    return false;
  }
};

// Navigation state management
interface NavigationState {
  auditId?: string;
  workspaceId?: string;
  evidenceSession?: string;
  citationContext?: string;
  timestamp: number;
  [key: string]: any;
}

export function updateNavigationState(state: Partial<NavigationState>): void {
  if (!supportsNavigationAPI()) return;

  try {
    const currentState = getCurrentNavigationState();
    const nextState = {
      ...currentState,
      ...state,
      timestamp: Date.now(),
    };

    (window.navigation as any).updateCurrentEntry({ state: nextState });
  } catch (error) {
    console.warn('[Navigation] Failed to update navigation state:', error);
  }
}

export function getCurrentNavigationState(): NavigationState {
  if (!supportsNavigationAPI()) {
    return { timestamp: Date.now() };
  }

  try {
    const entry = (window.navigation as any).currentEntry;
    const state = entry?.getState?.() || {};
    return { ...state, timestamp: state.timestamp || Date.now() };
  } catch {
    return { timestamp: Date.now() };
  }
}

// Abort controller registry for AI/evidence pipeline cancellation
export function registerAbortController(routeKey: string, controller: AbortController): void {
  // Cancel any existing controller for this route
  const existing = activeControllers.get(routeKey);
  if (existing) {
    existing.abort('Navigation superseded');
  }

  activeControllers.set(routeKey, controller);
}

export function getAbortController(routeKey: string): AbortController | undefined {
  return activeControllers.get(routeKey);
}

export function abortRoute(routeKey: string, reason = 'Navigation aborted'): void {
  const controller = activeControllers.get(routeKey);
  if (controller) {
    controller.abort(reason);
    activeControllers.delete(routeKey);
  }
}

export function abortAllRoutes(reason = 'Navigation reset'): void {
  for (const [key, controller] of activeControllers.entries()) {
    controller.abort(reason);
  }
  activeControllers.clear();
}

// Core navigation handler
async function handleNavigate(event: any): Promise<void> {
  // Only intercept if this is an interceptable navigation
  if (!event.canIntercept) {
    trackNavigationEvent('navigate_not_interceptable', {
      url: event.destination?.url,
      canIntercept: event.canIntercept,
    });
    return;
  }

  const url = new URL(event.destination.url);

  if (pendingGuardRedirect && url.href === pendingGuardRedirect) {
    pendingGuardRedirect = null;
    return;
  }

  // Skip external URLs
  if (url.origin !== location.origin) {
    trackNavigationEvent('navigate_external_skip', {
      url: url.href,
      origin: url.origin,
    });
    return;
  }

  trackNavigationEvent('navigate_start', {
    from: location.href,
    to: url.href,
    navigationType: event.navigationType,
  });

  event.intercept({
    async handler() {
      const routeKey = url.pathname;

      try {
        // Check route guards (auth, workspace access, etc.)
        const guardResult = await checkRouteGuards(url, {
          auth: useAuthStore.getState(),
          workspace: useWorkspaceStore.getState(),
        });

        if (!guardResult.allowed) {
          trackNavigationEvent('navigate_guard_blocked', {
            url: url.href,
            reason: guardResult.reason,
            redirect: guardResult.redirectTo,
          });

          if (guardResult.redirectTo) {
            const target = new URL(guardResult.redirectTo, location.origin);
            pendingGuardRedirect = target.href;
            window.location.assign(target.href);
          }
          return;
        }

        // Get route handler
        const handler = getRouteHandler(routeKey);

        if (!handler) {
          // No custom handler - let React Router handle it
          trackNavigationEvent('navigate_no_handler', {
            url: url.href,
            path: routeKey,
          });
          return;
        }

        // Start global transition UI
        startTransition(url.pathname);

        // Create abort controller for this navigation
        const abortController = new AbortController();
        registerAbortController(routeKey, abortController);

        // Execute route handler with abort signal
        await handler({
          url,
          signal: abortController.signal,
          state: getCurrentNavigationState(),
        });

        // Clean up abort controller on success
        activeControllers.delete(routeKey);

        completeTransition();

        trackNavigationEvent('navigate_success', {
          url: url.href,
          path: routeKey,
        });
      } catch (error: any) {
        // Check if navigation was aborted
        if (event.signal.aborted) {
          trackNavigationEvent('navigate_aborted', {
            url: url.href,
            path: routeKey,
          });
          return;
        }

        // Handle navigation error
        console.error('[Navigation] Route handler failed:', error);

        failTransition(error);

        trackNavigationEvent('navigate_error', {
          url: url.href,
          path: routeKey,
          error: error.message,
          stack: error.stack,
        });

        // Clean up abort controller on error
        activeControllers.delete(routeKey);
      }
    },
  });
}

// Initialize Navigation API orchestration
export function initializeNavigation(): boolean {
  if (typeof window === 'undefined') return false;

  if (navigationInitialized || window[NAVIGATION_BOOTSTRAP_KEY]) {
    trackNavigationEvent('init_already_active', {
      url: location.href,
    });
    return true;
  }

  const hasSupport = supportsNavigationAPI() && supportsNavigateEvent();

  if (!hasSupport) {
    if (import.meta.env.DEV) {
      console.warn('[Navigation] WHATWG Navigation API not supported - using fallback routing');
    }
    trackNavigationEvent('init_fallback', {
      reason: 'unsupported',
      userAgent: navigator.userAgent,
    });
    return false;
  }

  try {
    (window.navigation as any).addEventListener('navigate', handleNavigate);
    (window.navigation as any).addEventListener('navigatesuccess', handleNavigateSuccess);
    (window.navigation as any).addEventListener('navigateerror', handleNavigateError);
    (window.navigation as any).addEventListener('currententrychange', handleCurrentEntryChange);

    navigationInitialized = true;
    window[NAVIGATION_BOOTSTRAP_KEY] = true;

    if (import.meta.env.DEV) {
      console.log('[Navigation] WHATWG Navigation API orchestrator initialized');
    }

    trackNavigationEvent('init_success', {
      url: location.href,
    });

    return true;
  } catch (error) {
    console.error('[Navigation] Failed to initialize Navigation API:', error);

    trackNavigationEvent('init_error', {
      error: error instanceof Error ? error.message : String(error),
    });

    return false;
  }
}

// Programmatic navigation with abort support
export function navigate(
  url: string | URL,
  options?: {
    state?: Partial<NavigationState>;
    replace?: boolean;
  }
): void {
  if (!supportsNavigationAPI()) {
    // Fallback to history API
    const urlString = typeof url === 'string' ? url : url.href;
    const opts = options ?? {};
    if (opts.replace) {
      window.history.replaceState(opts.state || {}, '', urlString);
    } else {
      window.history.pushState(opts.state || {}, '', urlString);
    }
    return;
  }

  try {
    const nav = window.navigation as any;
    const urlObj = typeof url === 'string' ? new URL(url, location.origin) : url;
    const opts = options ?? {};

    if (opts.replace) {
      nav.navigate(urlObj.href, {
        state: { ...opts.state, timestamp: Date.now() },
        history: 'replace',
      });
    } else {
      nav.navigate(urlObj.href, {
        state: { ...opts.state, timestamp: Date.now() },
        history: 'push',
      });
    }
  } catch (error) {
    console.error('[Navigation] Programmatic navigation failed:', error);

    // Fallback
    const urlString = typeof url === 'string' ? url : url.href;
    window.location.href = urlString;
  }
}

// Navigation traversal
export function back(): void {
  if (!supportsNavigationAPI()) {
    window.history.back();
    return;
  }

  try {
    (window.navigation as any).back();
  } catch {
    window.history.back();
  }
}

export function forward(): void {
  if (!supportsNavigationAPI()) {
    window.history.forward();
    return;
  }

  try {
    (window.navigation as any).forward();
  } catch {
    window.history.forward();
  }
}

// Cleanup on unmount
export function destroyNavigation(): void {
  if (!supportsNavigationAPI()) return;

  try {
    abortAllRoutes('Navigation destroyed');
    (window.navigation as any).removeEventListener('navigate', handleNavigate);
    (window.navigation as any).removeEventListener('navigatesuccess', handleNavigateSuccess);
    (window.navigation as any).removeEventListener('navigateerror', handleNavigateError);
    (window.navigation as any).removeEventListener('currententrychange', handleCurrentEntryChange);
    navigationInitialized = false;
    window[NAVIGATION_BOOTSTRAP_KEY] = false;
  } catch (error) {
    console.warn('[Navigation] Cleanup failed:', error);
  }
}
