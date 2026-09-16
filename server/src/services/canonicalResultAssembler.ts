/**
 * Canonical Result Assembler
 *
 * Assembles the canonical evidence-backed audit result from probe results,
 * entity resolution, and scoring outputs. This is the single source of truth
 * for what actually executed during an audit.
 *
 * The assembler:
 * - Converts ProbeAIResult records into CanonicalEvidenceRecord records
 * - Preserves provider transport (direct vs openrouter)
 * - Computes score provenance (raw vs capped)
 * - Evaluates public report gates
 * - Does NOT fabricate evidence or invent claims
 */

import {
    CanonicalEvidenceRecord,
    CanonicalEvidenceStatus,
    CanonicalProviderTransport,
    CanonicalScoreProvenance,
    CanonicalPublicReportGate,
    CanonicalAuditResult,
    CanonicalProviderCoverage,
    generateCanonicalEvidenceId,
    isCanonicalGateSatisfied,
} from '@aivis/shared-types';
import { createHash } from 'crypto';

// ── Input Types ───────────────────────────────────────────────────────────────

export interface ProbeAIResultInput {
    model: string;
    engine?: string;
    via?: 'direct' | 'openrouter';
    mentioned: boolean;
    cited: boolean;
    position: number | null;
    excerpt: string | null;
    competitorsInstead: string[];
    confidence: number;
    absenceReason: string | null;
    rawResponse: string;
}

export interface ProbeWebResultInput {
    engine: 'ddg' | 'bing';
    mentioned: boolean;
    position: number | null;
    url: string | null;
    title: string | null;
    snippet: string | null;
    competitorsDomains: string[];
}

export interface ProbeResultInput {
    query: string;
    queryType: string;
    queryRationale: string;
    brandName: string;
    url: string;
    mentioned: boolean;
    cited: boolean;
    overallConfidence: number;
    dominantPosition: number | null;
    bestExcerpt: string | null;
    absenceReason: string | null;
    competitorsDomains: string[];
    webResults: ProbeWebResultInput[];
    aiResults: ProbeAIResultInput[];
    probed_at: string;
}

export interface ScoreInput {
    raw_score: number;
    final_score: number;
    capped: boolean;
    cap_reason: 'hard_blocker' | 'none' | null;
    blocker_count: number;
}

export interface EntityInput {
    name: string;
    aliases: string[];
    category?: string;
    offerings?: string[];
    audience?: string;
}

export interface AssemblerInput {
    audit_id: string;
    target_url: string;
    canonical_url?: string;
    page_title?: string;
    h1?: string;
    entity: EntityInput;
    website_claims?: string[];
    probe_results: ProbeResultInput[];
    score: ScoreInput;
    configured_providers: string[];
}

// ── Assembler ─────────────────────────────────────────────────────────────────

/**
 * Convert a ProbeAIResult into a CanonicalEvidenceRecord.
 * Preserves transport provenance.
 */
function probeAIToEvidence(probe: ProbeAIResultInput, query: string, timestamp: string): CanonicalEvidenceRecord {
    const transport: CanonicalProviderTransport = probe.via === 'direct' ? 'direct' : 'openrouter';
    const status: CanonicalEvidenceStatus = probe.rawResponse.trim().length > 0 ? 'success' : 'failed';

    const evidence_id = generateCanonicalEvidenceId({
        provider: transport,
        provider_name: probe.engine,
        model_id: probe.model,
        query,
        timestamp,
        status,
    });

    // Hash the raw response for provenance (not the response itself)
    const raw_response_hash = probe.rawResponse.trim().length > 0
        ? createHash('sha256').update(probe.rawResponse).digest('hex')
        : undefined;

    return {
        evidence_id,
        provider: transport,
        provider_name: probe.engine,
        model_id: probe.model,
        query,
        raw_response_hash,
        status,
        timestamp,
        mentioned: probe.mentioned,
        cited: probe.cited,
        cited_url: probe.cited && probe.excerpt ? undefined : undefined, // Would need URL extraction
        cited_passage: probe.excerpt || undefined,
        confidence: probe.confidence,
        failure_reason: status === 'failed' ? (probe.absenceReason || 'no response from engine') : undefined,
    };
}

/**
 * Convert a ProbeWebResult into a CanonicalEvidenceRecord.
 */
function probeWebToEvidence(probe: ProbeWebResultInput, query: string, timestamp: string): CanonicalEvidenceRecord {
    const status: CanonicalEvidenceStatus = 'success';
    const transport: CanonicalProviderTransport = 'web_search';

    const evidence_id = generateCanonicalEvidenceId({
        provider: transport,
        provider_name: probe.engine,
        query,
        timestamp,
        status,
    });

    return {
        evidence_id,
        provider: transport,
        provider_name: probe.engine,
        query,
        status,
        timestamp,
        mentioned: probe.mentioned,
        cited: probe.mentioned && probe.position !== null && probe.position <= 3,
        cited_url: probe.url || undefined,
        cited_passage: probe.snippet || undefined,
        confidence: probe.mentioned ? 0.7 : 0.3,
    };
}

