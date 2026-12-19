import { getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';
import httpFetch from '../lib/httpClient.js';

type Severity = 'CRITICAL' | 'WARNING' | 'INFO';
type TriggerType = 'SCORE_DRIFT' | 'CITATION_LOSS' | 'SCHEMA_INVALIDATION';
type AlertStatus = 'UNREAD' | 'ACKNOWLEDGED' | 'RESOLVED';

type FamilyScores = {
  crawlability: number;
  indexability: number;
  renderability: number;
  metadata: number;
  schema: number;
  entity: number;
  content: number;
  citation: number;
  trust: number;
  ecommerce: number;
  authority: number;
};

type ScoreSnapshotLike = {
  finalScore: number;
  familyScores: FamilyScores;
};

export interface ForensicAlertPayload {
  module: string;
  previous_score: number;
  new_score: number;
  diff_reason: string;
  citation_probability_delta_estimate: number;
}

export interface ForensicAlertRecord {
  alert_id: string;
  scan_id: string | null;
  user_id: string;
  workspace_id: string | null;
  url: string;
  severity: Severity;
  trigger_type: TriggerType;
  payload: ForensicAlertPayload;
  status: AlertStatus;
  acknowledged_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AlertDeliverySettings {
  user_id: string;
  workspace_id: string | null;
  slack_webhook_url: string | null;
  slack_critical_enabled: boolean;
  slack_warning_enabled: boolean;
  webhook_url: string | null;
  webhook_critical_enabled: boolean;
  webhook_warning_enabled: boolean;
  email_recipient: string | null;
  email_critical_enabled: boolean;
  email_warning_enabled: boolean;
  updated_at: string;
}

export interface ForensicAlertsRealtimeReadiness {
  rls_enabled: boolean;
  select_policy_count: number;
  publication_exists: boolean;
  publication_includes_table: boolean;
  status: 'ready' | 'degraded';
}

let ensureTablesPromise: Promise<void> | null = null;

const FORENSIC_ALERT_COLUMNS = `alert_id, scan_id, user_id, workspace_id, url, severity, trigger_type, payload, status, acknowledged_at, resolved_at, created_at, updated_at`;
const FORENSIC_ALERT_DELIVERY_COLUMNS = `user_id, workspace_id, slack_webhook_url, slack_critical_enabled, slack_warning_enabled, webhook_url, webhook_critical_enabled, webhook_warning_enabled, email_recipient, email_critical_enabled, email_warning_enabled, updated_at`;

function clamp(num: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, num));
}

function estimateCitationProbabilityDelta(previousScore: number, newScore: number): number {
  const scoreDelta = newScore - previousScore;
  const estimated = scoreDelta * 0.6;
  return Math.round(estimated * 10) / 10;
}

function toSeverityFromDrop(drop: number): Severity {
  if (drop >= 30) return 'CRITICAL';
  if (drop >= 12) return 'WARNING';
  return 'INFO';
}

function buildSuggestedAction(triggerType: TriggerType, payload: ForensicAlertPayload): string {
  if (triggerType === 'SCHEMA_INVALIDATION') {
    return 'Apply recommended schema repair draft and redeploy.';
  }
  if (triggerType === 'CITATION_LOSS') {
    return 'Run citation remediation to recover missing mentions and compare competitor sources.';
  }
  return `Review score drift in ${payload.module} and apply the top evidence-backed fix.`;
}

function formatList(items: string[], max = 4): string {
  if (!items.length) return 'none';
  const head = items.slice(0, max);
  const suffix = items.length > max ? ` (+${items.length - max} more)` : '';
  return `${head.join(', ')}${suffix}`;
}

function extractDomain(input: string | null | undefined): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return raw.replace(/^www\./i, '').toLowerCase();
  }
}

function shouldDispatchBySeverity(
  severity: Severity,
  criticalEnabled: boolean,
  warningEnabled: boolean,
): boolean {
  if (severity === 'CRITICAL') return criticalEnabled;
  if (severity === 'WARNING') return warningEnabled;
  return false;
}

