/**
 * Google Search Essentials → AiVIS Cite Ledger Citation Readiness Rubric
 *
 * Deterministic pass/fail + weighted scoring contract applied at extraction ingest.
 * Every signal maps to a missing_data_flag, a confidence delta, and an actionable fix.
 */

// ---------------------------------------------------------------------------
// Signal weights — must sum to 1.0
// ---------------------------------------------------------------------------
export const SIGNAL_WEIGHTS = {
  query_language_alignment: 0.25,
  structured_data_present: 0.20,
  descriptive_metadata: 0.18,
  content_depth: 0.15,
  crawlable_link_graph: 0.12,
  alt_text_coverage: 0.10,
} as const;

export type SignalId = keyof typeof SIGNAL_WEIGHTS;

// ---------------------------------------------------------------------------
// Hard technical gate checks — any failure disqualifies before scoring
// ---------------------------------------------------------------------------
export const TECHNICAL_GATES = [
  'fetch_status_error',
  'canonical_mismatch',
  'entity_requires_js_render',
  'robots_blocked',
] as const;

export type TechnicalGateFlag = (typeof TECHNICAL_GATES)[number];

// ---------------------------------------------------------------------------
// Spam policy rejection flags — confidence penalty multipliers
// ---------------------------------------------------------------------------
export const SPAM_FLAGS = {
  cloaked_content: {
    flag: 'cloaked_content_detected',
    confidencePenalty: 0.35,
    hardReject: false,
    rejectThreshold: 0.30,
  },
  auto_generated_low_evidence: {
    flag: 'auto_generated_low_evidence',
    confidencePenalty: 0.40,
    hardReject: true,
    rejectThreshold: null,
  },
  hidden_text_entity: {
    flag: 'hidden_text_entity',
    confidencePenalty: 0.50,
    hardReject: true,
    rejectThreshold: null,
  },
  redirect_chain: {
    flag: 'redirect_chain_detected',
    confidencePenalty: 0.15,
    hardReject: false,
    rejectThreshold: null,
  },
  keyword_stuffing: {
    flag: 'keyword_stuffing_detected',
    confidencePenalty: 0.20,
    hardReject: false,
    rejectThreshold: 0.25,
  },
} as const;

export type SpamFlagKey = keyof typeof SPAM_FLAGS;

// ---------------------------------------------------------------------------
// Signal definitions — pass conditions, impact, and corrective actions
// ---------------------------------------------------------------------------
export interface SignalDefinition {
  id: SignalId;
  weight: number;
  passCondition: string;
  citationImpactOnPass: string;
  missingDataFlag: string;
  correctiveAction: string;
  entityClarityBoost: number;
  confidenceBoost: number;
  authorityScoreBoost: number;
}

export const SIGNAL_DEFINITIONS: Record<SignalId, SignalDefinition> = {
  query_language_alignment: {
    id: 'query_language_alignment',
    weight: SIGNAL_WEIGHTS.query_language_alignment,
    passCondition: 'entity name appears in ≥2 interrogative-phrased sentences',
    citationImpactOnPass: 'direct citation eligible',
    missingDataFlag: 'no_query_language_alignment',
    correctiveAction:
      'Add at least two sentences that phrase the entity name in question-answer form. Example: "What is [Entity]? [Entity] is a..."',
    entityClarityBoost: 0,
    confidenceBoost: 0,
    authorityScoreBoost: 0,
  },
  structured_data_present: {
    id: 'structured_data_present',
    weight: SIGNAL_WEIGHTS.structured_data_present,
    passCondition: 'parseable JSON-LD with Organization, FAQPage, or Article type',
    citationImpactOnPass: 'entity_clarity_score +0.2',
    missingDataFlag: 'no_structured_data',
    correctiveAction:
      'Add Organization JSON-LD with name, url, description, sameAs fields in <head>. For FAQ content also add FAQPage markup.',
    entityClarityBoost: 0.2,
    confidenceBoost: 0,
    authorityScoreBoost: 0,
  },
  descriptive_metadata: {
    id: 'descriptive_metadata',
    weight: SIGNAL_WEIGHTS.descriptive_metadata,
    passCondition: 'title, meta description, and H1 all contain entity name',
    citationImpactOnPass: 'confidence +0.15',
    missingDataFlag: 'weak_metadata_entity_signal',
    correctiveAction:
      'Ensure page <title>, <meta name="description">, and first <h1> all contain the exact entity name string.',
    entityClarityBoost: 0,
    confidenceBoost: 0.15,
    authorityScoreBoost: 0,
  },
  content_depth: {
    id: 'content_depth',
    weight: SIGNAL_WEIGHTS.content_depth,
    passCondition: 'word count ≥800 AND coverage_density ≥0.30',
    citationImpactOnPass: 'full citation eligible',
    missingDataFlag: 'insufficient_content_depth',
    correctiveAction:
      'Expand page to ≥800 words with entity-relevant, substantive content. Increase coverage density by co-locating entity name with authoritative claims.',
    entityClarityBoost: 0,
    confidenceBoost: 0,
    authorityScoreBoost: 0,
  },
  crawlable_link_graph: {
    id: 'crawlable_link_graph',
    weight: SIGNAL_WEIGHTS.crawlable_link_graph,
    passCondition: '≥1 outbound dofollow link to a known authority domain in the topic cluster',
    citationImpactOnPass: 'authority_score +0.10',
    missingDataFlag: 'no_authority_links',
    correctiveAction:
      'Add at least one dofollow link to an external authority domain that is indexed in the relevant topic cluster.',
    entityClarityBoost: 0,
    confidenceBoost: 0,
    authorityScoreBoost: 0.10,
  },
  alt_text_coverage: {
    id: 'alt_text_coverage',
    weight: SIGNAL_WEIGHTS.alt_text_coverage,
    passCondition: '≥80% of images have non-empty alt text',
    citationImpactOnPass: 'context window signal added',
    missingDataFlag: 'low_alt_text_coverage',
    correctiveAction:
      'Add descriptive alt text to all images; include entity name where contextually appropriate.',
    entityClarityBoost: 0,
    confidenceBoost: 0,
    authorityScoreBoost: 0,
  },
};

