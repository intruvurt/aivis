/**
 * forensicProvenance.ts — single source of truth for Law 1 & Law 2.
 *
 * Law 1 (No Audit Without Evidence): every audit must produce the full
 * forensic bundle (audit_id, evidence_bundle, raw_capture, model_output,
 * brag_chain, hash). If any component is missing the audit is NON_FORENSIC and
 * must never be silently treated as a real, scoreable result.
 *
 * Law 2 (Synthetic Must Never Masquerade As Production): any fallback / mock /
 * simulated result must carry the verbatim SYNTHETIC_LABELS and be excluded
 * from scoring and the ledger, in every surface (UI, API, exports, PDFs).
 *
 * This module computes the AuditProvenance stamp. It is pure and deterministic
 * — no DB, no env side effects — so it can be applied at any result boundary
 * and unit-tested in isolation. Downstream writers MUST honor
 * `suitable_for_scoring` / `included_in_ledger`.
 */
import type {
  AuditProvenance,
  EvidenceProvenanceTag,
  ForensicComponent,
  ForensicStatus,
} from '@aivis/shared-types';
// Runtime values come from the types barrel directly: the package root also
// star-exports shared/dist/runtimeShims.js, whose empty stubs
// (SYNTHETIC_LABELS = {}, REQUIRED_FORENSIC_COMPONENTS = []) shadow the real
// constants. With the stubs, every synthetic result threw on spread and every
// audit was marked FORENSIC.
import {
  REQUIRED_FORENSIC_COMPONENTS,
  SYNTHETIC_LABELS,
} from '@aivis/shared-types/types/index';

/** The forensic bundle a real audit must produce. Presence = truthy & non-empty. */
export interface ForensicBundle {
  audit_id?: string | null;
  evidence_bundle?: unknown;
  raw_capture?: unknown;
  model_output?: unknown;
  brag_chain?: unknown;
  hash?: string | null;
}

function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  return true;
}

/** Which required components are missing from the bundle. */
export function missingForensicComponents(bundle: ForensicBundle): ForensicComponent[] {
  return REQUIRED_FORENSIC_COMPONENTS.filter((key) => !isPresent((bundle as Record<string, unknown>)[key]));
}

/** FORENSIC iff every required component is present; otherwise NON_FORENSIC. */
export function computeForensicStatus(bundle: ForensicBundle): {
  status: ForensicStatus;
  missing: ForensicComponent[];
} {
  const missing = missingForensicComponents(bundle);
  return { status: missing.length === 0 ? 'FORENSIC' : 'NON_FORENSIC', missing };
}

/**
 * AnalysisResponse.score_source values that denote a SYNTHETIC (non-captured)
 * result. Keep in sync with the score_source union in @shared/types.
 */
const SYNTHETIC_SCORE_SOURCES = new Set([
  'preview',
  'ai_fallback',
  'deterministic_fallback',
]);

/**
 * Build the provenance stamp. A result is SYNTHETIC if explicitly flagged, if
 * its score_source is a synthetic source, or if it is NON_FORENSIC. Synthetic
 * OR non-forensic results are never suitable for scoring and never enter the
 * ledger, and carry the verbatim SYNTHETIC_LABELS.
 */
export function buildAuditProvenance(input: {
  bundle?: ForensicBundle;
  scoreSource?: string | null;
  synthetic?: boolean;
  syntheticReason?: string | null;
}): AuditProvenance {
  const { status, missing } = computeForensicStatus(input.bundle ?? {});

  const sourceSynthetic =
    typeof input.scoreSource === 'string' && SYNTHETIC_SCORE_SOURCES.has(input.scoreSource);
  const isNonForensic = status === 'NON_FORENSIC';
  const isSynthetic = Boolean(input.synthetic) || sourceSynthetic || isNonForensic;

  const provenance: EvidenceProvenanceTag = isSynthetic ? 'SYNTHETIC' : 'PRODUCTION';

  let syntheticReason: string | null = input.syntheticReason ?? null;
  if (!syntheticReason) {
    if (sourceSynthetic) syntheticReason = `synthetic score_source: ${input.scoreSource}`;
    else if (isNonForensic) syntheticReason = `non-forensic: missing ${missing.join(', ')}`;
  }

  const suitable_for_scoring = !isSynthetic && status === 'FORENSIC';
  const included_in_ledger = suitable_for_scoring;

  const labels: string[] = [];
  if (isSynthetic) labels.push(...SYNTHETIC_LABELS);
  else if (isNonForensic) labels.push('NON_FORENSIC', 'NOT SUITABLE FOR SCORING');

  return {
    provenance,
    forensic_status: status,
    missing_components: missing,
    synthetic_reason: syntheticReason,
    suitable_for_scoring,
    included_in_ledger,
    labels,
  };
}

/** Convenience: a fully-synthetic stamp with an explicit reason (fallback paths). */
export function syntheticProvenance(reason: string): AuditProvenance {
  return buildAuditProvenance({ synthetic: true, syntheticReason: reason });
}