async function getCitedDomainCounts(scanId: string): Promise<Map<string, number>> {
  const pool = getPool();
  const domainMap = new Map<string, number>();

  const { rows } = await pool
    .query(
      `SELECT COALESCE(NULLIF(TRIM(LOWER(cs.domain)), ''), NULLIF(TRIM(LOWER(cs.url)), '')) AS domain,
              COUNT(*)::int AS cnt
       FROM citation_ledger cl
       LEFT JOIN sources cs ON cs.id = cl.source_id
       WHERE cl.scan_id = $1
         AND cl.cited = TRUE
       GROUP BY 1`,
      [scanId],
    )
    .catch(() => ({ rows: [] as Array<{ domain: string | null; cnt: number }> }));

  for (const row of rows as Array<{ domain: string | null; cnt: number }>) {
    const domain = extractDomain(row.domain);
    if (!domain) continue;
    domainMap.set(domain, Number(row.cnt || 0));
  }

  return domainMap;
}

async function getLegacyLedgerRowCount(auditRunId: string): Promise<number> {
  const pool = getPool();
  const { rows } = await pool
    .query(`SELECT COUNT(*)::int AS cnt FROM cite_ledger WHERE audit_run_id = $1`, [auditRunId])
    .catch(() => ({ rows: [{ cnt: 0 }] }));
  return Number(rows[0]?.cnt || 0);
}

async function buildCitationSourceDeltaReason(
  currentAuditRunId: string,
  priorAuditRunId: string,
): Promise<string> {
  const [currentDomains, priorDomains] = await Promise.all([
    getCitedDomainCounts(currentAuditRunId),
    getCitedDomainCounts(priorAuditRunId),
  ]);

  const currentKeys = Array.from(currentDomains.keys());
  const priorKeys = Array.from(priorDomains.keys());

  if (currentKeys.length || priorKeys.length) {
    const gained = currentKeys.filter((d) => !priorDomains.has(d));
    const lost = priorKeys.filter((d) => !currentDomains.has(d));
    return describeCitedSourceDelta(priorKeys.length, currentKeys.length, gained, lost);
  }

  const [legacyCurrentCount, legacyPriorCount] = await Promise.all([
    getLegacyLedgerRowCount(currentAuditRunId),
    getLegacyLedgerRowCount(priorAuditRunId),
  ]);

  return describeCitationRecordDelta(legacyPriorCount, legacyCurrentCount);
}

/**
 * Alert reasons are shown to customers in Notifications and on Home, so they
 * use plain words, not table names ("cite_ledger", "citation_ledger") or
 * arrows.
 */
export function describeCitedSourceDelta(
  priorCount: number,
  currentCount: number,
  gained: string[],
  lost: string[],
): string {
  const newPart = gained.length ? `New sources: ${formatList(gained)}.` : 'No new sources.';
  const lostPart = lost.length ? `No longer cited: ${formatList(lost)}.` : 'None dropped.';
  return `AI answers cited ${plural(priorCount, 'source')} in the previous audit and ${plural(currentCount, 'source')} in this one. ${newPart} ${lostPart}`;
}

const TRIGGER_TITLES: Record<string, string> = {
  SCORE_DRIFT: 'Visibility score dropped',
  SCHEMA_INVALIDATION: 'Structured data no longer detected',
  CITATION_LOSS: 'Citation signals dropped',
};

/** Notification title: what happened, in plain words, marked urgent only when critical. */
export function forensicAlertTitle(triggerType: string, severity: string): string {
  const base = TRIGGER_TITLES[triggerType] ?? 'Score change detected';
  return severity === 'CRITICAL' ? `Urgent: ${base.toLowerCase()}` : base;
}

/**
 * Notification body. It names the page, because alerts cover every audited
 * URL and a score here can differ from the one site Home shows.
 */
export function forensicAlertMessage(
  payload: { module: string; previous_score: number; new_score: number },
  url: string,
): string {
  let where = url;
  try {
    const u = new URL(url);
    where = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    /* keep the raw value */
  }
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return `${payload.module} for ${where} went from ${fmt(payload.previous_score)} to ${fmt(payload.new_score)}.`;
}

