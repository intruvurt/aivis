import { getPool } from './postgresql.js';

export type ShareEventContext = 'audit' | 'blog' | 'press' | 'page';
export type ShareEventType =
  | 'link_created'
  | 'share_clicked'
  | 'share_copied'
  | 'share_native'
  | 'share_viewed';

export interface SocialShareEventInput {
  userId: string;
  workspaceId?: string | null;
  auditId?: string | null;
  context: ShareEventContext;
  eventType: ShareEventType;
  platform?: string | null;
  canonicalUrl?: string | null;
  shareUrl?: string | null;
  slug?: string | null;
  hookText?: string | null;
  badgeLabel?: string | null;
  metadata?: Record<string, unknown> | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  referrer?: string | null;
}

let ensured = false;

async function ensureSocialShareEventsTable(): Promise<void> {
  if (ensured) return;

  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS social_share_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
      audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
      context VARCHAR(20) NOT NULL,
      event_type VARCHAR(30) NOT NULL,
      platform VARCHAR(40),
      canonical_url TEXT,
      share_url TEXT,
      slug VARCHAR(160),
      hook_text TEXT,
      badge_label VARCHAR(120),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      user_agent TEXT,
      ip_address TEXT,
      referrer TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT social_share_events_context_check
        CHECK (context IN ('audit', 'blog', 'press', 'page')),
      CONSTRAINT social_share_events_event_type_check
        CHECK (event_type IN ('link_created', 'share_clicked', 'share_copied', 'share_native', 'share_viewed'))
    )
  `);

  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_social_share_events_user_created ON social_share_events(user_id, created_at DESC)`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_social_share_events_workspace_created ON social_share_events(workspace_id, created_at DESC)`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_social_share_events_audit_created ON social_share_events(audit_id, created_at DESC)`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_social_share_events_context_event ON social_share_events(context, event_type, created_at DESC)`
  );

  ensured = true;
}

function normalizeString(value: unknown, max = 500): string | null {
  const normalized = String(value || '').trim();
  if (!normalized) return null;
  return normalized.slice(0, max);
}

export async function logSocialShareEvent(input: SocialShareEventInput): Promise<void> {
  await ensureSocialShareEventsTable();

  const pool = getPool();
  await pool.query(
    `INSERT INTO social_share_events (
      user_id,
      workspace_id,
      audit_id,
      context,
      event_type,
      platform,
      canonical_url,
      share_url,
      slug,
      hook_text,
      badge_label,
      metadata,
      user_agent,
      ip_address,
      referrer
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15
    )`,
    [
      input.userId,
      input.workspaceId || null,
      input.auditId || null,
      input.context,
      input.eventType,
      normalizeString(input.platform, 40),
      normalizeString(input.canonicalUrl, 1000),
      normalizeString(input.shareUrl, 1000),
      normalizeString(input.slug, 160),
      normalizeString(input.hookText, 280),
      normalizeString(input.badgeLabel, 120),
      JSON.stringify(input.metadata || {}),
      normalizeString(input.userAgent, 1000),
      normalizeString(input.ipAddress, 100),
      normalizeString(input.referrer, 1000),
    ]
  );
}

export async function listSocialShareEvents(args: {
  userId: string;
  workspaceId?: string | null;
  auditId?: string | null;
  context?: ShareEventContext;
  limit?: number;
}): Promise<Array<Record<string, unknown>>> {
  await ensureSocialShareEventsTable();

  const limit = Math.max(1, Math.min(200, Number(args.limit || 50)));
  const values: unknown[] = [args.userId];
  const where: string[] = ['user_id = $1'];

  if (args.workspaceId) {
    values.push(args.workspaceId);
    where.push(`workspace_id = $${values.length}`);
  }

  if (args.auditId) {
    values.push(args.auditId);
    where.push(`audit_id = $${values.length}`);
  }

  if (args.context) {
    values.push(args.context);
    where.push(`context = $${values.length}`);
  }

  values.push(limit);

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT
      id,
      user_id,
      workspace_id,
      audit_id,
      context,
      event_type,
      platform,
      canonical_url,
      share_url,
      slug,
      hook_text,
      badge_label,
      metadata,
      user_agent,
      ip_address,
      referrer,
      created_at
     FROM social_share_events
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${values.length}`,
    values
  );

  return rows;
}
