// Runtime shim for interpretation drift policy used by server imports.
// Mirrors the canonical values defined in `shared/types/index.ts`.
export const INTERPRETATION_DRIFT_POLICY = {
  observer: {
    enabled: false,
    weeklySnapshotCap: 0,
    warningThreshold: 0.35,
    criticalThreshold: 0.55,
    competitorSubstitutionThreshold: 0.6,
  },
  starter: {
    enabled: true,
    weeklySnapshotCap: 4,
    warningThreshold: 0.3,
    criticalThreshold: 0.5,
    competitorSubstitutionThreshold: 0.55,
  },
  alignment: {
    enabled: true,
    weeklySnapshotCap: 20,
    warningThreshold: 0.25,
    criticalThreshold: 0.42,
    competitorSubstitutionThreshold: 0.45,
  },
  signal: {
    enabled: true,
    weeklySnapshotCap: 80,
    warningThreshold: 0.2,
    criticalThreshold: 0.35,
    competitorSubstitutionThreshold: 0.35,
  },
  agency: {
    enabled: true,
    weeklySnapshotCap: 250,
    warningThreshold: 0.18,
    criticalThreshold: 0.3,
    competitorSubstitutionThreshold: 0.3,
  },
  scorefix: {
    enabled: true,
    weeklySnapshotCap: 120,
    warningThreshold: 0.18,
    criticalThreshold: 0.3,
    competitorSubstitutionThreshold: 0.28,
  },
};

export default undefined;
