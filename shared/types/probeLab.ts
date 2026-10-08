export type AuditExecutionMode = 'STANDARD_AUDIT' | 'LLM_PROBE_LAB';

export type ProbeType =
    | 'BLIND_DISCOVERY'
    | 'ASSISTED_EVALUATION'
    | 'USER_SCENARIO';

export type ProbeContaminationRisk = 'LOW' | 'MEDIUM' | 'HIGH';

export interface ProbeLeakageFlags {
    detectedBrandTerms: string[];
    detectedDomains: string[];
    detectedUrls: string[];
    removedEntities: string[];
    leakageScore: number;
    intentPreserved: boolean;
    contaminationRisk: ProbeContaminationRisk;
}

/**
 * Model capability classification for probe lab
 */
export interface ProbeModelCapability {
    citationExtraction: boolean;
    structuredOutput: boolean;
    reasoningDepth: 'FAST' | 'BALANCED' | 'DEEP';
    costTier: 'LOW' | 'MEDIUM' | 'HIGH';
}

export type ProbeRouter = 'openrouter' | 'direct';

export interface ProbeModelResolution {
    requestedModel: string;
    resolvedProvider: string;
    resolvedModel: string;
    router: ProbeRouter;
}

export interface ProbeModelSnapshot {
    requestedProvider?: string;
    provider: string;
    model: string;
    temperature?: number;
    resolution: ProbeModelResolution;
    capabilities: string[];
}

export interface ProbeRunMetadata {
    mode: AuditExecutionMode;
    probeType: ProbeType;
    originalPromptEncrypted?: string;
    normalizedPrompt: string;
    normalizationVersion: string;
    benchmarkEligible: false;
    leakageFlags: ProbeLeakageFlags;
    modelSnapshot: ProbeModelSnapshot;
}

export interface ProbeRunRecord {
    id: string;
    organizationId: string | null;
    workspaceId: string | null;
    userId: string;
    createdAt: string;
    metadata: ProbeRunMetadata;
    whyThisModelWasSelected: string;
}

export interface ProbeResultRecord {
    id: string;
    probeRunId: string;
    responseText: string;
    mentions: string[];
    citations: string[];
    rankPosition: number | null;
    visibilitySignals: Record<string, unknown>;
    createdAt: string;
    benchmarkEligible: false;
}