/**
 * Compute provider coverage from probe results.
 */
function computeProviderCoverage(
    configured: string[],
    probeResults: ProbeResultInput[],
): CanonicalProviderCoverage {
    const executed = new Set<string>();
    const successful = new Set<string>();
    const failed = new Set<string>();

    for (const probe of probeResults) {
        for (const ai of probe.aiResults) {
            const key = `${ai.engine || 'unknown'}:${ai.model}`;
            executed.add(key);
            if (ai.rawResponse.trim().length > 0) {
                successful.add(key);
            } else {
                failed.add(key);
            }
        }
        for (const web of probe.webResults) {
            const key = `web:${web.engine}`;
            executed.add(key);
            successful.add(key);
        }
    }

    const not_checked = configured.filter((c) => !Array.from(executed).some((e) => e.includes(c)));

    return {
        configured,
        executed: Array.from(executed),
        successful: Array.from(successful),
        failed: Array.from(failed),
        not_checked,
    };
}

/**
 * Evaluate public report gates based on evidence.
 *
 * Gate: "cited across major AI engines"
 * - Requires at least 2 successful AI probes with mentioned === true
 * - Requires at least 1 successful AI probe with cited === true
 */
function evaluatePublicReportGates(
    evidence: CanonicalEvidenceRecord[],
): CanonicalPublicReportGate[] {
    const successfulAI = evidence.filter(
        (e) => e.status === 'success' && (e.provider === 'direct' || e.provider === 'openrouter'),
    );

    const mentionedAI = successfulAI.filter((e) => e.mentioned === true);
    const citedAI = successfulAI.filter((e) => e.cited === true);

    const majorEnginesClaim: CanonicalPublicReportGate = {
        claim: 'cited across major AI engines',
        eligible: mentionedAI.length >= 2 && citedAI.length >= 1,
        minimum_evidence_count: 2,
        supporting_evidence_ids: mentionedAI.map((e) => e.evidence_id),
        required_conditions: ['mentioned === true', 'cited === true', 'status === success'],
    };

    return [majorEnginesClaim];
}

/**
 * Assemble the canonical audit result from probe results and scoring.
 */
export function assembleCanonicalResult(input: AssemblerInput): CanonicalAuditResult {
    const timestamp = new Date().toISOString();

    // Convert all probe results to evidence records
    const citation_evidence: CanonicalEvidenceRecord[] = [];
    const queries: CanonicalAuditResult['queries'] = [];

    for (const probe of input.probe_results) {
        const queryEvidenceIds: string[] = [];

        for (const ai of probe.aiResults) {
            const ev = probeAIToEvidence(ai, probe.query, probe.probed_at);
            citation_evidence.push(ev);
            queryEvidenceIds.push(ev.evidence_id);
        }

        for (const web of probe.webResults) {
            const ev = probeWebToEvidence(web, probe.query, probe.probed_at);
            citation_evidence.push(ev);
            queryEvidenceIds.push(ev.evidence_id);
        }

        queries.push({
            query: probe.query,
            intent: probe.queryType,
            opportunity_class: probe.queryRationale,
            status: probe.aiResults.length > 0 || probe.webResults.length > 0 ? 'success' : 'not_checked',
            evidence_ids: queryEvidenceIds,
        });
    }

    // Compute provider coverage
    const provider_coverage = computeProviderCoverage(input.configured_providers, input.probe_results);

    // Build score provenance
    const score_provenance: CanonicalScoreProvenance = {
        raw_score: input.score.raw_score,
        final_score: input.score.final_score,
        capped: input.score.capped,
        cap_reason: input.score.cap_reason,
        blocker_count: input.score.blocker_count,
        provider_coverage,
    };

    // Evaluate public report gates
    const public_report_gates = evaluatePublicReportGates(citation_evidence);

    // Build the canonical result
    const result: CanonicalAuditResult = {
        audit_id: input.audit_id,
        target_url: input.target_url,
        canonical_url: input.canonical_url,
        page_title: input.page_title,
        h1: input.h1,
        entity: {
            name: input.entity.name,
            aliases: input.entity.aliases,
            category: input.entity.category,
            offerings: input.entity.offerings,
            audience: input.entity.audience,
        },
        website_claims: input.website_claims,
        citation_evidence,
        score_provenance,
        public_report_gates,
        queries,
        assembled_at: timestamp,
    };

    return result;
}

/**
 * Check if a specific public report claim is eligible.
 */
export function isClaimEligible(result: CanonicalAuditResult, claimText: string): boolean {
    const gate = result.public_report_gates.find((g) => g.claim === claimText);
    if (!gate) return false;
    return isCanonicalGateSatisfied(gate);
}
