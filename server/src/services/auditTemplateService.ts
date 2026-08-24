/**
 * Audit Template Service
 * 
 * Implements the comprehensive audit template framework for AI citation testing.
 * Integrates with existing citation testing infrastructure while adding:
 * - Query validation with 7-dimension scoring
 * - Citation classification with 6 categories
 * - Claim-support validation
 * - 4 separate confidence measures
 * - Anti-hallucination safeguards
 * - Required JSON output format
 */

import { generateQueries, prioritizeQueries } from './queryGenerator.js';
import { testMultipleQueries, calculateCitationSummary } from './citationTester.js';
import type { CanonicalTier, AICitationResult } from '@aivis/shared-types';
import { randomUUID } from 'crypto';

// ── Types ────────────────────────────────────────────────────────────────────

export interface AuditTemplateInput {
    target_entity: string;
    target_domain: string;
    offerings_topics: string[];
    target_audience: string;
    market_region: string;
    competitors: string[];
    ai_answer_engines: string[];
    test_configuration: {
        test_timestamp: string;
        locale: string;
        language: string;
        logged_in_state: string;
        browsing_status: string;
        model_version: string;
        device_interface: string;
    };
    existing_evidence_or_raw_results?: string;
    query_count: number;
}

export interface QueryCandidate {
    query_id: string;
    exact_query: string;
    intent_class: string;
    user_intent: string;
    funnel_stage: 'awareness' | 'consideration' | 'decision' | 'retention';
    target_relevance_rationale: string;
    query_confidence_score: number;
    dimension_scores: {
        natural_language: number;
        intent_clarity: number;
        commercial_strategic_value: number;
        citation_potential: number;
        target_relevance: number;
        distinctiveness: number;
        testability: number;
    };
    selection_status: 'approved' | 'review_required' | 'rejected';
    validation_notes: string;
}

export interface CitationTestResult {
    test_id: string;
    query_id: string;
    engine: string;
    model_version: string;
    test_timestamp: string;
    timezone: string;
    locale: string;
    language: string;
    logged_in_state: string;
    browsing_status: string;
    exact_submitted_query: string;
    response_capture_reference: string;
    answer_summary_under_30_words: string;
    citations_visible: boolean;
    all_observed_sources: Array<{
        source_title: string;
        source_url: string;
        source_type: string;
        display_position: number;
        target_owned: boolean;
        competitor_owned: boolean;
    }>;
    target_mentioned: boolean;
    target_cited: boolean;
    target_citation_url: string;
    target_appearance_location: 'inline' | 'source_panel' | 'answer_text' | 'product_card' | 'none' | 'unknown';
    associated_answer_claim: string;
    citation_classification: 'confirmed_citation' | 'confirmed_mention_without_citation' | 'competitor_citation' | 'no_target_presence' | 'inconclusive' | 'invalid_test';
    citation_evidence_confidence: 'high' | 'medium' | 'low' | 'none';
    test_integrity_confidence: 'high' | 'medium' | 'low';
    claim_support_validation: {
        verdict: 'supported' | 'partially_supported' | 'unsupported' | 'cannot_verify' | 'not_applicable';
        supporting_evidence: string;
        risk_flags: string[];
    };
    competitors_cited: string[];
    observed_issues: string[];
    next_action: string;
}

export interface AuditTemplateOutput {
    audit_metadata: {
        target_entity: string;
        target_domain: string;
        generated_at: string;
        market_region: string;
        language: string;
        engines_requested: string[];
        engines_tested: string[];
        testing_status: 'completed' | 'partially_completed' | 'pending_execution' | 'unavailable';
    };
    query_methodology: {
        selection_criteria: string[];
        rejection_criteria: string[];
        minimum_query_confidence_score: number;
    };
    approved_queries: QueryCandidate[];
    rejected_queries: Array<{
        exact_query: string;
        rejection_reason: string;
        quality_or_confidence_score: number;
    }>;
    citation_tests: CitationTestResult[];
    aggregate_results: {
        approved_query_count: number;
        tests_planned: number;
        tests_completed: number;
        confirmed_target_citations: number;
        confirmed_target_mentions_without_citation: number;
        competitor_citation_results: number;
        no_target_presence_results: number;
        inconclusive_results: number;
        invalid_tests: number;
        coverage_gaps: string[];
        evidence_limitations: string[];
    };
    prioritized_actions: Array<{
        priority: 'P0' | 'P1' | 'P2';
        action: string;
        rationale: string;
        evidence_basis: string[];
        expected_measurement: string;
        do_not_claim: string;
    }>;
}