export function describeCitationRecordDelta(priorCount: number, currentCount: number): string {
  return `Citation records: ${priorCount} in the previous audit, ${currentCount} in this one. Which sites were cited is not recorded for this pair of audits.`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

async function ensureForensicAlertsRealtimeReadiness(): Promise<void> {
  const pool = getPool();

  await pool.query(`ALTER TABLE forensic_alerts REPLICA IDENTITY FULL`).catch(() => undefined);
  await pool.query(`ALTER TABLE forensic_alerts ENABLE ROW LEVEL SECURITY`).catch(() => undefined);

  await pool
    .query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth')
           AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
        THEN
          IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = 'forensic_alerts'
              AND policyname = 'forensic_alerts_select_authenticated'
          ) THEN
            CREATE POLICY forensic_alerts_select_authenticated
              ON public.forensic_alerts
              FOR SELECT
              TO authenticated
              USING (auth.uid() = user_id);
          END IF;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = 'forensic_alerts'
              AND policyname = 'forensic_alerts_select_service_role'
          ) THEN
            CREATE POLICY forensic_alerts_select_service_role
              ON public.forensic_alerts
              FOR SELECT
              TO service_role
              USING (true);
          END IF;
        END IF;
      END
      $$
    `)
    .catch(() => undefined);

  // (Supabase Realtime publication wiring removed, forensic alerts surface via
  // the API + polling, not a logical-replication publication.)
}



export async function getForensicAlertsRealtimeReadiness(): Promise<ForensicAlertsRealtimeReadiness> {
  await ensureTables();
  const pool = getPool();

  const [rlsRow, policyRow, publicationRow, publicationTableRow] = await Promise.all([
    pool
      .query(
        `SELECT COALESCE(c.relrowsecurity, false) AS enabled
         FROM pg_class c
         INNER JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'forensic_alerts'
         LIMIT 1`,
      )
      .catch(() => ({ rows: [{ enabled: false }] })),
    pool
      .query(
        `SELECT COUNT(*)::int AS cnt
         FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'forensic_alerts'
           AND cmd = 'SELECT'`,
      )
      .catch(() => ({ rows: [{ cnt: 0 }] })),
    pool
      .query(`SELECT 1 AS ok FROM pg_publication WHERE pubname = 'supabase_realtime' LIMIT 1`)
      .catch(() => ({ rows: [] as Array<{ ok: number }> })),
    pool
      .query(
        `SELECT 1 AS ok
         FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime'
           AND schemaname = 'public'
           AND tablename = 'forensic_alerts'
         LIMIT 1`,
      )
      .catch(() => ({ rows: [] as Array<{ ok: number }> })),
  ]);

  const rlsEnabled = Boolean(rlsRow.rows?.[0]?.enabled);
  const selectPolicyCount = Number(policyRow.rows?.[0]?.cnt || 0);
  const publicationExists = publicationRow.rows.length > 0;
  const publicationIncludesTable = publicationTableRow.rows.length > 0;

  return {
    rls_enabled: rlsEnabled,
    select_policy_count: selectPolicyCount,
    publication_exists: publicationExists,
    publication_includes_table: publicationIncludesTable,
    status: rlsEnabled && selectPolicyCount > 0 && publicationExists && publicationIncludesTable ? 'ready' : 'degraded',
  };
}
async function ensureTables(): Promise<void> {
  if (ensureTablesPromise) return ensureTablesPromise;

  ensureTablesPromise = (async () => {
    const pool = getPool();

    await pool.query(`
      CREATE TABLE IF NOT EXISTS forensic_alerts (
        alert_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        scan_id UUID,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        severity VARCHAR(16) NOT NULL,
        trigger_type VARCHAR(32) NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        status VARCHAR(20) NOT NULL DEFAULT 'UNREAD',
        acknowledged_at TIMESTAMPTZ,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_forensic_alerts_user_created
      ON forensic_alerts(user_id, created_at DESC)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_forensic_alerts_status
      ON forensic_alerts(user_id, status, created_at DESC)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_forensic_alerts_url
      ON forensic_alerts(user_id, url, created_at DESC)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS forensic_alert_remediation_queue (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        alert_id UUID NOT NULL REFERENCES forensic_alerts(alert_id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        queue_status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
        suggested_action TEXT NOT NULL,
        route_hint TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_forensic_queue_user_status
      ON forensic_alert_remediation_queue(user_id, queue_status, created_at DESC)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS forensic_alert_delivery_settings (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        slack_webhook_url TEXT,
        slack_critical_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        slack_warning_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        webhook_url TEXT,
        webhook_critical_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        webhook_warning_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        email_recipient TEXT,
        email_critical_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        email_warning_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, workspace_id)
      )
    `);

    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS webhook_url TEXT`,
    );
    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS webhook_critical_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
    );
    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS webhook_warning_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
    );
    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS email_recipient TEXT`,
    );
    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS email_critical_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
    );
    await pool.query(
      `ALTER TABLE forensic_alert_delivery_settings ADD COLUMN IF NOT EXISTS email_warning_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
    );

    await pool.query(`
      WITH ranked AS (
        SELECT
          ctid,
          ROW_NUMBER() OVER (
            PARTITION BY user_id
            ORDER BY updated_at DESC NULLS LAST, ctid DESC
          ) AS rn
        FROM forensic_alert_delivery_settings
        WHERE workspace_id IS NULL
      )
      DELETE FROM forensic_alert_delivery_settings f
      USING ranked r
      WHERE f.ctid = r.ctid
        AND r.rn > 1
    `).catch(() => undefined);

    await pool.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_forensic_alert_delivery_user_null_workspace
       ON forensic_alert_delivery_settings (user_id)
       WHERE workspace_id IS NULL`,
    );

    await ensureForensicAlertsRealtimeReadiness();
  })();

  return ensureTablesPromise;
}

async function getLatestPriorSnapshot(
  userId: string,
  normalizedUrl: string,
  currentAuditId: string,
): Promise<{ audit_id: string; final_score: number; schema_score: number; citation_score: number } | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT
       audit_id,
       COALESCE(final_score, visibility_score, 0)::float AS final_score,
       COALESCE(schema_score, 0)::float AS schema_score,
       COALESCE(citation_score, 0)::float AS citation_score
     FROM audit_score_snapshots
     WHERE user_id = $1
       AND normalized_url = $2
       AND audit_id <> $3
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, normalizedUrl, currentAuditId],
  );

  return rows[0] ?? null;
}

async function hasRecentOpenAlert(
  userId: string,
  normalizedUrl: string,
  triggerType: TriggerType,
): Promise<boolean> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT alert_id
     FROM forensic_alerts
     WHERE user_id = $1
       AND LOWER(url) = LOWER($2)
       AND trigger_type = $3
       AND status <> 'RESOLVED'
       AND created_at >= NOW() - INTERVAL '12 hours'
     LIMIT 1`,
    [userId, normalizedUrl, triggerType],
  );

  return rows.length > 0;
}

