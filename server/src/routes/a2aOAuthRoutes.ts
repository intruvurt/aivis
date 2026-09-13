/**
 * A2A OAuth Routes — Agent-to-Agent OAuth for AiVIS API
 *
 * Implements RFC 9728 (OAuth Protected Resource Metadata) and auth.md
 * (Agent Authentication Metadata) for agent discoverability and registration.
 *
 * Key endpoints:
 * - GET /.well-known/oauth-protected-resource → resource metadata + auth server URLs
 * - GET /.well-known/oauth-authorization-server → auth server metadata + agent_auth block
 * - POST /agent/identity → agent registration (identity_assertion, service_auth, anonymous)
 * - POST /agent/identity/claim → claim ceremony for user binding
 * - POST /oauth2/token → token exchange (JWT-bearer grant + claim grant)
 * - POST /oauth2/revoke → token revocation (RFC 7009)
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import { randomBytes, createHash } from 'crypto';
import { getPool } from '../services/postgresql.js';

// Cryptographically secure ID generators — never use Math.random() for agent/token IDs
const secureId = (prefix: string, byteLen = 8) =>
  `${prefix}_${randomBytes(byteLen).toString('hex')}`;
const secureUserCode = () =>
  randomBytes(3).toString('hex').toUpperCase(); // 6 hex chars, safe for display
import type { PoolClient } from 'pg';
import jwt from 'jsonwebtoken';
import jwksRsa from 'jwks-rsa';

// ── A2A JWT verification ──────────────────────────────────────────────────────
// Trust list: our own issuer always trusted; external IdPs added via env var.
// A2A_TRUSTED_ISSUERS: comma-separated issuer URLs, e.g. "https://idp.example.com"
const OWN_ISSUER = process.env.A2A_OWN_ISSUER || 'https://auth.aivis.biz/';
const TRUSTED_ISSUERS = new Set<string>([
  OWN_ISSUER,
  ...(process.env.A2A_TRUSTED_ISSUERS || '').split(',').map((s) => s.trim()).filter(Boolean),
]);

// Per-issuer JWKS client cache (initialized lazily on first use per issuer)
const _jwksClients = new Map<string, jwksRsa.JwksClient>();

function _getJwksClient(issuer: string): jwksRsa.JwksClient {
  let client = _jwksClients.get(issuer);
  if (!client) {
    client = jwksRsa({
      jwksUri: issuer.replace(/\/$/, '') + '/.well-known/jwks.json',
      cache: true,
      cacheMaxEntries: 10,
      cacheMaxAge: 10 * 60 * 1000, // 10 min
      rateLimit: true,
      jwksRequestsPerMinute: 5,
    });
    _jwksClients.set(issuer, client);
  }
  return client;
}

interface AgentJwtClaims {
  sub: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  email?: string;
  agent_id?: string;
}

/**
 * Verifies an agent JWT (ID-JAG) from a trusted issuer.
 *
 * Self-issued tokens (iss === OWN_ISSUER, alg === HS256): verified with JWT_SECRET.
 * External tokens: signature verified via issuer's JWKS endpoint (RS256/ES256/EdDSA).
 */
async function verifyAgentJwt(token: string): Promise<AgentJwtClaims> {
  const decoded = jwt.decode(token, { complete: true });
  if (!decoded || typeof decoded === 'string') {
    throw Object.assign(new Error('Malformed JWT — could not decode header'), { code: 'INVALID_JWT' });
  }

  const rawIss = (decoded.payload as Record<string, unknown>).iss as string | undefined;
  if (!rawIss || !TRUSTED_ISSUERS.has(rawIss)) {
    throw Object.assign(new Error(`Untrusted issuer: ${rawIss || '(missing)'}`), { code: 'UNTRUSTED_ISSUER' });
  }

  const AUD_OPTIONS = [OWN_ISSUER, 'https://api.aivis.biz/', process.env.A2A_AUDIENCE || 'https://api.aivis.biz/'];

  // Self-issued identity assertion — signed with JWT_SECRET (HS256)
  if (rawIss === OWN_ISSUER && decoded.header.alg === 'HS256') {
    if (!JWT_SECRET) {
      throw Object.assign(new Error('JWT_SECRET not configured — cannot verify self-issued assertion'), { code: 'CONFIG_ERROR' });
    }
    return jwt.verify(token, JWT_SECRET, {
      audience: AUD_OPTIONS,
      issuer: OWN_ISSUER,
      algorithms: ['HS256'],
    }) as AgentJwtClaims;
  }

  // External issuer — fetch key from JWKS
  const kid = decoded.header.kid as string | undefined;
  const client = _getJwksClient(rawIss);
  const signingKey = await new Promise<string>((resolve, reject) => {
    client.getSigningKey(kid, (err, key) => {
      if (err) return reject(err);
      resolve(key!.getPublicKey());
    });
  });

  return jwt.verify(token, signingKey, {
    audience: AUD_OPTIONS,
    issuer: [...TRUSTED_ISSUERS],
    algorithms: ['RS256', 'ES256', 'EdDSA'],
  }) as AgentJwtClaims;
}

// ── Identity assertion JWT signing (our own assertions) ──────────────────────
const JWT_SECRET = process.env.JWT_SECRET || '';
const ASSERTION_TTL_S = 24 * 60 * 60; // 24 h
const ACCESS_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;       // 24 h
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;  // 30 days

function signIdentityAssertion(agentId: string, agentEmail: string, registrationId: string): string {
  if (!JWT_SECRET) throw new Error('JWT_SECRET env var not set — cannot sign identity assertions');
  return jwt.sign(
    {
      sub: agentId,
      email: agentEmail,
      registration_id: registrationId,
      aud: 'https://api.aivis.biz/',
    },
    JWT_SECRET,
    {
      issuer: OWN_ISSUER,
      expiresIn: ASSERTION_TTL_S,
      algorithm: 'HS256',
    },
  );
}

/**
 * auth.md content — the agent authentication guide.
 * Served at GET /auth.md as text/markdown.
 * Format spec: https://github.com/workos/auth.md
 */
