import "dotenv/config";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";

export type UserTokenPayload = {
  userId: string;
  tier: string;
  iat?: number;
  exp?: number;
};

export type RefreshTokenPayload = {
  userId: string;
  tier: string;
  typ: 'refresh';
  sid: string;
  jti: string;
  iat?: number;
  exp?: number;
};

type JwtVerifyResult = string | Record<string, unknown>;

const JWT_SECRET = process.env.JWT_SECRET?.trim();
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET missing - set JWT_SECRET in your .env file (DO NOT use VITE_JWT_SECRET)");
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

function asUserTokenPayload(decoded: unknown): UserTokenPayload {
  if (!isObject(decoded)) throw new Error("Invalid JWT payload");

  const userId = typeof decoded.userId === "string" ? decoded.userId : "";
  const tier = typeof decoded.tier === "string" ? decoded.tier : "";

  if (!userId || !tier) {
    throw new Error("JWT payload missing required fields");
  }

  const iat = typeof decoded.iat === "number" ? decoded.iat : undefined;
  const exp = typeof decoded.exp === "number" ? decoded.exp : undefined;

  return { userId, tier, iat, exp };
}

function asRefreshTokenPayload(decoded: unknown): RefreshTokenPayload {
  if (!isObject(decoded)) throw new Error('Invalid refresh JWT payload');

  const userId = typeof decoded.userId === 'string' ? decoded.userId : '';
  const tier = typeof decoded.tier === 'string' ? decoded.tier : '';
  const typ = typeof decoded.typ === 'string' ? decoded.typ : '';
  const sid = typeof decoded.sid === 'string' ? decoded.sid : '';
  const jti = typeof decoded.jti === 'string' ? decoded.jti : '';

  if (!userId || !tier || typ !== 'refresh' || !sid || !jti) {
    throw new Error('Refresh JWT payload missing required fields');
  }

  const iat = typeof decoded.iat === 'number' ? decoded.iat : undefined;
  const exp = typeof decoded.exp === 'number' ? decoded.exp : undefined;

  return { userId, tier, typ: 'refresh', sid, jti, iat, exp };
}

export function signUserToken(payload: Pick<UserTokenPayload, "userId" | "tier">): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

export function signRefreshToken(payload: {
  userId: string;
  tier: string;
  sid: string;
  jti?: string;
}): string {
  const jti = payload.jti || crypto.randomUUID();
  return jwt.sign(
    {
      userId: payload.userId,
      tier: payload.tier,
      typ: 'refresh',
      sid: payload.sid,
      jti,
    },
    JWT_SECRET,
    { expiresIn: '7d' },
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