async function dispatchSlackAlert(settings: AlertDeliverySettings, alert: ForensicAlertRecord): Promise<void> {
  if (!settings.slack_webhook_url || !settings.slack_webhook_url.startsWith('https://')) return;

  if (!shouldDispatchBySeverity(alert.severity, settings.slack_critical_enabled, settings.slack_warning_enabled)) {
    return;
  }

  const payload = alert.payload;
  const text = [
    `AiVIS Cite Ledger Forensic Alert: ${alert.severity} ${alert.trigger_type}`,
    `URL: ${alert.url}`,
    `Module: ${payload.module}`,
    `Score: ${payload.previous_score} -> ${payload.new_score}`,
    `Reason: ${payload.diff_reason}`,
    `Estimated Citation Probability Impact: ${payload.citation_probability_delta_estimate}%`,
  ].join('\n');

  const res = await httpFetch(settings.slack_webhook_url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    timeoutMs: 8000,
    attempts: 2,
  });

  if (!res.ok) {
    throw new Error(`Slack webhook failed with status ${res.status}`);
  }
}

async function dispatchWebhookAlert(settings: AlertDeliverySettings, alert: ForensicAlertRecord): Promise<void> {
  if (!settings.webhook_url || !settings.webhook_url.startsWith('https://')) return;
  if (!shouldDispatchBySeverity(alert.severity, settings.webhook_critical_enabled, settings.webhook_warning_enabled)) {
    return;
  }

  const res = await httpFetch(settings.webhook_url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'AiVIS Cite Ledger-ForensicAlertService/1.0',
    },
    body: JSON.stringify({
      alert,
      ts: new Date().toISOString(),
    }),
    timeoutMs: 8000,
    attempts: 2,
  });

  if (!res.ok) {
    throw new Error(`Webhook alert dispatch failed with status ${res.status}`);
  }
}

