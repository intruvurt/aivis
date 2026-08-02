import { describe, expect, it } from 'vitest';
import { buildAuditApiResponse } from '../services/auditFormatter.js';
import { stableHash } from '../services/scoreAncestry.js';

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
                evidence: [{ id: 'ev-1', finding: 'schema present' }],
                snapshot: { html: '<html>snapshot</html>' },
                calculation_version: 'calc-v2',
                model_version: 'gpt-5-mini',
                pipeline_version: 'pipe-v3',
                overall_score: 72,
            },
            'full',
            false,
        );

        const evidenceBundleHash = stableHash([{ id: 'ev-1', finding: 'schema present' }]);
        const sourceSnapshotHash = stableHash({
            url: 'https://example.com',
            snapshot: { html: '<html>snapshot</html>' },
            analyzed_at: '2026-08-02T12:34:56.000Z',
        });

        expect(response.generated_from).toEqual({
            audit_id: 'audit-123',
            evidence_version: 'v3',
            confidence_gate: 'PASS',
            sources: ['playwright', 'http', 'schema'],
            timestamp: '2026-08-02T12:34:56.000Z',
            created_at: '2026-08-02T12:34:56.000Z',
            calculation_version: 'calc-v2',
            model_version: 'gpt-5-mini',
            pipeline_version: 'pipe-v3',
            evidence_credit_total: null,
            evidence_credit_event_ids: undefined,
            evidence_bundle_hash: evidenceBundleHash,
            source_snapshot_hash: sourceSnapshotHash,
            score_ancestry_hash: stableHash({
                audit_id: 'audit-123',
                score: 72,
                evidence_bundle_hash: evidenceBundleHash,
                source_snapshot_hash: sourceSnapshotHash,
                calculation_version: 'calc-v2',
                model_version: 'gpt-5-mini',
                pipeline_version: 'pipe-v3',
                created_at: '2026-08-02T12:34:56.000Z',
            }),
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

    it('changes the ancestry hash when evidence changes', () => {
        const base = buildAuditApiResponse(
            {
                audit_id: 'audit-789',
                analyzed_at: '2026-08-02T14:00:00.000Z',
                signal_provenance: {
                    extraction_methods: [{ source: 'http', renderer: 'http', timestamp: '2026-08-02T14:00:00.000Z' }],
                },
                evidence: [{ id: 'ev-1', finding: 'robots.txt present' }],
                overall_score: 80,
            },
            'full',
            false,
        );
        const changed = buildAuditApiResponse(
            {
                audit_id: 'audit-789',
                analyzed_at: '2026-08-02T14:00:00.000Z',
                signal_provenance: {
                    extraction_methods: [{ source: 'http', renderer: 'http', timestamp: '2026-08-02T14:00:00.000Z' }],
                },
                evidence: [{ id: 'ev-1', finding: 'robots.txt missing' }],
                overall_score: 80,
            },
            'full',
            false,
        );

        expect(base.generated_from?.evidence_bundle_hash).not.toBe(changed.generated_from?.evidence_bundle_hash);
        expect(base.generated_from?.score_ancestry_hash).not.toBe(changed.generated_from?.score_ancestry_hash);
    });
});