const AUTH_MD_CONTENT = `# Auth.md

You are an agent. This service supports **agentic registration**: discover → register → (claim if needed) → exchange for an access_token → call API → handle revocation. Follow the steps in order; do not skip ahead.

Examples use placeholder hosts: \`https://api.service.example.com\` (the resource server hosting the API you want to call) and \`https://auth.service.example.com\` (the authorization server that handles registration). Real services substitute their own.

## Step 1 — Discover

Discovery is two hops — you may have already done this.

The 401 response that pointed you here also carries a \`WWW-Authenticate\` header with the PRM URL:

\`\`\`http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://api.service.example.com/.well-known/oauth-protected-resource"
\`\`\`

Pull the \`resource_metadata\` value from that header and fetch it (1a). If you don't have the 401 in hand, the conventional path on the resource server is \`/.well-known/oauth-protected-resource\`.

### 1a. Fetch the Protected Resource Metadata

\`\`\`http
GET /.well-known/oauth-protected-resource
\`\`\`

Response shape:

\`\`\`json
{
  "resource": "https://api.service.example.com/",
  "resource_name": "Service",
  "resource_logo_uri": "https://service.example.com/logo.png",
  "authorization_servers": ["https://auth.service.example.com/"],
  "scopes_supported": ["api.read", "api.write"],
  "bearer_methods_supported": ["header"]
}
\`\`\`

What each field tells you:

- \`resource\` — the canonical URL of the API you're trying to call. Use this as the \`aud\` when minting an ID-JAG.
- \`resource_name\` / \`resource_logo_uri\` — display name and logo for the service. Surface these to the user when asking for consent.
- \`authorization_servers\` — base URLs of the OAuth Authorization Server(s) for this resource. The \`agent_auth\` block lives on one of these (see 1b).
- \`scopes_supported\` — scopes the resource server understands. The access_token you receive at Step 5 will be scoped to some subset.
- \`bearer_methods_supported\` — how you'll send the access_token in Step 6 (\`"header"\` = \`Authorization: Bearer …\`).

### 1b. Fetch the Authorization Server metadata

\`\`\`http
GET <authorization_servers[0]>/.well-known/oauth-authorization-server
\`\`\`

Response shape:

\`\`\`json
{
  "resource": "https://api.service.example.com/",
  "authorization_servers": ["https://auth.service.example.com/"],
  "scopes_supported": ["api.read", "api.write"],
  "bearer_methods_supported": ["header"],

  "issuer": "https://auth.service.example.com",
  "token_endpoint": "https://auth.service.example.com/oauth2/token",
  "revocation_endpoint": "https://auth.service.example.com/oauth2/revoke",
  "grant_types_supported": [
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
    "urn:workos:agent-auth:grant-type:claim"
  ],

  "agent_auth": {
    "skill": "https://service.example.com/auth.md",
    "identity_endpoint": "https://auth.service.example.com/agent/identity",
    "claim_endpoint": "https://auth.service.example.com/agent/identity/claim",
    "events_endpoint": "https://auth.service.example.com/agent/event/notify",
    "identity_types_supported": ["anonymous", "identity_assertion", "service_auth"],
    "identity_assertion": {
      "assertion_types_supported": [
        "urn:ietf:params:oauth:token-type:id-jag"
      ]
    },
    "events_supported": [
      "https://schemas.workos.com/events/agent/auth/identity/assertion/revoked"
    ]
  }
}
\`\`\`

The outer fields restate the PRM. The top-level OAuth endpoints (\`issuer\`, \`token_endpoint\`, \`revocation_endpoint\`, \`grant_types_supported\`) are standard [RFC 8414](https://datatracker.ietf.org/doc/html/rfc8414) / [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009) / [RFC 7523](https://datatracker.ietf.org/doc/html/rfc7523) fields. The \`agent_auth\` block is the profile-specific bootstrap surface — read it in full. Every field is relevant:

- \`issuer\` — the canonical issuer URL of this authorization server. Validate the \`iss\` claim of any token the AS signs against this.
- \`token_endpoint\` — where you exchange a service-signed identity assertion for an access_token (Step 5).
- \`revocation_endpoint\` — where you POST to revoke an access_token ([RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)).
- \`grant_types_supported\` — lists the grant types accepted at \`/oauth2/token\`. \`urn:ietf:params:oauth:grant-type:jwt-bearer\` ([RFC 7523](https://datatracker.ietf.org/doc/html/rfc7523)) is for exchanging your identity_assertion for an access_token (Step 5). \`urn:workos:agent-auth:grant-type:claim\` is the polling grant for the claim ceremony (Step 4c) — a profile-specific URN so it doesn't collide with services that also implement standard RFC 8628 device authorization at the same endpoint.
- \`agent_auth.skill\` — the URL of this document.
- \`agent_auth.identity_endpoint\` — where you POST to register (Step 3).
- \`agent_auth.claim_endpoint\` — where you POST the claim invite for anonymous registrations (Step 4) and where the agent polls for ceremony completion at \`/view\`.
- \`agent_auth.events_endpoint\` — where the provider POSTs a [Security Event Token (RFC 8417)](https://datatracker.ietf.org/doc/html/rfc8417) per [RFC 8935](https://datatracker.ietf.org/doc/html/rfc8935) push delivery to notify the service of upstream identity events. You don't call this; it tells you what to expect.
- \`agent_auth.identity_types_supported\` — which registration methods this service accepts. Pick yours from Step 2.
- \`agent_auth.identity_assertion.assertion_types_supported\` — which assertion types this service accepts under the \`identity_assertion\` shape (currently ID-JAG).
- \`agent_auth.events_supported\` — event schemas this service can ingest (currently revocation). Informational; you don't act on these directly.

## Step 2 — Pick a method

Use this decision tree:

1. **You have a session tied to a user identity and can exchange it for an ID-JAG, audience-bound to this service** → [identity_assertion + id-jag](#identity_assertion--id-jag).
2. **You have only the user's email** → [service_auth](#service_auth). Claim ceremony required.
3. **You have neither** → [anonymous](#anonymous). Claim ceremony optional; deferred until the user wants to take ownership.

For \`identity_assertion\`, check that your assertion type is in \`agent_auth.identity_assertion.assertion_types_supported\`, if not listed then stop. For \`service_auth\` and \`anonymous\`, \`identity_types_supported\` is informational — send the body and fall back on the \`*_not_enabled\` error if the service opted out.

## Step 3 — Register

Before sending an \`identity_assertion\` or \`service_auth\` body, surface the service's \`resource_name\` and \`resource_logo_uri\` (from Step 1a) and the scope set you'll be acting under, and confirm with the user. This is the user's only consent gate before their identity is asserted to the service. Skip this for \`anonymous\` — there is no user identity to assert.

### identity_assertion + id-jag

Before minting the ID-JAG, confirm your provider is on this service's trust list (publishing format is service-specific — check the AS metadata or service docs). If it isn't, fall back to \`service_auth\` or \`anonymous\`.

Mint the assertion with:

- \`aud\` = the \`resource\` from the PRM
- \`iss\` = your provider's issuer URL (must be on the trust list above)
- \`email_verified: true\` OR \`phone_number_verified: true\`
- Fresh \`jti\`
- Near-term \`exp\` (~5 minutes)
- \`auth_time\` — epoch seconds when the user last authenticated at your provider. **Required.** The service rejects ID-JAGs whose underlying user authentication is older than its \`idJagMaxAuthAgeSeconds\` window.

\`\`\`http
POST /agent/identity
Content-Type: application/json

{
  "type": "identity_assertion",
  "assertion_type": "urn:ietf:params:oauth:token-type:id-jag",
  "assertion": "<your ID-JAG JWT>"
}
\`\`\`

The response has two shapes depending on whether the service already has a delegation on file for \`(iss, sub)\`.

**No confirmation needed** — \`(iss, sub)\` is known, or the service JIT-provisioned a fresh user (no email/phone collision with existing accounts):

\`\`\`json
{
  "registration_id": "reg_...",
  "registration_type": "identity_assertion",
  "identity_assertion": "<service-signed JWT>",
  "assertion_expires": "2026-05-04T13:00:00.000Z",
  "scopes": ["api.read", "api.write"]
}
\`\`\`

Keep \`identity_assertion\` and go to [Step 5](#step-5--exchange-the-assertion).

**Confirmation required (401)** — \`(iss, sub)\` is unknown but the ID-JAG's verified email or phone matched an existing account at the service. The service won't silently bind the delegation — the user has to confirm linking the provider identity to their account.

\`\`\`http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: AgentAuth error="interaction_required", error_description="…"

{
  "error": "interaction_required",
  "error_description": "…",
  "registration_id": "reg_...",
  "registration_type": "identity_assertion",
  "claim_url": "https://auth.service.example.com/agent/identity/claim",
  "claim_token": "clm_...",
  "claim_token_expires": "…",
  "post_claim_scopes": ["api.read", "api.write"],
  "claim": {
    "user_code": "123456",
    "expires_in": 600,
    "verification_uri": "https://auth.service.example.com/login?return_to=%2Fclaim%3Fclaim_attempt_token%3D...",
    "interval": 5
  }
}
\`\`\`

Same \`claim\` block as the \`service_auth\` registration response — the user signs in to the service, sees a confirmation page that names your provider ("**Acme Provider** is asking to link this account so the agent it runs can act on your behalf"), and types the \`user_code\` to confirm. Surface \`verification_uri\` + \`user_code\` to the user (see [Step 4b](#4b-hand-off-to-the-user)) and poll the token endpoint (see [Step 4c](#4c-poll-for-completion)).

After the user confirms, the next presentation of an ID-JAG for the same \`(iss, sub, aud)\` is accepted directly — no confirmation needed.

**Login required (401)** — \`auth_time\` is missing or older than the service's max-age. The agent has to go back to its own provider, get the user to re-authenticate there (e.g., \`prompt=login\` on the provider's auth endpoint), and re-mint a fresh ID-JAG. This is distinct from the confirmation case above: nothing the user does at the service helps; the freshness has to be established upstream.

\`\`\`http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: AgentAuth error="login_required", max_age="3600", error_description="…"

{
  "error": "login_required",
  "error_description": "auth_time is …s old; max allowed is 3600s. Re-authenticate at the provider and request a fresh ID-JAG.",
  "max_age": 3600
}
\`\`\`

### service_auth

\`\`\`http
POST /agent/identity
Content-Type: application/json

{
  "type": "service_auth",
  "login_hint": "user@example.com"
}
\`\`\`

Response (200):

\`\`\`json
{
  "registration_id": "reg_...",
  "registration_type": "service_auth",
  "claim_url": "https://auth.service.example.com/agent/identity/claim",
  "claim_token": "clm_...",
  "claim_token_expires": "2026-05-21T17:31:25.994Z",
  "post_claim_scopes": ["api.read", "api.write"],
  "claim": {
    "user_code": "123456",
    "expires_in": 600,
    "verification_uri": "https://auth.service.example.com/login?return_to=%2Fclaim%3Fclaim_attempt_token%3D...",
    "interval": 5
  }
}
\`\`\`

No \`identity_assertion\` yet — the claim ceremony is bundled into the registration response. Its shape borrows from [RFC 8628 device-authorization](https://datatracker.ietf.org/doc/html/rfc8628) (\`user_code\`, \`verification_uri\`, \`expires_in\`, \`interval\`) with a \`claim_attempt_token\` binding parameter embedded in \`verification_uri\` so the URL identifies the registration without leaking the user-typed \`user_code\`. The agent surfaces \`claim.verification_uri\` and \`claim.user_code\` to the user, and polls the \`token_endpoint\` from AS metadata with a profile-specific grant until the ceremony completes (see [Step 4](#step-4--claim-ceremony)). \`claim_token\` is returned exactly once — hold it in memory for the duration of the ceremony; do not persist it past Step 4.

### anonymous

\`\`\`http
POST /agent/identity
Content-Type: application/json

{ "type": "anonymous" }
\`\`\`

Response (200):

\`\`\`json
{
  "registration_id": "reg_...",
  "registration_type": "anonymous",
  "identity_assertion": "<service-signed JWT>",
  "assertion_expires": "2026-05-04T13:00:00.000Z",
  "pre_claim_scopes": ["api.read"],
  "claim_url": "https://auth.service.example.com/agent/identity/claim",
  "claim_token": "clm_...",
  "claim_token_expires": "2026-05-21T17:26:32.915Z",
  "post_claim_scopes": ["api.read", "api.write"]
}
\`\`\`

The \`identity_assertion\` exchanges at \`/oauth2/token\` for an access_token with \`pre_claim_scopes\` immediately. If you also want a human to take ownership and unlock \`post_claim_scopes\`, go to [Step 4](#step-4--claim-ceremony). Otherwise skip to [Step 5](#step-5--exchange-the-assertion). \`claim_token\` is returned exactly once — hold it in memory for the duration of the ceremony; do not persist it past Step 4.

## Step 4 — Claim ceremony

The end goal: get a signed-in user to confirm a 6-digit \`user_code\` **you supply them**. The code travels from you → user, not from the service → user; the user authenticates to the service and types the code into a page the service owns. This binds the agent's context to the user's authenticated session at the service. The ceremony fields (\`user_code\`, \`verification_uri\`, \`expires_in\`, \`interval\`) borrow their shape from [RFC 8628 device authorization](https://datatracker.ietf.org/doc/html/rfc8628), and polling happens at the standard \`token_endpoint\` with a profile-specific grant.

### 4a. Get the ceremony materials

For **service_auth** registrations, you already have them — they're in the \`claim\` block of the Step 3 response. Skip to 4b.

For **anonymous** registrations, ask the service to start a ceremony:

\`\`\`http
POST /agent/identity/claim
Content-Type: application/json

{
  "claim_token": "clm_...",
  "email": "user@example.com"
}
\`\`\`

Response (200):

\`\`\`json
{
  "registration_id": "reg_...",
  "claim_attempt_id": "cla_...",
  "status": "initiated",
  "expires_at": "2026-05-21T17:31:25.994Z",
  "claim_attempt": {
    "user_code": "123456",
    "expires_in": 600,
    "verification_uri": "https://auth.service.example.com/login?return_to=%2Fclaim%3Fclaim_attempt_token%3D...",
    "interval": 5
  }
}
\`\`\`

The \`claim_attempt\` block here — same shape as the \`claim\` block in the \`service_auth\` registration response — borrows from [RFC 8628 device-authorization](https://datatracker.ietf.org/doc/html/rfc8628), with \`claim_attempt_token\` embedded in \`verification_uri\` so the URL identifies the registration without leaking the user-typed \`user_code\`. Surface \`verification_uri\` + \`user_code\` to the user; poll the standard \`token_endpoint\` from AS metadata with the claim grant (see 4c).

The \`email\` you supply on anonymous \`/claim\` binds the registration to the human you intend the agent to act on behalf of — only that signed-in user can complete the ceremony. Without this, a third party who intercepted the \`user_code\` could claim the agent for themselves.

### 4b. Hand off to the user

Surface \`verification_uri\` and \`user_code\` to the user in a single message. Suggested copy:

> Open this link, sign in (or sign up), and enter this 6-digit code: **123456**
> https://auth.service.example.com/login?return_to=...

Be explicit that the code goes into the page they land on after signing in — not back to you. The user will:

1. Open \`verification_uri\`.
2. Authenticate with the service (existing user → sign in; new user → sign up and verify email, depending on the service).
3. Land on the claim page, see "you're signed in as <email>", type the \`user_code\`, and submit.

### 4c. Poll for completion

Poll the standard \`token_endpoint\` (from AS metadata) with the profile-specific claim grant, passing your \`claim_token\`:

\`\`\`http
POST /oauth2/token
Content-Type: application/x-www-form-urlencoded

grant_type=urn:workos:agent-auth:grant-type:claim
&claim_token=<clm_...>
\`\`\`

Why a profile-specific grant URN (and not \`urn:ietf:params:oauth:grant-type:device_code\` directly)? So this surface doesn't collide with a service that also implements standard RFC 8628 device authorization at the same token endpoint — the AS routes by grant_type, no risk of a claim_token being looked up in a device-auth store or vice versa.

Response while waiting (RFC 8628 §3.5 vocabulary):

\`\`\`json
{ "error": "authorization_pending", "error_description": "..." }
\`\`\`

Response on success: a standard OAuth token response, plus an \`identity_assertion\` extension so you have a refresh path via the JWT-bearer grant once this access_token expires.

\`\`\`json
{
  "access_token": "<post-claim access_token>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "api.read api.write",
  "identity_assertion": "<service-signed JWT>",
  "assertion_expires": "2026-05-21T18:31:25.994Z"
}
\`\`\`

Use \`access_token\` immediately on \`/api/resource\`; cache \`identity_assertion\` for the eventual refresh.

For **anonymous** flows, completion of the ceremony **revokes** any pre-claim access_tokens you held. Use the post-claim access_token from this response; drop the pre-claim one. The pre-claim \`identity_assertion\` (v1) also gets superseded by the v2 returned here — the v2 carries the user's email/email_verified claims, the v1 didn't.

If the \`user_code\` window passes without the user finishing:

\`\`\`json
{ "error": "expired_token", "error_description": "..." }
\`\`\`

Two cases distinguish what to do next:

- **Registration is still active** (most common — the user_code's 10-minute timer expired but the outer claim window is still open): call \`POST /agent/identity/claim\` with the same \`claim_token\` and the same \`email\` to mint a fresh \`claim_attempt\` block. Surface the new \`user_code\` and \`verification_uri\` to the user and resume polling. This works for both anonymous and service_auth registrations.
- **Registration itself has expired** (the outer claim window — typically 24h — has closed): start over at Step 3.

If you can't tell which it is from context, try re-initiating first; the claim endpoint returns \`410 claim_expired\` if the registration is gone, at which point you restart at Step 3.

Honor \`interval\` (in seconds); on \`slow_down\` back off. The next poll after \`expires_in\` will return \`expired_token\`.

## Step 5 — Exchange the assertion

POST the \`identity_assertion\` to the AS metadata's \`token_endpoint\` with the [RFC 7523](https://datatracker.ietf.org/doc/html/rfc7523) JWT-bearer grant. The \`resource\` parameter is optional but recommended — it pins the access_token to the API you're calling.

\`\`\`http
POST /oauth2/token
Content-Type: application/x-www-form-urlencoded

grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer
&assertion=<identity_assertion>
&resource=https://api.service.example.com/
\`\`\`

Response (200):

\`\`\`json
{
  "access_token": "<token>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "api.read api.write"
}
\`\`\`

Extract \`access_token\` and go to [Step 6](#step-6--use-the-access_token). The same \`identity_assertion\` can be re-used to mint additional access_tokens until it expires.

If \`/oauth2/token\` returns \`invalid_grant\`, your \`identity_assertion\` is expired or revoked. Restart the flow at [Step 3](#step-3--register) to mint a fresh identity assertion.

## Step 6 — Use the access_token

Present the \`access_token\` as a bearer token:

\`\`\`http
GET /api/some-resource
Authorization: Bearer <access_token>
\`\`\`

**Refresh.** When the access_token expires (\`expires_in\` seconds after issuance), re-call [Step 5](#step-5--exchange-the-assertion) with the same \`identity_assertion\`. When the identity assertion itself expires or \`/oauth2/token\` returns \`invalid_grant\`, restart at [Step 3](#step-3--register). There is no OAuth refresh_token in this flow — the two-step pattern replaces it.

If you get a 401 on a previously-working access_token: try [Step 5](#step-5--exchange-the-assertion) once with the current assertion. If that also fails, discard the expired identity assertion, and restart at [Step 1](#step-1--discover).

Full API reference: \`https://docs.service.example.com/\`.

## Errors

Errors at \`/agent/identity\` and \`/agent/identity/claim/*\` use profile-specific codes (the registration ceremonies have no OAuth analog). Errors at \`/oauth2/token\` use OAuth-standard vocabulary per [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749) / [RFC 7523](https://datatracker.ietf.org/doc/html/rfc7523).

| Code                         | Where                         | What to do                                                                                                                                                                             |
| ---------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| \`anonymous_not_enabled\`      | \`/agent/identity\`             | This service doesn't accept anonymous. Pick another method from Step 2.                                                                                                                |
| \`service_auth_not_enabled\`   | \`/agent/identity\`             | service_auth (email-based) disabled here. Pick another method.                                                                                                                         |
| \`issuer_not_enabled\`         | \`/agent/identity\`             | Provider not on this service's trust list. Pick another method.                                                                                                                        |
| \`invalid_request\`            | \`/agent/identity\`             | Body shape, missing claims, ID-JAG signature/\`jti\`/\`aud\` problems, or unverified identity. Fix the input (mint a fresh ID-JAG if signature/\`jti\`/\`aud\`/\`exp\`-related).                 |
| \`interaction_required\` (401) | \`/agent/identity\` (ID-JAG)    | Step-up: ID-JAG matched an existing account but no \`(iss, sub)\` delegation yet. Body carries a \`claim\` block; surface it to the user (see [Step 4](#step-4--claim-ceremony)).          |
| \`login_required\` (401)       | \`/agent/identity\` (ID-JAG)    | \`auth_time\` missing or older than \`max_age\`. Re-authenticate the user at your provider (\`prompt=login\` or equivalent) and mint a fresh ID-JAG. The service can't help here.            |
| \`invalid_claim_token\`        | \`/agent/identity/claim\`       | \`claim_token\` wrong or expired. Restart at Step 3.                                                                                                                                     |
| \`claimed_or_in_flight\`       | \`/agent/identity/claim\`       | Wrong endpoint for this registration kind, or already claimed. Re-read the Step 3 response and follow Step 4.                                                                          |
| \`claim_expired\`              | \`/agent/identity/claim\`       | The registration expired before the user finished. Restart at Step 3.                                                                                                                  |
| \`invalid_grant\`              | \`/oauth2/token\`               | Assertion expired, revoked, replayed, or otherwise failed verification. Restart at [Step 3](#step-3--register) to mint a fresh one.                                                    |
| \`invalid_client\`             | \`/oauth2/token\`               | \`client_id\` not recognized. Re-read AS metadata.                                                                                                                                       |
| \`unsupported_grant_type\`     | \`/oauth2/token\`               | \`grant_type\` is not one of the two supported values (\`urn:ietf:params:oauth:grant-type:jwt-bearer\` for token exchange, \`urn:workos:agent-auth:grant-type:claim\` for ceremony polling). |
| \`authorization_pending\`      | \`/oauth2/token\` (claim grant) | User hasn't completed the ceremony yet. Honor \`interval\` from the \`claim\` or \`claim_attempt\` block; retry.                                                                             |
| \`expired_token\`              | \`/oauth2/token\` (claim grant) | \`user_code\` window or outer claim window has closed. Re-call \`/agent/identity/claim\` to mint a fresh user_code; if that returns \`claim_expired\`, restart at Step 3.                    |
| \`slow_down\`                  | \`/oauth2/token\` (claim grant) | Polling too fast. Add at least 5s to your \`interval\` and retry.                                                                                                                        |
| \`rate_limited\` (429)         | any                           | Back off and retry.                                                                                                                                                                    |

\`user_code\` errors are surfaced to the user on the claim page — they never reach you. Your poll keeps returning \`"status": "pending"\` until either the user gets the code right or the window expires (\`"status": "expired"\`).

Retry policy:

- 5xx → exponential backoff, retry the same request.
- 4xx → do not retry the same payload; act on the table above.
- 401 on a previously-working access_token → retry [Step 5](#step-5--exchange-the-assertion) once with the current assertion. If that fails, restart at [Step 1](#step-1--discover).

## Revocation

Two independent layers can kill what you're holding:

- **Credential layer ([RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009), \`revocation_endpoint\`)** — agent-callable. POST \`token=<access_token>&token_type_hint=access_token\` (form-encoded) to the top-level \`revocation_endpoint\` to kill one access_token. 200 on success, idempotent. Your \`identity_assertion\` is intact; re-run [Step 5](#step-5--exchange-the-assertion) to mint a fresh access_token.
- **Registration layer ([RFC 8935](https://datatracker.ietf.org/doc/html/rfc8935) Security Event Token delivery, \`agent_auth.events_endpoint\`)** — provider-driven. The provider that minted your ID-JAG can POST a [SET (RFC 8417)](https://datatracker.ietf.org/doc/html/rfc8417) (\`Content-Type: application/secevent+jwt\`) to this service's \`events_endpoint\`. The service invalidates the identity assertion and every access_token derived from it. You don't call this; you discover it the next time \`/oauth2/token\` returns \`invalid_grant\` — restart at [Step 3](#step-3--register).

On a 401 for a previously-working access_token: try [Step 5](#step-5--exchange-the-assertion) once. If \`/oauth2/token\` succeeds, the credential was revoked at the credential layer and your fresh access_token works. If \`/oauth2/token\` returns \`invalid_grant\`, the registration was killed at the registration layer — restart at [Step 3](#step-3--register).
`;

