import { describe, expect, it } from 'vitest';
import { checkRouteGuards } from './routeGuards.js';

const loggedOut = {
  auth: { isAuthenticated: false, user: null, token: null },
  workspace: {},
} as any;

describe('public share links', () => {
  for (const path of [
    '/audits/a3322ca5-8f6a-470e-96c2-2997647b161c',
    '/reports/public/abc123',
    '/report/public/abc123',
    '/s/audit/abc123',
  ]) {
    it(`lets a logged-out visitor open ${path}`, async () => {
      const result = await checkRouteGuards(new URL(`https://aivis.biz${path}`), loggedOut);
      expect(result.allowed).toBe(true);
    });
  }

  it('still requires sign-in for the reports list', async () => {
    const result = await checkRouteGuards(new URL('https://aivis.biz/reports'), loggedOut);
    expect(result.allowed).toBe(false);
  });
});
