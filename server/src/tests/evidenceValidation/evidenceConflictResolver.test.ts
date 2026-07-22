import { resolveEvidenceConflicts } from '../../../services/visibility/evidenceValidation/evidenceConflictResolver.js';

describe('evidenceConflictResolver', () => {
    test('consensus -> CONFIRMED', () => {
        const input = [
            { id: 'a', source: 'schema_parser', result: { entity: 'SoftwareApplication' } },
            { id: 'b', source: 'html_parser', result: { entity: 'SoftwareApplication' } },
        ];
        const out = resolveEvidenceConflicts(input as any);
        expect(out.decision).toBe('CONFIRMED');
        expect(out.conflictScore).toBe(0);
    });

    test('direct conflict -> NEEDS_REVIEW high severity', () => {
        const input = [
            { id: 'a', source: 'schema_parser', result: { entity: 'SoftwareApplication' } },
            { id: 'b', source: 'html_parser', result: { entity: 'Restaurant' } },
        ];
        const out = resolveEvidenceConflicts(input as any);
        expect(out.decision).toBe('NEEDS_REVIEW');
        expect(out.severity).toBe('high');
    });

    test('no evidence -> NO_EVIDENCE', () => {
        const out = resolveEvidenceConflicts([] as any);
        expect(out.decision).toBe('NO_EVIDENCE');
    });

    test('reliability weighting: higher weight increases conflict score', () => {
        const high = resolveEvidenceConflicts([
            { id: 'a', source: 'schema_parser', result: { entity: 'X' } },
            { id: 'b', source: 'rendered_dom', result: { entity: 'Y' } },
        ] as any);
        const low = resolveEvidenceConflicts([
            { id: 'a', source: 'raw_html', result: { entity: 'X' } },
            { id: 'b', source: 'raw_html', result: { entity: 'Y' } },
        ] as any);
        expect(high.conflictScore).toBeGreaterThanOrEqual(low.conflictScore);
    });
});

export { };