const router = Router();

/**
 * GET /auth.md
 *
 * Serves the auth.md document — the agent authentication guide.
 * This is the canonical entry point for agents discovering how to
 * authenticate with AiVIS. The document is served as text/markdown.
 *
 * See: https://github.com/workos/auth.md
 */
router.get('/auth.md', (_req: Request, res: Response) => {
  res.type('text/markdown; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(AUTH_MD_CONTENT);
});

/**
 * Step 1a: GET /.well-known/oauth-protected-resource
 *
 * Advertises this resource server to agents.
 * Agents fetch this to discover authorization_servers and scopes.
 */
router.get('/.well-known/oauth-protected-resource', (_req: Request, res: Response) => {
  const resourceMetadata = {
    resource: 'https://api.aivis.biz/',
    resource_name: 'AiVIS',
    resource_logo_uri: 'https://aivis.biz/logo.png',
    authorization_servers: ['https://auth.aivis.biz/'],
    scopes_supported: [
      'audit:read',      // Read audit results
      'audit:write',     // Create and run audits
      'evidence:read',   // Read evidence ledger
      'entity:read',     // Read entity data
      'entity:write',    // Create/update entities
    ],
    bearer_methods_supported: ['header'],
  };

  res.json(resourceMetadata);
});

/**
 * Step 1b: GET /.well-known/oauth-authorization-server
 *
 * Full authorization server metadata for agents.
 * Includes agent_auth block for registration/claim ceremony.
 */
router.get('/.well-known/oauth-authorization-server', (_req: Request, res: Response) => {
  const authServerMetadata = {
    // Resource server fields (from PRM)
    resource: 'https://api.aivis.biz/',
    resource_name: 'AiVIS',
    resource_logo_uri: 'https://aivis.biz/logo.png',
    authorization_servers: ['https://auth.aivis.biz/'],
    scopes_supported: [
      'audit:read',
      'audit:write',
      'evidence:read',
      'entity:read',
      'entity:write',
    ],
    bearer_methods_supported: ['header'],

    // RFC 8414 (Authorization Server Metadata)
    issuer: 'https://auth.aivis.biz',
    token_endpoint: 'https://api.aivis.biz/oauth2/token',
    revocation_endpoint: 'https://api.aivis.biz/oauth2/revoke',
    grant_types_supported: [
      'urn:ietf:params:oauth:grant-type:jwt-bearer',  // RFC 7523: JWT-bearer for token exchange
      'urn:workos:agent-auth:grant-type:claim',        // auth.md: claim ceremony polling
      'refresh_token',                                  // RFC 6749 §6: rotating refresh tokens (30-day TTL)
    ],

    // Agent Authentication Profile (auth.md)
    agent_auth: {
      skill: 'https://aivis.biz/auth.md',
      register_uri: 'https://api.aivis.biz/agent/identity',
      identity_endpoint: 'https://api.aivis.biz/agent/identity',
      claim_endpoint: 'https://api.aivis.biz/agent/identity/claim',
      events_endpoint: 'https://api.aivis.biz/agent/event/notify',
      revocation_uri: 'https://api.aivis.biz/oauth2/revoke',

      identity_types_supported: [
        'identity_assertion',  // ID-JAG: user identity from upstream IdP
        'service_auth',        // Email-based: user signs in at AiVIS
        'anonymous',           // Unauthenticated: later claim ceremony binds user
      ],

      identity_assertion: {
        assertion_types_supported: [
          'urn:ietf:params:oauth:token-type:id-jag',  // RFC 8417: Identity and Delegation JWT
          'verified_email',                            // auth.md: email-verified identity
        ],
        credential_types_supported: ['id_jag', 'verified_email'],
        claim_uri: 'https://api.aivis.biz/agent/identity/claim',
      },

      anonymous: {
        credential_types_supported: ['anonymous'],
        claim_uri: 'https://api.aivis.biz/agent/identity/claim',
      },

      events_supported: [
        'https://schemas.workos.com/events/agent/auth/identity/assertion/revoked',  // RFC 8935: SET revocation
      ],
    },
  };

  res.json(authServerMetadata);
});

/**
 * Step 3: POST /agent/identity
 *
 * Agent registration endpoint.
 * Three registration methods:
 * 1. identity_assertion (ID-JAG from upstream IdP)
 * 2. service_auth (email-based sign-in)
 * 3. anonymous (unauth, optional later claim)
 *
 * Implementation status:
 * - identity_assertion: verifies ID-JAG JWT via JWKS (verifyAgentJwt); persists to DB
 * - service_auth: email-based, issues identity assertion JWT; persists to DB
 * - anonymous: issues claim ceremony (user_code + verification_uri); persists to DB
 * - Missing: JIT user provisioning on identity_assertion; email collision detection
 */
router.post('/agent/identity', async (req: Request, res: Response) => {
  const body = req.body || {};
  const registrationType = body.type as string | undefined;
  const idJag = body.id_jag as string | undefined;
  const email = body.email as string | undefined;

  // Validate registration type
  if (!['identity_assertion', 'service_auth', 'anonymous'].includes(registrationType || '')) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'type must be one of: identity_assertion, service_auth, anonymous',
    });
  }

  // Input length guards — prevent oversized inputs from reaching DB
  if (idJag && idJag.length > 8192) {
    return res.status(400).json({ error: 'invalid_request', error_description: 'id_jag exceeds maximum length' });
  }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return res.status(400).json({ error: 'invalid_request', error_description: 'email is invalid or exceeds maximum length' });
  }

  const pool = getPool();
  const registrationId = secureId('reg');

  try {
    // ── Identity Assertion Flow (ID-JAG from upstream IdP) ──
    if (registrationType === 'identity_assertion') {
      if (!idJag) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'id_jag JWT required for identity_assertion',
        });
      }

      let idJagClaims: AgentJwtClaims;
      try {
        idJagClaims = await verifyAgentJwt(idJag);
      } catch (verifyErr: any) {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: `id_jag verification failed: ${verifyErr.message}`,
          code: verifyErr.code || 'JWT_VERIFY_FAILED',
        });
      }

      const agentEmail = idJagClaims.email || email || `agent_${idJagClaims.sub}@idp.aivis.biz`;
      const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);

      // Check for email collision: another agent already verified with this email
      const { rows: existingRows } = await pool.query(
        `SELECT agent_id FROM agent_identities WHERE email = $1`,
        [agentEmail],
      );

      if (existingRows.length > 0) {
        // Email collision: initiate claim ceremony to verify ownership
        const claimToken = secureId('clm');
        const userCode = secureUserCode();

        await pool.query(
          `INSERT INTO agent_registrations (registration_id, registration_type, claim_token, user_code, agent_email, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [registrationId, 'identity_assertion', claimToken, userCode, agentEmail, expiresAt.toISOString()],
        );

        return res.status(401).json({
          error: 'interaction_required',
          error_description: 'Email already registered with another agent. Complete claim ceremony to verify ownership.',
          claim: {
            user_code: userCode,
            verification_uri: `https://auth.aivis.biz/claim?attempt_token=${claimToken}`,
            interval: 5,
            expires_in: 600,
          },
          claim_token: claimToken,
          claim_token_expires: expiresAt.toISOString(),
        });
      }

      // No collision: JIT-provision agent
      const agentId = secureId('agent');
      const now = new Date();

      await pool.query(
        `INSERT INTO agent_registrations (registration_id, registration_type, agent_id, agent_email, verified_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [registrationId, 'identity_assertion', agentId, agentEmail, now.toISOString(), expiresAt.toISOString()],
      );

      // Provision agent identity
      await pool.query(
        `INSERT INTO agent_identities (agent_id, email, verified_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (agent_id) DO NOTHING`,
        [agentId, agentEmail, now.toISOString()],
      ).catch((err: any) => console.error('[a2a] agent_identities insert error:', err?.message ?? err));

      // Issue identity_assertion (real signed JWT, HS256 with JWT_SECRET)
      const identityAssertionJwt = signIdentityAssertion(agentId, agentEmail, registrationId);
      const assertionExpires = new Date(Date.now() + ASSERTION_TTL_S * 1000);

      return res.json({
        registration_id: registrationId,
        registration_type: 'identity_assertion',
        agent_id: agentId,
        identity_assertion: identityAssertionJwt,
        assertion_expires: assertionExpires.toISOString(),
        scopes: ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'],
      });
    }

    // ── Service Auth Flow (Email-based sign-in) ──
    if (registrationType === 'service_auth') {
      if (!email) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'email required for service_auth',
        });
      }

      // Check for existing agent with this email
      const { rows: existingRows } = await pool.query(
        `SELECT agent_id FROM agent_identities WHERE email = $1`,
        [email],
      );

      const agentId = existingRows.length > 0
        ? existingRows[0].agent_id
        : secureId('agent');

      const claimToken = secureId('clm');
      const userCode = secureUserCode();
      const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);

      await pool.query(
        `INSERT INTO agent_registrations (registration_id, registration_type, claim_token, user_code, agent_id, agent_email, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [registrationId, 'service_auth', claimToken, userCode, agentId, email, expiresAt.toISOString()],
      );

      return res.json({
        registration_id: registrationId,
        registration_type: 'service_auth',
        claim_url: 'https://api.aivis.biz/agent/identity/claim',
        claim_token: claimToken,
        claim_token_expires: expiresAt.toISOString(),
        post_claim_scopes: ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'],
        claim: {
          user_code: userCode,
          expires_in: 600,
          verification_uri: `https://auth.aivis.biz/login?return_to=/claim?claim_attempt_token=${claimToken}`,
          interval: 5,
        },
      });
    }

    // ── Anonymous Flow (Unauthenticated, optional later claim) ──
    if (registrationType === 'anonymous') {
      const agentId = secureId('agent');
      const claimToken = secureId('clm');
      const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);

      await pool.query(
        `INSERT INTO agent_registrations (registration_id, registration_type, claim_token, agent_id, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [registrationId, 'anonymous', claimToken, agentId, expiresAt.toISOString()],
      );

      const anonScopes = ['audit:read', 'evidence:read', 'entity:read'];
      const anonPair = await issueTokenPair(agentId, anonScopes, pool).catch(() => null);

      return res.json({
        registration_id: registrationId,
        registration_type: 'anonymous',
        agent_id: agentId,
        access_token: anonPair?.access_token ?? null,
        refresh_token: anonPair?.refresh_token ?? null,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_MS / 1000,
        pre_claim_scopes: anonScopes,
        claim_url: 'https://api.aivis.biz/agent/identity/claim',
        claim_token: claimToken,
        claim_token_expires: expiresAt.toISOString(),
        post_claim_scopes: FULL_SCOPES,
      });
    }
  } catch (err: any) {
    console.error('[a2a] /agent/identity error:', err);
    return res.status(500).json({
      error: 'server_error',
      error_description: 'An internal error occurred during agent registration.',
    });
  }
});

/**
 * Step 4: POST /agent/identity/claim
 *
 * Claim ceremony endpoint. Agent polls this with claim_token and user_code.
 * Returns access_token when user has authenticated on verification_uri.
 *
 * Implements auth.md claim ceremony: agent polls at configured interval until
 * verification is complete or timeout expires.
 */
router.post('/agent/identity/claim', async (req: Request, res: Response) => {
  const body = req.body || {};
  const claimToken = body.claim_token as string | undefined;
  const userCode = body.user_code as string | undefined;
  const requestedScopes = parseScopeParam(body.scope);

  if (!claimToken || !userCode) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'claim_token and user_code are required',
    });
  }

  const pool = getPool();

  try {
    // Fetch registration record
    const { rows: regRows } = await pool.query(
      `SELECT registration_id, registration_type, agent_id, agent_email, user_email, verified_at, expires_at
         FROM agent_registrations
        WHERE claim_token = $1 AND user_code = $2`,
      [claimToken, userCode],
    );

    if (regRows.length === 0) {
      return res.status(401).json({
        error: 'invalid_grant',
        error_description: 'claim_token or user_code invalid or expired',
      });
    }

    const reg = regRows[0];
    const now = new Date();

    // Check expiration
    if (new Date(reg.expires_at as string) < now) {
      return res.status(401).json({
        error: 'expired_token',
        error_description: 'claim_token has expired',
      });
    }

    // If not yet verified (user hasn't completed verification_uri), return pending
    if (!reg.verified_at) {
      return res.status(400).json({
        error: 'authorization_pending',
        error_description: 'User has not yet completed verification on auth.aivis.biz',
      });
    }

    // User verified! Issue access + refresh token pair
    const agentId = reg.agent_id || secureId('agent');
    const resolvedScopes = resolveGrantedScopes(requestedScopes, FULL_SCOPES, FULL_SCOPES);
    if (!resolvedScopes.ok) {
      return res.status(400).json({
        error: 'invalid_scope',
        error_description: `Unsupported scope(s): ${resolvedScopes.invalid.join(', ')}`,
      });
    }

    const tokenPair = await issueTokenPair(agentId, resolvedScopes.scopes, pool);

    // Create agent identity if not exists
    if (reg.user_email) {
      await pool.query(
        `INSERT INTO agent_identities (agent_id, email, verified_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (agent_id) DO UPDATE SET email = $2, updated_at = NOW()`,
        [agentId, reg.user_email, now.toISOString()],
      ).catch(() => undefined);
    }

    // Mark registration as verified
    await pool.query(
      `UPDATE agent_registrations SET verified_at = $1, agent_id = $2 WHERE claim_token = $3`,
      [now.toISOString(), agentId, claimToken],
    );

    return res.json({
      access_token: tokenPair.access_token,
      refresh_token: tokenPair.refresh_token,
      token_type: 'Bearer',
      expires_in: tokenPair.expires_in,
      scope: resolvedScopes.scopes.join(' '),
      agent_id: agentId,
    });
  } catch (err: any) {
    console.error('[a2a] /agent/identity/claim error:', err);
    return res.status(500).json({
      error: 'server_error',
      error_description: 'An internal error occurred during claim verification.',
    });
  }
});

/**
 * Step 5: POST /oauth2/token
 *
 * Token endpoint. Implements two grant types:
 * 1. JWT-Bearer (RFC 7523): exchange ID-JAG JWT for access_token
 * 2. Claim Grant (auth.md): exchange claim_token for access_token (alias for /agent/identity/claim)
 */
router.post('/oauth2/token', async (req: Request, res: Response) => {
  const body = req.body || {};
  const grantType = body.grant_type as string | undefined;
  const requestedScopes = parseScopeParam(body.scope);

  if (!grantType) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'grant_type is required',
    });
  }

  // JWT-Bearer Grant (RFC 7523)
  if (grantType === 'urn:ietf:params:oauth:grant-type:jwt-bearer') {
    const assertion = body.assertion as string | undefined;
    if (!assertion) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'assertion (ID-JAG JWT) is required',
      });
    }

    // Real JWT-bearer verification: signature, aud, iss, exp
    let bearerClaims: AgentJwtClaims;
    try {
      bearerClaims = await verifyAgentJwt(assertion);
    } catch (verifyErr: any) {
      return res.status(401).json({
        error: 'invalid_client',
        error_description: `assertion verification failed: ${verifyErr.message}`,
        code: verifyErr.code || 'JWT_VERIFY_FAILED',
      });
    }

    const agentId = bearerClaims.agent_id || bearerClaims.sub;
    const pool = getPool();
    const resolvedScopes = resolveGrantedScopes(requestedScopes, FULL_SCOPES, DEFAULT_BEARER_SCOPES);
    if (!resolvedScopes.ok) {
      return res.status(400).json({
        error: 'invalid_scope',
        error_description: `Unsupported scope(s): ${resolvedScopes.invalid.join(', ')}`,
      });
    }

    const tokenPair = await issueTokenPair(agentId, resolvedScopes.scopes, pool).catch(() => null);
    if (!tokenPair) {
      return res.status(500).json({ error: 'server_error', error_description: 'Token issuance failed' });
    }

    return res.json({
      access_token: tokenPair.access_token,
      refresh_token: tokenPair.refresh_token,
      token_type: 'Bearer',
      expires_in: tokenPair.expires_in,
      scope: resolvedScopes.scopes.join(' '),
      agent_id: agentId,
    });
  }

  // Claim Grant (auth.md) — handle inline; 307 redirect loses POST body
  if (grantType === 'urn:workos:agent-auth:grant-type:claim') {
    const claimToken = body.claim_token as string | undefined;
    const userCode = body.user_code as string | undefined;
    if (!claimToken || !userCode) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'claim_token and user_code are required',
      });
    }

    const pool = getPool();
    try {
      const { rows: regRows } = await pool.query(
        `SELECT registration_id, agent_id, user_email, verified_at, expires_at
           FROM agent_registrations
          WHERE claim_token = $1 AND user_code = $2`,
        [claimToken, userCode],
      );
      if (regRows.length === 0) {
        return res.status(401).json({ error: 'invalid_grant', error_description: 'claim_token or user_code invalid or expired' });
      }
      const reg = regRows[0];
      const now = new Date();
      if (new Date(reg.expires_at as string) < now) {
        return res.status(401).json({ error: 'expired_token', error_description: 'claim_token has expired' });
      }
      if (!reg.verified_at) {
        return res.status(400).json({ error: 'authorization_pending', error_description: 'User has not yet completed verification on auth.aivis.biz' });
      }
      const agentId = reg.agent_id || secureId('agent');
      const resolvedScopes = resolveGrantedScopes(requestedScopes, FULL_SCOPES, DEFAULT_BEARER_SCOPES);
      if (!resolvedScopes.ok) {
        return res.status(400).json({
          error: 'invalid_scope',
          error_description: `Unsupported scope(s): ${resolvedScopes.invalid.join(', ')}`,
        });
      }

      const tokenPair = await issueTokenPair(agentId, resolvedScopes.scopes, pool);
      await pool.query(
        `UPDATE agent_registrations SET verified_at = $1, agent_id = $2 WHERE claim_token = $3`,
        [now.toISOString(), agentId, claimToken],
      );
      return res.json({
        access_token: tokenPair.access_token,
        refresh_token: tokenPair.refresh_token,
        token_type: 'Bearer',
        expires_in: tokenPair.expires_in,
        scope: resolvedScopes.scopes.join(' '),
        agent_id: agentId,
      });
    } catch (err: any) {
      console.error('[a2a] /oauth2/token claim grant error:', err);
      return res.status(500).json({ error: 'server_error', error_description: 'An internal error occurred during claim grant.' });
    }
  }

  // Refresh Token Grant (RFC 6749 §6) — rotate both tokens on use
  if (grantType === 'refresh_token') {
    const rawRefresh = body.refresh_token as string | undefined;
    if (!rawRefresh) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'refresh_token is required' });
    }

    const pool = getPool();
    const refreshHash = hashToken(rawRefresh);
    const now = new Date();

    let row: { agent_id: string; scopes: string[]; expires_at: string; revoked_at: string | null; used_at: string | null } | undefined;
    try {
      const { rows } = await pool.query(
        `SELECT agent_id, scopes, expires_at, revoked_at, used_at
           FROM agent_refresh_tokens
          WHERE token_hash = $1`,
        [refreshHash],
      );
      row = rows[0];
    } catch (err: any) {
      console.error('[a2a] refresh_token lookup error:', err?.message);
      return res.status(500).json({ error: 'server_error', error_description: 'Token lookup failed' });
    }

    if (!row) {
      return res.status(401).json({ error: 'invalid_grant', error_description: 'refresh_token not found or already rotated' });
    }
    if (row.revoked_at) {
      return res.status(401).json({ error: 'invalid_grant', error_description: 'refresh_token has been revoked' });
    }
    if (row.used_at) {
      // Replay detection: token already used — revoke all tokens for this agent (compromise signal)
      await pool.query(`UPDATE agent_tokens SET revoked_at = NOW() WHERE agent_id = $1 AND revoked_at IS NULL`, [row.agent_id]).catch(() => undefined);
      await pool.query(`UPDATE agent_refresh_tokens SET revoked_at = NOW() WHERE agent_id = $1 AND revoked_at IS NULL`, [row.agent_id]).catch(() => undefined);
      return res.status(401).json({ error: 'invalid_grant', error_description: 'refresh_token already used — all tokens revoked (replay detected)' });
    }
    if (new Date(row.expires_at) < now) {
      return res.status(401).json({ error: 'invalid_grant', error_description: 'refresh_token has expired' });
    }

    // Mark old refresh token used (rotation — one-time use)
    await pool.query(
      `UPDATE agent_refresh_tokens SET used_at = $1 WHERE token_hash = $2`,
      [now.toISOString(), refreshHash],
    );

    // Issue fresh pair
    const refreshAllowedScopes = Array.isArray(row.scopes) ? row.scopes : FULL_SCOPES;
    const resolvedScopes = resolveGrantedScopes(requestedScopes, refreshAllowedScopes, refreshAllowedScopes);
    if (!resolvedScopes.ok) {
      return res.status(400).json({
        error: 'invalid_scope',
        error_description: `Unsupported scope(s): ${resolvedScopes.invalid.join(', ')}`,
      });
    }

    const tokenPair = await issueTokenPair(row.agent_id, resolvedScopes.scopes, pool).catch(() => null);
    if (!tokenPair) {
      return res.status(500).json({ error: 'server_error', error_description: 'Token issuance failed' });
    }

    return res.json({
      access_token: tokenPair.access_token,
      refresh_token: tokenPair.refresh_token,
      token_type: 'Bearer',
      expires_in: tokenPair.expires_in,
      scope: resolvedScopes.scopes.join(' '),
      agent_id: row.agent_id,
    });
  }

  return res.status(400).json({
    error: 'unsupported_grant_type',
    error_description: `grant_type '${grantType}' is not supported`,
  });
});

/**
 * Step 6: POST /oauth2/revoke
 *
 * Token revocation endpoint (RFC 7009).
 * Agent sends access_token to revoke it.
 * Returns 200 OK per RFC 7009 (always succeeds, even if token not found).
 */
router.post('/oauth2/revoke', async (req: Request, res: Response) => {
  const body = req.body || {};
  const token = body.token as string | undefined;

  if (!token) {
    return res.status(200).json({}); // RFC 7009: return 200 even if token missing
  }

  const pool = getPool();

  try {
    const tokenHash = hashToken(token);
    const now = new Date();

    // Revoke access token and any matching refresh token (RFC 7009 — always 200)
    await Promise.all([
      pool.query(`UPDATE agent_tokens SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`, [now.toISOString(), tokenHash]),
      pool.query(`UPDATE agent_refresh_tokens SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`, [now.toISOString(), tokenHash]),
    ]);

    return res.status(200).json({});
  } catch {
    return res.status(200).json({});
  }
});

/**
 * Step 7: POST /agent/event/notify
 *
 * Security Event Token (RFC 8935) push delivery endpoint.
 * Agents push revocation and other security events here.
 * Returns 202 Accepted per RFC 8935.
 */
router.post('/agent/event/notify', async (req: Request, res: Response) => {
  // RFC 8935 push delivery requires caller to authenticate via Bearer token.
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!bearerToken) {
    return res.status(401).json({ error: 'unauthorized', error_description: 'Bearer token required' });
  }
  const callerHash = hashToken(bearerToken);
  const pool = getPool();
  const tokenRow = await pool.query(
    `SELECT agent_id FROM agent_tokens WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
    [callerHash],
  ).catch(() => null);
  if (!tokenRow || tokenRow.rows.length === 0) {
    return res.status(401).json({ error: 'unauthorized', error_description: 'Invalid or expired token' });
  }
  const callerAgentId = (tokenRow.rows[0] as { agent_id: string }).agent_id;

  const body = req.body || {};

  // RFC 8935 requires these fields
  const iss = body.iss as string | undefined;
  const sub = body.sub as string | undefined;
  const aud = body.aud as string | undefined;
  const iat = body.iat as number | undefined;
  const events = body.events as Record<string, unknown> | undefined;

  if (!iss || !sub || !iat || !events) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'SET requires iss, sub, iat, and events',
    });
  }

  // Agents may only post events about themselves.
  if (sub !== callerAgentId) {
    return res.status(403).json({ error: 'forbidden', error_description: 'sub must match authenticated agent_id' });
  }

  try {
    // Store SET event
    await pool.query(
      `INSERT INTO set_events (agent_id, event_type, iss, sub, aud, event_timestamp, events)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [sub, 'revoked', iss, sub, aud || null, iat, JSON.stringify(events)],
    ).catch(() => undefined); // Best-effort

    // Handle revocation events
    for (const [eventType, eventData] of Object.entries(events)) {
      if (eventType === 'https://schemas.workos.com/events/agent/auth/identity/assertion/revoked') {
        // Revoke tokens for this agent
        await pool.query(
          `UPDATE agent_tokens SET revoked_at = NOW() WHERE agent_id = $1 AND revoked_at IS NULL`,
          [sub],
        ).catch(() => undefined);
      }
    }

    return res.status(202).json({}); // 202 Accepted per RFC 8935
  } catch (err: any) {
    return res.status(202).json({}); // Still accept event on error
  }
});

// ─── Helper Functions ────────────────────────────────────────────────────────

function generateSecureToken(): string {
  return randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const FULL_SCOPES = ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'];
const DEFAULT_BEARER_SCOPES = ['audit:read', 'evidence:read', 'entity:read'];

function parseScopeParam(scopeParam: unknown): string[] | null {
  if (scopeParam === undefined || scopeParam === null) return null;
  const normalized = String(scopeParam).trim();
  if (!normalized) return null;
  return Array.from(new Set(normalized.split(/\s+/).filter(Boolean)));
}

function resolveGrantedScopes(
  requestedScopes: string[] | null,
  allowedScopes: string[],
  defaultScopes: string[],
):
  | { ok: true; scopes: string[] }
  | { ok: false; invalid: string[] } {
  if (!requestedScopes || requestedScopes.length === 0) {
    return { ok: true, scopes: defaultScopes };
  }

  const allowed = new Set(allowedScopes);
  const invalid = requestedScopes.filter((scope) => !allowed.has(scope));
  if (invalid.length > 0) {
    return { ok: false, invalid };
  }

  return { ok: true, scopes: requestedScopes };
}

/**
 * Issue an access token + refresh token pair, persisting both to the DB.
 * Returns the plain-text tokens for delivery to the agent.
 * Refresh token rotates on each use — never store plain-text tokens.
 */
async function issueTokenPair(
  agentId: string,
  scopes: string[],
  pool: import('pg').Pool,
): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
  const accessToken = generateSecureToken();
  const refreshToken = generateSecureToken();
  const accessHash = hashToken(accessToken);
  const refreshHash = hashToken(refreshToken);
  const accessExpires = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
  const refreshExpires = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await pool.query(
    `INSERT INTO agent_tokens (token_hash, agent_id, scopes, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [accessHash, agentId, scopes, accessExpires.toISOString()],
  );

  await pool.query(
    `INSERT INTO agent_refresh_tokens (token_hash, agent_id, scopes, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [refreshHash, agentId, scopes, refreshExpires.toISOString()],
  );

  return { access_token: accessToken, refresh_token: refreshToken, expires_in: ACCESS_TOKEN_TTL_MS / 1000 };
}

export default router;
