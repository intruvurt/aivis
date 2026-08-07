import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';
import { API_URL } from '../config.js';

export type OnboardingStep = 'analyze' | 'results' | 'scorefix' | 'done';

const ONBOARDING_STORAGE_KEY = 'aivis.onboarding.command-center.v1';
const ONBOARDING_STEPS: OnboardingStep[] = ['analyze', 'results', 'scorefix', 'done'];

function isOnboardingStep(value: unknown): value is OnboardingStep {
  return typeof value === 'string' && (ONBOARDING_STEPS as string[]).includes(value);
}

/**
 * Resolve the current onboarding step.
 *
 * Priority:
 *  1. Server-persisted value (from the authenticated user profile) — survives
 *     across devices/logins and tier upgrades.
 *  2. Local fallback (localStorage) — used when not authenticated or before the
 *     server profile has hydrated.
 */
export function getOnboardingStep(): OnboardingStep {
  // Prefer the server-persisted value when an authenticated user is present.
  try {
    const user = useAuthStore.getState().user;
    if (user?.onboarding_step && isOnboardingStep(user.onboarding_step)) {
      return user.onboarding_step;
    }
  } catch {
    // Ignore store access failures.
  }

  // Fall back to localStorage.
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (isOnboardingStep(raw)) return raw;
  } catch {
    // Ignore storage failures and use the default step.
  }
  return 'analyze';
}

/**
 * Persist the onboarding step locally AND sync it to the server so progress
 * survives across devices/logins and tier upgrades. The server write is
 * best-effort (non-blocking) — local state updates immediately.
 */
export function setOnboardingStep(step: OnboardingStep): void {
  // Always update local storage first (instant, offline-safe).
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, step);
  } catch {
    // Ignore storage failures to keep UI responsive.
  }

  // Best-effort server sync so progress is durable across devices.
  const user = useAuthStore.getState().user;
  if (!user?.id) return;

  const base = (API_URL || '').replace(/\/+$/, '');
  const url = `${base}/api/auth/profile`;
  apiFetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: user.name || user.full_name || user.display_name || user.email?.split('@')[0] || 'User',
      email: user.email,
      onboarding_step: step,
    }),
  }).catch(() => {
    // Non-fatal: local state is already updated; server sync can retry later.
  });
}

export function dismissOnboarding(): void {
  setOnboardingStep('done');
}
