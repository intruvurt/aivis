import type { PromptAttributionLink } from '@aivis/shared-types/types/brandAuthorityEvidence';

/**
 * Deterministic crew findings over committed citation evidence.
 *
 * Pure function: no LLM, no I/O. Agents may describe these states but never
 * produce them. The five states stay distinct and are never merged.
 */

export type CrewFindingState =
  | 'not_checked'
  | 'absent'
  | 'cited'
  | 'mentioned_uncited'
  | 'misattributed';

/** Result of an explicit attribution check, or null when it could not be linked. */
export type AttributionCheck = 'misattributed' | 'not_misattributed' | null;

export interface ExpectedObservation {
  promptId: string;
  model: string;
}

export interface LedgerObservation {
  promptId: string;
  model: string;
  /** Scan status from scan_runs; only committed scans count as evidence. */
  scanCommitted: boolean;
  mentioned: boolean;
  cited: boolean;
  attribution: AttributionCheck;
}

export interface CrewFinding {
  promptId: string;
  model: string;
  state: CrewFindingState;
}

export function classifyObservation(obs: LedgerObservation | undefined): CrewFindingState {
  if (!obs || !obs.scanCommitted) return 'not_checked';
  if (obs.attribution === 'misattributed') return 'misattributed';
  if (obs.cited) return 'cited';
  if (obs.mentioned) return 'mentioned_uncited';
  return 'absent';
}

/**
 * One finding per expected prompt/model pair, in the order expected.
 * An expected pair with no ledger observation is reported as not_checked, never absent.
 */
export function buildCrewFindings(
  expected: ExpectedObservation[],
  observations: LedgerObservation[],
): CrewFinding[] {
  const byKey = new Map<string, LedgerObservation>();
  for (const obs of observations) byKey.set(`${obs.promptId}\u0000${obs.model}`, obs);
  return expected.map((e) => ({
    promptId: e.promptId,
    model: e.model,
    state: classifyObservation(byKey.get(`${e.promptId}\u0000${e.model}`)),
  }));
}

/**
 * Attribution is used only when exactly one prompt link matches the observation on
 * scan query, audit, brand and tenant. Missing, ambiguous, mismatched or unresolved
 * links return null, so nothing is inferred.
 */
export function resolveAttribution(
  record: { promptAttributions?: PromptAttributionLink[] },
  target: { scanQueryId: string; auditId: string; brandId: string; tenantId: string },
): AttributionCheck {
  const matches = (record.promptAttributions ?? []).filter(
    (l) =>
      l.scanQueryId === target.scanQueryId &&
      l.auditId === target.auditId &&
      l.brandId === target.brandId &&
      l.tenantId === target.tenantId,
  );
  if (matches.length !== 1) return null;
  const status = matches[0].attributionStatus;
  if (status === 'misattributed') return 'misattributed';
  if (status === 'verified') return 'not_misattributed';
  return null;
}
