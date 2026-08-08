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

const router = Router();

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
