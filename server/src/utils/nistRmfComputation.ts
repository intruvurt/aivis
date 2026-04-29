/**
 * NIST AI Risk Management Framework (AI RMF 1.0) Computation Engine
 *
 * Computes trustworthiness profile for audit results by mapping evidence from
 * BragValidation, AnswerPresence, and CitationDivergence to NIST RMF pillars:
 *
 *   - Transparency: Citation fidelity (can AI systems trace refs to sources?)
 *   - Interpretability: Entity consistency (is identity stable across contexts?)
 *   - Reliability: Claim verification (are claims verifiable against evidence?)
 */

import type {
  NistRmfProfile,
  NistRmfFinding,
  NistRmfPillar,
  CanonicalTier,
} from '../../../shared/types.js';

/**
 * Computes NIST RMF Trustworthiness Profile from analysis result.
 * Only called for tier >= alignment.
 *
 * @param result AnalysisResponse object with citation evidence
 * @param userTier CanonicalTier for eligibility tracking
 * @returns NistRmfProfile or null if insufficient evidence
 */
export function computeNistRmfProfile(
  result: Record<string, any>,
  userTier: CanonicalTier
): NistRmfProfile | null {
  // Only generate for alignment+ tiers
  if (!['alignment', 'signal', 'agency', 'scorefix'].includes(userTier)) {
    return null;
  }

  // Extract evidence from result
  const answerPresence = result.answer_presence;
  const citationDivergence = result.citation_divergence;
  const bragValidation = result.brag_validation;
  const recommendationEvidence = result.recommendation_evidence_summary;

  // Require at least some evidence
  if (!answerPresence && !citationDivergence && !bragValidation) {
    return null;
  }

  const findings: NistRmfFinding[] = [];
  let transparencyScores: number[] = [];
  let interpretabilityScores: number[] = [];
  let reliabilityScores: number[] = [];

  // ════════════════════════════════════════════════════════════════════════════
  // PILLAR 1: TRANSPARENCY (Citation Fidelity)
  // "Can AI systems clearly trace entity references to source evidence?"
  // ════════════════════════════════════════════════════════════════════════════

  if (answerPresence) {
    // Citation Coverage: % of queries where entity appears
    const citationCoverageScore = Math.round(answerPresence.citation_coverage_score || 0);
    findings.push({
      pillar: 'transparency',
      metric_name: 'citation_coverage',
      score: citationCoverageScore,
      evidence_source: 'answer_presence',
      evidence_id: `citation_coverage_${answerPresence.primary_entity}`,
      description:
        citationCoverageScore >= 80
          ? `Entity appears in ${citationCoverageScore}% of tested queries—strong citation coverage.`
          : citationCoverageScore >= 50
            ? `Entity appears in ${citationCoverageScore}% of tested queries—moderate coverage, room for improvement.`
            : `Entity appears in only ${citationCoverageScore}% of tested queries—low coverage, needs visibility improvement.`,
      remediation_action:
        citationCoverageScore < 60
          ? 'Increase external mentions and authority signals (press, reviews, community)'
          : undefined,
    });
    transparencyScores.push(citationCoverageScore);
  }

  if (citationDivergence) {
    // On-Page Schema Extractability
    const onPageScore = Math.round(citationDivergence.on_page_score || 0);
    findings.push({
      pillar: 'transparency',
      metric_name: 'on_page_schema_extractability',
      score: onPageScore,
      evidence_source: 'citation_divergence',
      evidence_id: `on_page_${onPageScore}`,
      description:
        onPageScore >= 70
          ? `On-page schema and structure score: ${onPageScore}/100—AI models can easily extract entity info.`
          : onPageScore >= 40
            ? `On-page schema and structure score: ${onPageScore}/100—moderate extractability, add JSON-LD or improve meta tags.`
            : `On-page schema and structure score: ${onPageScore}/100—low extractability, implement structured data.`,
      remediation_action:
        onPageScore < 60
          ? 'Add JSON-LD schema, improve meta tags, enhance page structure for AI parsers'
          : undefined,
    });
    transparencyScores.push(onPageScore);
  }

  if (bragValidation) {
    // Finding Count as Signal of Validated Evidence
    const findingCount = bragValidation.finding_count || 0;
    const maxFindings = 30; // benchmark
    const validatedEvidenceScore = Math.min(100, Math.round((findingCount / maxFindings) * 100));
    findings.push({
      pillar: 'transparency',
      metric_name: 'validated_evidence_count',
      score: validatedEvidenceScore,
      evidence_source: 'brag_validation',
      evidence_id: `validated_findings_${findingCount}`,
      description:
        findingCount >= 20
          ? `${findingCount} validated findings—strong evidence trail for AI traceability.`
          : findingCount >= 10
            ? `${findingCount} validated findings—moderate evidence, expand content to support more claims.`
            : `${findingCount} validated findings—limited evidence base, add more supporting claims and citations.`,
      remediation_action: findingCount < 10 ? 'Expand content depth to support more verifiable claims' : undefined,
    });
    transparencyScores.push(validatedEvidenceScore);
  }

  if (recommendationEvidence) {
    // Evidence Integrity Percentage
    const integrityPercent = recommendationEvidence.evidence_integrity_percent || 0;
    findings.push({
      pillar: 'transparency',
      metric_name: 'evidence_integrity',
      score: Math.round(integrityPercent),
      evidence_source: 'combined',
      evidence_id: `integrity_${integrityPercent}`,
      description:
        integrityPercent >= 85
          ? `Evidence integrity: ${integrityPercent}%—high confidence in recommendation backing.`
          : integrityPercent >= 60
            ? `Evidence integrity: ${integrityPercent}%—moderate backing, some gaps exist.`
            : `Evidence integrity: ${integrityPercent}%—low backing, strengthen evidence base.`,
      remediation_action: integrityPercent < 70 ? 'Link recommendations to specific, citable evidence' : undefined,
    });
    transparencyScores.push(Math.round(integrityPercent));
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PILLAR 2: INTERPRETABILITY (Entity Consistency)
  // "Is the entity identity stable and unambiguous across AI answer contexts?"
  // ════════════════════════════════════════════════════════════════════════════

  if (answerPresence) {
    // Entity Clarity: how consistently/clearly the entity is defined
    const entityClarityScore = Math.round(answerPresence.entity_clarity_score || 0);
    findings.push({
      pillar: 'interpretability',
      metric_name: 'entity_clarity',
      score: entityClarityScore,
      evidence_source: 'answer_presence',
      evidence_id: `entity_clarity_${answerPresence.primary_entity}`,
      description:
        entityClarityScore >= 80
          ? `Entity is clearly defined in ${entityClarityScore}% of contexts—strong interpretability.`
          : entityClarityScore >= 50
            ? `Entity clarity at ${entityClarityScore}%—some contexts conflate or confuse with competitors.`
            : `Entity clarity at ${entityClarityScore}%—frequently misidentified or conflated with others.`,
      remediation_action:
        entityClarityScore < 70
          ? 'Add distinctive brand signals, unique selling points, and clear differentiation'
          : undefined,
    });
    interpretabilityScores.push(entityClarityScore);

    // Alias Consistency: stable variant handling
    const aliasCount = (answerPresence.aliases || []).length;
    const aliasConsistencyScore = Math.min(100, 100 - aliasCount * 10); // More aliases = harder to interpret
    findings.push({
      pillar: 'interpretability',
      metric_name: 'alias_consistency',
      score: aliasConsistencyScore,
      evidence_source: 'answer_presence',
      evidence_id: `aliases_${aliasCount}`,
      description:
        aliasCount === 0
          ? `No variant spellings detected—entity name is consistent.`
          : aliasCount === 1
            ? `1 recognized alias—entity identity mostly consistent.`
            : `${aliasCount} aliases detected—entity interpretability fractured across sources.`,
      remediation_action:
        aliasCount > 2
          ? 'Consolidate brand identity; establish canonical name and manage variant mentions'
          : undefined,
    });
    interpretabilityScores.push(aliasConsistencyScore);
  }

  if (citationDivergence) {
    // Directional Alignment: off-page vs on-page agreement
    const directionScore =
      citationDivergence.direction === 'aligned'
        ? 100
        : citationDivergence.direction === 'off_page_dominant'
          ? 60
          : 40; // on_page_dominant or unknown
    findings.push({
      pillar: 'interpretability',
      metric_name: 'on_off_page_alignment',
      score: directionScore,
      evidence_source: 'citation_divergence',
      evidence_id: `alignment_${citationDivergence.direction}`,
      description:
        citationDivergence.direction === 'aligned'
          ? `On-page and off-page signals agree—consistent entity identity across web.`
          : citationDivergence.direction === 'off_page_dominant'
            ? `Off-page authority dominates perception—external mentions override page structure.`
            : `On-page structure dominates but weak external backing—risk of disconnected entity identity.`,
      remediation_action:
        directionScore < 80
          ? 'Align on-page schema with external brand identity and authority signals'
          : undefined,
    });
    interpretabilityScores.push(directionScore);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PILLAR 3: RELIABILITY (Claim Verification)
  // "Are AI claims about the entity verifiable against real evidence?"
  // ════════════════════════════════════════════════════════════════════════════

  if (answerPresence) {
    // Authority Alignment: presence in high-authority sources
    const authorityScore = Math.round(answerPresence.authority_alignment_score || 0);
    findings.push({
      pillar: 'reliability',
      metric_name: 'authority_alignment',
      score: authorityScore,
      evidence_source: 'answer_presence',
      evidence_id: `authority_${answerPresence.primary_entity}`,
      description:
        authorityScore >= 75
          ? `Entity appears in ${authorityScore}% of high-authority sources—claims are reliably verifiable.`
          : authorityScore >= 50
            ? `Entity appears in ${authorityScore}% of high-authority sources—moderate reliability.`
            : `Entity appears in ${authorityScore}% of high-authority sources—low reliability, seek authoritative mentions.`,
      remediation_action:
        authorityScore < 60
          ? 'Build authority through high-domain-authority mentions (news, industry publications, reviews)'
          : undefined,
    });
    reliabilityScores.push(authorityScore);

    // Answer Presence: composite citation evidence
    const answerPresenceScore = Math.round(answerPresence.answer_presence_score || 0);
    findings.push({
      pillar: 'reliability',
      metric_name: 'composite_answer_presence',
      score: answerPresenceScore,
      evidence_source: 'answer_presence',
      evidence_id: `answer_presence_${answerPresence.primary_entity}`,
      description:
        answerPresenceScore >= 70
          ? `Composite presence score: ${answerPresenceScore}%—claims are backed by multiple evidence sources.`
          : answerPresenceScore >= 40
            ? `Composite presence score: ${answerPresenceScore}%—claims have some but limited backing.`
            : `Composite presence score: ${answerPresenceScore}%—claims lack strong evidence backing.`,
      remediation_action:
        answerPresenceScore < 60
          ? 'Increase external visibility through press, reviews, community mentions, and partner coverage'
          : undefined,
    });
    reliabilityScores.push(answerPresenceScore);
  }

  if (citationDivergence) {
    // Off-Page Score: external authority validation
    const offPageScore = Math.round(citationDivergence.off_page_score || 0);
    findings.push({
      pillar: 'reliability',
      metric_name: 'external_authority_signal',
      score: offPageScore,
      evidence_source: 'citation_divergence',
      evidence_id: `off_page_${offPageScore}`,
      description:
        offPageScore >= 70
          ? `External authority signal: ${offPageScore}/100—strong off-page reputation validates claims.`
          : offPageScore >= 40
            ? `External authority signal: ${offPageScore}/100—moderate external backing.`
            : `External authority signal: ${offPageScore}/100—weak external authority, build reputation.`,
      remediation_action:
        offPageScore < 60
          ? 'Develop external authority through partnerships, press coverage, and community engagement'
          : undefined,
    });
    reliabilityScores.push(offPageScore);
  }

  if (bragValidation) {
    // Validated vs Rejected: lower rejection ratio = more reliable
    const rejectedCount = bragValidation.rejected_count || 0;
    const validatedCount = bragValidation.finding_count || 0;
    const totalClaims = validatedCount + rejectedCount;
    const reliabilityScore =
      totalClaims === 0 ? 50 : Math.round(((totalClaims - rejectedCount) / totalClaims) * 100);

    findings.push({
      pillar: 'reliability',
      metric_name: 'claim_validation_ratio',
      score: reliabilityScore,
      evidence_source: 'brag_validation',
      evidence_id: `rejection_ratio_${reliabilityScore}`,
      description:
        reliabilityScore >= 85
          ? `${reliabilityScore}% of claims validated—high reliability, minimal false claims.`
          : reliabilityScore >= 60
            ? `${reliabilityScore}% of claims validated—moderate reliability, ${rejectedCount} claims failed validation.`
            : `${reliabilityScore}% of claims validated—low reliability, ${rejectedCount}/${totalClaims} claims unverifiable.`,
      remediation_action:
        reliabilityScore < 70
          ? 'Review and remove unverifiable claims; ensure all statements can be traced to evidence'
          : undefined,
    });
    reliabilityScores.push(reliabilityScore);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Compute Pillar Scores & Composite
  // ════════════════════════════════════════════════════════════════════════════

  const transparencyScore = Math.round(
    transparencyScores.length > 0
      ? transparencyScores.reduce((a, b) => a + b) / transparencyScores.length
      : 50
  );

  const interpretabilityScore = Math.round(
    interpretabilityScores.length > 0
      ? interpretabilityScores.reduce((a, b) => a + b) / interpretabilityScores.length
      : 50
  );

  const reliabilityScore = Math.round(
    reliabilityScores.length > 0
      ? reliabilityScores.reduce((a, b) => a + b) / reliabilityScores.length
      : 50
  );

  const compositeTrustworthiness = Math.round(
    (transparencyScore + interpretabilityScore + reliabilityScore) / 3
  );

  // Sort findings by pillar, then by score (descending)
  const sortedFindings = findings.sort((a, b) => {
    const pillars: Record<string, number> = {
      transparency: 0,
      interpretability: 1,
      reliability: 2,
    };
    const pillarCompare =
      (pillars[a.pillar] || 999) - (pillars[b.pillar] || 999);
    if (pillarCompare !== 0) return pillarCompare;
    return b.score - a.score;
  });

  return {
    transparency_score: transparencyScore,
    interpretability_score: interpretabilityScore,
    reliability_score: reliabilityScore,
    composite_trustworthiness_score: compositeTrustworthiness,
    findings: sortedFindings,
    tier_eligible: userTier as 'alignment' | 'signal' | 'agency' | 'scorefix',
    assessment_date: new Date().toISOString(),
    nist_rmf_version: '1.0',
  };
}
