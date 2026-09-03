/**
 * api/citations.ts — Citations API (queries, test, identity, authority)
 */
import { apiFetch } from './core.js';
import type { AuthorityCheckResponse } from '@aivis/shared-types';

export interface CitationIdentityResponse {
    url: string;
    domain: string;
    name?: string;
    type?: string;
    authority_signals?: Record<string, unknown>;
}

export function generateCitationQueries(payload: { url: string }) {
    return apiFetch('/api/citations/generate-queries', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function startCitationTest(payload: { url: string; queries: string[] }) {
    return apiFetch('/api/citations/test', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function getCitationTest(id: string) {
    return apiFetch(`/api/citations/test/${encodeURIComponent(id)}`, {
        method: 'GET',
    });
}

export function listCitationTests() {
    return apiFetch('/api/citations/tests', { method: 'GET' });
}

export function getCitationIdentity(url: string) {
    return apiFetch<{ success?: boolean; identity?: CitationIdentityResponse }>(
        `/api/citations/identity?url=${encodeURIComponent(url)}`,
        { method: 'GET' },
    );
}

export function authorityCheck(payload: {
    target: string;
    officialUrl?: string;
    platforms?: string[];
}) {
    return apiFetch<{ success: boolean; report: AuthorityCheckResponse }>(
        '/api/citations/authority-check',
        { method: 'POST', body: JSON.stringify(payload) },
    );
}
