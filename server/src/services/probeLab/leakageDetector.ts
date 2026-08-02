import type { ProbeContaminationRisk, ProbeLeakageFlags } from '@aivis/shared-types/probeLab';
import type { PromptEntityDetection } from './entityDetector.js';
import type { ProbeNormalizationResult } from './promptNormalizer.js';

function computeRiskScore(detection: PromptEntityDetection): number {
    return (
        detection.detectedBrandTerms.length * 2 +
        detection.detectedDomains.length * 2 +
        detection.detectedUrls.length * 3 +
        detection.detectedSelfReferences.length
    );
}

function toContaminationRisk(score: number): ProbeContaminationRisk {
    if (score >= 10) return 'HIGH';
    if (score >= 4) return 'MEDIUM';
    return 'LOW';
}

export function buildLeakageFlags(detection: PromptEntityDetection): ProbeLeakageFlags {
    return buildLeakageFlagsWithNormalization(detection, {
        normalizedPrompt: '',
        removedEntities: [],
        leakageScore: 0,
        intentPreserved: true,
    });
}

export function buildLeakageFlagsWithNormalization(
    detection: PromptEntityDetection,
    normalization: ProbeNormalizationResult,
): ProbeLeakageFlags {
    const score = computeRiskScore(detection);
    return {
        detectedBrandTerms: detection.detectedBrandTerms,
        detectedDomains: detection.detectedDomains,
        detectedUrls: detection.detectedUrls,
        removedEntities: normalization.removedEntities,
        leakageScore: normalization.leakageScore,
        intentPreserved: normalization.intentPreserved,
        contaminationRisk: toContaminationRisk(score),
    };
}
