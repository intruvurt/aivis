import FindingVerifier from '../../services/visibility/evidenceValidation/FindingVerifier';
import ledger from '../../services/visibility/evidenceValidation/evidenceLedger';
import { resolveEvidenceConflicts } from '../../services/visibility/evidenceValidation/evidenceConflictResolver';

// simple good rule
const goodRule = {
    id: 'good_rule',
    evaluate(evidence: any[]) {
        const now = new Date().toISOString();
        return [
            {
                id: `good:${now}`,
                key: 'good_rule',
                status: 'VERIFIED',
                evidence: evidence || [],
                confidence: 0.9,
                createdAt: now,
                updatedAt: now,
            },
        ];
    },
};

// failing rule
const badRule = {
    id: 'bad_rule',
    evaluate() {
        throw new Error('boom');
    },
};

describe('FindingVerifier integration', () => {
    beforeEach(async () => {
        await ledger.clearStore();
    });

    test('end-to-end: conflicts + rule adapter + ledger resilience', async () => {
        const evidence = [
            { id: 'e1', source: 'schema_parser', result: { entity: 'SoftwareApplication' } },
            { id: 'e2', source: 'html_parser', result: { entity: 'SoftwareApplication' } },
        ];

        const fv = new FindingVerifier([goodRule as any, badRule as any]);
        const findings = fv.evaluateAll(evidence as any, {} as any);

        // conflict should be first
        expect(findings.length).toBeGreaterThanOrEqual(2);
        const conflict = findings.find(f => f.key === 'evidence_conflict_detected');
        expect(conflict).toBeDefined();
        expect(conflict?.decision).toBeDefined();

        // run ledger persistence via recordFinding (in-memory)
        for (const f of findings) {
            await ledger.recordFinding(f as any);
        }

        const persisted = await ledger.listFindings();
        expect(Array.isArray(persisted)).toBe(true);
        // DB rows expose the finding key as `category`; the in-memory fallback keeps `key`.
        expect(persisted.find((p: any) => (p.category ?? p.key) === 'evidence_conflict_detected')).toBeTruthy();

        // ensure bad rule produced a FAILURE finding but didn't stop others
        expect(findings.some(f => f.key === 'good_rule')).toBeTruthy();
        expect(findings.some(f => f.key === 'bad_rule' || f.reason?.includes('execution'))).toBeTruthy();
    });
});

export { };
