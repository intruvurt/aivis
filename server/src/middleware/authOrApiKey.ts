/**
 * authRequiredOrApiKey — accepts either a normal user session (JWT bearer or
 * session cookie, via authRequired) or an `avis_` API key.
 *
 * Used by thin clients that cannot hold a browser session: the @aivisguru/cli
 * package and the Chrome extension. Session cookies are httpOnly and access
 * JWTs live ~15 minutes, so those clients need a long-lived API key.
 *
 * On the API-key path req.user is populated from the DB user row, the same
 * shape authRequired sets, so route handlers do not need to branch.
 */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { authRequired } from './authRequired.js';
import { validateApiKey } from '../services/apiKeyService.js';
import { getUserById } from '../models/User.js';

const API_KEY_BEARER = /^Bearer\s+(avis_\S+)\s*$/i;

export function authRequiredOrApiKey(requiredScope?: string): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const match = API_KEY_BEARER.exec(String(req.headers.authorization || '').trim());
    if (!match) return authRequired(req, res, next);

    try {
      const result = await validateApiKey(match[1]);
      if (!result.ok) {
        if (result.reason === 'tier_blocked') {
          return res.status(403).json({
            error: 'Your plan does not include API access. Upgrade to Alignment or higher.',
            code: 'FEATURE_LOCKED',
          });
        }
        if (result.reason === 'expired') {
          return res.status(401).json({ error: 'API key expired', code: 'API_KEY_EXPIRED' });
        }
        return res.status(401).json({ error: 'Invalid API key', code: 'INVALID_API_KEY' });
      }

      const scopes: string[] = Array.isArray(result.scopes) ? result.scopes : [];
      if (requiredScope && !scopes.includes(requiredScope)) {
        return res.status(403).json({
          error: `API key missing required scope: ${requiredScope}`,
          code: 'INSUFFICIENT_SCOPE',
        });
      }

      const user = await getUserById(String(result.userId));
      if (!user) {
        return res.status(401).json({ error: 'Invalid API key', code: 'INVALID_API_KEY' });
      }

      (req as any).user = { ...user, tier: result.tier };
      (req as any).userId = user.id;
      (req as any).tier = result.tier;
      (req as any).apiKeyId = result.keyId;
      (req as any).apiScopes = scopes;
      if (result.workspaceId) (req as any).workspace = { id: String(result.workspaceId) };
      return next();
    } catch {
      return res.status(500).json({ error: 'Authentication failed', code: 'AUTH_ERROR' });
    }
  };
}
