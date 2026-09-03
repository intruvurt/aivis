/**
 * api/queryPacks.ts — Query Pack CRUD + execution
 */
import { apiFetch } from './core.js';

// Re-export for convenience
export interface QueryPack {
    id: string;
    name: string;
    description?: string;
    queries: string[];
    tags?: string[];
    client_name?: string;
    created_at: string;
    updated_at: string;
}

export function createQueryPack(payload: {
    name: string;
    description?: string;
    queries: string[];
    tags?: string[];
    client_name?: string;
}) {
    return apiFetch<{ success?: boolean; pack: QueryPack }>('/api/citations/query-packs', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function listQueryPacks() {
    return apiFetch<{ success?: boolean; packs: QueryPack[] }>('/api/citations/query-packs', {
        method: 'GET',
    });
}

export function getQueryPack(id: string) {
    return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, { method: 'GET' });
}

export function updateQueryPack(
    id: string,
    payload: { name?: string; description?: string; queries?: string[]; tags?: string[] },
) {
    return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
    });
}

export function deleteQueryPack(id: string) {
    return apiFetch(`/api/citations/query-packs/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function executeQueryPack(id: string, payload: { url: string; platforms?: string[] }) {
    return apiFetch<{ success?: boolean; test_id: string }>(
        `/api/citations/query-packs/${encodeURIComponent(id)}/execute`,
        { method: 'POST', body: JSON.stringify(payload) },
    );
}