// ── Query Validation ─────────────────────────────────────────────────────────

/**
 * Calculate query confidence score using 7-dimension weighted scoring
 */
function calculateQueryConfidenceScore(scores: {
    natural_language: number;
    intent_clarity: number;
    commercial_strategic_value: number;
    citation_potential: number;
    target_relevance: number;
    distinctiveness: number;
    testability: number;
}): number {
    const weights = {
        natural_language: 0.20,
        intent_clarity: 0.15,
        commercial_strategic_value: 0.20,
        citation_potential: 0.15,
        target_relevance: 0.15,
        distinctiveness: 0.05,
        testability: 0.10,
    };

    const weightedSum =
        scores.natural_language * weights.natural_language +
        scores.intent_clarity * weights.intent_clarity +
        scores.commercial_strategic_value * weights.commercial_strategic_value +
        scores.citation_potential * weights.citation_potential +
        scores.target_relevance * weights.target_relevance +
        scores.distinctiveness * weights.distinctiveness +
        scores.testability * weights.testability;

    // Convert to 0-100 scale
    return Math.round(weightedSum * 20);
}

/**
 * Validate a query against the 7-dimension scoring criteria
 */
function validateQuery(
    query: string,
    targetEntity: string,
    targetDomain: string,
    offeringsTopics: string[],
    targetAudience: string,
): {
    scores: QueryCandidate['dimension_scores'];
    confidence: number;
    status: 'approved' | 'review_required' | 'rejected';
    notes: string;
} {
    const queryLower = query.toLowerCase();
    const entityLower = targetEntity.toLowerCase();
    const domainLower = targetDomain.toLowerCase();

    // Dimension 1: Natural language (0-5)
    let naturalLanguage = 3;
    if (query.length > 10 && query.length < 200) naturalLanguage = 4;
    if (query.includes('?') || query.includes('how') || query.includes('what') || query.includes('why')) naturalLanguage = 5;
    if (query.includes('best') || query.includes('top') || query.includes('compare')) naturalLanguage = 4;
    if (query.split(' ').length < 3) naturalLanguage = 2;
    if (query.includes('keyword') || query.includes('SEO')) naturalLanguage = 1;

    // Dimension 2: Intent clarity (0-5)
    let intentClarity = 3;
    if (query.includes('how to') || query.includes('what is') || query.includes('why')) intentClarity = 5;
    if (query.includes('best') || query.includes('top') || query.includes('compare')) intentClarity = 4;
    if (query.includes('tool') || query.includes('platform') || query.includes('service')) intentClarity = 4;
    if (query.split(' ').length > 15) intentClarity = 2;

    // Dimension 3: Commercial/strategic value (0-5)
    let commercialValue = 3;
    if (offeringsTopics.some(topic => queryLower.includes(topic.toLowerCase()))) commercialValue = 5;
    if (query.includes('buy') || query.includes('price') || query.includes('cost')) commercialValue = 5;
    if (query.includes('alternative') || query.includes('vs') || query.includes('compare')) commercialValue = 4;
    if (query.includes('free') || query.includes('trial')) commercialValue = 4;
    if (query.includes('definition') || query.includes('what is')) commercialValue = 2;

    // Dimension 4: Citation potential (0-5)
    let citationPotential = 3;
    if (query.includes('best') || query.includes('top') || query.includes('recommended')) citationPotential = 5;
    if (query.includes('tool') || query.includes('platform') || query.includes('software')) citationPotential = 4;
    if (query.includes('how to') || query.includes('guide')) citationPotential = 4;
    if (query.includes('review') || query.includes('comparison')) citationPotential = 4;
    if (query.includes('definition') || query.includes('what is')) citationPotential = 2;

    // Dimension 5: Target relevance (0-5)
    let targetRelevance = 3;
    if (queryLower.includes(entityLower) || queryLower.includes(domainLower)) targetRelevance = 5;
    if (offeringsTopics.some(topic => queryLower.includes(topic.toLowerCase()))) targetRelevance = 4;
    if (queryLower.includes(targetAudience.toLowerCase())) targetRelevance = 4;
    if (queryLower.includes('ai') || queryLower.includes('visibility') || queryLower.includes('citation')) targetRelevance = 4;
    if (queryLower.includes('seo') && !queryLower.includes('ai')) targetRelevance = 2;

    // Dimension 6: Distinctiveness (0-5)
    let distinctiveness = 3;
    if (query.split(' ').length > 8) distinctiveness = 4;
    if (query.includes('vs') || query.includes('alternative') || query.includes('compare')) distinctiveness = 4;
    if (query.includes('best') || query.includes('top')) distinctiveness = 3;
    if (query.includes('what is') || query.includes('definition')) distinctiveness = 2;

    // Dimension 7: Testability (0-5)
    let testability = 4;
    if (query.length > 5 && query.length < 150) testability = 5;
    if (query.length > 150) testability = 3;
    if (query.includes('...') || query.includes('etc')) testability = 2;

    const scores = {
        natural_language: naturalLanguage,
        intent_clarity: intentClarity,
        commercial_strategic_value: commercialValue,
        citation_potential: citationPotential,
        target_relevance: targetRelevance,
        distinctiveness: distinctiveness,
        testability: testability,
    };

    const confidence = calculateQueryConfidenceScore(scores);

    let status: 'approved' | 'review_required' | 'rejected' = 'rejected';
    if (confidence >= 75) status = 'approved';
    else if (confidence >= 60) status = 'review_required';

    const notes = `Confidence: ${confidence}/100. ${status === 'approved' ? 'Meets all criteria.' : status === 'review_required' ? 'Review required.' : 'Below threshold.'}`;

    return { scores, confidence, status, notes };
}

