/**
 * regressionAnalysis.ts — Weekly change narrative generator.
 *
 * Takes a series of regression analyses (daily synthetic audit runs) and
 * generates a human-readable "what changed this week" narrative for:
 *   - Executive dashboards (business impact framing)
 *   - Engineering alerts (regression detection + triage)
 *   - Product documentation (progress/improvements)
 *
 * The narrative is deterministic: same input diffs → same story. Safe for
 * automated reporting and compliance auditing.
 */

/**
 * Audit snapshot shape for regression testing.
 * Captures the state of a single audit run for comparison.
 */
export interface AuditSnapshot {
  captured_at: string;
  final_score: number;
  evidence_count: number;
  root_hash: string;
  category_scores: Record<string, number>;
  evidence_keys: string[];
  description: string;
  drift_notes?: string;
}

/**
 * Regression analysis result — what changed between baseline and current run.
 * Consumers (typically tests) provide this data directly.
 */
export interface RegressionResult {
  url: string;
  baseline: AuditSnapshot;
  current: AuditSnapshot;
  score_delta: number;
  evidence_count_delta: number;
  root_hash_changed: boolean;
  category_deltas: Record<string, number>;
  new_evidence_keys: string[];
  missing_evidence_keys: string[];
  is_regression: boolean;
  severity: 'none' | 'low' | 'medium' | 'high' | 'critical';
  reason: string;
}

export interface ChangeNarrative {
  period: string; // "week of 2026-06-06" or similar
  summary: string; // 1-liner: "2 regressions, 1 improvement, 3 stable"
  regressions: string[]; // critical/high/medium regressions with impact
  improvements: string[]; // score gains > 3 points
  stable: string[]; // no meaningful change
  alerts: string[]; // actionable items for engineering
}

/**
 * Generate a weekly narrative from daily regression analyses.
 *
 * Input: array of RegressionResult objects from syntheticRegression tests
 * Output: ChangeNarrative with structured story for different audiences
 */
export function generateChangeNarrative(analyses: RegressionResult[]): ChangeNarrative {
  const regressions: RegressionResult[] = [];
  const improvements: RegressionResult[] = [];
  const stable: RegressionResult[] = [];

  for (const analysis of analyses) {
    if (analysis.severity === 'critical') {
      regressions.push(analysis);
    } else if (analysis.severity === 'high' && analysis.is_regression) {
      regressions.push(analysis);
    } else if (analysis.severity === 'medium' && analysis.is_regression) {
      regressions.push(analysis);
    } else if (analysis.score_delta > 3) {
      improvements.push(analysis);
    } else if (analysis.score_delta >= -3) {
      stable.push(analysis);
    } else {
      // Small negative changes, likely expected drift
      stable.push(analysis);
    }
  }

  const regressionNarratives = regressions.map((r) => {
    const impact =
      r.severity === 'critical'
        ? '🚨 CRITICAL'
        : r.severity === 'high'
          ? '⚠️ HIGH'
          : '⚠ MEDIUM';
    return `${impact}: ${r.url} — ${r.reason}`;
  });

  const improvementNarratives = improvements.map(
    (i) =>
      `✅ ${i.url}: +${i.score_delta} points (${Object.entries(i.category_deltas)
        .filter(([_, d]) => d > 0)
        .map(([cat, d]) => `${cat.replace('_', ' ')}: +${d}`)
        .join(', ')})`,
  );

  const stableNarratives = stable.slice(0, 3).map((s) => `—  ${s.url}: no change`);

  const summary = `${regressions.length} regressions, ${improvements.length} improvements, ${stable.length} stable`;

  const alerts: string[] = [];
  for (const r of regressions) {
    if (r.root_hash_changed) {
      alerts.push(
        `ALERT: root_hash mismatch on ${r.url} — BRAG chain integrity broken, check evidence extraction`,
      );
    } else if (r.missing_evidence_keys.length > 0) {
      alerts.push(
        `ALERT: ${r.url} missing keys [${r.missing_evidence_keys.join(', ')}] — feature regression or extraction bug`,
      );
    } else if (r.evidence_count_delta < -5) {
      alerts.push(
        `ALERT: ${r.url} evidence count dropped ${r.evidence_count_delta} — scraper may be broken`,
      );
    }
  }

  const weekLabel = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

  return {
    period: `week of ${weekLabel}`,
    summary,
    regressions: regressionNarratives,
    improvements: improvementNarratives,
    stable: stableNarratives,
    alerts,
  };
}

/**
 * Render the narrative for Slack / email / dashboard display.
 *
 * Simple markdown format so it can be sent as-is to Slack, rendered in
 * email, or displayed in a web dashboard.
 */
export function renderChangeNarrative(narrative: ChangeNarrative): string {
  const lines: string[] = [];

  lines.push(`## ${narrative.period}`);
  lines.push('');
  lines.push(`**${narrative.summary}**`);
  lines.push('');

  if (narrative.regressions.length > 0) {
    lines.push('### ⚠️ Regressions');
    narrative.regressions.forEach((r) => lines.push(`- ${r}`));
    lines.push('');
  }

  if (narrative.improvements.length > 0) {
    lines.push('### ✅ Improvements');
    narrative.improvements.forEach((i) => lines.push(`- ${i}`));
    lines.push('');
  }

  if (narrative.stable.length > 0) {
    lines.push('### — Stable');
    narrative.stable.forEach((s) => lines.push(`- ${s}`));
    lines.push('');
  }

  if (narrative.alerts.length > 0) {
    lines.push('### 🚨 Alerts');
    narrative.alerts.forEach((a) => lines.push(`- ${a}`));
    lines.push('');
  }

  return lines.join('\n');
}