async function dispatchEmailAlert(settings: AlertDeliverySettings, alert: ForensicAlertRecord): Promise<void> {
  const to = String(settings.email_recipient || '').trim();
  if (!to) return;
  if (!shouldDispatchBySeverity(alert.severity, settings.email_critical_enabled, settings.email_warning_enabled)) {
    return;
  }

  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey.startsWith('re_')) {
    return;
  }

  const fromEmail = process.env.FROM_EMAIL || 'AiVIS Cite Ledger <noreply@mailer.aivis.biz>';
  const payload = alert.payload;
  const subject = `[AiVIS Cite Ledger] ${alert.severity} ${alert.trigger_type.replace(/_/g, ' ')}`;
  const text = [
    `${alert.severity} ${alert.trigger_type}`,
    `URL: ${alert.url}`,
    `Module: ${payload.module}`,
    `Score: ${payload.previous_score} -> ${payload.new_score}`,
    `Reason: ${payload.diff_reason}`,
    `Estimated Citation Probability Impact: ${payload.citation_probability_delta_estimate}%`,
  ].join('\n');

  const res = await httpFetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to,
      subject,
      text,
      html: `<pre style="font-family:ui-monospace,Menlo,monospace;white-space:pre-wrap">${text.replace(/</g, '&lt;')}</pre>`,
    }),
    timeoutMs: 8000,
    attempts: 3,
  });

  if (!res.ok) {
    throw new Error(`Email alert dispatch failed with status ${res.status}`);
  }
}

export async function evaluateAndCreateForensicAlerts(args: {
  auditRunId: string;
  userId: string;
  workspaceId?: string | null;
  normalizedUrl: string;
  snapshot: ScoreSnapshotLike;
}): Promise<void> {
  await ensureTables();

  let resolvedWorkspaceId: string | null = args.workspaceId ?? null;
  if (!resolvedWorkspaceId) {
    const workspaceProbe = await getPool()
      .query(`SELECT workspace_id FROM audits WHERE id = $1 LIMIT 1`, [args.auditRunId])
      .catch(() => ({ rows: [] as Array<{ workspace_id: string | null }> }));
    resolvedWorkspaceId = workspaceProbe.rows[0]?.workspace_id ?? null;
  }

  const prior = await getLatestPriorSnapshot(args.userId, args.normalizedUrl, args.auditRunId);
  if (!prior) return;

  const sourceDeltaReason = await buildCitationSourceDeltaReason(args.auditRunId, prior.audit_id);

  const previousFinal = Number(prior.final_score || 0);
  const previousSchema = Number(prior.schema_score || 0);
  const previousCitation = Number(prior.citation_score || 0);

  const newFinal = clamp(Number(args.snapshot.finalScore || 0), 0, 100);
  const newSchema = clamp(Number(args.snapshot.familyScores.schema || 0), 0, 100);
  const newCitation = clamp(Number(args.snapshot.familyScores.citation || 0), 0, 100);

  const alertCandidates: Array<{
    severity: Severity;
    triggerType: TriggerType;
    payload: ForensicAlertPayload;
  }> = [];

  const overallDrop = previousFinal - newFinal;
  if (overallDrop >= 12) {
    alertCandidates.push({
      severity: toSeverityFromDrop(overallDrop),
      triggerType: 'SCORE_DRIFT',
      payload: {
        module: 'Overall visibility',
        previous_score: previousFinal,
        new_score: newFinal,
        diff_reason: `Overall visibility score fell ${overallDrop.toFixed(1)} points since the previous audit. ${sourceDeltaReason}`,
        citation_probability_delta_estimate: estimateCitationProbabilityDelta(previousFinal, newFinal),
      },
    });
  }

  if (previousSchema > 0 && newSchema === 0) {
    alertCandidates.push({
      severity: 'CRITICAL',
      triggerType: 'SCHEMA_INVALIDATION',
      payload: {
        module: 'Structured data',
        previous_score: previousSchema,
        new_score: newSchema,
        diff_reason: `Structured data score fell to 0. The page's schema markup is likely missing or invalid, for example a missing sameAs link or Organization block. ${sourceDeltaReason}`,
        citation_probability_delta_estimate: estimateCitationProbabilityDelta(previousSchema, newSchema),
      },
    });
  }

  const citationDrop = previousCitation - newCitation;
  if (citationDrop >= 20) {
    alertCandidates.push({
      severity: citationDrop >= 35 ? 'CRITICAL' : 'WARNING',
      triggerType: 'CITATION_LOSS',
      payload: {
        module: 'Citation signals',
        previous_score: previousCitation,
        new_score: newCitation,
        diff_reason: `Citation signals score fell ${citationDrop.toFixed(1)} points since the previous audit. ${sourceDeltaReason}`,
        citation_probability_delta_estimate: estimateCitationProbabilityDelta(previousCitation, newCitation),
      },
    });
  }

  if (!alertCandidates.length) return;

  const pool = getPool();

  const settings = await getAlertDeliverySettings(args.userId, resolvedWorkspaceId).catch(() => null);

  for (const candidate of alertCandidates) {
    const skip = await hasRecentOpenAlert(args.userId, args.normalizedUrl, candidate.triggerType);
    if (skip) continue;

    const { rows } = await pool.query(
      `INSERT INTO forensic_alerts
         (scan_id, user_id, workspace_id, url, severity, trigger_type, payload, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'UNREAD', NOW())
       RETURNING *`,
      [
        args.auditRunId,
        args.userId,
        resolvedWorkspaceId,
        args.normalizedUrl,
        candidate.severity,
        candidate.triggerType,
        JSON.stringify(candidate.payload),
      ],
    );

    const alert = rows[0] as ForensicAlertRecord;

    await pool.query(
      `INSERT INTO forensic_alert_remediation_queue
         (alert_id, user_id, workspace_id, queue_status, suggested_action, route_hint, metadata, updated_at)
       VALUES ($1, $2, $3, 'OPEN', $4, $5, $6::jsonb, NOW())`,
      [
        alert.alert_id,
        args.userId,
        resolvedWorkspaceId,
        buildSuggestedAction(candidate.triggerType, candidate.payload),
        '/app/score-fix',
        JSON.stringify({
          trigger_type: candidate.triggerType,
          module: candidate.payload.module,
          alert_id: alert.alert_id,
          scan_id: args.auditRunId,
        }),
      ],
    );

    await createUserNotification({
      userId: args.userId,
      eventType: 'forensic_alert',
      title: forensicAlertTitle(candidate.triggerType, candidate.severity),
      message: forensicAlertMessage(candidate.payload, args.normalizedUrl),
      metadata: {
        alertId: alert.alert_id,
        scanId: args.auditRunId,
        triggerType: candidate.triggerType,
        severity: candidate.severity,
      },
    }).catch((err: any) => {
      console.warn(`[forensic-alert] notification insert failed: ${err?.message || err}`);
    });

    if (settings) {
      dispatchSlackAlert(settings, alert).catch((err: any) => {
        console.warn(`[forensic-alert] Slack dispatch failed: ${err?.message || err}`);
      });
      dispatchWebhookAlert(settings, alert).catch((err: any) => {
        console.warn(`[forensic-alert] Webhook dispatch failed: ${err?.message || err}`);
      });
      dispatchEmailAlert(settings, alert).catch((err: any) => {
        console.warn(`[forensic-alert] Email dispatch failed: ${err?.message || err}`);
      });
    }
  }
}

