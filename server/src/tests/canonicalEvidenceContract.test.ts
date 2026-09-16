/**
 * Canonical Evidence Contract Tests
 *
 * Regression tests for the canonical evidence-backed audit result contract.
 */

import { describe, it, expect } from 'vitest';
import {
    CanonicalEvidenceStatus,
    CanonicalProviderTransport,
    CanonicalPublicReportGate,
    CanonicalAuditResult,
    generateCanonicalEvidenceId,
    isCanonicalGateSatisfied,
} from '@aivis/shared-types';
import {
    assembleCanonicalResult,
    ProbeResultInput,
} from '../services/canonicalResultAssembler.js';
import { formatEvidenceBackedReport } from '../services/evidenceBackedReportFormatter.js';

// ── Test Fixtures ─────────────────────────────────────────────────────────────

function makeProbeResult(overrides: Partial<ProbeResultInput> = {}): ProbeResultInput {
    return {
        query: 'What is the best AI visibility tool?',
        queryType: 'direct',
        queryRationale: 'Direct brand query',
        brandName: 'TestBrand',
        url: 'https://testbrand.com',
        mentioned: true,
        cited: true,
        overallConfidence: 0.8,
        dominantPosition: 1,
        bestExcerpt: 'TestBrand is a leading AI visibility tool.',
        absenceReason: null,
        competitorsDomains: [],
        webResults: [],
        aiResults: [
            {
                model: 'openai/gpt-4o-mini',
                engine: 'chatgpt',
                via: 'openrouter',
                mentioned: true,
                cited: true,
                position: 1,
                excerpt: 'TestBrand is a leading AI visibility tool.',
                competitorsInstead: [],
                confidence: 0.9,
                absenceReason: null,
                rawResponse: 'TestBrand is a leading AI visibility tool that helps with AI citation.',
            },
            {
                model: 'anthropic/claude-sonnet-4.5',
                engine: 'claude',
                via: 'openrouter',
                mentioned: true,
                cited: false,
                position: null,
                excerpt: 'TestBrand offers AI visibility solutions.',
                competitorsInstead: [],
                confidence: 0.8,
                absenceReason: null,
                rawResponse: 'TestBrand offers AI visibility solutions for businesses.',
            },
        ],
        probed_at: '2026-09-16T12:00:00.000Z',
        ...overrides,
    };
}

function makeCanonicalResult(overrides: Partial<CanonicalAuditResult> = {}): CanonicalAuditResult {
    const probeResults = [makeProbeResult()];
    const assembled = assembleCanonicalResult({
        audit_id: 'test-audit-1',
        target_url: 'https://testbrand.com',
        canonical_url: 'https://testbrand.com',
        page_title: 'TestBrand - AI Visibility',
        h1: 'AI Visibility for Modern Brands',
        entity: {
            name: 'TestBrand',
            aliases: ['TestBrand Inc'],
            category: 'AI Visibility',
            offerings: ['AI Citation Audit', 'Score Fix'],
            audience: 'Enterprise brands',
        },
        website_claims: ['We help brands get cited in AI answers'],
        probe_results: probeResults,
        score: {
            raw_score: 85,
            final_score: 79,
            capped: true,
            cap_reason: 'hard_blocker',
            blocker_count: 1,
        },
        configured_providers: ['chatgpt', 'claude', 'google_ai', 'perplexity'],
    });

    return { ...assembled, ...overrides };
}

// ── Test 1: Evidence Gate ─────────────────────────────────────────────────────

describe('Test 1: Evidence Gate', () => {
    it('should NOT emit "cited across major AI engines" without valid evidence', () => {
        const result = makeCanonicalResult({
            citation_evidence: [],
            public_report_gates: [
                {
                    claim: 'cited across major AI engines',
                    eligible: false,
                    minimum_evidence_count: 2,
                    supporting_evidence_ids: [],
                    required_conditions: ['mentioned === true', 'cited === true', 'status === success'],
                },
            ],
        });

        const report = formatEvidenceBackedReport({
            entityName: 'TestBrand',
            canonicalResult: result,
            reportUrl: 'https://aivis.biz/report/test',
        });

        const majorEnginesGate = report.gates_evaluated.find((g) => g.claim === 'cited across major AI engines');
        expect(majorEnginesGate).toBeDefined();
        expect(majorEnginesGate!.emitted).toBe(false);
        expect(report.text).not.toContain('is cited across major AI engines based on');
        expect(report.text).toContain('insufficient evidence');
    });

    it('SHOULD emit "cited across major AI engines" when evidence supports it', () => {
        const result = makeCanonicalResult();

        const report = formatEvidenceBackedReport({
            entityName: 'TestBrand',
            canonicalResult: result,
            reportUrl: 'https://aivis.biz/report/test',
        });

        const majorEnginesGate = report.gates_evaluated.find((g) => g.claim === 'cited across major AI engines');
        expect(majorEnginesGate).toBeDefined();
        expect(majorEnginesGate!.emitted).toBe(true);
        expect(report.text).toContain('is cited across major AI engines based on');
    });
});

