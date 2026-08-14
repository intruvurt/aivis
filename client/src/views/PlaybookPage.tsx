import { useCallback, useEffect, useState } from 'react';

/**
 * Consumes GET /api/user/visibility/dashboard (see Section 8/11 of the
 * Visibility Intelligence architecture — ownerType: "USER", workspace-scoped).
 * This hook does not call any platform/aggregate endpoint and does not
 * accept workspaceId as an argument — it is always derived server-side
 * from the authenticated session, never from client state.
 */

export type PlaybookProgressStatus = 'loading' | 'error' | 'empty' | 'ready';

export interface PlaybookProgress {
  status: PlaybookProgressStatus;
  citationRate: number | null;
  totalAuditsRun: number;
  lastAuditAt: string | null;
  daysSinceFirstAudit: number | null;
  /** Index into the WORKFLOW array (0–5) the user is currently on. */
  currentWorkflowStep: number;
  /** Index into the GLIDEPATH array (0–4) matching elapsed time since first audit. */
  currentGlidepathWeekIndex: number;
  refetch: () => void;
}

interface DashboardSummary {
  citationRate: number;
  totalQueriesTracked: number;
  totalAuditsRun: number;
  lastAuditAt: string | null;
}

interface DashboardResponse {
  ownerType: 'USER';
  summary: DashboardSummary;
  scoreHistory: Array<{ auditId: string; citationRate: number; recordedAt: string }>;
}

const INITIAL: Omit<PlaybookProgress, 'refetch'> = {
  status: 'loading',
  citationRate: null,
  totalAuditsRun: 0,
  lastAuditAt: null,
  daysSinceFirstAudit: null,
  currentWorkflowStep: 0,
  currentGlidepathWeekIndex: 0,
};

export function usePlaybookProgress(): PlaybookProgress {
  const [state, setState] = useState(INITIAL);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading' }));
    try {
      const res = await fetch('/api/user/visibility/dashboard', { credentials: 'include' });
      if (!res.ok) throw new Error(`dashboard request failed: ${res.status}`);
      const data: DashboardResponse = await res.json();

      if (!data.summary || data.summary.totalAuditsRun === 0) {
        setState({ ...INITIAL, status: 'empty' });
        return;
      }

      const firstAuditAt =
        data.scoreHistory && data.scoreHistory.length > 0
          ? data.scoreHistory[data.scoreHistory.length - 1].recordedAt
          : data.summary.lastAuditAt;

      const daysSinceFirstAudit = firstAuditAt
        ? Math.floor((Date.now() - new Date(firstAuditAt).getTime()) / 86_400_000)
        : null;

      setState({
        status: 'ready',
        citationRate: data.summary.citationRate,
        totalAuditsRun: data.summary.totalAuditsRun,
        lastAuditAt: data.summary.lastAuditAt,
        daysSinceFirstAudit,
        currentWorkflowStep: deriveWorkflowStep(data.summary, daysSinceFirstAudit),
        currentGlidepathWeekIndex: deriveGlidepathWeek(daysSinceFirstAudit),
      });
    } catch {
      setState((s) => ({ ...s, status: 'error' }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, refetch: load };
}

/**
 * Heuristic, not a business-logic source of truth: this hook has no visibility
 * into Score Fix completion or Citation Testing runs, so "current step" is
 * inferred from audit count and elapsed time only. If Score Fix / Citation
 * Testing expose their own completion state via API, wire those in here
 * directly instead of estimating from time elapsed.
 */
function deriveWorkflowStep(
  summary: DashboardSummary,
  daysSinceFirstAudit: number | null
): number {
  if (summary.totalAuditsRun === 0) return 0; // Measure
  if (summary.totalAuditsRun === 1) return 2; // has a baseline, hasn't re-audited yet — Fix
  if (daysSinceFirstAudit !== null && daysSinceFirstAudit < 14) return 3; // Verify
  if (daysSinceFirstAudit !== null && daysSinceFirstAudit < 60) return 4; // Track
  return 5; // Benchmark
}

function deriveGlidepathWeek(daysSinceFirstAudit: number | null): number {
  if (daysSinceFirstAudit === null) return 0;
  const week = Math.floor(daysSinceFirstAudit / 7) + 1;
  if (week <= 1) return 0;
  if (week <= 3) return 1;
  if (week <= 6) return 2;
  if (week <= 8) return 3;
  return 4;
}