// ---------------------------------------------------------------------------
// Combined failure rules — trigger automatic downgrade regardless of score
// ---------------------------------------------------------------------------
export const COMBINED_FAILURE_RULES: Array<{
  signals: [SignalId, SignalId];
  consequence: string;
  evidenceStrengthCap: 'partial' | 'weak';
  visibilityScoreCap: number | null;
}> = [
  {
    signals: ['structured_data_present', 'descriptive_metadata'],
    consequence: 'Entity cannot be classified as direct citation; evidence strength capped at partial',
    evidenceStrengthCap: 'partial',
    visibilityScoreCap: null,
  },
  {
    signals: ['query_language_alignment', 'content_depth'],
    consequence: 'Entity cannot reach citation-eligible threshold; visibility_score capped at 0.40',
    evidenceStrengthCap: 'weak',
    visibilityScoreCap: 0.40,
  },
];

// ---------------------------------------------------------------------------
// Minimum citation-eligible score
// ---------------------------------------------------------------------------
export const CITATION_ELIGIBLE_THRESHOLD = 0.55;

// ---------------------------------------------------------------------------
// Rubric evaluation result shape
// ---------------------------------------------------------------------------
export interface RubricSignalResult {
  signal: SignalId;
  passed: boolean;
  weight: number;
  contribution: number;
  missingDataFlag: string | null;
  correctiveAction: string | null;
}

export interface RubricEvaluationResult {
  entityName: string;
  technicalGatePassed: boolean;
  technicalGateFailureFlag: TechnicalGateFlag | null;
  spamFlagsTriggered: string[];
  hardRejected: boolean;
  signalResults: RubricSignalResult[];
  rawWeightedScore: number;
  appliedCombinedFailureRules: string[];
  finalVisibilityScore: number;
  citationEligible: boolean;
  evidenceStrengthCap: 'direct' | 'partial' | 'weak';
  missingDataFlags: string[];
  correctiveActions: string[];
  entityClarityBoost: number;
  confidenceBoost: number;
  authorityScoreBoost: number;
}

