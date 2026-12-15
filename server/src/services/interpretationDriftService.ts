import { getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';
import { sendAlert, type AlertType } from './alertService.js';
import {
  INTERPRETATION_DRIFT_POLICY,
  uiTierFromCanonical,
  type CanonicalTier,
  type LegacyTier,
} from '@aivis/shared-types';

type DriftLevel = 'stable' | 'warning' | 'critical';

type InterpretationVector = {
  entity_labels: string[];
  category_label: string | null;
  confidence_language_score: number;
  citation_sources: string[];
  competitive_substitutions: string[];
  hallucinated_associations: string[];
};

type InterpretationDriftMetrics = {
  overall: number;
  entity_label_shift: number;
  category_shift: number;
  confidence_language_drift: number;
  citation_source_shift: number;
  competitor_substitution_drift: number;
  hallucination_association_drift: number;
};

type RemediationVerification = {
  status: 'verified_improved' | 'no_material_change' | 'regressed' | 'not_applicable';
  candidate_detected: boolean;
  baseline_drift_score: number | null;
  current_drift_score: number;
  delta: number | null;
  rationale: string;
};

export type CaptureInterpretationSnapshotInput = {
  userId: string;
  workspaceId?: string | null;
  auditId?: string | null;
  url: string;
  tier: CanonicalTier | LegacyTier | string;
  currentScore: number;
  currentResult: Record<string, unknown>;
  trigger?: 'audit_complete' | 'scheduler' | 'rescan';
};

export type CaptureInterpretationSnapshotResult = {
  inserted: boolean;
  skippedReason?:
  | 'feature_not_enabled_for_tier'
  | 'weekly_cap_reached'
  | 'not_due_yet'
  | 'missing_user_or_url'
  | 'storage_error'
  | 'not_measured';
  driftLevel?: DriftLevel;
  /**
   * 'first_snapshot' when there was no earlier snapshot for this URL: the
   * metrics compare the result with itself, so 0 drift means "baseline
   * recorded", not "measured as stable".
   */
  comparison?: 'first_snapshot' | 'vs_previous_snapshot';
  metrics?: InterpretationDriftMetrics;
  verify?: RemediationVerification;
  policy: {
    weeklySnapshotCap: number;
    warningThreshold: number;
    criticalThreshold: number;
  };
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SNAPSHOT_DUE_MS = 6 * 24 * 60 * 60 * 1000;
const MAX_SCHEDULED_SNAPSHOTS_PER_RUN = 40;

let ensureTablesPromise: Promise<void> | null = null;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeTextToken(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s\-_.:/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSet(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values
        .map((value) => normalizeTextToken(String(value || '')))
        .filter(Boolean)
        .slice(0, 30),
    ),
  );
}

function getWeekBucketStart(date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay();
  const delta = day === 0 ? 6 : day - 1;
  utc.setUTCDate(utc.getUTCDate() - delta);
  return utc.toISOString().slice(0, 10);
}

function jaccardDistance(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  const union = new Set([...left, ...right]);
  if (union.size === 0) return 0;
  let overlap = 0;
  for (const item of left) {
    if (right.has(item)) overlap += 1;
  }
  return Number((1 - overlap / union.size).toFixed(4));
}

/** True when the audit's AI measurement did not run (every probe failed). */
export function isUnmeasuredResult(result: Record<string, unknown> | null | undefined): boolean {
  const r = (result || {}) as any;
  return (
    r?.answer_presence?.measurement_status === 'not_measured' ||
    r?.audit_lifecycle?.status === 'unavailable'
  );
}

function extractInterpretationVector(result: Record<string, unknown>): InterpretationVector {
  const entityNames = normalizeSet((result as any)?.entity_names);
  const businessIdentity = ((result as any)?.business_identity || {}) as Record<string, unknown>;
  const explicitEntity = normalizeTextToken(String(businessIdentity?.entity_name || ''));
  const category = normalizeTextToken(String(
    businessIdentity?.primary_category ||
    (result as any)?.entity_category ||
    (result as any)?.brand_category ||
    '',
  ));

  const citationCoverageRaw = Number(
    (result as any)?.brag_validation?.coverage_ratio ??
    (result as any)?.truth_packet?.brag?.coverage_ratio ??
    (result as any)?.retrieval_state?.citationProbability ??
    0,
  );

  const citationSources = normalizeSet(
    (result as any)?.citation_sources ||
    (result as any)?.retrieval_context?.sources ||
    (result as any)?.citation_domains ||
    [],
  );

  const competitorSubstitutions = normalizeSet(
    (result as any)?.competitive_substitutions ||
    (result as any)?.competitor_analysis?.substitutions ||
    (result as any)?.competitor_displacement?.substitutions ||
    [],
  );

  const hallucinatedAssociations = normalizeSet(
    (result as any)?.hallucinated_associations ||
    (((result as any)?.evidence_fix_plan?.issues || []) as unknown[])
      .map((issue) => String((issue as Record<string, unknown>)?.title || (issue as Record<string, unknown>)?.issue || ''))
      .filter((line) => /hallucinat|misclass|wrong\s+category|incorrect\s+association/i.test(line)),
  );

  const labels = Array.from(new Set([...(explicitEntity ? [explicitEntity] : []), ...entityNames])).slice(0, 20);

  return {
    entity_labels: labels,
    category_label: category || null,
    confidence_language_score: clamp01(citationCoverageRaw),
    citation_sources: citationSources,
    competitive_substitutions: competitorSubstitutions,
    hallucinated_associations: hallucinatedAssociations,
  };
}

function computeInterpretationDrift(
  baseline: InterpretationVector,
  current: InterpretationVector,
): InterpretationDriftMetrics {
  const entityLabelShift = jaccardDistance(baseline.entity_labels, current.entity_labels);

  const categoryShift =
    baseline.category_label && current.category_label
      ? baseline.category_label === current.category_label
        ? 0
        : 1
      : 0;

  const confidenceLanguageDrift = Number(
    Math.abs(current.confidence_language_score - baseline.confidence_language_score).toFixed(4),
  );

  const citationSourceShift = jaccardDistance(baseline.citation_sources, current.citation_sources);
  const competitorSubstitutionDrift = jaccardDistance(
    baseline.competitive_substitutions,
    current.competitive_substitutions,
  );
  const hallucinationAssociationDrift = jaccardDistance(
    baseline.hallucinated_associations,
    current.hallucinated_associations,
  );

  const overall = clamp01(
    entityLabelShift * 0.25 +
    categoryShift * 0.2 +
    confidenceLanguageDrift * 0.2 +
    citationSourceShift * 0.15 +
    competitorSubstitutionDrift * 0.1 +
    hallucinationAssociationDrift * 0.1,
  );

  return {
    overall: Number(overall.toFixed(4)),
    entity_label_shift: entityLabelShift,
    category_shift: categoryShift,
    confidence_language_drift: confidenceLanguageDrift,
    citation_source_shift: citationSourceShift,
    competitor_substitution_drift: competitorSubstitutionDrift,
    hallucination_association_drift: hallucinationAssociationDrift,
  };
}

function computeDriftLevel(
  metrics: InterpretationDriftMetrics,
  warningThreshold: number,
  criticalThreshold: number,
): DriftLevel {
  if (metrics.overall >= criticalThreshold) return 'critical';
  if (metrics.overall >= warningThreshold) return 'warning';
  return 'stable';
}

function detectRemediationCandidate(result: Record<string, unknown>): boolean {
  const issueCount = Number((result as any)?.evidence_fix_plan?.issue_count || 0);
  if (Number.isFinite(issueCount) && issueCount > 0) return true;
  const remediationChecklist = (result as any)?.remediation_artifacts?.checklist;
  return Array.isArray(remediationChecklist) && remediationChecklist.length > 0;
}

function buildRemediationVerification(args: {
  previousDriftScore: number | null;
  currentDriftScore: number;
  remediationCandidateDetected: boolean;
}): RemediationVerification {
  const { previousDriftScore, currentDriftScore, remediationCandidateDetected } = args;

  if (!remediationCandidateDetected || previousDriftScore == null) {
    return {
      status: 'not_applicable',
      candidate_detected: remediationCandidateDetected,
      baseline_drift_score: previousDriftScore,
      current_drift_score: currentDriftScore,
      delta: null,
      rationale: 'No eligible remediation baseline found for verification.',
    };
  }

  const delta = Number((previousDriftScore - currentDriftScore).toFixed(4));
  if (delta >= 0.08) {
    return {
      status: 'verified_improved',
      candidate_detected: true,
      baseline_drift_score: previousDriftScore,
      current_drift_score: currentDriftScore,
      delta,
      rationale: 'Interpretation drift improved after remediation evidence was present.',
    };
  }

  if (delta <= -0.05) {
    return {
      status: 'regressed',
      candidate_detected: true,
      baseline_drift_score: previousDriftScore,
      current_drift_score: currentDriftScore,
      delta,
      rationale: 'Interpretation drift worsened versus remediation baseline.',
    };
  }

  return {
    status: 'no_material_change',
    candidate_detected: true,
    baseline_drift_score: previousDriftScore,
    current_drift_score: currentDriftScore,
    delta,
    rationale: 'Remediation signal detected, but interpretation movement was below material threshold.',
  };
}

function normalizeTier(tier: CanonicalTier | LegacyTier | string): CanonicalTier {
  return uiTierFromCanonical(String(tier || 'observer').toLowerCase() as CanonicalTier | LegacyTier);
}

async function ensureTables(): Promise<void> {
  if (ensureTablesPromise) return ensureTablesPromise;

  ensureTablesPromise = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS interpretation_drift_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        tier TEXT NOT NULL,
        snapshot_week DATE NOT NULL,
        interpretation_vector JSONB NOT NULL,
        drift_metrics JSONB NOT NULL,
        drift_level VARCHAR(16) NOT NULL,
        remediation_verify JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_interp_drift_tenant_week
      ON interpretation_drift_snapshots(user_id, workspace_id, snapshot_week DESC)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_interp_drift_url_created
      ON interpretation_drift_snapshots(user_id, url, created_at DESC)
    `);
  })();

  return ensureTablesPromise;
}

async function getLatestSnapshot(userId: string, workspaceId: string | null, url: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, interpretation_vector, drift_metrics, created_at
     FROM interpretation_drift_snapshots
     WHERE user_id = $1
       AND ($2::uuid IS NULL OR workspace_id = $2::uuid)
       AND url = $3
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, workspaceId, url],
  );
  return rows[0] || null;
}

async function countTenantSnapshotsThisWeek(
  userId: string,
  workspaceId: string | null,
  snapshotWeek: string,
): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM interpretation_drift_snapshots
     WHERE user_id = $1
       AND ($2::uuid IS NULL OR workspace_id = $2::uuid)
       AND snapshot_week = $3::date`,
    [userId, workspaceId, snapshotWeek],
  );
  return Math.max(0, Number(rows[0]?.count || 0));
}

