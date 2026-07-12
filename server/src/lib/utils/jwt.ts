import "dotenv/config";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";

export type UserTokenPayload = {
  sub: string;
  userId: string;
  email?: string;
  tier: string;
  typ: 'access';
  family?: string;
  jti: string;
  iat?: number;
  exp?: number;
};

export type RefreshTokenPayload = {
  sub: string;
  userId: string;
  email?: string;
  tier: string;
  typ: 'refresh';
  sid: string;
  family?: string;
  jti: string;
  iat?: number;
  exp?: number;
};

type JwtVerifyResult = string | Record<string, unknown>;

// Allow a test-friendly default to avoid hard failure during unit tests.
let JWT_SECRET = process.env.JWT_SECRET?.trim();
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'test') {
    // Keep this predictable for tests; avoid exposing in production.
    JWT_SECRET = 'aivis-local-test-jwt-secret';
    // Ensure other modules reading process.env see the value too.
    process.env.JWT_SECRET = JWT_SECRET;
  } else {
    throw new Error("JWT_SECRET missing - set JWT_SECRET in your .env file (DO NOT use VITE_JWT_SECRET)");
  }
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

function asUserTokenPayload(decoded: unknown): UserTokenPayload {
  if (!isObject(decoded)) throw new Error("Invalid JWT payload");

  const sub = typeof decoded.sub === 'string' ? decoded.sub : '';
  const userId = typeof decoded.userId === "string" ? decoded.userId : sub;
  const email = typeof decoded.email === 'string' ? decoded.email : undefined;
  const tier = typeof decoded.tier === "string" ? decoded.tier : "";
  const typ = typeof decoded.typ === 'string' ? decoded.typ : 'access';
  const family = typeof decoded.family === 'string' ? decoded.family : undefined;
  const jti = typeof decoded.jti === 'string' ? decoded.jti : '';

  if (!userId || !tier || !jti || typ !== 'access') {
    throw new Error("JWT payload missing required fields");
  }

  const iat = typeof decoded.iat === "number" ? decoded.iat : undefined;
  const exp = typeof decoded.exp === "number" ? decoded.exp : undefined;

  return { sub: userId, userId, email, tier, typ: 'access', family, jti, iat, exp };
}

function asRefreshTokenPayload(decoded: unknown): RefreshTokenPayload {
  if (!isObject(decoded)) throw new Error('Invalid refresh JWT payload');

  const sub = typeof decoded.sub === 'string' ? decoded.sub : '';
  const userId = typeof decoded.userId === 'string' ? decoded.userId : sub;
  const email = typeof decoded.email === 'string' ? decoded.email : undefined;
  const tier = typeof decoded.tier === 'string' ? decoded.tier : '';
  const typ = typeof decoded.typ === 'string' ? decoded.typ : '';
  const sid = typeof decoded.sid === 'string' ? decoded.sid : '';
  const family = typeof decoded.family === 'string' ? decoded.family : undefined;
  const jti = typeof decoded.jti === 'string' ? decoded.jti : '';

  if (!userId || !tier || typ !== 'refresh' || !sid || !jti) {
    throw new Error('Refresh JWT payload missing required fields');
  }

  const iat = typeof decoded.iat === 'number' ? decoded.iat : undefined;
  const exp = typeof decoded.exp === 'number' ? decoded.exp : undefined;

  return { sub: userId, userId, email, tier, typ: 'refresh', sid, family, jti, iat, exp };
}

export function signUserToken(payload: Pick<UserTokenPayload, 'userId' | 'tier'> & {
  email?: string;
  family?: string;
  jti?: string;
}): string {
  const jti = payload.jti || crypto.randomUUID();
  return jwt.sign(
    {
      sub: payload.userId,
      userId: payload.userId,
      email: payload.email,
      tier: payload.tier,
      typ: 'access',
      family: payload.family,
      jti,
    },
    JWT_SECRET,
    { expiresIn: process.env.ACCESS_TOKEN_TTL || '15m' },
  );
}

export function signRefreshToken(payload: {
  userId: string;
  tier: string;
  email?: string;
  sid: string;
  family?: string;
  jti?: string;
}): string {
  const jti = payload.jti || crypto.randomUUID();
  return jwt.sign(
    {
      sub: payload.userId,
      userId: payload.userId,
      email: payload.email,
      tier: payload.tier,
      typ: 'refresh',
      sid: payload.sid,
      family: payload.family,
      jti,
    },
    JWT_SECRET,
    { expiresIn: process.env.REFRESH_TOKEN_TTL || '30d' },
  );
}

export function verifyUserToken(token: string): UserTokenPayload {
  const decoded: JwtVerifyResult = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof decoded === "string") throw new Error("Invalid JWT payload");
  return asUserTokenPayload(decoded);
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded: JwtVerifyResult = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof decoded === 'string') throw new Error('Invalid refresh JWT payload');
  return asRefreshTokenPayload(decoded);
}

export function decodeUserToken(token: string): UserTokenPayload | null {
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded === "string") return null;

  try {
    return asUserTokenPayload(decoded);
  } catch {
    return null;
  }
}
