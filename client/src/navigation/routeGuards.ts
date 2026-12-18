/**
 * Route Guards
 *
 * Centralized navigation policy enforcement
 *
 * Provides:
 * - Deterministic access gates
 * - Auth boundaries
 * - Workspace access control
 * - Auditable auth boundaries
 */

import type { AuthState } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import { resolveRouteVisibility } from './routeVisibility.js';

type WorkspaceStore = ReturnType<typeof useWorkspaceStore.getState>;

export interface GuardContext {
  auth: AuthState;
  workspace: WorkspaceStore;
}

export interface GuardResult {
  allowed: boolean;
  reason?: string;
  redirectTo?: string;
}

// Route guard configurations
const publicRoutes = new Set([
  '/',
  '/auth',
  '/login',
  '/signup',
  '/reset-password',
  '/verify-email',
  '/verify-license',
  '/pricing',
  '/about',
  '/faq',
  '/privacy',
  '/terms',
  '/disclosures',
  '/status',
  '/payment-success',
  '/payment-canceled',
  '/tools',
  '/tools/server-headers',
  '/tools/schema-validator',
  '/tools/robots-checker',
  '/tools/content-extractability',
  '/tools/language-checker',
  '/tools/ai-files-generator',
  '/tools/domain-rating',
  '/comparison',
  '/methodology',
  '/whitepaper',
  '/integrations',
  '/competitive-landscape',
  '/scan',
]);

const tierRestrictedRoutes: Record<string, string[]> = {
  // Scorefix tier required
  '/scorefix': ['scorefix'],
  '/aloe': ['scorefix', 'agency'],
  '/aloe/dashboard': ['scorefix', 'agency'],
  '/aloe/gaps': ['scorefix', 'agency'],
  '/aloe/auto-optimize': ['scorefix', 'agency'],
  '/aloe/page-level': ['scorefix', 'agency'],

  // Agency tier required
  '/pipeline': ['agency', 'scorefix'],
  '/dataset-studio': ['agency', 'scorefix'],
  '/forensic-workbench': ['agency', 'scorefix'],

  // Signal tier and above
  '/brand-integrity': ['signal', 'agency', 'scorefix'],
  '/niche-discovery': ['signal', 'agency', 'scorefix'],

  // Alignment tier and above
  '/analytics': ['alignment', 'signal', 'agency', 'scorefix'],
  '/evidence': ['alignment', 'signal', 'agency', 'scorefix'],
  '/competitors': ['alignment', 'signal', 'agency', 'scorefix'],
  // Citation testing starts at Alignment (owner rule, 17 Dec 2026).
  '/citations': ['alignment', 'signal', 'agency', 'scorefix'],

  // Starter tier and above (authenticated)
  '/dashboard': ['starter', 'alignment', 'signal', 'agency', 'scorefix'],
  // '/analyze' is not listed: AnalyzeEntryRedirect sends visitors to /scan and
  // signed-in users to the app, and the homepage footer links to it.
  '/reports': ['starter', 'alignment', 'signal', 'agency', 'scorefix'],
};

/**
 * Check if route is publicly accessible
 */
