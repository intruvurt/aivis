/**
 * api/graph.ts — Knowledge Graph conflict / subject resolution API
 */
import { apiFetch } from './core.js';

export interface GraphConflict {
    id: string;
    scan_id: string;
    subject_id: string;
    predicate: string;
    object_value: string;
    confidence: number;
    source_url: string;
    created_at: string;
}

export interface GraphSubjectResolutionMember {
    claim_id: string;
    object_value: string;
    confidence: number;
}

export interface GraphSubjectResolutionCandidate {
    id: string;
    value: string;
    probability: number;
    support: number;
    status: 'VERIFIED' | 'DEGRADED' | 'CONTRADICTORY';
    created_at: string;
}

export interface GraphSubjectResolution {
    cluster_id: string;
    subject_id: string;
    predicate: string;
    resolutions: GraphSubjectResolutionCandidate[];
    members: GraphSubjectResolutionMember[];
}

export function getGraphConflicts(scanId: string) {
    return apiFetch<{ scanId: string; conflicts: GraphConflict[]; count: number }>(
        `/api/graph/conflicts/${encodeURIComponent(scanId)}`,
        { method: 'GET' },
    );
}

export function getGraphSubjectResolution(subjectId: string, predicate: string) {
    return apiFetch<GraphSubjectResolution>(
        `/api/graph/subject-resolution/${encodeURIComponent(subjectId)}?predicate=${encodeURIComponent(predicate)}`,
        { method: 'GET' },
    );
}