// ── Test 3: Score Cap Provenance ──────────────────────────────────────────────

describe('Test 3: Score Cap Provenance', () => {
    it('should expose cap status when final_score < raw_score', () => {
        const result = makeCanonicalResult({
            score_provenance: {
                raw_score: 85,
                final_score: 79,
                capped: true,
                cap_reason: 'hard_blocker',
                blocker_count: 1,
                provider_coverage: {
                    configured: ['chatgpt', 'claude'],
                    executed: ['chatgpt', 'claude'],
                    successful: ['chatgpt', 'claude'],
                    failed: [],
                    not_checked: [],
                },
            },
        });

        const report = formatEvidenceBackedReport({
            entityName: 'TestBrand',
            canonicalResult: result,
            reportUrl: 'https://aivis.biz/report/test',
        });

        expect(report.score_provenance.capped).toBe(true);
        expect(report.score_provenance.cap_reason).toBe('hard_blocker');
        expect(report.score_provenance.raw_score).toBe(85);
        expect(report.score_provenance.final_score).toBe(79);
        expect(report.text).toContain('capped from raw 85');
    });

    it('should NOT show cap when final_score === raw_score', () => {
        const result = makeCanonicalResult({
            score_provenance: {
                raw_score: 85,
                final_score: 85,
                capped: false,
                cap_reason: 'none',
                blocker_count: 0,
                provider_coverage: {
                    configured: ['chatgpt', 'claude'],
                    executed: ['chatgpt', 'claude'],
                    successful: ['chatgpt', 'claude'],
                    failed: [],
                    not_checked: [],
                },
            },
        });

        const report = formatEvidenceBackedReport({
            entityName: 'TestBrand',
            canonicalResult: result,
            reportUrl: 'https://aivis.biz/report/test',
        });

        expect(report.score_provenance.capped).toBe(false);
        expect(report.text).not.toContain('capped');
    });
});

// ── Test 4: Provider Transport ────────────────────────────────────────────────

describe('Test 4: Provider Transport', () => {
    it('should preserve transport provenance in evidence records', () => {
        const result = makeCanonicalResult();

        const openrouterEvidence = result.citation_evidence.filter((e) => e.provider === 'openrouter');

        expect(openrouterEvidence.length).toBeGreaterThan(0);

        for (const ev of result.citation_evidence) {
            expect(['direct', 'openrouter', 'web_search', 'python_service', 'scrape']).toContain(ev.provider);
        }
    });

    it('should distinguish direct from openrouter transport', () => {
        const probeWithDirect = makeProbeResult({
            aiResults: [
                {
                    model: 'openai/gpt-4o-mini',
                    engine: 'chatgpt',
                    via: 'direct',
                    mentioned: true,
                    cited: true,
                    position: 1,
                    excerpt: 'TestBrand',
                    competitorsInstead: [],
                    confidence: 0.9,
                    absenceReason: null,
                    rawResponse: 'TestBrand response',
                },
            ],
        });

        const result = assembleCanonicalResult({
            audit_id: 'test-direct',
            target_url: 'https://testbrand.com',
            entity: { name: 'TestBrand', aliases: [] },
            probe_results: [probeWithDirect],
            score: { raw_score: 80, final_score: 80, capped: false, cap_reason: 'none', blocker_count: 0 },
            configured_providers: ['chatgpt'],
        });

        const directEvidence = result.citation_evidence.filter((e) => e.provider === 'direct');
        expect(directEvidence.length).toBe(1);
        expect(directEvidence[0].provider).toBe('direct');
    });
});

// ── Test 5: Failed Provider ───────────────────────────────────────────────────

describe('Test 5: Failed Provider', () => {
    it('should NOT represent a failed provider as success + mentioned:false', () => {
        const probeWithFailure = makeProbeResult({
            aiResults: [
                {
                    model: 'openai/gpt-4o-mini',
                    engine: 'chatgpt',
                    via: 'openrouter',
                    mentioned: false,
                    cited: false,
                    position: null,
                    excerpt: null,
                    competitorsInstead: [],
                    confidence: 0,
                    absenceReason: 'AI probe failed, no response from model',
                    rawResponse: '',
                },
            ],
        });

        const result = assembleCanonicalResult({
            audit_id: 'test-failed',
            target_url: 'https://testbrand.com',
            entity: { name: 'TestBrand', aliases: [] },
            probe_results: [probeWithFailure],
            score: { raw_score: 0, final_score: 0, capped: false, cap_reason: 'none', blocker_count: 0 },
            configured_providers: ['chatgpt'],
        });

        const failedEvidence = result.citation_evidence.filter((e) => e.status === 'failed');
        expect(failedEvidence.length).toBe(1);
        expect(failedEvidence[0].status).toBe('failed');
        expect(failedEvidence[0].mentioned).toBe(false);
        expect(failedEvidence[0].failure_reason).toBeDefined();
    });
});

