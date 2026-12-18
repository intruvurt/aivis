import { describe, it, expect, afterEach } from 'vitest';
import {
  buildOAuthAuthorizationServerMetadata,
  buildOAuthProtectedResourceMetadata,
} from '../lib/oauthDiscoveryMetadata.js';

// The discovery documents must describe only what routes/oauthRoutes.ts
// implements, with an issuer equal to the origin that serves them (RFC 8414).
describe('OAuth discovery metadata', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('uses api.aivis.biz as issuer even when API_URL points at the upstream host', () => {
    process.env.API_URL = 'https://aivis.up.railway.app';
    delete process.env.OAUTH_ISSUER;
    const as = buildOAuthAuthorizationServerMetadata();
    expect(as.issuer).toBe('https://api.aivis.biz');
    expect(as.token_endpoint).toBe('https://api.aivis.biz/api/oauth/token');
    expect(as.authorization_endpoint).toBe('https://api.aivis.biz/api/oauth/authorize');
    expect(as.revocation_endpoint).toBe('https://api.aivis.biz/api/oauth/revoke');
  });

  it('does not advertise unimplemented features', () => {
    const as = buildOAuthAuthorizationServerMetadata() as Record<string, unknown>;
    expect(as.code_challenge_methods_supported).toBeUndefined(); // no PKCE in oauthRoutes
    expect(as.jwks_uri).toBeUndefined(); // tokens are opaque
    expect(as.agent_auth).toBeUndefined(); // /agent/identity tokens are not accepted by /api/v1 yet
    expect(as.grant_types_supported).toEqual(['authorization_code']);
    expect(JSON.stringify(as)).not.toContain('auth.aivis.biz');
  });

  it('PRM points at the same issuer', () => {
    const prm = buildOAuthProtectedResourceMetadata();
    const as = buildOAuthAuthorizationServerMetadata();
    expect(prm.resource).toBe(as.issuer);
    expect(prm.authorization_servers).toEqual([as.issuer]);
    expect(prm.bearer_methods_supported).toEqual(['header']);
  });
});
