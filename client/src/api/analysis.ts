/**
 * api/analysis.ts — Analyze + simulation endpoints
 */
import { apiFetch } from './core.js';

export interface RunAnswerSimulationPayload {
    url: string;
    primaryEntity: string;
    aliases?: string[];
    queries?: string[];
    scanId?: string | null;
}

export interface SimulationRunResult {
    run_id: string;
    status: string;
    score: number;
    queries: Array<{ query: string; answer?: string; score?: number }>;
    created_at: string;
}

export interface RunAnswerSimulationResponse {
    success: boolean;
    data: SimulationRunResult;
    query_source: 'user_authored' | 'system_generated';
    system_generated_queries: boolean;
    resolved_queries: string[];
}

export interface SimulationRunHistoryRow {
    run_at: string;
    aggregate_avp: number;
    average_overlap: number;
    avp_delta: number | null;
    models_used: string[];
    query_count: number;
    execution_status: 'complete' | 'partial' | 'failed';
    scan_id: string | null;
}

export function analyzeSite(payload: { url: string;[k: string]: any }) {
    return apiFetch('/api/analyze', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function runAnswerSimulation(payload: RunAnswerSimulationPayload) {
    return apiFetch<RunAnswerSimulationResponse>('/api/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function getAnswerSimulationHistory(url: string, limit = 20) {
    const params = new URLSearchParams({ url, limit: String(limit) });
    return apiFetch<{ success: boolean; data: SimulationRunHistoryRow[] }>(
        `/api/simulate/history?${params.toString()}`,
        { method: 'GET' },
    );
}
