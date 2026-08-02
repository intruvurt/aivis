import { describe, expect, it } from 'vitest';
import { buildAuditApiResponse } from '../services/auditFormatter.js';

describe('audit response ancestry', () => {
    it('emits immutable generated_from metadata for score ancestry', () => {
        const response = buildAuditApiResponse(
            {
                audit_id: 'audit-123',
                url: 'https://example.com',
                analyzed_at: '2026-08-02T12:34:56.000Z',
                evidence_version: 'v3',
                score_commit: {
                    allowed: true,
                    decision: 'PASS',
                },
                signal_provenance: {
                    extraction_methods: [
                        { source: 'playwright', renderer: 'playwright', timestamp: '2026-08-02T12:00:00.000Z' },
                        { source: 'http', renderer: 'http', timestamp: '2026-08-02T12:00:00.000Z' },
                        { source: 'schema', renderer: 'schema', timestamp: '2026-08-02T12:00:00.000Z' },
                    ],
                },
                overall_score: 72,
            },
            'full',
            false,
        );

        expect(response.generated_from).toEqual({
            audit_id: 'audit-123',
            evidence_version: 'v3',
            confidence_gate: 'PASS',
            sources: ['playwright', 'http', 'schema'],
            timestamp: '2026-08-02T12:34:56.000Z',
        });
        expect(response.scores?.overall).toBe(72);
    });

    it('marks preliminary score chains as WARN when commit is blocked', () => {
        const response = buildAuditApiResponse(
            {
                auditId: 'audit-456',
                analyzed_at: '2026-08-02T13:00:00.000Z',
                score_commit: {
                    allowed: false,
                },
                signal_provenance: {
                    extraction_methods: [{ source: 'playwright', renderer: 'playwright', timestamp: '2026-08-02T12:59:00.000Z' }],
                },
                visibility_score_is_preliminary: true,
            },
            'scores_only',
            true,
        );

        expect(response.generated_from?.confidence_gate).toBe('WARN');
        expect(response.cached).toBe(true);
        expect(response.ok).toBe(true);
    });
});