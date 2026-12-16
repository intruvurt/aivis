/**
 * Deterministic investigation over committed evidence.
 *
 * No LLM and no I/O. The caller passes committed ledger observations that already
 * belong to the tenant. The output is findings plus plain-language counts. Anything
 * not observed is reported as not checked, never as absent.
 */
import {
  buildCrewFindings,
  type CrewFinding,
  type CrewFindingState,
  type ExpectedObservation,
  type LedgerObservation,
} from './crewFindings.js';

export interface InvestigationResult {
  evidenceState: 'citation_bound' | 'pending_ledger_commit';
  findings: CrewFinding[];
  counts: Record<CrewFindingState, number>;
  summary: string;
}

const EMPTY_COUNTS: Record<CrewFindingState, number> = {
  not_checked: 0,
  absent: 0,
  cited: 0,
  mentioned_uncited: 0,
  misattributed: 0,
};

/** Tenant-facing wording. Never shows internal state names. */
const PLAIN: Record<CrewFindingState, string> = {
  not_checked: 'not checked yet',
  absent: 'not found',
  cited: 'cited',
  mentioned_uncited: 'mentioned without a citation',
  misattributed: 'attributed to the wrong brand',
};

export function investigate(
  expected: ExpectedObservation[],
  committed: LedgerObservation[],
): InvestigationResult {
  const usable = committed.filter((o) => o.scanCommitted);
  const findings = buildCrewFindings(expected, usable);

  const counts = { ...EMPTY_COUNTS };
  for (const f of findings) counts[f.state] += 1;

  const evidenceState = usable.length > 0 ? 'citation_bound' : 'pending_ledger_commit';
  const parts = (Object.keys(PLAIN) as CrewFindingState[])
    .filter((state) => counts[state] > 0)
    .map((state) => `${counts[state]} ${PLAIN[state]}`);
  const summary =
    evidenceState === 'pending_ledger_commit'
      ? 'No finished scans yet. Results will appear once checks complete.'
      : parts.length
        ? `${parts.join(', ')}.`
        : 'No checks were requested.';

  return { evidenceState, findings, counts, summary };
}
