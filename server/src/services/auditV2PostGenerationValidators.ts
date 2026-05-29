import {
  auditV2AdjudicationSchema,
  type EvidenceManifestV2,
  type SignalEvaluation,
} from './auditV2Contracts.js';

export type AuditV2ValidationCode =
  | 'INVALID_SCHEMA'
  | 'MISSING_EVIDENCE_REFERENCE'
  | 'EVIDENCE_CATEGORY_MISMATCH'
  | 'HALLUCINATED_EVIDENCE'
  | 'FAKE_PERCENTAGE'
  | 'GENERIC_SEO_ADVICE'
  | 'DUPLICATE_RECOMMENDATION'
  | 'SIGNAL_COVERAGE_GAP'
  | 'CONFIDENCE_LEGITIMACY'
  | 'CITATION_CLAIM_WITHOUT_EVIDENCE'
  | 'DIMENSION_COMPLETENESS';

export interface AuditV2ValidationIssue {
  code: AuditV2ValidationCode;
  message: string;
  path: string;
}

export interface AuditV2ValidationReport {
  valid: boolean;
  issues: AuditV2ValidationIssue[];
  checkedSignalIds: string[];
}

export function validateAuditV2Adjudication(
  adjudication: unknown,
  manifest: EvidenceManifestV2,
): AuditV2ValidationReport {
  const issues: AuditV2ValidationIssue[] = [];
  const parsed = auditV2AdjudicationSchema.safeParse(adjudication);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        code: 'INVALID_SCHEMA',
        message: issue.message,
        path: issue.path.join('.') || '$',
      });
    }
    return { valid: false, issues, checkedSignalIds: [] };
  }

  const signalById = new Map(manifest.signals.map((signal) => [signal.id, signal]));
  const checkedSignalIds: string[] = [];

  validateEvidenceReferences(parsed.data.signal_evaluations, signalById, issues);
  validateNoHallucinatedEvidence(parsed.data, signalById, issues);
  validateNoFakePercentages(parsed.data, issues);
  validateNoGenericSEOAdvice(parsed.data, issues);
  validateNoDuplicateRecommendations(parsed.data.remediation_context, issues);
  validateSignalCoverage(parsed.data.signal_evaluations, manifest, issues);
  validateDimensionCompleteness(manifest, issues);
  validateConfidenceLegitimacy(manifest, issues);
  validateCitationClaims(parsed.data, signalById, issues);
  validateRecommendationLegitimacy(parsed.data.remediation_context, signalById, issues);

  for (const evaluation of parsed.data.signal_evaluations) {
    checkedSignalIds.push(evaluation.signal_id);
  }

  return { valid: issues.length === 0, issues, checkedSignalIds };
}

export function validateEvidenceReferences(
  evaluations: SignalEvaluation[],
  signalById: Map<string, { category: string }>,
  issues: AuditV2ValidationIssue[],
): void {
  evaluations.forEach((evaluation, index) => {
    const signal = signalById.get(evaluation.signal_id);
    if (!signal) {
      issues.push({
        code: 'MISSING_EVIDENCE_REFERENCE',
        message: `signal_evaluations[${index}] references evidence signal ${evaluation.signal_id}, which is absent from the manifest`,
        path: `signal_evaluations.${index}.signal_id`,
      });
      return;
    }
    if (signal.category !== evaluation.category) {
      issues.push({
        code: 'EVIDENCE_CATEGORY_MISMATCH',
        message: `signal_evaluations[${index}] category ${evaluation.category} does not match manifest category ${signal.category}`,
        path: `signal_evaluations.${index}.category`,
      });
    }
  });
}

export function validateRecommendationLegitimacy(
  remediationContext: Array<{ issue_type: string; evidence_signal_ids: string[]; contextual_summary: string }>,
  signalById: Map<string, unknown>,
  issues: AuditV2ValidationIssue[],
): void {
  remediationContext.forEach((item, index) => {
    if (item.evidence_signal_ids.length === 0) {
      issues.push({
        code: 'MISSING_EVIDENCE_REFERENCE',
        message: `remediation_context[${index}] has no evidence_signal_ids`,
        path: `remediation_context.${index}.evidence_signal_ids`,
      });
    }
    for (const signalId of item.evidence_signal_ids) {
      if (!signalById.has(signalId)) {
        issues.push({
          code: 'HALLUCINATED_EVIDENCE',
          message: `remediation_context[${index}] references non-existent evidence signal ${signalId}`,
          path: `remediation_context.${index}.evidence_signal_ids`,
        });
      }
    }
  });
}

