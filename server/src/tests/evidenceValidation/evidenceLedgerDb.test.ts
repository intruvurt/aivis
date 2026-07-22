import { describe, it, expect } from 'vitest';
import { extractEvidenceUrl } from '../../services/visibility/evidenceValidation/evidenceLedgerDb.js';

describe('extractEvidenceUrl', () => {
    it('returns url when present', () => {
        expect(extractEvidenceUrl({ url: 'https://example.com' })).toBe('https://example.com');
    });

    it('returns null when url missing on empty object', () => {
        expect(extractEvidenceUrl({})).toBeNull();
    });
});