// ── Citation Classification ───────────────────────────────────────────────────

/**
 * Classify citation test result into one of 6 categories
 */
function classifyCitation(
    targetMentioned: boolean,
    targetCited: boolean,
    targetCitationUrl: string,
    competitorsCited: string[],
    responseCapture: string,
): CitationTestResult['citation_classification'] {
    if (!targetMentioned && !targetCited) {
        return 'no_target_presence';
    }

    if (targetCited && targetCitationUrl) {
        return 'confirmed_citation';
    }

    if (targetMentioned && !targetCited) {
        return 'confirmed_mention_without_citation';
    }

    if (competitorsCited.length > 0 && !targetCited) {
        return 'competitor_citation';
    }

    if (!responseCapture || responseCapture.length < 10) {
        return 'inconclusive';
    }

    return 'inconclusive';
}

/**
 * Determine citation evidence confidence
 */
function determineCitationEvidenceConfidence(
    targetCited: boolean,
    targetCitationUrl: string,
    responseCapture: string,
    testMetadata: Partial<CitationTestResult>,
): CitationTestResult['citation_evidence_confidence'] {
    if (!targetCited) return 'none';

    if (targetCitationUrl && responseCapture.length > 50) {
        return 'high';
    }

    if (targetCitationUrl || responseCapture.length > 30) {
        return 'medium';
    }

    return 'low';
}

/**
 * Determine test integrity confidence
 */
function determineTestIntegrityConfidence(
    testMetadata: Partial<CitationTestResult>,
): CitationTestResult['test_integrity_confidence'] {
    const hasTimestamp = Boolean(testMetadata.test_timestamp);
    const hasLocale = Boolean(testMetadata.locale);
    const hasLanguage = Boolean(testMetadata.language);
    const hasBrowsingStatus = Boolean(testMetadata.browsing_status);

    if (hasTimestamp && hasLocale && hasLanguage && hasBrowsingStatus) {
        return 'high';
    }

    if (hasTimestamp && (hasLocale || hasLanguage)) {
        return 'medium';
    }

    return 'low';
}

// ── Claim-Support Validation ─────────────────────────────────────────────────

/**
 * Validate claim support for confirmed citations
 */
function validateClaimSupport(
    targetCited: boolean,
    targetCitationUrl: string,
    associatedClaim: string,
    responseCapture: string,
): CitationTestResult['claim_support_validation'] {
    if (!targetCited) {
        return {
            verdict: 'not_applicable',
            supporting_evidence: '',
            risk_flags: [],
        };
    }

    // Basic validation - in production this would open the cited URL and verify
    const riskFlags: string[] = [];

    if (!targetCitationUrl) {
        riskFlags.push('No citation URL provided');
    }

    if (associatedClaim.length < 10) {
        riskFlags.push('Claim too short for validation');
    }

    if (responseCapture.length < 50) {
        riskFlags.push('Response capture too short');
    }

    // For now, return cannot_verify since we don't have actual URL verification
    return {
        verdict: 'cannot_verify',
        supporting_evidence: targetCitationUrl ? `Citation URL: ${targetCitationUrl}` : '',
        risk_flags: riskFlags,
    };
}