function normalizeGuardPath(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

function matchesRouteKey(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(route + '/');
}

/**
 * Paths outside /app that still need a session. The legacy top-level aliases
 * (/dashboard, /analytics, ...) only redirect into /app, and /billing, /aloe
 * and /scorefix need a verified account.
 */
function needsSessionOutsideApp(pathname: string): boolean {
  if (Object.keys(tierRestrictedRoutes).some((route) => matchesRouteKey(pathname, route))) {
    return true;
  }
  if (requiresVerification(pathname)) return true;
  return ['/workspace', '/settings', '/profile', '/team', '/notifications', '/admin'].some(
    (route) => matchesRouteKey(pathname, route)
  );
}

function isPublicRoute(rawPathname: string): boolean {
  const pathname = normalizeGuardPath(rawPathname);
  // Exact match
  if (publicRoutes.has(pathname)) return true;

  // Pattern match for blog posts, guides, etc.
  if (pathname.startsWith('/blog/')) return true;
  if (pathname.startsWith('/guide/')) return true;
  if (pathname.startsWith('/comparison/')) return true;
  if (pathname.startsWith('/resources/')) return true;
  if (pathname.startsWith('/scan/')) return true;
  // Shared audit reports are public by design (share links, report slugs).
  if (pathname.startsWith('/audits/')) return true;
  // The other public share-link forms App.tsx routes to PublicReportPage. The
  // '/reports' tier rule below caught /reports/public/<id> and sent logged-out
  // visitors to sign-in (18 Dec live check).
  if (pathname.startsWith('/reports/public/')) return true;
  if (pathname.startsWith('/report/public/')) return true;
  if (/^\/s\/[^/]+\/[^/]+/.test(pathname)) return true;

  // Everything else outside /app is a public page (blog, guide, help, contact,
  // white paper, trust, press, tier explainers...). The allow-list above went
  // stale, so visitors clicking those links were sent to sign-in.
  return resolveRouteVisibility(pathname) === 'public' && !needsSessionOutsideApp(pathname);
}

/**
 * Check if user has required tier for route
 */
function checkTierAccess(pathname: string, userTier?: string): boolean {
  // Find matching tier restriction
  for (const [route, allowedTiers] of Object.entries(tierRestrictedRoutes)) {
    if (pathname === route || pathname.startsWith(route + '/')) {
      if (!userTier) return false;
      return allowedTiers.includes(userTier);
    }
  }

  // No tier restriction found - allow if authenticated
  return true;
}

/**
 * Main guard check function
 */
export async function checkRouteGuards(url: URL, context: GuardContext): Promise<GuardResult> {
  const pathname = url.pathname;
  const visibility = resolveRouteVisibility(pathname);

  // Internal and disabled routes are never customer accessible.
  if (visibility === 'internal' || visibility === 'disabled') {
    return {
      allowed: false,
      reason: 'route_disabled',
      redirectTo: pathname.startsWith('/app/') ? '/app/home' : '/',
    };
  }

  // Public routes - always allowed
  if (isPublicRoute(pathname)) {
    return { allowed: true };
  }

  // Check authentication
  if (!context.auth.isAuthenticated) {
    return {
      allowed: false,
      reason: 'authentication_required',
      redirectTo: `/auth?redirect=${encodeURIComponent(url.pathname + url.search)}`,
    };
  }

  // Check tier access
  const userTier = context.auth.user?.tier || 'observer';
  const hasTierAccess = checkTierAccess(pathname, userTier);

  if (!hasTierAccess) {
    return {
      allowed: false,
      reason: 'insufficient_tier',
      redirectTo: '/pricing',
    };
  }

  // Check workspace access for workspace-specific routes
  if (pathname.startsWith('/workspace/')) {
    const workspaceId = context.workspace.activeWorkspaceId;

    if (!workspaceId) {
      return {
        allowed: false,
        reason: 'workspace_required',
        redirectTo: '/dashboard',
      };
    }

    // Additional workspace permission checks could go here
    // For example, checking if user has access to specific workspace
  }

  // Check email verification for sensitive routes
  if (requiresVerification(pathname)) {
    const isVerified = context.auth.user?.is_verified;
    const graceActive = context.auth.user?.verification_grace_active;

    if (!isVerified && !graceActive) {
      return {
        allowed: false,
        reason: 'verification_required',
        redirectTo: '/verify-email',
      };
    }
  }

  // All checks passed
  return { allowed: true };
}

/**
 * Check if route requires email verification
 */
function requiresVerification(pathname: string): boolean {
  const verificationRequiredRoutes = ['/billing', '/settings/billing', '/aloe', '/scorefix'];

  return verificationRequiredRoutes.some(
    (route) => pathname === route || pathname.startsWith(route + '/')
  );
}

/**
 * Register custom guard
 */
const customGuards: Array<(url: URL, context: GuardContext) => Promise<GuardResult> | GuardResult> =
  [];

export function registerGuard(
  guard: (url: URL, context: GuardContext) => Promise<GuardResult> | GuardResult
): void {
  customGuards.push(guard);
}

/**
 * Run all custom guards
 */
export async function runCustomGuards(url: URL, context: GuardContext): Promise<GuardResult> {
  for (const guard of customGuards) {
    const result = await Promise.resolve(guard(url, context));
    if (!result.allowed) {
      return result;
    }
  }

  return { allowed: true };
}
