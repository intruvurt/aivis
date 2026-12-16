import { describe, expect, it } from 'vitest';
import { checkRouteGuards } from './routeGuards.js';
import { isDisabledRoute, isInternalRoute, resolveRouteVisibility } from './routeVisibility.js';

const baseContext = {
  auth: {
    isAuthenticated: true,
    isHydrated: true,
    user: {
      tier: 'agency',
      is_verified: true,
      verification_grace_active: false,
    },
  },
  workspace: {
    activeWorkspaceId: 'ws_1',
  },
};

describe('internal route visibility boundary', () => {
  it('classifies drift-agent paths as disabled', () => {
    expect(isDisabledRoute('/drift-agent')).toBe(true);
    expect(isDisabledRoute('/app/drift-agent')).toBe(true);
    expect(resolveRouteVisibility('/drift-agent')).toBe('disabled');
    expect(resolveRouteVisibility('/app/drift-agent')).toBe('disabled');
  });

  it('classifies /internal paths as internal', () => {
    expect(isInternalRoute('/internal/diagnostics')).toBe(true);
    expect(isInternalRoute('/app/internal/probe')).toBe(true);
    expect(resolveRouteVisibility('/internal/diagnostics')).toBe('internal');
    expect(resolveRouteVisibility('/app/internal/probe')).toBe('internal');
  });

  it('does not classify core customer routes as internal', () => {
    expect(resolveRouteVisibility('/app/scan')).toBe('authenticated');
    expect(resolveRouteVisibility('/methodology')).toBe('public');
  });

  it('blocks drift-agent from customer routes', async () => {
    const appBlocked = await checkRouteGuards(
      new URL('https://aivis.biz/app/drift-agent'),
      baseContext as any
    );
    expect(appBlocked.allowed).toBe(false);
    expect(appBlocked.reason).toBe('route_disabled');
    expect(appBlocked.redirectTo).toBe('/app/home');

    const publicBlocked = await checkRouteGuards(
      new URL('https://aivis.biz/drift-agent'),
      baseContext as any
    );
    expect(publicBlocked.allowed).toBe(false);
    expect(publicBlocked.reason).toBe('route_disabled');
    expect(publicBlocked.redirectTo).toBe('/');
  });
});

describe('public pages outside /app', () => {
  const anon = {
    auth: { isAuthenticated: false, isHydrated: true, user: null },
    workspace: { activeWorkspaceId: null },
  };

  it.each([
    '/blog',
    '/blog/',
    '/guide',
    '/help/',
    '/contact',
    '/white-paper/',
    '/trust',
    '/press/',
    '/insights',
    '/observer-tier/',
    '/badge/',
    '/analyze',
    '/compare/aivis-vs-semrush',
  ])('lets a visitor open %s', async (path) => {
    const result = await checkRouteGuards(new URL('https://aivis.biz' + path), anon as any);
    expect(result.allowed).toBe(true);
  });

  it.each(['/app/scan', '/dashboard', '/billing', '/settings', '/workspace/ws_1'])(
    'still sends a visitor at %s to sign in',
    async (path) => {
      const result = await checkRouteGuards(new URL('https://aivis.biz' + path), anon as any);
      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('authentication_required');
    }
  );
});