// ── Test 6: Negative Evidence ─────────────────────────────────────────────────

describe('Test 6: Negative Evidence', () => {
    it('should distinguish success + mentioned:false from failed', () => {
        const probeWithNegativeResult = makeProbeResult({
            aiResults: [
                {
                    model: 'openai/gpt-4o-mini',
                    engine: 'chatgpt',
                    via: 'openrouter',
                    mentioned: false,
                    cited: false,
                    position: null,
                    excerpt: null,
                    competitorsInstead: [],
                    confidence: 0.8,
                    absenceReason: 'Brand not mentioned in response',
                    rawResponse: 'I cannot find information about TestBrand in my training data.',
                },
            ],
        });

        const result = assembleCanonicalResult({
            audit_id: 'test-negative',
            target_url: 'https://testbrand.com',
            entity: { name: 'TestBrand', aliases: [] },
            probe_results: [probeWithNegativeResult],
            score: { raw_score: 0, final_score: 0, capped: false, cap_reason: 'none', blocker_count: 0 },
            configured_providers: ['chatgpt'],
        });

        const successEvidence = result.citation_evidence.filter((e) => e.status === 'success');
        expect(successEvidence.length).toBe(1);
        expect(successEvidence[0].status).toBe('success');
        expect(successEvidence[0].mentioned).toBe(false);
        expect(successEvidence[0].confidence).toBe(0.8);
    });
});

// ── Test 7: Configuration Reconciliation ──────────────────────────────────────

describe('Test 7: Configuration Reconciliation', () => {
    it('should track configured vs executed providers', () => {
        const result = makeCanonicalResult();

        expect(result.score_provenance.provider_coverage.configured).toContain('chatgpt');
        expect(result.score_provenance.provider_coverage.configured).toContain('claude');
        expect(result.score_provenance.provider_coverage.configured).toContain('perplexity');

        expect(result.score_provenance.provider_coverage.not_checked).toContain('perplexity');
    });
});

// ── Test 8: Evidence ID Determinism ───────────────────────────────────────────

describe('Test 8: Evidence ID Determinism', () => {
    it('should generate the same evidence ID for the same input', () => {
        const input = {
            provider: 'openrouter' as CanonicalProviderTransport,
            provider_name: 'chatgpt',
            model_id: 'openai/gpt-4o-mini',
            query: 'test query',
            timestamp: '2026-09-16T12:00:00.000Z',
            status: 'success' as CanonicalEvidenceStatus,
        };

        const id1 = generateCanonicalEvidenceId(input);
        const id2 = generateCanonicalEvidenceId(input);

        expect(id1).toBe(id2);
        expect(id1).toMatch(/^ev_/);
    });
});

// ── Test 9: Gate Satisfaction ─────────────────────────────────────────────────

describe('Test 9: Gate Satisfaction', () => {
    it('should return false when eligible is false', () => {
        const gate: CanonicalPublicReportGate = {
            claim: 'test claim',
            eligible: false,
            minimum_evidence_count: 1,
            supporting_evidence_ids: ['ev_1'],
            required_conditions: [],
        };

        expect(isCanonicalGateSatisfied(gate)).toBe(false);
    });

    it('should return false when supporting evidence count is below minimum', () => {
        const gate: CanonicalPublicReportGate = {
            claim: 'test claim',
            eligible: true,
            minimum_evidence_count: 3,
            supporting_evidence_ids: ['ev_1', 'ev_2'],
            required_conditions: [],
        };

        expect(isCanonicalGateSatisfied(gate)).toBe(false);
    });

    it('should return true when eligible and evidence count meets minimum', () => {
        const gate: CanonicalPublicReportGate = {
            claim: 'test claim',
            eligible: true,
            minimum_evidence_count: 2,
            supporting_evidence_ids: ['ev_1', 'ev_2', 'ev_3'],
            required_conditions: [],
        };

        expect(isCanonicalGateSatisfied(gate)).toBe(true);
    });
});

// ── Test 10: Cap Visibility ───────────────────────────────────────────────────

describe('Test 10: Cap Visibility', () => {
    it('should expose cap in the formatted report', () => {
        const result = makeCanonicalResult({
            score_provenance: {
                raw_score: 90,
                final_score: 79,
                capped: true,
                cap_reason: 'hard_blocker',
                blocker_count: 1,
                provider_coverage: {
                    configured: ['chatgpt'],
                    executed: ['chatgpt'],
                    successful: ['chatgpt'],
                    failed: [],
                    not_checked: [],
                },
            },
        });

        const report = formatEvidenceBackedReport({
            entityName: 'TestBrand',
            canonicalResult: result,
            reportUrl: 'https://aivis.biz/report/test',
        });

        expect(report.score_provenance.capped).toBe(true);
        expect(report.score_provenance.blocker_count).toBe(1);
        expect(report.text).toContain('capped from raw 90');
    });
});
