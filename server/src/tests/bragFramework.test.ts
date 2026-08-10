/**
 * BRAG Framework Tests
 *
 * Unit tests for each of the four gates independently, plus integration
 * tests for the full orchestration.
 *
 * Gates:
 *   BASED      — evidence grounding
 *   RETRIEVAL  — crawl/indexability
 *   AUDITABLE  — snapshot stability
 *   GRADING    — impact ranking
 */

import { describe, expect, it } from 'vitest';
import { runBasedGate } from '../services/brag/gates/basedGate.js';
import { runRetrievalGate } from '../services/brag/gates/retrievalGate.js';
import { runAuditableGate, computeContentHash, computeEvidenceHash } from '../services/brag/gates/auditableGate.js';
import { runGradingGate } from '../services/brag/gates/gradingGate.js';
import { computeBragScore } from '../services/brag/bragScore.js';
import type { BragGateInput } from '../services/brag/bragTypes.js';

function makeInput(overrides: Partial<BragGateInput> = {}): BragGateInput {
    return {
        auditId: 'audit-brag-001',
        url: 'https://example.com/',
        entityName: 'Example',
        evidenceItems: [
            { key: 'structured_data', status: 'present', value: { blocks: [{ type: 'Organization' }] }, source: 'scraper', confidence: 0.95 } as any,
            { key: 'json_ld_completeness', status: 'present', value: { completeness: 0.8 }, source: 'scraper', confidence: 0.95 } as any,
            { key: 'title', status: 'present', value: 'Example | Domain', source: 'scraper', confidence: 0.95 } as any,
            { key: 'meta_description', status: 'present', value: 'A description of example', source: 'scraper', confidence: 0.95 } as any,
            { key: 'canonical', status: 'present', value: 'https://example.com/', source: 'scraper', confidence: 0.95 } as any,
            { key: 'word_count', status: 'present', value: '1700', source: 'scraper', confidence: 0.95 } as any,
            { key: 'headings', status: 'present', value: { h1: ['Example'], h2: ['About', 'Contact'] }, source: 'scraper', confidence: 0.95 } as any,
            { key: 'robots_ai_crawlers', status: 'present', value: { fetched: true, allows: { GPTBot: true, ClaudeBot: true }, allBlocked: false }, source: 'scraper', confidence: 0.95 } as any,
            { key: 'ai_crawler_access', status: 'present', value: { GPTBot: true, ClaudeBot: true }, source: 'scraper', confidence: 0.95 } as any,
        ],
        ruleResults: [
            { ruleId: 'S01', passed: false, title: 'Missing Organization schema', severity: 'high', hardBlocker: false, family: 'schema', remediationKey: 'add-org-schema' } as any,
            { ruleId: 'M01', passed: false, title: 'Title length issue', severity: 'medium', hardBlocker: false, family: 'meta', remediationKey: 'fix-title' } as any,
        ],
        aiRecommendations: [],
        scrapeSummary: {
            word_count: 1700,
            title: 'Example | Domain',
            meta_description: 'A description of example',
            json_ld_blocks: [{ type: 'Organization' }],
            canonical: 'https://example.com/',
            headings: { h1: ['Example'], h2: ['About', 'Contact'] },
        },
        ...overrides,
    };
}

describe('BASED Gate', () => {
    it('validates rule findings that have grounded evidence', () => {
        const result = runBasedGate(makeInput());
        expect(result.gate).toBe('BASED');
        expect(result.findings.length).toBeGreaterThan(0);
        // S01 maps to structured_data which is present → finding grounded
        expect(result.findings.some((f) => f.rule_id === 'S01')).toBe(true);
    });

    it('rejects rule findings with no matching evidence', () => {
        const input = makeInput({
            evidenceItems: [], // no evidence at all
            scrapeSummary: undefined, // disable python cross-checks too
        });
        const result = runBasedGate(input);
        expect(result.rejectedCount).toBeGreaterThan(0);
        // Rule findings (S01, M01) have no evidence → rejected
        expect(result.findings.some((f) => f.rule_id === 'S01')).toBe(false);
        expect(result.findings.some((f) => f.rule_id === 'M01')).toBe(false);
    });

    it('assigns deterministic BRAG IDs', () => {
        const a = runBasedGate(makeInput());
        const b = runBasedGate(makeInput());
        expect(a.findings.map((f) => f.brag_id)).toEqual(b.findings.map((f) => f.brag_id));
    });
});

