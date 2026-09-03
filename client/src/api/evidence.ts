/**
 * api/evidence.ts — Citation Evidence API (curation, rev-cite)
 */
import { apiFetch } from './core.js';

export function getCitationEvidence(testId: string) {
    return apiFetch(`/api/citations/test/${encodeURIComponent(testId)}/evidence`, { method: 'GET' });
}

export function curateEvidence(
    id: string,
    payload: { starred?: boolean; curated?: boolean; curation_note?: string },
) {
    return apiFetch(`/api/citations/evidence/${encodeURIComponent(id)}/curate`, {
        method: 'PUT',
        body: JSON.stringify(payload),
    });
}

export function getRevCiteSuggestions(id: string) {
    return apiFetch(`/api/citations/evidence/${encodeURIComponent(id)}/rev-cite`, { method: 'GET' });
}