export async function listForensicAlerts(args: {
  userId: string;
  workspaceId?: string | null;
  limit?: number;
  status?: AlertStatus | 'ALL';
  severity?: Severity | 'ALL';
}): Promise<ForensicAlertRecord[]> {
  await ensureTables();

  const pool = getPool();
  const limit = Math.max(1, Math.min(200, Number(args.limit || 50)));
  const status = String(args.status || 'ALL').toUpperCase();
  const severity = String(args.severity || 'ALL').toUpperCase();

  const values: any[] = [args.userId, args.workspaceId ?? null, limit];
  const where: string[] = [
    'user_id = $1',
    '(($2::uuid IS NULL AND workspace_id IS NULL) OR workspace_id = $2::uuid)',
  ];

  if (status !== 'ALL') {
    values.push(status);
    where.push(`status = $${values.length}`);
  }
  if (severity !== 'ALL') {
    values.push(severity);
    where.push(`severity = $${values.length}`);
  }

  const { rows } = await pool.query(
    `SELECT ${FORENSIC_ALERT_COLUMNS}
       FROM forensic_alerts
      WHERE ${where.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT $3`,
    values,
  );

  return rows as ForensicAlertRecord[];
}

export async function updateForensicAlertStatus(args: {
  userId: string;
  workspaceId?: string | null;
  alertId: string;
  status: 'ACKNOWLEDGED' | 'RESOLVED';
}): Promise<ForensicAlertRecord | null> {
  await ensureTables();

  const pool = getPool();
  const status = args.status;

  const setClause =
    status === 'RESOLVED'
      ? "status = 'RESOLVED', resolved_at = NOW(), updated_at = NOW()"
      : "status = 'ACKNOWLEDGED', acknowledged_at = COALESCE(acknowledged_at, NOW()), updated_at = NOW()";

  const { rows } = await pool.query(
    `UPDATE forensic_alerts
     SET ${setClause}
     WHERE alert_id = $1
       AND user_id = $2
       AND (($3::uuid IS NULL AND workspace_id IS NULL) OR workspace_id = $3::uuid)
     RETURNING *`,
    [args.alertId, args.userId, args.workspaceId ?? null],
  );

  if (!rows.length) return null;

  if (status === 'RESOLVED') {
    await pool.query(
      `UPDATE forensic_alert_remediation_queue
       SET queue_status = 'DONE', updated_at = NOW()
       WHERE alert_id = $1 AND user_id = $2`,
      [args.alertId, args.userId],
    );
  }

  return rows[0] as ForensicAlertRecord;
}