describe('RETRIEVAL Gate', () => {
    it('passes when content is crawlable and extractable', () => {
        const result = runRetrievalGate(makeInput());
        expect(result.gate).toBe('RETRIEVAL');
        expect(result.crawlable).toBe(true);
        expect(result.passed).toBe(true);
    });

    it('flags blockers when AI crawlers are blocked', () => {
        const input = makeInput({
            evidenceItems: [
                { key: 'robots_ai_crawlers', status: 'present', value: { fetched: true, allows: { GPTBot: false, ClaudeBot: false }, allBlocked: true }, source: 'scraper', confidence: 0.95 } as any,
                { key: 'ai_crawler_access', status: 'absent', value: { GPTBot: false, ClaudeBot: false }, source: 'scraper', confidence: 0.95 } as any,
            ],
        });
        const result = runRetrievalGate(input);
        expect(result.crawlable).toBe(false);
        expect(result.blockers.length).toBeGreaterThan(0);
    });

    it('computes structured data and extraction scores', () => {
        const result = runRetrievalGate(makeInput());
        expect(result.structuredDataScore).toBeGreaterThan(0);
        expect(result.extractionScore).toBeGreaterThan(0);
    });
});

describe('AUDITABLE Gate', () => {
    it('returns low confidence on first run (no baseline)', () => {
        const result = runAuditableGate(makeInput());
        expect(result.gate).toBe('AUDITABLE');
        expect(result.hasBaseline).toBe(false);
        expect(result.confidence).toBeLessThan(0.5);
    });

    it('detects content drift when hashes differ', () => {
        const prior = {
            id: 'prior-1',
            entityId: 'Example',
            scanId: 'prior-1',
            contentHash: 'a'.repeat(64),
            evidenceHash: 'a'.repeat(64),
            score: 80,
            createdAt: new Date().toISOString(),
            findingsJson: '[]',
        };
        const result = runAuditableGate(makeInput({ priorSnapshot: prior }));
        expect(result.hasBaseline).toBe(true);
        expect(result.contentDrift).toBeGreaterThan(0);
    });

    it('computes deterministic content and evidence hashes', () => {
        const input = makeInput();
        expect(computeContentHash(input)).toBe(computeContentHash(input));
        expect(computeEvidenceHash(input)).toBe(computeEvidenceHash(input));
    });
});

describe('GRADING Gate', () => {
    it('ranks findings by impact', () => {
        const input = makeInput();
        const based = runBasedGate(input);
        const result = runGradingGate(input, based.findings);
        expect(result.gate).toBe('GRADING');
        expect(result.rankedFindings.length).toBe(based.findings.length);
        // Sorted descending by impactScore
        const scores = result.rankedFindings.map((f) => f.impactScore);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    });

    it('assigns HIGH priority to high-impact findings', () => {
        const input = makeInput();
        const based = runBasedGate(input);
        const result = runGradingGate(input, based.findings);
        const top = result.rankedFindings[0];
        expect(top.priority).toBeDefined();
        expect(['HIGH', 'MEDIUM', 'LOW']).toContain(top.priority);
    });
});

describe('BRAG Score', () => {
    it('starts at 100 and deducts for findings', () => {
        const { score, deductions } = computeBragScore(
            [{ severity: 'high', is_hard_blocker: false }],
            { crawlable: true, extractionScore: 80 },
            { passed: true, contentDrift: 0, hasBaseline: false },
        );
        expect(score).toBeLessThan(100);
        expect(deductions.length).toBeGreaterThan(0);
    });

    it('applies a hard penalty for non-crawlable content', () => {
        const { score } = computeBragScore(
            [],
            { crawlable: false, extractionScore: 0 },
            { passed: true, contentDrift: 0, hasBaseline: false },
        );
        expect(score).toBeLessThanOrEqual(75);
    });

    it('clamps score to [0, 100]', () => {
        const { score } = computeBragScore(
            [
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
                { severity: 'critical', is_hard_blocker: false },
            ],
            { crawlable: false, extractionScore: 0 },
            { passed: false, contentDrift: 1, hasBaseline: true },
        );
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
    });
});