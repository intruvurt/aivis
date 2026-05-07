import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getPool } from './postgresql.js';

type KgKeyRow = {
  encrypted_key: string;
  key_hint: string;
  updated_at: string;
  is_active: boolean;
};

let ensureSchemaPromise: Promise<void> | null = null;

function getEncryptionSecret(): string {
  const candidate =
    process.env.KG_TOKEN_ENCRYPTION_KEY ||
    process.env.APP_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    '';

  if (!candidate && process.env.NODE_ENV === 'production') {
    throw new Error('KG key encryption requires KG_TOKEN_ENCRYPTION_KEY, APP_ENCRYPTION_KEY, or JWT_SECRET');
  }

  return candidate || 'aivis-kg-dev-only-secret';
}

function deriveKey(): Buffer {
  return createHash('sha256').update(getEncryptionSecret()).digest();
}

function encryptSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':');
}

function decryptSecret(stored: string): string {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid KG key format');
  }
  const [ivHex, authTagHex, encryptedHex] = parts;
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function buildKeyHint(value: string): string {
  const normalized = String(value || '').trim();
  if (normalized.length <= 8) return '****';
  return `${normalized.slice(0, 4)}****${normalized.slice(-4)}`;
}

async function ensureSchema(): Promise<void> {
  if (ensureSchemaPromise) {
    await ensureSchemaPromise;
    return;
  }

  ensureSchemaPromise = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_kg_keys (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        encrypted_key TEXT NOT NULL,
        key_hint VARCHAR(40) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query('CREATE INDEX IF NOT EXISTS idx_user_kg_keys_active ON user_kg_keys(is_active)');
  })();

  try {
    await ensureSchemaPromise;
  } catch (err) {
    ensureSchemaPromise = null;
    throw err;
  }
}

function isMissingKgSchemaError(err: unknown): boolean {
  const code = String((err as any)?.code || '');
  if (code === '42P01' || code === '42703') return true;
  const message = String((err as any)?.message || '').toLowerCase();
  return message.includes('user_kg_keys');
}

async function withSchemaRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingKgSchemaError(err)) throw err;
    await ensureSchema();
    return await fn();
  }
}

export async function upsertUserKgApiKey(userId: string, apiKey: string): Promise<{ keyHint: string; updatedAt: string }> {
  const normalized = String(apiKey || '').trim();
  if (!normalized || normalized.length < 20) {
    throw new Error('Invalid Google KG API key');
  }

  return withSchemaRetry(async () => {
    const pool = getPool();
    const keyHint = buildKeyHint(normalized);
    const encrypted = encryptSecret(normalized);
    const { rows } = await pool.query<{ key_hint: string; updated_at: string }>(
      `INSERT INTO user_kg_keys (user_id, encrypted_key, key_hint, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, TRUE, NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET encrypted_key = EXCLUDED.encrypted_key,
           key_hint = EXCLUDED.key_hint,
           is_active = TRUE,
           updated_at = NOW()
       RETURNING key_hint, updated_at`,
      [userId, encrypted, keyHint],
    );
    return { keyHint: rows[0]?.key_hint || keyHint, updatedAt: rows[0]?.updated_at || new Date().toISOString() };
  });
}

export async function getUserKgApiKey(userId: string): Promise<string | null> {
  return withSchemaRetry(async () => {
    const pool = getPool();
    const { rows } = await pool.query<KgKeyRow>(
      `SELECT encrypted_key, key_hint, updated_at, is_active
       FROM user_kg_keys
       WHERE user_id = $1 AND is_active = TRUE
       LIMIT 1`,
      [userId],
    );
    const row = rows[0];
    if (!row) return null;
    try {
      return decryptSecret(row.encrypted_key);
    } catch {
      return null;
    }
  });
}

export async function getUserKgApiKeyStatus(userId: string): Promise<{ configured: boolean; keyHint: string | null; updatedAt: string | null }> {
  return withSchemaRetry(async () => {
    const pool = getPool();
    const { rows } = await pool.query<KgKeyRow>(
      `SELECT encrypted_key, key_hint, updated_at, is_active
       FROM user_kg_keys
       WHERE user_id = $1
       LIMIT 1`,
      [userId],
    );
    const row = rows[0];
    if (!row || !row.is_active) {
      return { configured: false, keyHint: null, updatedAt: null };
    }
    return { configured: true, keyHint: row.key_hint || null, updatedAt: row.updated_at || null };
  });
}

export async function deleteUserKgApiKey(userId: string): Promise<void> {
  await withSchemaRetry(async () => {
    const pool = getPool();
    await pool.query('DELETE FROM user_kg_keys WHERE user_id = $1', [userId]);
  });
}
