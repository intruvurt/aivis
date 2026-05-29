import {
  type Contradiction,
  type CoverageMap,
  type DimensionScore,
  type EvidenceSignal,
  type EvidenceSignalCategory,
  type ScoreLedgerEntry,
  evidenceSignalCategories,
  stableChecksum,
} from './auditV2Contracts.js';

const CATEGORY_WEIGHTS: Readonly<Record<EvidenceSignalCategory, number>> = {
  schema: 0.18,
  meta: 0.10,
  content: 0.16,
  crawlability: 0.14,
  entity: 0.16,
  authority: 0.14,
  security: 0.06,
  readability: 0.06,
};

const HARD_BLOCKER_CAPS: Readonly<Record<EvidenceSignalCategory, number>> = {
  schema: 72,
  meta: 86,
  content: 78,
  crawlability: 58,
  entity: 64,
  authority: 76,
  security: 82,
  readability: 88,
};

export class DeterministicCitationEngine {
  readonly version = 'deterministic_citation_engine_v2.0.0';

  calculateDimensionScore(signals: EvidenceSignal[], category: EvidenceSignalCategory): DimensionScore {
    const categorySignals = signals.filter((signal) => signal.category === category);
    if (categorySignals.length === 0) {
      return { category, score: 0, confidence: 0, evidenceSignalIds: [], blockers: ['missing_category_evidence'] };
    }

    const verifiedWeight = categorySignals.reduce((sum, signal) => {
      const verificationMultiplier = signal.verified ? 1 : 0.35;
      const extractionMultiplier = signal.extractionMethod === 'direct' ? 1 : signal.extractionMethod === 'parser' ? 0.8 : 0.6;
      return sum + clamp01(signal.confidence) * verificationMultiplier * extractionMultiplier;
    }, 0);

    const maxWeight = categorySignals.length;
    let score = Math.round((verifiedWeight / maxWeight) * 100);
    const blockers: string[] = [];

    if (categorySignals.some((signal) => !signal.verified && signal.confidence < 0.5)) {
      blockers.push('unverified_low_confidence_signal');
      score = Math.min(score, HARD_BLOCKER_CAPS[category]);
    }

    const confidence = this.calculateConfidence(
      {
        requiredCategories: [...evidenceSignalCategories],
        observedCategories: [...new Set(signals.map((signal) => signal.category))],
        coverageRatio: 0,
      },
      [],
    );

    return {
      category,
      score: clampScore(score),
      confidence,
      evidenceSignalIds: categorySignals.map((signal) => signal.id),
      blockers,
    };
  }

  calculateConfidence(coverage: CoverageMap, contradictions: Contradiction[]): number {
    const requiredCount = Math.max(1, coverage.requiredCategories.length);
    const observed = new Set(coverage.observedCategories);
    const coverageRatio = coverage.coverageRatio > 0 ? coverage.coverageRatio : observed.size / requiredCount;
    const contradictionPenalty = contradictions.reduce((sum, contradiction) => {
      if (contradiction.severity === 'high') return sum + 0.18;
      if (contradiction.severity === 'medium') return sum + 0.1;
      return sum + 0.04;
    }, 0);
    return Math.round(clamp01(coverageRatio - contradictionPenalty) * 100) / 100;
  }

  applyHardBlockers(scores: DimensionScore[], contradictions: Contradiction[] = []): DimensionScore[] {
    const highContradictionCategories = new Set(
      contradictions
        .filter((contradiction) => contradiction.severity === 'high')
        .map((contradiction) => contradiction.category),
    );

    return scores.map((score) => {
      if (!highContradictionCategories.has(score.category)) return score;
      return {
        ...score,
        score: Math.min(score.score, 50),
        confidence: Math.min(score.confidence, 0.55),
        blockers: [...score.blockers, 'high_severity_contradiction'],
      };
    });
  }

  generateScoreLedger(scores: DimensionScore[]): ScoreLedgerEntry[] {
    return scores.map((score) => {
      const checksum = stableChecksum({
        category: score.category,
        score: score.score,
        confidence: score.confidence,
        evidenceSignalIds: [...score.evidenceSignalIds].sort(),
        engineVersion: this.version,
      });
      return {
        id: `${score.category}:${checksum.slice(0, 16)}`,
        category: score.category,
        score: score.score,
        confidence: score.confidence,
        evidenceSignalIds: score.evidenceSignalIds,
        checksum,
      };
    });
  }

  calculateCompositeScore(scores: DimensionScore[]): number {
    const weighted = scores.reduce((sum, score) => sum + score.score * CATEGORY_WEIGHTS[score.category], 0);
    return clampScore(Math.round(weighted));
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}
