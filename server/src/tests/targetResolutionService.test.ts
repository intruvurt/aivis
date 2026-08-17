/**
 * targetResolutionService.test.ts
 *
 * Locks the shared target-resolution contract:
 *   - "Fetch robots.txt" without a URL → needs_input
 *   - Saved targets appear as suggestions but never auto-execute
 *   - Never silently uses aivis.biz / branding URL / recent audit URL
 *   - Confirmed target fetch uses normalized origin + /robots.txt
 */
import { describe, it, expect } from 'vitest';
import {
    resolveTarget,
    normalizeTargetOrigin,
    buildFileFetchUrl,
} from '../services/targetResolutionService.js';

describe('targetResolutionService', () => {
    describe('normalizeTargetOrigin', () => {
        it('normalizes a bare domain to https origin', () => {
            expect(normalizeTargetOrigin('example.com')).toBe('https://example.com');
        });

        it('normalizes a full URL to origin', () => {
            expect(normalizeTargetOrigin('https://example.com/path?q=1')).toBe('https://example.com');
        });

        it('strips trailing punctuation from chat input', () => {
            expect(normalizeTargetOrigin('example.com.')).toBe('https://example.com');
        });

        it('rejects bare words without a dot', () => {
            expect(normalizeTargetOrigin('example')).toBeNull();
        });

        it('rejects empty input', () => {
            expect(normalizeTargetOrigin('')).toBeNull();
            expect(normalizeTargetOrigin(null)).toBeNull();
        });
    });

    describe('buildFileFetchUrl', () => {
        it('derives robots.txt from normalized origin', () => {
            expect(buildFileFetchUrl('https://example.com', 'robots.txt')).toBe(
                'https://example.com/robots.txt'
            );
        });

        it('rejects unsafe file types', () => {
            expect(buildFileFetchUrl('https://example.com', '../../etc/passwd')).toBeNull();
        });
    });

    describe('resolveTarget', () => {
        it('returns needs_input when no target supplied, even with a saved website', () => {
            const res = resolveTarget({
                rawInput: null,
                savedWebsiteUrl: 'https://branding.example.com',
            });
            expect(res.status).toBe('needs_input');
            if (res.status === 'needs_input') {
                // Saved website appears ONLY as a suggestion, never auto-executed.
                expect(res.suggestions.some((s) => s.origin === 'https://branding.example.com')).toBe(true);
                expect(res.suggestions.every((s) => s.kind === 'saved_website')).toBe(true);
            }
        });

        it('never auto-executes aivis.biz or branding URL when no target given', () => {
            const res = resolveTarget({
                rawInput: null,
                savedWebsiteUrl: 'https://aivis.biz',
                previousAuditUrls: ['https://aivis.biz'],
            });
            expect(res.status).toBe('needs_input');
            if (res.status === 'needs_input') {
                // Suggestions may include aivis.biz but must be labeled, never executed.
                expect(res.suggestions.length).toBeGreaterThan(0);
            }
        });

        it('confirms explicit user input with source explicit_user_input', () => {
            const res = resolveTarget({ rawInput: 'example.com' });
            expect(res.status).toBe('confirmed');
            if (res.status === 'confirmed') {
                expect(res.origin).toBe('https://example.com');
                expect(res.source).toBe('explicit_user_input');
            }
        });

        it('confirms a selected saved target with source confirmed_saved_target', () => {
            const res = resolveTarget({
                rawInput: null,
                confirmedSuggestionOrigin: 'https://branding.example.com',
                savedWebsiteUrl: 'https://branding.example.com',
            });
            expect(res.status).toBe('confirmed');
            if (res.status === 'confirmed') {
                expect(res.origin).toBe('https://branding.example.com');
                expect(res.source).toBe('confirmed_saved_target');
            }
        });

        it('returns invalid for unparseable input', () => {
            const res = resolveTarget({ rawInput: 'not a url at all' });
            expect(res.status).toBe('invalid');
        });

        it('returns invalid for blocked/private targets', () => {
            const res = resolveTarget({ rawInput: 'http://localhost:3000' });
            expect(res.status).toBe('invalid');
        });
    });
});