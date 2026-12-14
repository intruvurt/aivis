import { describe, expect, it } from 'vitest';
import { checkRouteGuards } from '../navigation/routeGuards';

const signedOut = { auth: { isAuthenticated: false } } as any;

describe('shared audit report route', () => {
  it('lets signed-out visitors open /audits/<slug>', async () => {
    const r = await checkRouteGuards(
      new URL('https://aivis.biz/audits/aivis-biz-visibility-audit-e6f9'),
      signedOut
    );
    expect(r.allowed).toBe(true);
  });

  it('still sends signed-out visitors on private app routes to sign-in', async () => {
    const r = await checkRouteGuards(new URL('https://aivis.biz/app/reports'), signedOut);
    expect(r.allowed).toBe(false);
    expect(r.redirectTo).toMatch(/^\/auth\?redirect=/);
  });
});
