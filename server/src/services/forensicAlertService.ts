import { getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';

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
  updated_at: string;
}

let ensureTablesPromise: Promise<void> | null = null;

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
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, workspace_id)
      )
    `);
  })();

  return ensureTablesPromise;
}

async function getLatestPriorSnapshot(
  userId: string,
  normalizedUrl: string,
  currentAuditId: string,
): Promise<{ final_score: number; schema_score: number; citation_score: number } | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT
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

  if (alert.severity === 'CRITICAL' && !settings.slack_critical_enabled) return;
  if (alert.severity === 'WARNING' && !settings.slack_warning_enabled) return;
  if (alert.severity === 'INFO') return;

  const payload = alert.payload;
  const text = [
    `AiVIS Forensic Alert: ${alert.severity} ${alert.trigger_type}`,
    `URL: ${alert.url}`,
    `Module: ${payload.module}`,
    `Score: ${payload.previous_score} -> ${payload.new_score}`,
    `Reason: ${payload.diff_reason}`,
    `Estimated Citation Probability Impact: ${payload.citation_probability_delta_estimate}%`,
  ].join('\n');

  const res = await fetch(settings.slack_webhook_url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`Slack webhook failed with status ${res.status}`);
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
    const workspaceProbe = await getPool().query(
      `SELECT workspace_id FROM audits WHERE id = $1 LIMIT 1`,
      [args.auditRunId],
    ).catch(() => ({ rows: [] as Array<{ workspace_id: string | null }> }));
    resolvedWorkspaceId = workspaceProbe.rows[0]?.workspace_id ?? null;
  }

  const prior = await getLatestPriorSnapshot(args.userId, args.normalizedUrl, args.auditRunId);
  if (!prior) return;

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
        module: 'Overall Visibility',
        previous_score: previousFinal,
        new_score: newFinal,
        diff_reason: `Composite score regressed by ${overallDrop.toFixed(1)} points.`,
        citation_probability_delta_estimate: estimateCitationProbabilityDelta(previousFinal, newFinal),
      },
    });
  }

  if (previousSchema > 0 && newSchema === 0) {
    alertCandidates.push({
      severity: 'CRITICAL',
      triggerType: 'SCHEMA_INVALIDATION',
      payload: {
        module: 'Schema_Structured_Data',
        previous_score: previousSchema,
        new_score: newSchema,
        diff_reason: "Schema score dropped to 0. High probability of missing or invalid structured data (for example missing sameAs or Organization graph integrity).",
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
        module: 'Citation Signals',
        previous_score: previousCitation,
        new_score: newCitation,
        diff_reason: `Citation signal score regressed by ${citationDrop.toFixed(1)} points.`,
        citation_probability_delta_estimate: estimateCitationProbabilityDelta(previousCitation, newCitation),
      },
    });
  }

  if (!alertCandidates.length) return;

  const pool = getPool();

  const settings = await getAlertDeliverySettings(args.userId, resolvedWorkspaceId).catch(
    () => null,
  );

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
      title: `${candidate.severity}: ${candidate.triggerType.replace(/_/g, ' ')}`,
      message: `${candidate.payload.module} moved from ${candidate.payload.previous_score.toFixed(1)} to ${candidate.payload.new_score.toFixed(1)}.`,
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
    `SELECT *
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
    `SELECT *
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
}): Promise<AlertDeliverySettings> {
  await ensureTables();

  const current = await getAlertDeliverySettings(args.userId, args.workspaceId);
  const nextWebhook =
    typeof args.slackWebhookUrl === 'string'
      ? args.slackWebhookUrl.trim() || null
      : current.slack_webhook_url;

  if (nextWebhook && !nextWebhook.startsWith('https://')) {
    throw new Error('Slack webhook URL must be https');
  }

  const nextCritical =
    typeof args.slackCriticalEnabled === 'boolean'
      ? args.slackCriticalEnabled
      : current.slack_critical_enabled;

  const nextWarning =
    typeof args.slackWarningEnabled === 'boolean'
      ? args.slackWarningEnabled
      : current.slack_warning_enabled;

  const pool = getPool();
  const { rows } = await pool.query(
    `INSERT INTO forensic_alert_delivery_settings
       (user_id, workspace_id, slack_webhook_url, slack_critical_enabled, slack_warning_enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (user_id, workspace_id)
     DO UPDATE SET
       slack_webhook_url = EXCLUDED.slack_webhook_url,
       slack_critical_enabled = EXCLUDED.slack_critical_enabled,
       slack_warning_enabled = EXCLUDED.slack_warning_enabled,
       updated_at = NOW()
     RETURNING *`,
    [args.userId, args.workspaceId, nextWebhook, nextCritical, nextWarning],
  );

  return rows[0] as AlertDeliverySettings;
}
