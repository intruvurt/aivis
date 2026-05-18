type UnknownRecord = Record<string, unknown>;

export type NormalizedCategoryGrade = {
  label: string;
  score: number;
};

export type NormalizedAuditResult = {
  visibilityScore: number | null;
  categoryGrades: NormalizedCategoryGrade[];
  evidenceCount: number;
  evidencePresentCount: number;
  contradictionCount: number;
  reliabilityDrift: number;
  normalizedFromLegacy: boolean;
};

function toRecord(value: unknown): UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as UnknownRecord;
}

function toFinite(value: unknown, fallback: number | null = null): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function extractVisibilityScore(result: UnknownRecord): { value: number | null; legacy: boolean } {
  const canonical = toFinite(result.visibility_score, null);
  if (canonical !== null) return { value: clamp(canonical, 0, 100), legacy: false };

  const legacyCandidates = [
    result.overallScore,
    result.overall_score,
    result.final_score,
    result.score,
  ];

  for (const candidate of legacyCandidates) {
    const score = toFinite(candidate, null);
    if (score !== null) return { value: clamp(score, 0, 100), legacy: true };
  }

  return { value: null, legacy: false };
}

function extractCategoryGrades(result: UnknownRecord): { grades: NormalizedCategoryGrade[]; legacy: boolean } {
  const canonicalRaw = result.category_grades;
  if (Array.isArray(canonicalRaw)) {
    const normalized = canonicalRaw
      .map((entry) => {
        const row = toRecord(entry);
        const label = String(row.label || row.name || '').trim();
        const score = toFinite(row.score, null);
        if (!label || score === null) return null;
        return {
          label,
          score: clamp(score, 0, 100),
        };
      })
      .filter((entry): entry is NormalizedCategoryGrade => entry !== null);
    if (normalized.length > 0) return { grades: normalized, legacy: false };
  }

  const legacyRaw = result.categoryGrades;
  if (Array.isArray(legacyRaw)) {
    const normalized = legacyRaw
      .map((entry) => {
        const row = toRecord(entry);
        const label = String(row.label || row.name || '').trim();
        const score = toFinite(row.score, null);
        if (!label || score === null) return null;
        return {
          label,
          score: clamp(score, 0, 100),
        };
      })
      .filter((entry): entry is NormalizedCategoryGrade => entry !== null);
    if (normalized.length > 0) return { grades: normalized, legacy: true };
  }

  return { grades: [], legacy: false };
}

function extractEvidenceStats(result: UnknownRecord): {
  evidenceCount: number;
  evidencePresentCount: number;
  contradictionCount: number;
  legacy: boolean;
} {
  const artifactSummary = toRecord(result.artifact_summary);
  const evidenceSummary = toRecord(artifactSummary.evidence);

  const canonicalEvidenceCount = toFinite(result.evidence_count, null);
  const artifactEvidenceCount = toFinite(evidenceSummary.count, null);

  const manifest = toRecord(result.evidence_manifest);
  const manifestEntries = Object.values(manifest).filter((entry) => !!entry && typeof entry === 'object');

  const legacyEvidence = Array.isArray(result.evidence)
    ? result.evidence
    : Array.isArray(result.evidence_items)
      ? result.evidence_items
      : [];

  const evidenceCount =
    canonicalEvidenceCount ??
    artifactEvidenceCount ??
    (manifestEntries.length > 0 ? manifestEntries.length : null) ??
    legacyEvidence.length;

  let evidencePresentCount = 0;
  for (const entry of manifestEntries) {
    const item = toRecord(entry);
    const status = String(item.status || '').toLowerCase();
    if (status === 'present' || status === 'pass' || status === 'ok') {
      evidencePresentCount += 1;
    }
  }

  if (evidencePresentCount === 0 && evidenceCount > 0) {
    // Legacy payloads often provide only count and no status map; assume conservative present ratio.
    evidencePresentCount = Math.max(0, Math.round(evidenceCount * 0.7));
  }

  const contradictions =
    toFinite(evidenceSummary.contradictions, null) ??
    (Array.isArray(result.contradictions) ? result.contradictions.length : 0);

  const usedLegacyEvidence =
    canonicalEvidenceCount === null &&
    artifactEvidenceCount === null &&
    (manifestEntries.length === 0 && legacyEvidence.length > 0);

  return {
    evidenceCount: Math.max(0, Math.round(evidenceCount || 0)),
    evidencePresentCount: Math.max(0, Math.round(evidencePresentCount || 0)),
    contradictionCount: Math.max(0, Math.round(contradictions || 0)),
    legacy: usedLegacyEvidence,
  };
}

export function normalizeAuditResult(raw: unknown): NormalizedAuditResult {
  const result = toRecord(raw);
  const visibility = extractVisibilityScore(result);
  const categories = extractCategoryGrades(result);
  const evidence = extractEvidenceStats(result);

  const evidenceDenominator = Math.max(1, evidence.evidenceCount);
  const evidenceSignalScore = clamp(
    ((evidence.evidencePresentCount / evidenceDenominator) * 100) -
      ((evidence.contradictionCount / evidenceDenominator) * 25),
    0,
    100,
  );

  let reliabilityDrift = 0;
  if (visibility.value !== null) {
    reliabilityDrift = Math.abs(visibility.value - evidenceSignalScore) / 100;
  }

  const hasRecommendations = Array.isArray(result.recommendations) && result.recommendations.length > 0;
  if (hasRecommendations && evidence.evidenceCount === 0) {
    reliabilityDrift += 0.2;
  }

  if (visibility.legacy || categories.legacy || evidence.legacy) {
    reliabilityDrift += 0.1;
  }

  return {
    visibilityScore: visibility.value,
    categoryGrades: categories.grades,
    evidenceCount: evidence.evidenceCount,
    evidencePresentCount: evidence.evidencePresentCount,
    contradictionCount: evidence.contradictionCount,
    reliabilityDrift: Number(clamp(reliabilityDrift, 0, 1).toFixed(4)),
    normalizedFromLegacy: visibility.legacy || categories.legacy || evidence.legacy,
  };
}