function buildAlertTemplate(args: {
  level: DriftLevel;
  url: string;
  tier: CanonicalTier;
  metrics: InterpretationDriftMetrics;
  verify: RemediationVerification;
}): {
  alertType: AlertType;
  eventType: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
} {
  const misunderstanding =
    args.metrics.category_shift >= 1 ||
    args.metrics.competitor_substitution_drift >= 0.5 ||
    args.metrics.hallucination_association_drift >= 0.5;

  const alertType: AlertType = misunderstanding
    ? 'ai_misunderstanding'
    : args.level === 'critical'
      ? 'interpretation_drift_critical'
      : 'interpretation_drift_warning';

  const eventType = misunderstanding
    ? 'ai_misunderstanding_alert'
    : args.level === 'critical'
      ? 'interpretation_drift_critical'
      : 'interpretation_drift_warning';

  const title = misunderstanding
    ? 'AI misunderstanding detected'
    : args.level === 'critical'
      ? 'Critical interpretation drift detected'
      : 'Interpretation drift warning';

  const message = misunderstanding
    ? `AI systems changed how they represent ${args.url}. Category/classification or competitive substitution drift crossed threshold.`
    : `Interpretation drift score is ${(args.metrics.overall * 100).toFixed(1)}% for ${args.url}. Verify remediation and rerun high-intent checks.`;

  return {
    alertType,
    eventType,
    title,
    message,
    metadata: {
      url: args.url,
      tier: args.tier,
      drift_level: args.level,
      interpretation_drift: args.metrics,
      remediation_verify: args.verify,
      misunderstanding,
    },
  };
}

