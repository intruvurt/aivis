import type { Request, Response, NextFunction } from 'express';
import { getCsrfCookieToken, getSessionCookieToken } from '../lib/authSession.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function hasBearerAuth(req: Request): boolean {
  const header = String(req.headers.authorization || '').trim();
  return /^Bearer\s+/i.test(header);
}

export function csrfSessionGuard(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(String(req.method || '').toUpperCase())) {
    next();
    return;
  }

  if (hasBearerAuth(req)) {
    next();
    return;
  }

  const sessionToken = getSessionCookieToken(req);
  if (!sessionToken) {
    next();
    return;
  }

  const csrfCookie = getCsrfCookieToken(req);
  const csrfHeader = String(req.headers['x-csrf-token'] || '').trim();
  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    res.status(403).json({
      error: 'CSRF token missing or invalid',
      code: 'CSRF_INVALID',
    });
    return;
  }

  next();
}