// ── Main Audit Template Service ──────────────────────────────────────────────

/**
 * Generate audit template output from input parameters
 */
export async function generateAuditTemplate(
    input: AuditTemplateInput,
    apiKey: string,
): Promise<AuditTemplateOutput> {
    const correlationId = randomUUID();
    const generatedAt = new Date().toISOString();

    console.log(`[AuditTemplate] Starting audit template generation: ${correlationId}`);

    // Phase 1: Generate query candidates
    const queryCandidates = await generateQueryCandidates(input, apiKey);

    // Phase 2: Validate queries with 7-dimension scoring
    const validatedQueries = validateQueryCandidates(queryCandidates, input);

    // Phase 3: Run citation tests on approved queries
    const citationTests = await runCitationTests(validatedQueries, input, apiKey);

    // Phase 4: Calculate aggregate results
    const aggregateResults = calculateAggregateResults(validatedQueries, citationTests);

    // Phase 5: Generate prioritized actions
    const prioritizedActions = generatePrioritizedActions(validatedQueries, citationTests, input);

    const output: AuditTemplateOutput = {
        audit_metadata: {
            target_entity: input.target_entity,
            target_domain: input.target_domain,
            generated_at: generatedAt,
            market_region: input.market_region,
            language: input.test_configuration.language,
            engines_requested: input.ai_answer_engines,
            engines_tested: input.ai_answer_engines,
            testing_status: 'completed',
        },
        query_methodology: {
            selection_criteria: [
                'Natural language phrasing (0-5)',
                'Intent clarity (0-5)',
                'Commercial/strategic value (0-5)',
                'Citation potential (0-5)',
                'Target relevance (0-5)',
                'Distinctiveness (0-5)',
                'Testability (0-5)',
            ],
            rejection_criteria: [
                'Keyword-stuffed queries',
                'Leading or artificial phrasing',
                'Overly broad queries',
                'Duplicate queries',
                'Impossible to validate',
                'Unsupported premises',
            ],
            minimum_query_confidence_score: 75,
        },
        approved_queries: validatedQueries.filter(q => q.selection_status === 'approved'),
        rejected_queries: validatedQueries
            .filter(q => q.selection_status === 'rejected')
            .map(q => ({
                exact_query: q.exact_query,
                rejection_reason: q.validation_notes,
                quality_or_confidence_score: q.query_confidence_score,
            })),
        citation_tests: citationTests,
        aggregate_results: aggregateResults,
        prioritized_actions: prioritizedActions,
    };

    console.log(`[AuditTemplate] Audit template generation completed: ${correlationId}`);
    return output;
}

/**
 * Generate query candidates from input parameters
 */
async function generateQueryCandidates(
    input: AuditTemplateInput,
    apiKey: string,
): Promise<QueryCandidate[]> {
    const candidates: QueryCandidate[] = [];
    let queryId = 1;

    // Generate queries using existing query generator
    const generatedQueries = await generateQueries(
        input.target_domain,
        {
            title: input.target_entity,
            description: input.offerings_topics.join(', '),
            topics: input.offerings_topics,
            brandName: input.target_entity,
            entities: [input.target_entity],
        },
        input.query_count,
        apiKey,
    );

    // Convert generated queries to candidates
    for (const query of generatedQueries.queries) {
        const candidate: QueryCandidate = {
            query_id: `Q${String(queryId).padStart(3, '0')}`,
            exact_query: query,
            intent_class: 'unknown',
            user_intent: 'citation testing',
            funnel_stage: 'consideration',
            target_relevance_rationale: `Query relates to ${input.target_entity} and ${input.offerings_topics.join(', ')}`,
            query_confidence_score: 0,
            dimension_scores: {
                natural_language: 0,
                intent_clarity: 0,
                commercial_strategic_value: 0,
                citation_potential: 0,
                target_relevance: 0,
                distinctiveness: 0,
                testability: 0,
            },
            selection_status: 'approved',
            validation_notes: '',
        };
        candidates.push(candidate);
        queryId++;
    }

    return candidates;
}

/**
 * Validate query candidates with 7-dimension scoring
 */