export async function listRemediationQueue(args: {
  userId: string;
  workspaceId?: string | null;
  status?: 'OPEN' | 'DONE' | 'ALL';
  limit?: number;
}): Promise<Array<Record<string, unknown>>> {
  await ensureTables();

  const pool = getPool();
  const limit = Math.max(1, Math.min(200, Number(args.limit || 100)));
  const status = String(args.status || 'OPEN').toUpperCase();

  const values: any[] = [args.userId, args.workspaceId ?? null, limit];
  const where: string[] = [
    'q.user_id = $1',
    '(($2::uuid IS NULL AND q.workspace_id IS NULL) OR q.workspace_id = $2::uuid)',
  ];

  if (status !== 'ALL') {
    values.push(status);
    where.push(`q.queue_status = $${values.length}`);
  }

  const { rows } = await pool.query(
    `SELECT
       q.id,
       q.alert_id,
       q.queue_status,
       q.suggested_action,
       q.route_hint,
       q.metadata,
       q.created_at,
       q.updated_at,
       a.severity,
       a.trigger_type,
       a.payload,
       a.url,
       a.scan_id
     FROM forensic_alert_remediation_queue q
     INNER JOIN forensic_alerts a
       ON a.alert_id = q.alert_id
     WHERE ${where.join(' AND ')}
     ORDER BY q.created_at DESC
     LIMIT $3`,
    values,
  );

  return rows;
}