export async function captureInterpretationDriftSnapshot(
  input: CaptureInterpretationSnapshotInput,
): Promise<CaptureInterpretationSnapshotResult> {
  const userId = String(input.userId || '').trim();
  const workspaceId = input.workspaceId ? String(input.workspaceId).trim() : null;
  const url = String(input.url || '').trim();

  const tier = normalizeTier(input.tier);
  const policy = INTERPRETATION_DRIFT_POLICY[tier];

  if (!userId || !url) {
    return {
      inserted: false,
      skippedReason: 'missing_user_or_url',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  if (!policy.enabled) {
    return {
      inserted: false,
      skippedReason: 'feature_not_enabled_for_tier',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  await ensureTables();

  const snapshotWeek = getWeekBucketStart();
  const countThisWeek = await countTenantSnapshotsThisWeek(userId, workspaceId, snapshotWeek);
  if (countThisWeek >= policy.weeklySnapshotCap) {
    return {
      inserted: false,
      skippedReason: 'weekly_cap_reached',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  const latest = await getLatestSnapshot(userId, workspaceId, url);
  const latestCreatedAt = latest?.created_at ? new Date(latest.created_at).getTime() : 0;
  const now = Date.now();
  if (latestCreatedAt > 0 && now - latestCreatedAt < SNAPSHOT_DUE_MS) {
    return {
      inserted: false,
      skippedReason: 'not_due_yet',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  // An audit whose AI probes all failed has no interpretation to measure.
  // Storing it would make the next real audit look like a large drift.
  if (isUnmeasuredResult(input.currentResult)) {
    return {
      inserted: false,
      skippedReason: 'not_measured',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  const currentVector = extractInterpretationVector(input.currentResult);
  const comparison: 'first_snapshot' | 'vs_previous_snapshot' =
    latest?.interpretation_vector && typeof latest.interpretation_vector === 'object'
      ? 'vs_previous_snapshot'
      : 'first_snapshot';

  let baselineVector = currentVector;
  let baselineDriftScore: number | null = null;
  if (latest?.interpretation_vector && typeof latest.interpretation_vector === 'object') {
    baselineVector = latest.interpretation_vector as InterpretationVector;
  }
  if (latest?.drift_metrics && typeof latest.drift_metrics === 'object') {
    const baseline = Number((latest.drift_metrics as Record<string, unknown>).overall || 0);
    baselineDriftScore = Number.isFinite(baseline) ? baseline : null;
  }

  const metrics = computeInterpretationDrift(baselineVector, currentVector);
  const level = computeDriftLevel(metrics, policy.warningThreshold, policy.criticalThreshold);

  const remediationVerify = buildRemediationVerification({
    previousDriftScore: baselineDriftScore,
    currentDriftScore: metrics.overall,
    remediationCandidateDetected: detectRemediationCandidate(input.currentResult),
  });

  const pool = getPool();
  try {
    await pool.query(
      `INSERT INTO interpretation_drift_snapshots (
         user_id,
         workspace_id,
         audit_id,
         url,
         tier,
         snapshot_week,
         interpretation_vector,
         drift_metrics,
         drift_level,
         remediation_verify
       ) VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6::date, $7::jsonb, $8::jsonb, $9, $10::jsonb)`,
      [
        userId,
        workspaceId,
        input.auditId || null,
        url,
        tier,
        snapshotWeek,
        JSON.stringify(currentVector),
        JSON.stringify(metrics),
        level,
        JSON.stringify(remediationVerify),
      ],
    );
  } catch {
    return {
      inserted: false,
      skippedReason: 'storage_error',
      policy: {
        weeklySnapshotCap: policy.weeklySnapshotCap,
        warningThreshold: policy.warningThreshold,
        criticalThreshold: policy.criticalThreshold,
      },
    };
  }

  if (
    level !== 'stable' ||
    metrics.category_shift >= 1 ||
    metrics.competitor_substitution_drift >= policy.competitorSubstitutionThreshold
  ) {
    const alertTemplate = buildAlertTemplate({
      level,
      url,
      tier,
      metrics,
      verify: remediationVerify,
    });

    await createUserNotification({
      userId,
      eventType: alertTemplate.eventType,
      title: alertTemplate.title,
      message: alertTemplate.message,
      metadata: alertTemplate.metadata,
    }).catch(() => undefined);

    await sendAlert(userId, {
      type: alertTemplate.alertType,
      title: alertTemplate.title,
      body: alertTemplate.message,
      metadata: alertTemplate.metadata,
    }).catch(() => undefined);
  }

  return {
    inserted: true,
    driftLevel: level,
    comparison,
    metrics,
    verify: remediationVerify,
    policy: {
      weeklySnapshotCap: policy.weeklySnapshotCap,
      warningThreshold: policy.warningThreshold,
      criticalThreshold: policy.criticalThreshold,
    },
  };
}

export async function processDueInterpretationDriftSnapshots(): Promise<{
  evaluated: number;
  inserted: number;
  skipped: number;
}> {
  await ensureTables();

  const pool = getPool();
  const { rows } = await pool.query(
    `WITH ranked AS (
       SELECT
         a.id AS audit_id,
         a.user_id,
         a.workspace_id,
         a.url,
         a.visibility_score,
         a.result,
         COALESCE(u.tier, 'observer') AS tier,
         a.created_at,
         ROW_NUMBER() OVER (
           PARTITION BY a.user_id, COALESCE(a.workspace_id::text, ''), a.url
           ORDER BY a.created_at DESC
         ) AS rn
       FROM audits a
       JOIN users u ON u.id = a.user_id
       WHERE a.status = 'completed'
         AND a.result IS NOT NULL
         AND a.created_at >= NOW() - INTERVAL '45 days'
     )
     SELECT audit_id, user_id, workspace_id, url, visibility_score, result, tier, created_at
     FROM ranked
     WHERE rn = 1
     ORDER BY created_at DESC
     LIMIT $1`,
    [MAX_SCHEDULED_SNAPSHOTS_PER_RUN],
  );

  let inserted = 0;
  let skipped = 0;

  for (const row of rows) {
    const result = (row.result || {}) as Record<string, unknown>;
    const capture = await captureInterpretationDriftSnapshot({
      userId: String(row.user_id),
      workspaceId: row.workspace_id ? String(row.workspace_id) : null,
      auditId: String(row.audit_id),
      url: String(row.url || ''),
      tier: String(row.tier || 'observer'),
      currentScore: Number(row.visibility_score || 0),
      currentResult: result,
      trigger: 'scheduler',
    });

    if (capture.inserted) inserted += 1;
    else skipped += 1;
  }

  return {
    evaluated: rows.length,
    inserted,
    skipped,
  };
}
