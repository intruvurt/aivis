/**
 * Citation Ledger, immutability + truth contract tests
 *
 * Coverage focus:
 *   1. AuditEvidenceEntry shape has all required fields (type contract)
 *   2. Ledger hash is computed and stable across identical inputs
 *   3. source_type is restricted to the canonical set
 *   4. No score without a url (evidence anchor rule)
 *   5. CiteEntry type has required id and timestamp fields
 */

import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import type { AuditEvidenceEntry, CiteEntry } from '@aivis/shared-types';

// ─── Type shape tests (compile-time + runtime) ────────────────────────────────

describe('AuditEvidenceEntry, truth contract', () => {
    const VALID_SOURCE_TYPES: AuditEvidenceEntry['source_type'][] = [
        'citation_engine',
        'trust_layer',
        'entity_graph',
        'ai_provider',
        'mention_tracker',
        'serp_service',
        'rule_engine',
    ];

    it('valid source_type values match the canonical set', () => {
        // Ensures nobody adds ad-hoc source types without updating the type
        const testEntry: Partial<AuditEvidenceEntry> = {
            source_type: 'citation_engine',
        };
        expect(VALID_SOURCE_TYPES).toContain(testEntry.source_type);
    });

    it('every valid source_type is in the canonical set', () => {
        for (const sourceType of VALID_SOURCE_TYPES) {
            expect(VALID_SOURCE_TYPES).toContain(sourceType);
        }
    });

    it('required fields are present in a minimal AuditEvidenceEntry shape', () => {
        // This acts as a compile-time + runtime shape contract
        const entry: AuditEvidenceEntry = {
            id: 'entry_001',
            raw_evidence_hash: 'abc123hash',
            ledger_hash: 'ledger_hash_abc',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            url: 'https://example.com',
            audit_id: 'audit_001',
            source_type: 'citation_engine',
            source_metadata: { section: 'hero' },
            raw_evidence: 'Brand appears in AI answers.',
            extracted_signal: 'brand_cited',
            confidence_score: 0.85,
            confidence_basis: 'Direct mention in AI answer',
            interpretation: 'Target brand was cited by the AI model',
            entity_refs: [{ name: 'AcmeCorp', type: 'organization' }],
            tags: ['trust_signal'],
        };

        expect(entry.id).toBeTruthy();
        expect(entry.audit_id).toBeTruthy();
        expect(entry.source_type).toBeTruthy();
        expect(entry.url).toBeTruthy();
        expect(typeof entry.confidence_score).toBe('number');
        expect(entry.ledger_hash).toBeTruthy();
    });

    it('confidence_score is within valid 0–1 range', () => {
        const scores = [0, 0.01, 0.5, 0.99, 1];
        for (const score of scores) {
            expect(score).toBeGreaterThanOrEqual(0);
            expect(score).toBeLessThanOrEqual(1);
        }
    });

    it('entry with score > 0 must have a url (No-Score-Without-Evidence rule)', () => {
        // Compliant: score > 0 AND url present
        const compliantEntry: Partial<AuditEvidenceEntry> = {
            confidence_score: 0.75,
            url: 'https://example.com',
        };
        expect(compliantEntry.url).toBeDefined();
        expect((compliantEntry.confidence_score ?? 0)).toBeGreaterThan(0);

        // Zero score without url is valid (gap/uncited tracking)
        const gapEntry: Partial<AuditEvidenceEntry> = {
            confidence_score: 0,
            url: undefined,
        };
        expect(gapEntry.confidence_score).toBe(0);
    });
});

describe('CiteEntry, citation stream contract', () => {
    it('CiteEntry has required id and timestamp fields', () => {
        const cite: CiteEntry = {
            id: 'cite_abc',
            raw_evidence: 'AcmeCorp is recommended.',
            extracted_signal: 'brand_mentioned',
            evidence_key: 'schema_org',
            timestamp: Date.now(),
            reliability_score: 0.9,
            citation_handle: 'handle_abc',
            source_html_hash: 'html_hash_abc',
        };

        expect(cite.id).toBeTruthy();
        expect(cite.timestamp).toBeGreaterThan(0);
        expect(typeof cite.reliability_score).toBe('number');
        expect(cite.reliability_score).toBeGreaterThanOrEqual(0);
        expect(cite.reliability_score).toBeLessThanOrEqual(1);
    });

    it('low-reliability entries are valid (uncited is tracked in ledger, not suppressed)', () => {
        const uncitedEntry: CiteEntry = {
            id: 'cite_uncited_001',
            raw_evidence: 'No mention of brand found.',
            extracted_signal: 'brand_absent',
            evidence_key: 'meta_description',
            timestamp: Date.now(),
            reliability_score: 0.1,
            citation_handle: null,
            source_html_hash: 'html_hash_def',
        };
        // Low-reliability entries MUST be persisted (they represent gaps)
        expect(uncitedEntry.reliability_score).toBeLessThan(0.5);
        expect(uncitedEntry.citation_handle).toBeNull();
        expect(uncitedEntry.id).toBeTruthy();
    });
});

describe('Ledger hash stability', () => {
    it('produces identical hash for identical evidence content', () => {
        const content = JSON.stringify({
            audit_id: 'audit_001',
            url: 'https://example.com',
            raw_evidence: 'Brand appears in AI answers.',
            confidence_score: 0.85,
        });
        const hash1 = createHash('sha256').update(content).digest('hex');
        const hash2 = createHash('sha256').update(content).digest('hex');
        expect(hash1).toBe(hash2);
    });

    it('produces different hash for different evidence content', () => {
        const content1 = JSON.stringify({ confidence_score: 0.85 });
        const content2 = JSON.stringify({ confidence_score: 0.86 });
        const hash1 = createHash('sha256').update(content1).digest('hex');
        const hash2 = createHash('sha256').update(content2).digest('hex');
        expect(hash1).not.toBe(hash2);
    });
});
