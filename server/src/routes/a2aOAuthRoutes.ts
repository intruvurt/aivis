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
import { getPool } from '../services/postgresql.js';
import type { PoolClient } from 'pg';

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
    ],

    // Agent Authentication Profile (auth.md)
    agent_auth: {
      skill: 'https://aivis.biz/auth.md',
      identity_endpoint: 'https://api.aivis.biz/agent/identity',
      claim_endpoint: 'https://api.aivis.biz/agent/identity/claim',
      events_endpoint: 'https://api.aivis.biz/agent/event/notify',

      identity_types_supported: [
        'identity_assertion',  // ID-JAG: user identity from upstream IdP
        'service_auth',        // Email-based: user signs in at AiVIS
        'anonymous',           // Unauthenticated: later claim ceremony binds user
      ],

      identity_assertion: {
        assertion_types_supported: [
          'urn:ietf:params:oauth:token-type:id-jag',  // RFC 8417: Identity and Delegation JWT
        ],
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
 * STUB: Returns placeholder registration_id. Full implementation requires:
 * - ID-JAG JWT signature verification + trust list
 * - User JIT-provisioning or email collision detection
 * - Claim ceremony materialization (user_code, verification_uri)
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

  const pool = getPool();
  const registrationId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  try {
    // ── Identity Assertion Flow (ID-JAG from upstream IdP) ──
    if (registrationType === 'identity_assertion') {
      if (!idJag) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'id_jag JWT required for identity_assertion',
        });
      }

      // TODO: Verify ID-JAG JWT signature, check aud/iss/exp/sub
      // For now, stub: extract email from JWT claims (normally decoded after sig verification)
      // In production: verify against trust list of IdPs

      const agentEmail = email || `agent_${Date.now()}@idp.example.com`;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      // Check for email collision: another agent already verified with this email
      const { rows: existingRows } = await pool.query(
        `SELECT agent_id FROM agent_identities WHERE email = $1`,
        [agentEmail],
      );

      if (existingRows.length > 0) {
        // Email collision: initiate claim ceremony to verify ownership
        const claimToken = `clm_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const userCode = Math.random().toString(36).slice(2, 8).toUpperCase();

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
      const agentId = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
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
      ).catch(() => undefined);

      // Issue identity_assertion (signed JWT)
      const identityAssertionJwt = `eyJ...${registrationId}...` as any; // TODO: Sign JWT with service key
      const assertionExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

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
        : `agent_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

      const claimToken = `clm_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const userCode = Math.random().toString(36).slice(2, 8).toUpperCase();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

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
      const agentId = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const claimToken = `clm_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await pool.query(
        `INSERT INTO agent_registrations (registration_id, registration_type, claim_token, agent_id, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [registrationId, 'anonymous', claimToken, agentId, expiresAt.toISOString()],
      );

      const anonToken = generateSecureToken();
      const tokenHash = hashToken(anonToken);

      // Issue temporary anonymous token with limited scopes
      await pool.query(
        `INSERT INTO agent_tokens (token_hash, agent_id, scopes, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [tokenHash, agentId, ['audit:read', 'evidence:read', 'entity:read'], expiresAt.toISOString()],
      ).catch(() => undefined);

      return res.json({
        registration_id: registrationId,
        registration_type: 'anonymous',
        agent_id: agentId,
        access_token: anonToken,
        token_type: 'Bearer',
        expires_in: 86400,
        pre_claim_scopes: ['audit:read', 'evidence:read', 'entity:read'],
        claim_url: 'https://api.aivis.biz/agent/identity/claim',
        claim_token: claimToken,
        claim_token_expires: expiresAt.toISOString(),
        post_claim_scopes: ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'],
      });
    }
  } catch (err: any) {
    return res.status(500).json({
      error: 'server_error',
      error_description: (err as Error).message,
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

    // User verified! Generate access token
    const agentId = reg.agent_id || `agent_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const accessToken = generateSecureToken();
    const tokenHash = hashToken(accessToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Store token
    await pool.query(
      `INSERT INTO agent_tokens (token_hash, agent_id, scopes, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, agentId, ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'], expiresAt.toISOString()],
    );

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
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 86400, // 24 hours in seconds
      scope: 'audit:read audit:write evidence:read entity:read entity:write',
      agent_id: agentId,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'server_error',
      error_description: (err as Error).message,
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

    // TODO: Verify JWT signature, check aud/iss/exp claims
    // For now, stub implementation accepts and issues token
    const agentId = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const accessToken = generateSecureToken();
    const tokenHash = hashToken(accessToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const pool = getPool();
    await pool.query(
      `INSERT INTO agent_tokens (token_hash, agent_id, scopes, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, agentId, ['audit:read', 'audit:write', 'evidence:read', 'entity:read', 'entity:write'], expiresAt.toISOString()],
    ).catch(() => undefined);

    return res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 86400,
      scope: 'audit:read audit:write evidence:read entity:read entity:write',
      agent_id: agentId,
    });
  }

  // Claim Grant (auth.md)
  if (grantType === 'urn:workos:agent-auth:grant-type:claim') {
    const claimToken = body.claim_token as string | undefined;
    const userCode = body.user_code as string | undefined;
    if (!claimToken || !userCode) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'claim_token and user_code are required',
      });
    }

    // Delegate to claim ceremony endpoint
    return res.redirect(307, `/agent/identity/claim`);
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

    // Mark token as revoked
    await pool.query(
      `UPDATE agent_tokens SET revoked_at = $1 WHERE token_hash = $2`,
      [now.toISOString(), tokenHash],
    );

    return res.status(200).json({}); // RFC 7009: 200 OK with empty body
  } catch (err: any) {
    return res.status(200).json({}); // RFC 7009: still return 200 on error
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

  const pool = getPool();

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
  // Generate a 256-bit random token (43 chars in base64url)
  const { randomBytes } = require('crypto');
  return randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
  const { createHash } = require('crypto');
  return createHash('sha256').update(token).digest('hex');
}

export default router;
