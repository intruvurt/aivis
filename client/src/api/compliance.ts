/**
 * api/compliance.ts — Compliance + consent management
 */
import { apiFetch } from './core.js';

export function getCompliancePolicy() {
    return apiFetch('/api/compliance/policy', { method: 'GET' });
}

export function getComplianceStatus() {
    return apiFetch('/api/compliance/status', { method: 'GET' });
}

export function getConsentRecords() {
    return apiFetch('/api/compliance/consent', { method: 'GET' });
}

export function upsertConsentRecord(payload: {
    consentType: 'analytics' | 'marketing' | 'terms' | 'privacy' | 'consumer_disclaimer';
    status: 'accepted' | 'declined' | 'revoked';
    policyVersion?: string;
    source?: 'web' | 'ios' | 'android';
    metadata?: Record<string, unknown>;
}) {
    return apiFetch('/api/compliance/consent', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function sendMeasurementProtocolEvent(payload: {
    eventName: string;
    eventParams?: Record<string, string | number | boolean>;
    clientId?: string;
}) {
    return apiFetch('/api/features/analytics/measurement-event', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}
