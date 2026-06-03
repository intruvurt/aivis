// server/src/services/publishingCredentialService.ts
//
// Stores and retrieves encrypted OAuth tokens for the Agent Crew publishing pipeline.
// Tokens are encrypted at rest with AES-256-GCM using PUBLISHING_CREDENTIAL_KEY
// (falls back to PUBLIC_REPORT_SIGNING_SECRET).  The raw token is NEVER returned to
// the client; the public-safe shape exposes only { platform, scopes, expires_at }.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getPool } from './postgresql.js';

// ── Key derivation ────────────────────────────────────────────────────────────
function getCredentialKey(): Buffer {
  const secret =
    process.env.PUBLISHING_CREDENTIAL_KEY ||
    process.env.PUBLIC_REPORT_SIGNING_SECRET ||
    process.env.JWT_SECRET ||
    '';
  if (!secret) {
    throw new Error('[publishingCredentialService] Missing PUBLISHING_CREDENTIAL_KEY env var');
  }
  return createHash('sha256').update(secret).digest();
}

// ── AES-256-GCM helpers ───────────────────────────────────────────────────────
function encryptToken(plaintext: string): Buffer {
  const key = getCredentialKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Wire format: iv(12) | tag(16) | ciphertext
  return Buffer.concat([iv, tag, ciphertext]);
}

function decryptToken(blob: Buffer): string {
  if (blob.length < 29) throw new Error('[publishingCredentialService] Invalid token blob length');
  const key = getCredentialKey();
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const ciphertext = blob.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

// ── Types ─────────────────────────────────────────────────────────────────────
export type SupportedPlatform = 'reddit' | 'linkedin' | 'devto' | 'medium' | 'twitter' | 'bluesky';

export interface CredentialInput {
  accessToken: string;
  refreshToken?: string;
  scopes: string[];
  expiresAt?: Date;
}

export interface CredentialPublicView {
  platform: SupportedPlatform;
  scopes: string[];
  expires_at: Date | null;
  connected: boolean;
  connected_at: Date;
}

// ── Store ─────────────────────────────────────────────────────────────────────
export async function storeCredential(
  userId: string,
  workspaceId: string | null,
  platform: SupportedPlatform,
  input: CredentialInput,
): Promise<void> {
  const pool = getPool();
  const tokenPayload = JSON.stringify({
    accessToken: input.accessToken,
    refreshToken: input.refreshToken ?? null,
  });
  const encrypted = encryptToken(tokenPayload);

  await pool.query(
    `INSERT INTO publishing_credentials
       (user_id, workspace_id, platform, encrypted_token, scopes, expires_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id, platform) DO UPDATE
       SET encrypted_token = EXCLUDED.encrypted_token,
           workspace_id    = EXCLUDED.workspace_id,
           scopes          = EXCLUDED.scopes,
           expires_at      = EXCLUDED.expires_at,
           updated_at      = NOW()`,
    [userId, workspaceId, platform, encrypted, input.scopes, input.expiresAt ?? null],
  );
}

// ── Retrieve raw token (server-side only , never expose to clients) ────────────
export async function getDecryptedCredential(
  userId: string,
  platform: SupportedPlatform,
): Promise<{ accessToken: string; refreshToken: string | null } | null> {
  const pool = getPool();
  const { rows } = await pool.query<{ encrypted_token: Buffer }>(
    `SELECT encrypted_token FROM publishing_credentials
     WHERE user_id = $1 AND platform = $2 LIMIT 1`,
    [userId, platform],
  );
  if (!rows[0]) return null;

  try {
    const raw = JSON.parse(decryptToken(rows[0].encrypted_token)) as {
      accessToken: string;
      refreshToken?: string | null;
    };
    return { accessToken: raw.accessToken, refreshToken: raw.refreshToken ?? null };
  } catch {
    return null;
  }
}

// ── List credentials (public view only) ──────────────────────────────────────
export async function listCredentials(userId: string): Promise<CredentialPublicView[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    platform: SupportedPlatform;
    scopes: string[];
    expires_at: Date | null;
    created_at: Date;
  }>(
    `SELECT platform, scopes, expires_at, created_at
     FROM publishing_credentials
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    platform: r.platform,
    scopes: r.scopes ?? [],
    expires_at: r.expires_at,
    connected: true,
    connected_at: r.created_at,
  }));
}

// ── Revoke ────────────────────────────────────────────────────────────────────
export async function revokeCredential(userId: string, platform: SupportedPlatform): Promise<boolean> {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `DELETE FROM publishing_credentials WHERE user_id = $1 AND platform = $2`,
    [userId, platform],
  );
  return (rowCount ?? 0) > 0;
}