function validateQueryCandidates(
    candidates: QueryCandidate[],
    input: AuditTemplateInput,
): QueryCandidate[] {
    return candidates.map(candidate => {
        const validation = validateQuery(
            candidate.exact_query,
            input.target_entity,
            input.target_domain,
            input.offerings_topics,
            input.target_audience,
        );

        return {
            ...candidate,
            dimension_scores: validation.scores,
            query_confidence_score: validation.confidence,
            selection_status: validation.status,
            validation_notes: validation.notes,
        };
    });
}

/**
 * Run citation tests on approved queries
 */
async function runCitationTests(
    queries: QueryCandidate[],
    input: AuditTemplateInput,
    apiKey: string,
): Promise<CitationTestResult[]> {
    const approvedQueries = queries.filter(q => q.selection_status === 'approved');
    const results: CitationTestResult[] = [];

    for (const query of approvedQueries) {
        try {
            // Use existing citation testing infrastructure
            const testResult = await testMultipleQueries(
                [query.exact_query],
                input.target_entity,
                input.target_domain,
                input.ai_answer_engines as any[],
                input.competitors,
                apiKey,
            );

            // testMultipleQueries returns CitationTestResult[] where each has a results array of AICitationResult[]
            // We need to iterate over each CitationTestResult and then over each AICitationResult in its results array
            for (const citationTestResult of testResult) {
                for (const aiResult of citationTestResult.results) {
                    // Manually map AICitationResult fields to the audit template CitationTestResult shape.
                    // AICitationResult has: id, query, platform, mentioned, position, excerpt, etc.
                    // The audit template CitationTestResult has a different shape focused on test orchestration.
                    const citationTest: CitationTestResult = {
                        test_id: `T${String(results.length + 1).padStart(3, '0')}`,
                        query_id: query.query_id,
                        engine: aiResult.platform,
                        model_version: aiResult.model_used || 'unknown',
                        test_timestamp: new Date().toISOString(),
                        timezone: 'UTC',
                        locale: input.test_configuration.locale,
                        language: input.test_configuration.language,
                        logged_in_state: input.test_configuration.logged_in_state,
                        browsing_status: input.test_configuration.browsing_status,
                        exact_submitted_query: query.exact_query,
                        response_capture_reference: aiResult.excerpt || '',
                        answer_summary_under_30_words: aiResult.excerpt?.substring(0, 30) || '',
                        citations_visible: aiResult.mentioned,
                        all_observed_sources: [],
                        target_mentioned: aiResult.mentioned,
                        target_cited: aiResult.mentioned && aiResult.position > 0,
                        target_citation_url: '',
                        target_appearance_location: aiResult.mentioned ? 'answer_text' : 'none',
                        associated_answer_claim: aiResult.excerpt || '',
                        citation_classification: classifyCitation(
                            aiResult.mentioned,
                            aiResult.mentioned && aiResult.position > 0,
                            '',
                            aiResult.competitors_mentioned || [],
                            aiResult.excerpt || '',
                        ),
                        citation_evidence_confidence: determineCitationEvidenceConfidence(
                            aiResult.mentioned && aiResult.position > 0,
                            '',
                            aiResult.excerpt || '',
                            aiResult,
                        ),
                        test_integrity_confidence: determineTestIntegrityConfidence(aiResult),
                        claim_support_validation: validateClaimSupport(
                            aiResult.mentioned && aiResult.position > 0,
                            '',
                            aiResult.excerpt || '',
                            aiResult.excerpt || '',
                        ),
                        competitors_cited: aiResult.competitors_mentioned || [],
                        observed_issues: [],
                        next_action: '',
                    };
                    results.push(citationTest);
                }
            }
        } catch (error) {
            console.error(`[AuditTemplate] Citation test failed for query ${query.query_id}:`, error);
            // Add invalid test result
            results.push({
                test_id: `T${String(results.length + 1).padStart(3, '0')}`,
                query_id: query.query_id,
                engine: 'unknown',
                model_version: 'unknown',
                test_timestamp: new Date().toISOString(),
                timezone: 'UTC',
                locale: input.test_configuration.locale,
                language: input.test_configuration.language,
                logged_in_state: input.test_configuration.logged_in_state,
                browsing_status: input.test_configuration.browsing_status,
                exact_submitted_query: query.exact_query,
                response_capture_reference: '',
                answer_summary_under_30_words: '',
                citations_visible: false,
                all_observed_sources: [],
                target_mentioned: false,
                target_cited: false,
                target_citation_url: '',
                target_appearance_location: 'none',
                associated_answer_claim: '',
                citation_classification: 'invalid_test',
                citation_evidence_confidence: 'none',
                test_integrity_confidence: 'low',
                claim_support_validation: {
                    verdict: 'not_applicable',
                    supporting_evidence: '',
                    risk_flags: ['Test execution failed'],
                },
                competitors_cited: [],
                observed_issues: [`Test execution failed: ${(error as Error).message}`],
                next_action: 'Retry test or investigate failure',
            });
        }
    }

    return results;
}

