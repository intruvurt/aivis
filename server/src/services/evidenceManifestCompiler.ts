import {
  type EvidenceManifestV2,
  type EvidenceSignal,
  stableChecksum,
  evidenceSignalSchema,
} from './auditV2Contracts.js';

export interface EvidenceManifestCompileInput {
  crawlSessionId: string;
  auditRunId: string;
  tenantId: string;
  workspaceId: string;
  signals: Omit<EvidenceSignal, 'checksum'>[];
  generatedAt?: string;
}

export function compileEvidenceManifestV2(input: EvidenceManifestCompileInput): EvidenceManifestV2 {
  const signals = input.signals.map((signal) => {
    const checksum = stableChecksum({ ...signal, checksum: undefined });
    return evidenceSignalSchema.parse({ ...signal, checksum });
  });

  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const manifestWithoutChecksum = {
    schemaVersion: 'evidence_manifest_v2' as const,
    crawlSessionId: input.crawlSessionId,
    auditRunId: input.auditRunId,
    tenantId: input.tenantId,
    workspaceId: input.workspaceId,
    signals,
    generatedAt,
  };

  return {
    ...manifestWithoutChecksum,
    manifestChecksum: stableChecksum(manifestWithoutChecksum),
  };
}