export async function getAlertDeliverySettings(
  userId: string,
  workspaceId: string | null,
): Promise<AlertDeliverySettings> {
  await ensureTables();

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT ${FORENSIC_ALERT_DELIVERY_COLUMNS}
       FROM forensic_alert_delivery_settings
      WHERE user_id = $1
        AND (($2::uuid IS NULL AND workspace_id IS NULL) OR workspace_id = $2::uuid)
      LIMIT 1`,
    [userId, workspaceId],
  );

  if (!rows.length) {
    return {
      user_id: userId,
      workspace_id: workspaceId,
      slack_webhook_url: null,
      slack_critical_enabled: false,
      slack_warning_enabled: false,
      webhook_url: null,
      webhook_critical_enabled: false,
      webhook_warning_enabled: false,
      email_recipient: null,
      email_critical_enabled: false,
      email_warning_enabled: false,
      updated_at: new Date().toISOString(),
    };
  }

  return rows[0] as AlertDeliverySettings;
}

export async function upsertAlertDeliverySettings(args: {
  userId: string;
  workspaceId: string | null;
  slackWebhookUrl?: string | null;
  slackCriticalEnabled?: boolean;
  slackWarningEnabled?: boolean;
  webhookUrl?: string | null;
  webhookCriticalEnabled?: boolean;
  webhookWarningEnabled?: boolean;
  emailRecipient?: string | null;
  emailCriticalEnabled?: boolean;
  emailWarningEnabled?: boolean;
}): Promise<AlertDeliverySettings> {
  await ensureTables();

  const current = await getAlertDeliverySettings(args.userId, args.workspaceId);

  const nextSlackWebhook =
    typeof args.slackWebhookUrl === 'string'
      ? args.slackWebhookUrl.trim() || null
      : current.slack_webhook_url;

  if (nextSlackWebhook && !nextSlackWebhook.startsWith('https://')) {
    throw new Error('Slack webhook URL must be https');
  }

  const nextSlackCritical =
    typeof args.slackCriticalEnabled === 'boolean'
      ? args.slackCriticalEnabled
      : current.slack_critical_enabled;

  const nextSlackWarning =
    typeof args.slackWarningEnabled === 'boolean'
      ? args.slackWarningEnabled
      : current.slack_warning_enabled;

  const nextWebhook =
    typeof args.webhookUrl === 'string' ? args.webhookUrl.trim() || null : current.webhook_url;

  if (nextWebhook && !nextWebhook.startsWith('https://')) {
    throw new Error('Webhook URL must be https');
  }

  const nextWebhookCritical =
    typeof args.webhookCriticalEnabled === 'boolean'
      ? args.webhookCriticalEnabled
      : current.webhook_critical_enabled;

  const nextWebhookWarning =
    typeof args.webhookWarningEnabled === 'boolean'
      ? args.webhookWarningEnabled
      : current.webhook_warning_enabled;

  const nextEmailRecipient =
    typeof args.emailRecipient === 'string'
      ? args.emailRecipient.trim() || null
      : current.email_recipient;

  if (nextEmailRecipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmailRecipient)) {
    throw new Error('Email recipient must be valid');
  }

  const nextEmailCritical =
    typeof args.emailCriticalEnabled === 'boolean'
      ? args.emailCriticalEnabled
      : current.email_critical_enabled;

  const nextEmailWarning =
    typeof args.emailWarningEnabled === 'boolean'
      ? args.emailWarningEnabled
      : current.email_warning_enabled;

  const pool = getPool();

  if (args.workspaceId === null) {
    const { rows } = await pool.query(
      `UPDATE forensic_alert_delivery_settings
          SET slack_webhook_url = $2,
              slack_critical_enabled = $3,
              slack_warning_enabled = $4,
              webhook_url = $5,
              webhook_critical_enabled = $6,
              webhook_warning_enabled = $7,
              email_recipient = $8,
              email_critical_enabled = $9,
              email_warning_enabled = $10,
              updated_at = NOW()
        WHERE user_id = $1 AND workspace_id IS NULL
        RETURNING *`,
      [
        args.userId,
        nextSlackWebhook,
        nextSlackCritical,
        nextSlackWarning,
        nextWebhook,
        nextWebhookCritical,
        nextWebhookWarning,
        nextEmailRecipient,
        nextEmailCritical,
        nextEmailWarning,
      ],
    );

    if (rows.length) return rows[0] as AlertDeliverySettings;

    const inserted = await pool.query(
      `INSERT INTO forensic_alert_delivery_settings
         (user_id, workspace_id, slack_webhook_url, slack_critical_enabled, slack_warning_enabled,
          webhook_url, webhook_critical_enabled, webhook_warning_enabled,
          email_recipient, email_critical_enabled, email_warning_enabled,
          updated_at)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       RETURNING *`,
      [
        args.userId,
        nextSlackWebhook,
        nextSlackCritical,
        nextSlackWarning,
        nextWebhook,
        nextWebhookCritical,
        nextWebhookWarning,
        nextEmailRecipient,
        nextEmailCritical,
        nextEmailWarning,
      ],
    );
    return inserted.rows[0] as AlertDeliverySettings;
  }

  const { rows } = await pool.query(
    `INSERT INTO forensic_alert_delivery_settings
       (user_id, workspace_id, slack_webhook_url, slack_critical_enabled, slack_warning_enabled,
        webhook_url, webhook_critical_enabled, webhook_warning_enabled,
        email_recipient, email_critical_enabled, email_warning_enabled,
        updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
     ON CONFLICT (user_id, workspace_id)
     DO UPDATE SET
       slack_webhook_url = EXCLUDED.slack_webhook_url,
       slack_critical_enabled = EXCLUDED.slack_critical_enabled,
       slack_warning_enabled = EXCLUDED.slack_warning_enabled,
       webhook_url = EXCLUDED.webhook_url,
       webhook_critical_enabled = EXCLUDED.webhook_critical_enabled,
       webhook_warning_enabled = EXCLUDED.webhook_warning_enabled,
       email_recipient = EXCLUDED.email_recipient,
       email_critical_enabled = EXCLUDED.email_critical_enabled,
       email_warning_enabled = EXCLUDED.email_warning_enabled,
       updated_at = NOW()
     RETURNING *`,
    [
      args.userId,
      args.workspaceId,
      nextSlackWebhook,
      nextSlackCritical,
      nextSlackWarning,
      nextWebhook,
      nextWebhookCritical,
      nextWebhookWarning,
      nextEmailRecipient,
      nextEmailCritical,
      nextEmailWarning,
    ],
  );

  return rows[0] as AlertDeliverySettings;
}

