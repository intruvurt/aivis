import { getPool } from './postgresql.js';
import { sendBroadcastEmail } from './emailService.js';

const MENTION_DIGEST_AUTOMATION_ENABLED = String(
  process.env.MENTION_DIGEST_AUTOMATION_ENABLED || 'false',
).toLowerCase();
const MENTION_DIGEST_INTERVAL_MS = Math.max(
  60_000,
  Number(process.env.MENTION_DIGEST_INTERVAL_MS || 7 * 24 * 60 * 60 * 1000),
);
const MENTION_DIGEST_BATCH_SIZE = Math.max(
  1,
  Number(process.env.MENTION_DIGEST_BATCH_SIZE || 100),
);
const MENTION_DIGEST_WINDOW_DAYS = Math.max(
  1,
  Number(process.env.MENTION_DIGEST_WINDOW_DAYS || 7),
);

let _mentionDigestIntervalId: ReturnType<typeof setInterval> | null = null;
let _mentionDigestSchemaReady = false;

function isMentionDigestAutomationEnabled(): boolean {
  return MENTION_DIGEST_AUTOMATION_ENABLED === 'true' || MENTION_DIGEST_AUTOMATION_ENABLED === '1';
}

async function ensureMentionDigestSchema(): Promise<void> {
  if (_mentionDigestSchemaReady) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mention_digest_dispatches (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      digest_week_key VARCHAR(16) NOT NULL,
      mention_volume INTEGER NOT NULL DEFAULT 0,
      source_count INTEGER NOT NULL DEFAULT 0,
      metadata JSONB,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, digest_week_key)
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_user_sent ON mention_digest_dispatches(user_id, sent_at DESC)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_week ON mention_digest_dispatches(digest_week_key)`,
  );
  _mentionDigestSchemaReady = true;
}

function weekKeyFromDate(date = new Date()): string {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function formatTopSources(sources: Array<{ source: string; count: number }>): string {
  if (!sources.length) return 'No dominant source detected this cycle.';
  return sources.map((s) => `${s.source}: ${s.count}`).join(', ');
}

function buildDigestBody(args: {
  name: string;
  volume: number;
  sourceCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  topSources: Array<{ source: string; count: number }>;
  windowDays: number;
}): string {
  const greeting = args.name ? `Hi ${args.name},` : 'Hi,';
  const sentimentLine =
    `Sentiment split, positive: ${args.positiveCount}, neutral: ${args.neutralCount}, negative: ${args.negativeCount}.`;
  const sourceLine = `Top sources: ${formatTopSources(args.topSources)}.`;

  return [
    greeting,
    `Here is your ${args.windowDays}-day AiVIS mention digest with evidence-linked counts from tracked public sources.`,
    `Mentions detected: ${args.volume} across ${args.sourceCount} unique sources.`,
    sentimentLine,
    sourceLine,
    'Action path: open Mentions and filter to negative sentiment first, then patch citation blockers before the next rescan window.',
  ].join('\n\n');
}

export interface MentionDigestCycleResult {
  attempted: number;
  sent: number;
  skipped: number;
  failed: number;
}

export async function runMentionDigestCycle(
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<MentionDigestCycleResult> {
  await ensureMentionDigestSchema();

  const dryRun = options.dryRun === true;
  const limit = Math.max(1, Number(options.limit || MENTION_DIGEST_BATCH_SIZE));
  const pool = getPool();

  const users = await pool.query(
    `SELECT u.id as user_id,
            u.email,
            COALESCE(u.name, '') as name,
            COALESCE(u.tier, 'observer') as tier,
            COALESCE(unp.email_notifications, TRUE) as email_notifications
       FROM users u
  LEFT JOIN user_notification_preferences unp ON unp.user_id = u.id
      WHERE u.email IS NOT NULL
        AND COALESCE(u.is_verified, FALSE) = TRUE
        AND COALESCE(u.tier, 'observer') IN ('alignment', 'signal', 'agency', 'scorefix')
   ORDER BY u.created_at DESC
      LIMIT $1`,
    [limit],
  );

  const digestWeekKey = weekKeyFromDate();

  let attempted = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of users.rows) {
    const userId = String(row.user_id || '').trim();
    const email = String(row.email || '').trim();
    const name = String(row.name || '').trim();
    const allowEmail = Boolean(row.email_notifications);

    if (!userId || !email || !allowEmail) {
      skipped += 1;
      continue;
    }

    const alreadySent = await pool.query(
      `SELECT 1 FROM mention_digest_dispatches WHERE user_id = $1 AND digest_week_key = $2 LIMIT 1`,
      [userId, digestWeekKey],
    );
    if ((alreadySent.rowCount ?? 0) > 0) {
      skipped += 1;
      continue;
    }

    const stats = await pool.query(
      `SELECT COUNT(*)::int as volume,
              COUNT(DISTINCT source)::int as source_count,
              COUNT(*) FILTER (WHERE sentiment = 'positive')::int as positive_count,
              COUNT(*) FILTER (WHERE sentiment = 'negative')::int as negative_count,
              COUNT(*) FILTER (WHERE sentiment = 'neutral')::int as neutral_count
         FROM brand_mentions
        WHERE user_id = $1
          AND detected_at >= NOW() - ($2::text || ' days')::interval`,
      [userId, String(MENTION_DIGEST_WINDOW_DAYS)],
    );

    const volume = Number(stats.rows[0]?.volume || 0);
    const sourceCount = Number(stats.rows[0]?.source_count || 0);
    const positiveCount = Number(stats.rows[0]?.positive_count || 0);
    const negativeCount = Number(stats.rows[0]?.negative_count || 0);
    const neutralCount = Number(stats.rows[0]?.neutral_count || 0);

    if (volume <= 0) {
      skipped += 1;
      continue;
    }

    const topSourcesResult = await pool.query(
      `SELECT source, COUNT(*)::int as count
         FROM brand_mentions
        WHERE user_id = $1
          AND detected_at >= NOW() - ($2::text || ' days')::interval
     GROUP BY source
     ORDER BY count DESC
        LIMIT 5`,
      [userId, String(MENTION_DIGEST_WINDOW_DAYS)],
    );

    const topSources = topSourcesResult.rows.map((r: any) => ({
      source: String(r.source || 'unknown'),
      count: Number(r.count || 0),
    }));

    attempted += 1;

    const subject = `AiVIS weekly mention digest, ${volume} mentions in ${sourceCount} sources`;
    const body = buildDigestBody({
      name,
      volume,
      sourceCount,
      positiveCount,
      negativeCount,
      neutralCount,
      topSources,
      windowDays: MENTION_DIGEST_WINDOW_DAYS,
    });

    try {
      if (!dryRun) {
        await sendBroadcastEmail(
          {
            subject,
            headline: 'Weekly mention intelligence digest',
            body,
            ctaLabel: 'Open Mention Tracker',
            ctaUrl: 'https://aivis.biz/mentions',
          },
          email,
        );
      }

      await pool.query(
        `INSERT INTO mention_digest_dispatches (user_id, digest_week_key, mention_volume, source_count, metadata)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (user_id, digest_week_key) DO NOTHING`,
        [
          userId,
          digestWeekKey,
          volume,
          sourceCount,
          JSON.stringify({
            top_sources: topSources,
            sentiment: {
              positive: positiveCount,
              neutral: neutralCount,
              negative: negativeCount,
            },
            dry_run: dryRun,
          }),
        ],
      );
      sent += 1;
    } catch (err: any) {
      failed += 1;
      console.error('[MentionDigest] Dispatch failed:', err?.message || err);
    }
  }

  return { attempted, sent, skipped, failed };
}

export function startMentionDigestLoop(): void {
  if (_mentionDigestIntervalId) return;

  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_MENTION_DIGEST_LOOP === 'true';

  if (globalDisable || loopDisable || !isMentionDigestAutomationEnabled()) {
    console.log('[MentionDigest] Loop disabled (env gates or automation not enabled)');
    return;
  }

  console.log(`[MentionDigest] Loop started (interval=${Math.round(MENTION_DIGEST_INTERVAL_MS / 3600000)}h)`);

  const run = async () => {
    try {
      const result = await runMentionDigestCycle();
      if (result.attempted > 0 || result.sent > 0) {
        console.log(
          `[MentionDigest] attempted=${result.attempted} sent=${result.sent} skipped=${result.skipped} failed=${result.failed}`,
        );
      }
    } catch (err: any) {
      console.error('[MentionDigest] Cycle failed:', err?.message || err);
    }
  };

  void run();
  _mentionDigestIntervalId = setInterval(() => {
    void run();
  }, MENTION_DIGEST_INTERVAL_MS);
}

export function stopMentionDigestLoop(): void {
  if (_mentionDigestIntervalId) {
    clearInterval(_mentionDigestIntervalId);
    _mentionDigestIntervalId = null;
    console.log('[MentionDigest] Loop stopped');
  }
}