export function validateSignalCoverage(
  evaluations: SignalEvaluation[],
  manifest: EvidenceManifestV2,
  issues: AuditV2ValidationIssue[],
): void {
  const evaluated = new Set(evaluations.map((evaluation) => evaluation.signal_id));
  const verifiedSignals = manifest.signals.filter((signal) => signal.verified);
  const missingVerified = verifiedSignals.filter((signal) => !evaluated.has(signal.id));
  if (verifiedSignals.length > 0 && missingVerified.length / verifiedSignals.length > 0.5) {
    issues.push({
      code: 'SIGNAL_COVERAGE_GAP',
      message: `LLM adjudication omitted ${missingVerified.length}/${verifiedSignals.length} verified evidence signals`,
      path: 'signal_evaluations',
    });
  }
}

export function validateDimensionCompleteness(manifest: EvidenceManifestV2, issues: AuditV2ValidationIssue[]): void {
  const observed = new Set(manifest.signals.map((signal) => signal.category));
  if (observed.size < 3) {
    issues.push({
      code: 'DIMENSION_COMPLETENESS',
      message: `Evidence manifest covers only ${observed.size} signal categories; deterministic scoring must cap confidence`,
      path: 'signals',
    });
  }
}

export function validateConfidenceLegitimacy(manifest: EvidenceManifestV2, issues: AuditV2ValidationIssue[]): void {
  manifest.signals.forEach((signal, index) => {
    if (!signal.verified && signal.confidence > 0.7) {
      issues.push({
        code: 'CONFIDENCE_LEGITIMACY',
        message: `Unverified signal ${signal.id} has confidence ${signal.confidence}; unverified evidence cannot exceed 0.7`,
        path: `signals.${index}.confidence`,
      });
    }
  });
}

export function validateCitationClaims(
  adjudication: { citation_impact_summary: string; signal_evaluations: SignalEvaluation[] },
  signalById: Map<string, { category: string; verified?: boolean }>,
  issues: AuditV2ValidationIssue[],
): void {
  const claimsCitation = /\b(cited|citation|quoted|mentioned by ai|appears in ai)\b/i.test(adjudication.citation_impact_summary);
  if (!claimsCitation) return;
  const hasCitationEvidence = adjudication.signal_evaluations.some((evaluation) => {
    const signal = signalById.get(evaluation.signal_id);
    return signal?.category === 'authority' || signal?.category === 'entity';
  });
  if (!hasCitationEvidence) {
    issues.push({
      code: 'CITATION_CLAIM_WITHOUT_EVIDENCE',
      message: 'citation_impact_summary makes a citation/presence claim without authority or entity evidence linkage',
      path: 'citation_impact_summary',
    });
  }
}

export function validateNoHallucinatedEvidence(
  adjudication: { signal_evaluations: SignalEvaluation[]; remediation_context: Array<{ evidence_signal_ids: string[] }> },
  signalById: Map<string, unknown>,
  issues: AuditV2ValidationIssue[],
): void {
  const ids = [
    ...adjudication.signal_evaluations.map((evaluation) => evaluation.signal_id),
    ...adjudication.remediation_context.flatMap((item) => item.evidence_signal_ids),
  ];
  ids.forEach((id) => {
    if (!signalById.has(id)) {
      issues.push({
        code: 'HALLUCINATED_EVIDENCE',
        message: `Output referenced evidence id ${id}, which is not present in EvidenceManifestV2`,
        path: '$',
      });
    }
  });
}

export function validateNoFakePercentages(adjudication: unknown, issues: AuditV2ValidationIssue[]): void {
  const serialized = JSON.stringify(adjudication);
  if (/\b\d{1,3}\s*%/.test(serialized)) {
    issues.push({
      code: 'FAKE_PERCENTAGE',
      message: 'LLM adjudication includes a percentage; percentages must come from deterministic scoring only',
      path: '$',
    });
  }
}

export function validateNoDuplicateRecommendations(
  remediationContext: Array<{ issue_type: string; contextual_summary: string }>,
  issues: AuditV2ValidationIssue[],
): void {
  const seen = new Set<string>();
  remediationContext.forEach((item, index) => {
    const key = `${item.issue_type}:${item.contextual_summary.toLowerCase().replace(/\s+/g, ' ').trim()}`;
    if (seen.has(key)) {
      issues.push({
        code: 'DUPLICATE_RECOMMENDATION',
        message: `Duplicate remediation context at index ${index}`,
        path: `remediation_context.${index}`,
      });
    }
    seen.add(key);
  });
}

export function validateNoGenericSEOAdvice(adjudication: unknown, issues: AuditV2ValidationIssue[]): void {
  const serialized = JSON.stringify(adjudication).toLowerCase();
  const genericPhrases = [
    'improve seo',
    'build more backlinks',
    'create high-quality content',
    'optimize keywords',
    'write blog posts regularly',
  ];
  const phrase = genericPhrases.find((candidate) => serialized.includes(candidate));
  if (phrase) {
    issues.push({
      code: 'GENERIC_SEO_ADVICE',
      message: `Generic SEO advice is not allowed: "${phrase}"`,
      path: '$',
    });
  }
}