// ---------------------------------------------------------------------------
// Core evaluator
// ---------------------------------------------------------------------------
export function evaluateRubric(params: {
  entityName: string;
  technicalGateFailureFlag?: TechnicalGateFlag;
  spamFlagsTriggered?: SpamFlagKey[];
  signalPassMap: Partial<Record<SignalId, boolean>>;
  currentConfidence: number;
  coverageDensity: number;
}): RubricEvaluationResult {
  const {
    entityName,
    technicalGateFailureFlag,
    spamFlagsTriggered = [],
    signalPassMap,
    currentConfidence,
    coverageDensity,
  } = params;

  // --- Technical gate ---
  if (technicalGateFailureFlag) {
    return {
      entityName,
      technicalGatePassed: false,
      technicalGateFailureFlag,
      spamFlagsTriggered: [],
      hardRejected: true,
      signalResults: [],
      rawWeightedScore: 0,
      appliedCombinedFailureRules: [],
      finalVisibilityScore: 0,
      citationEligible: false,
      evidenceStrengthCap: 'weak',
      missingDataFlags: [technicalGateFailureFlag],
      correctiveActions: ['Resolve technical gate failure before extraction scoring can proceed'],
      entityClarityBoost: 0,
      confidenceBoost: 0,
      authorityScoreBoost: 0,
    };
  }

  // --- Spam checks ---
  let adjustedConfidence = currentConfidence;
  const hardRejectionTriggered = spamFlagsTriggered.some(
    (f) => SPAM_FLAGS[f]?.hardReject === true
  );
  const triggeredSpamFlagStrings: string[] = [];

  for (const flagKey of spamFlagsTriggered) {
    const def = SPAM_FLAGS[flagKey];
    if (!def) continue;
    adjustedConfidence = Math.max(0, adjustedConfidence - def.confidencePenalty);
    triggeredSpamFlagStrings.push(def.flag);

    // threshold-based auto-reject
    if (def.rejectThreshold !== null && adjustedConfidence < def.rejectThreshold) {
      return {
        entityName,
        technicalGatePassed: true,
        technicalGateFailureFlag: null,
        spamFlagsTriggered: triggeredSpamFlagStrings,
        hardRejected: true,
        signalResults: [],
        rawWeightedScore: 0,
        appliedCombinedFailureRules: [],
        finalVisibilityScore: 0,
        citationEligible: false,
        evidenceStrengthCap: 'weak',
        missingDataFlags: triggeredSpamFlagStrings,
        correctiveActions: ['Resolve spam policy violations before scoring'],
        entityClarityBoost: 0,
        confidenceBoost: 0,
        authorityScoreBoost: 0,
      };
    }
  }

  if (hardRejectionTriggered) {
    return {
      entityName,
      technicalGatePassed: true,
      technicalGateFailureFlag: null,
      spamFlagsTriggered: triggeredSpamFlagStrings,
      hardRejected: true,
      signalResults: [],
      rawWeightedScore: 0,
      appliedCombinedFailureRules: [],
      finalVisibilityScore: 0,
      citationEligible: false,
      evidenceStrengthCap: 'weak',
      missingDataFlags: triggeredSpamFlagStrings,
      correctiveActions: ['Resolve hard-reject spam flags: auto_generated_low_evidence or hidden_text_entity'],
      entityClarityBoost: 0,
      confidenceBoost: 0,
      authorityScoreBoost: 0,
    };
  }

  // --- Weighted signal scoring ---
  const signalResults: RubricSignalResult[] = [];
  let rawWeightedScore = 0;
  let totalEntityClarityBoost = 0;
  let totalConfidenceBoost = 0;
  let totalAuthorityScoreBoost = 0;
  const missingDataFlags: string[] = [];
  const correctiveActions: string[] = [];

  for (const [id, def] of Object.entries(SIGNAL_DEFINITIONS) as Array<[SignalId, SignalDefinition]>) {
    const passed = signalPassMap[id] === true;
    const contribution = passed ? def.weight : 0;
    rawWeightedScore += contribution;

    if (passed) {
      totalEntityClarityBoost += def.entityClarityBoost;
      totalConfidenceBoost += def.confidenceBoost;
      totalAuthorityScoreBoost += def.authorityScoreBoost;
    } else {
      missingDataFlags.push(def.missingDataFlag);
      correctiveActions.push(def.correctiveAction);
    }

    signalResults.push({
      signal: id,
      passed,
      weight: def.weight,
      contribution,
      missingDataFlag: passed ? null : def.missingDataFlag,
      correctiveAction: passed ? null : def.correctiveAction,
    });
  }

  // --- Combined failure rules ---
  const appliedCombinedFailureRules: string[] = [];
  let evidenceStrengthCap: 'direct' | 'partial' | 'weak' = 'direct';
  let visibilityScoreCap: number | null = null;

  for (const rule of COMBINED_FAILURE_RULES) {
    const [a, b] = rule.signals;
    if (signalPassMap[a] === false && signalPassMap[b] === false) {
      appliedCombinedFailureRules.push(rule.consequence);
      if (rule.evidenceStrengthCap === 'weak') {
        evidenceStrengthCap = 'weak';
      } else if (evidenceStrengthCap === 'direct' && rule.evidenceStrengthCap === 'partial') {
        evidenceStrengthCap = 'partial';
      }
      if (rule.visibilityScoreCap !== null) {
        visibilityScoreCap =
          visibilityScoreCap === null
            ? rule.visibilityScoreCap
            : Math.min(visibilityScoreCap, rule.visibilityScoreCap);
      }
    }
  }

  let finalVisibilityScore = rawWeightedScore;
  if (visibilityScoreCap !== null) {
    finalVisibilityScore = Math.min(finalVisibilityScore, visibilityScoreCap);
  }

  // Apply spam confidence degradation to final score
  if (spamFlagsTriggered.length > 0) {
    const spamMultiplier = Math.max(0, adjustedConfidence / currentConfidence);
    finalVisibilityScore = finalVisibilityScore * spamMultiplier;
  }

  finalVisibilityScore = Math.max(0, Math.min(1, finalVisibilityScore));
  const citationEligible = finalVisibilityScore >= CITATION_ELIGIBLE_THRESHOLD;

  return {
    entityName,
    technicalGatePassed: true,
    technicalGateFailureFlag: null,
    spamFlagsTriggered: triggeredSpamFlagStrings,
    hardRejected: false,
    signalResults,
    rawWeightedScore,
    appliedCombinedFailureRules,
    finalVisibilityScore,
    citationEligible,
    evidenceStrengthCap,
    missingDataFlags,
    correctiveActions,
    entityClarityBoost: totalEntityClarityBoost,
    confidenceBoost: totalConfidenceBoost,
    authorityScoreBoost: totalAuthorityScoreBoost,
  };
}

