/**
 * OAuth discovery documents served by api.aivis.biz
 * (/.well-known/oauth-authorization-server, /.well-known/oauth-protected-resource,
 * and the base of /.well-known/openid-configuration).
 *
 * Keep these honest: they must only describe what server/src/routes/oauthRoutes.ts
 * actually implements. The static copies on aivis.biz (client/public/.well-known)
 * point here, and client/public/.well-known/poppy.json + /auth.md reference the
 * same issuer.
 */

// Public OAuth issuer for discovery metadata. RFC 8414 requires the issuer to
// equal the origin the metadata is fetched from, and every agent-facing
// document (aivis.biz PRM, auth.md, poppy.json) points at api.aivis.biz, so this
// must not follow API_URL (which can be the Railway upstream host).
function getPublicOAuthIssuer(): string {
  return String(process.env.OAUTH_ISSUER || "https://api.aivis.biz").replace(/\/+$/, "");
}

// Describes only what /api/oauth really implements: authorization code grant,
// client_secret_post, opaque tokens. No PKCE, no JWKS (tokens are not JWTs),
// and no auth.md agent_auth block: agent self-registration (/agent/identity)
// is not wired to any API route yet, so it is not advertised. See /auth.md.
export function buildOAuthAuthorizationServerMetadata() {
  const issuer = getPublicOAuthIssuer();
  const frontend = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");
  return {
    issuer,
    authorization_endpoint: `${issuer}/api/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    revocation_endpoint: `${issuer}/api/oauth/revoke`,
    grant_types_supported: ["authorization_code"],
    response_types_supported: ["code"],
    scopes_supported: ["read:audits", "read:analytics", "write:audits"],
    token_endpoint_auth_methods_supported: ["client_secret_post"],
    revocation_endpoint_auth_methods_supported: ["none"],
    service_documentation: `${frontend}/auth.md`,
    // DNS-AID (DNS for AI Discovery) service discovery metadata (RFC 9460)
    dns_aid_discovery: `${frontend}/.well-known/dns-aid`,
  };
}

export function buildOAuthProtectedResourceMetadata() {
  const issuer = getPublicOAuthIssuer();
  const frontend = String(process.env.FRONTEND_URL || "https://aivis.biz").replace(/\/+$/, "");
  return {
    // RFC 9728: resource identifier must match the origin serving this document
    resource: issuer,
    resource_name: "AiVIS API",
    // RFC 9728: authorization server issuers trusted for this resource
    authorization_servers: [issuer],
    scopes_supported: ["read:audits", "read:analytics", "write:audits"],
    bearer_methods_supported: ["header"],
    resource_documentation: `${frontend}/auth.md`,
    // DNS-AID (DNS for AI Discovery) service discovery metadata (RFC 9460)
    dns_aid_discovery: `${frontend}/.well-known/dns-aid`,
  };
}
