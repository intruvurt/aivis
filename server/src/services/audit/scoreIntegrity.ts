/**
 * Score Integrity — single finalized audit score snapshot.
 *
 * Guarantees that the headline visibility score and the rendered dimension
 * grades are computed from the SAME finalized record. This prevents the
 * "score card shows 79 but dimensions show all F" contradiction that occurred
 * when the score was blended with off-page citation reality AFTER the
 * dimensions were finalized from on-page structural evidence.
 *
 * Hard invariants (assertScoreIntegrity):
 *   - At least one dimension must be `measured`, otherwise no score may publish.
 *   - Every `measured` dimension must have rawScore, normalizedScore,
 *     evidenceIds, and scorerVersion.
 *   - finalScore must equal the weighted mean of measured dimensions (within 0.5).
 */

export type MeasurementStatus =
    | 'measured'
    | 'not_applicable'
    | 'skipped_by_plan'
    | 'failed'
    | 'pending';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F' | 'N/A';
export type FinalGrade = 'A' | 'B' | 'C' | 'D' | 'F' | 'Incomplete';

export interface DimensionResult {
    key: string;
    status: MeasurementStatus;
    /** Never synthesize 0 for unavailable work. */
    rawScore: number | null;
    normalizedScore: number | null;
    grade: Grade;
    weight: number;
    evidenceIds: string[];
    engine: string;
    scorerVersion: string;
}

export interface AuditScoreSnapshot {
    auditId: string;
    scoringVersion: string;
    /** Published headline score (may include hard-blocker cap). */
    finalScore: number | null;
    /** Raw weighted score before any hard-blocker cap (must equal dimension mean). */
    rawScore: number | null;
    finalGrade: FinalGrade;
    dimensions: DimensionResult[];
    calculationHash: string;
    createdAt: string;
}

/** Canonical CITE LEDGER grade bands (A85/B70/C50/D30). */
export function gradeFromScore(score: number): Grade {
    if (score >= 85) return 'A';
    if (score >= 70) return 'B';
    if (score >= 50) return 'C';
    if (score >= 30) return 'D';
    return 'F';
}

export function weightedMean(
    items: Array<{ score: number; weight: number }>,
): number {
    const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
    if (totalWeight <= 0) return 0;
    return items.reduce((sum, i) => sum + i.score * i.weight, 0) / totalWeight;
}

/**
 * Assert that a score snapshot is internally consistent and publishable.
 * Throws on any violation so a malformed snapshot can never be rendered.
 */
export function assertScoreIntegrity(snapshot: AuditScoreSnapshot): void {
    const measured = snapshot.dimensions.filter((d) => d.status === 'measured');

    if (!measured.length) {
        throw new Error('Cannot publish score: no measured dimensions');
    }

    for (const dimension of measured) {
        if (
            dimension.rawScore === null ||
            dimension.normalizedScore === null ||
            !dimension.evidenceIds.length ||
            !dimension.scorerVersion
        ) {
            throw new Error(`Incomplete measured dimension: ${dimension.key}`);
        }
    }

    const displayedScore = weightedMean(
        measured.map((d) => ({
            score: d.normalizedScore as number,
            weight: d.weight,
        })),
    );

    // The raw (pre-cap) score must equal the weighted mean of measured dims.
    if (
        snapshot.rawScore === null ||
        Math.abs(snapshot.rawScore - displayedScore) > 0.5
    ) {
        throw new Error('Final score does not match rendered dimensions');
    }

    // The published finalScore must be the raw score, or the raw score capped by
    // a hard-blocker cap (79 for 1+, 59 for 3+). It can never exceed rawScore.
    if (
        snapshot.finalScore === null ||
        snapshot.finalScore > snapshot.rawScore + 0.5
    ) {
        throw new Error('Published score exceeds raw dimension score');
    }
}

/**
 * Build a stable hash over the finalized snapshot so consumers can verify
 * that the score card and "where score comes from" reference the same record.
 */
export function hashScoreSnapshot(snapshot: AuditScoreSnapshot): string {
    const { createHash } = require('node:crypto') as typeof import('node:crypto');
    const canonical = {
        auditId: snapshot.auditId,
        scoringVersion: snapshot.scoringVersion,
        finalScore: snapshot.finalScore,
        rawScore: snapshot.rawScore,
        dimensions: snapshot.dimensions.map((d) => ({
            key: d.key,
            status: d.status,
            rawScore: d.rawScore,
            normalizedScore: d.normalizedScore,
            grade: d.grade,
            weight: d.weight,
            evidenceIds: [...d.evidenceIds].sort(),
            engine: d.engine,
            scorerVersion: d.scorerVersion,
        })),
    };
    return createHash('sha256')
        .update(JSON.stringify(canonical))
        .digest('hex')
        .slice(0, 16);
}
