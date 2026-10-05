import { describe, expect, it } from 'vitest';
import { derivePublicLeadHeading } from './PublicPageFrame.js';

describe('derivePublicLeadHeading', () => {
    it('does not prepend a second question to question-style titles', () => {
        expect(derivePublicLeadHeading('How AiVIS Cite Ledger audits AI answer readiness')).toBe(
            'Overview: How AiVIS Cite Ledger audits AI answer readiness'
        );
        expect(derivePublicLeadHeading('What is AiVIS Cite Ledger?')).toBe(
            'Overview: What is AiVIS Cite Ledger?'
        );
    });

    it('creates a readable heading for non-question titles', () => {
        expect(derivePublicLeadHeading('AiVIS Cite Ledger Methodology')).toBe(
            'What AiVIS Cite Ledger Methodology covers'
        );
    });

    it('uses a fallback for an empty title', () => {
        expect(derivePublicLeadHeading('  ')).toBe('What this page covers');
    });
});