/**
 * Calculate aggregate results from validated queries and citation tests
 */
function calculateAggregateResults(
    queries: QueryCandidate[],
    tests: CitationTestResult[],
): AuditTemplateOutput['aggregate_results'] {
    const approvedQueries = queries.filter(q => q.selection_status === 'approved');
    const testsCompleted = tests.filter(t => t.citation_classification !== 'invalid_test');
    const confirmedCitations = tests.filter(t => t.citation_classification === 'confirmed_citation');
    const confirmedMentions = tests.filter(t => t.citation_classification === 'confirmed_mention_without_citation');
    const competitorCitations = tests.filter(t => t.citation_classification === 'competitor_citation');
    const noTargetPresence = tests.filter(t => t.citation_classification === 'no_target_presence');
    const inconclusive = tests.filter(t => t.citation_classification === 'inconclusive');
    const invalidTests = tests.filter(t => t.citation_classification === 'invalid_test');

    return {
        approved_query_count: approvedQueries.length,
        tests_planned: approvedQueries.length * 4, // Assuming 4 engines per query
        tests_completed: testsCompleted.length,
        confirmed_target_citations: confirmedCitations.length,
        confirmed_target_mentions_without_citation: confirmedMentions.length,
        competitor_citation_results: competitorCitations.length,
        no_target_presence_results: noTargetPresence.length,
        inconclusive_results: inconclusive.length,
        invalid_tests: invalidTests.length,
        coverage_gaps: [],
        evidence_limitations: [],
    };
}

/**
 * Generate prioritized actions based on audit results
 */
function generatePrioritizedActions(
    queries: QueryCandidate[],
    tests: CitationTestResult[],
    input: AuditTemplateInput,
): AuditTemplateOutput['prioritized_actions'] {
    const actions: AuditTemplateOutput['prioritized_actions'] = [];

    // P0: Fix confirmed citation issues
    const confirmedCitations = tests.filter(t => t.citation_classification === 'confirmed_citation');
    if (confirmedCitations.length > 0) {
        actions.push({
            priority: 'P0',
            action: 'Optimize confirmed citation content for better visibility',
            rationale: `${confirmedCitations.length} confirmed citations found. Optimize these for maximum impact.`,
            evidence_basis: confirmedCitations.map(t => t.test_id),
            expected_measurement: 'Increase citation rate by 20-30%',
            do_not_claim: 'Do not claim guaranteed citation improvement',
        });
    }

    // P1: Address competitor citations
    const competitorCitations = tests.filter(t => t.citation_classification === 'competitor_citation');
    if (competitorCitations.length > 0) {
        actions.push({
            priority: 'P1',
            action: 'Analyze competitor citation patterns and create competitive content',
            rationale: `${competitorCitations.length} competitor citations found. Analyze patterns to improve own visibility.`,
            evidence_basis: competitorCitations.map(t => t.test_id),
            expected_measurement: 'Reduce competitor citation advantage by 15-25%',
            do_not_claim: 'Do not claim guaranteed competitor displacement',
        });
    }

    // P2: Improve query coverage
    const noTargetPresence = tests.filter(t => t.citation_classification === 'no_target_presence');
    if (noTargetPresence.length > 0) {
        actions.push({
            priority: 'P2',
            action: 'Create content targeting queries with no target presence',
            rationale: `${noTargetPresence.length} queries with no target presence. Create content to address these gaps.`,
            evidence_basis: noTargetPresence.map(t => t.test_id),
            expected_measurement: 'Increase query coverage by 10-20%',
            do_not_claim: 'Do not claim guaranteed coverage improvement',
        });
    }

    return actions;
}

// ── Export Functions ──────────────────────────────────────────────────────────

export {
    calculateQueryConfidenceScore,
    validateQuery,
    classifyCitation,
    determineCitationEvidenceConfidence,
    determineTestIntegrityConfidence,
    validateClaimSupport,
};