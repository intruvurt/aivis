import { describe, expect, it } from 'vitest';
import { checkRouteGuards } from './routeGuards.js';
import { isInternalRoute, resolveRouteVisibility } from './routeVisibility.js';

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
    it('classifies drift-agent paths as internal', () => {
        expect(isInternalRoute('/drift-agent')).toBe(true);
        expect(isInternalRoute('/app/drift-agent')).toBe(true);
        expect(resolveRouteVisibility('/drift-agent')).toBe('internal');
        expect(resolveRouteVisibility('/app/drift-agent')).toBe('internal');
    });

    it('does not classify core customer routes as internal', () => {
        expect(resolveRouteVisibility('/app/scan')).toBe('authenticated');
        expect(resolveRouteVisibility('/methodology')).toBe('public');
    });

    it('blocks drift-agent from customer routes', async () => {
        const appBlocked = await checkRouteGuards(
            new URL('https://aivis.biz/app/drift-agent'),
            baseContext as any,
        );
        expect(appBlocked.allowed).toBe(false);
        expect(appBlocked.reason).toBe('route_disabled');
        expect(appBlocked.redirectTo).toBe('/app/home');

        const publicBlocked = await checkRouteGuards(
            new URL('https://aivis.biz/drift-agent'),
            baseContext as any,
        );
        expect(publicBlocked.allowed).toBe(false);
        expect(publicBlocked.reason).toBe('route_disabled');
        expect(publicBlocked.redirectTo).toBe('/');
    });
});
