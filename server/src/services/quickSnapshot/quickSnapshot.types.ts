export interface QuickSnapshotRequest {
    url: string;
    userId?: string | null;
    workspaceId?: string | null;
}

export interface ProviderSummary {
    name: string;
    cited: boolean;
    count?: number;
    signals_detected?: string[];
}

export interface QuickSnapshotResult {
    scan_id: string;
    degraded: boolean;
    aiCitationScore?: number;
    providers: ProviderSummary[];
    topBlockers: string[];
    missingStages: string[];
    traceability: { ledgerRows: string[] };
}

export default {};
