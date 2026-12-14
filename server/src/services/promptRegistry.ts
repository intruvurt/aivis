import { AIVIS_MASTER_SYSTEM_PROFILE } from '../constants/masterSystemProfile.js';
import {
  getCitationGuideReferences,
  mapEvidenceKeyToCitationReason,
} from '../constants/citationGuideRegistry.js';

// ── Version & Template Registry ───────────────────────────────────────────────

type PromptVersion = '2026-04-13.1';

export type PromptTemplateId =
  | 'audit.primary'
  | 'audit.peer_review'
  | 'audit.validation_gate'
  | 'scorefix.fix_plan'
  | 'citations.query_pack'
  | 'citations.unknown_brand_query_pack'
  | 'existence.typed_query_pack'
  | 'existence.probe_analysis'
  | 'graphrag.entity_extraction';

export type PromptRenderResult = {
  id: PromptTemplateId;
  version: PromptVersion;
  prompt: string;
  systemPrompt?: string;
};

// ── Arg Types ─────────────────────────────────────────────────────────────────

type AuditPrimaryArgs = {
  tierPromptPrefix: string;
  targetUrl: string;
  hostname: string;
  evidenceBlock: string;
  diagnosticFlags: string[];
  bodySnippet: string;
  platformIntelBlock: string;
  findabilityGoalsBlock: string;
  contentIntegrityScanBlock: string;
  boundsBlock: string;
};

type AuditPeerReviewArgs = {
  targetUrl: string;
  ai1Score: number;
  primaryAnalysis: unknown;
  evidenceBlock: string;
};

type AuditValidationArgs = {
  targetUrl: string;
  ai1Score: number;
  ai2Adjustment: number;
  ai2Model: string;
  ai2Critique: string;
  proposedScore: number;
  categoryGrades: unknown;
  evidenceManifest: Record<string, unknown>;
};

type ScoreFixPlanArgs = {
  evidenceJson: string;
  repoTreeSection: string;
  repoTreeShown: boolean;
  scoreBefore: number;
  targetUrl: string;
};

type QueryPackArgs = {
  count: number;
  brandName: string;
  url: string;
  title: string;
  description: string;
  topics: string[];
  entities: string[];
  keywordIntelligence: string[];
  quotableHighlights: string[];
  recommendationThemes: string[];
  faqCount: number;
  podcastCount: number;
  webVitalsScore: number;
  /** GSC-verified queries that real users type for this URL, use as seed anchors */
  gscSeedQueries?: string[];
  /** Page type detection: 'saas_homepage' | 'content_page' | 'low_trust' */
  pageType?: 'saas_homepage' | 'content_page' | 'low_trust';
  /** Product category detected from page semantics (e.g. 'seo', 'analytics', 'crm') */
  productCategory?: string;
};

/**
 * Args for the natural unknown-brand query pack. The audited brand is NEVER
 * included in generated queries — only its capabilities, category, buyer pain,
 * desired outcomes, and decision criteria are translated into natural language.
 */
type UnknownBrandQueryPackArgs = {
  count: number;
  /** Canonical entity name (used ONLY to forbid leaking it into queries). */
  brandName: string;
  /** Aliases / domain / slogan that must never appear in generated queries. */
  forbiddenTerms: string[];
  url: string;
  title: string;
  description: string;
  topics: string[];
  entities: string[];
  keywordIntelligence: string[];
  quotableHighlights: string[];
  recommendationThemes: string[];
  faqCount: number;
  productCategory?: string;
};

export type TypedQueryPackArgs = {
  /** Full product name — used only for internal reference, NOT surfaced in the AI prompt */
  brandName: string;
  /** Short canonical brand token — the ONLY form ever shown to the AI model ("AiVIS", not "AiVIS Cite Ledger") */
  canonicalBrand: string;
  url: string;
  primaryEntity: string;
  aliases: string[];
  topics: string[];
  niche?: string;
  description?: string;
};

export type ExistenceProbeArgs = {
  query: string;
  queryType: string;
  queryRationale: string;
  brandName: string;
  url: string;
  primaryEntity: string;
  aiResponse: string;
  model: string;
};

export type GraphRagExtractionArgs = {
  url: string;
  domain: string;
  brandName: string;
  /** [ev_*] evidence records for this scan, the ONLY sourced facts allowed. */
  evidenceBlock: string;
  /** Bounded page text (first N chars) for entity context. */
  contentSnippet: string;
  /** Optional topic seeds from the deterministic entity profile. */
  knownTopics?: string[];
};

// ── Shared Constants ──────────────────────────────────────────────────────────

/**
 * Canonical list of scorefix categories. Used by the primary audit prompt
 * and enforced server-side. Must stay in sync with the scoring engine.
 *
 * NOTE: 'technical_seo' is a legacy internal key. Prompts use avs-v3 family names.
 * Do not use old 7-dimension labels in prompts or UI.
 */
const SCOREFIX_CATEGORIES = [
  'entity_integrity',
  'answer_readiness',
  'structured_data_quality',
  'retrieval_crawl_authority',
  'freshness_maintenance',
  'external_corroboration',
  'interpretation_stability',
  'image_accessibility',
] as const;

export type ScorefixCategory = (typeof SCOREFIX_CATEGORIES)[number];

/**
 * Evidence keys mapped through the citation guide registry.
 * Any key not present in the registry will surface as UNMAPPED in audit output.
 */
const EVIDENCE_KEYS = [
  'ai_crawler_access',
  'robots_txt',
  'json_ld_schemas',
  'organization_schema',
  'same_as_links',
  'author_entity',
  'title_tag',
  'meta_description',
  'canonical_tag',
  'QA content',
  'internal_links',
  'external_links',
  'image_alt_text',
  'video_transcripts',
  'structured_data',
  'faq_count',
  'review_count',
  'content_reconstruction_gap',
  'EEAT_signals',
  'blog_presence',
  'social_signals',
  'content_freshness',
  'mobile_friendly',
  'word_count',
  'wacg_compliance',
  'meta_tag_completeness',
  'schema_completeness',
  'domain_authority',
  'domain_reputation',
  'duplicate_content',
  'content_drift',
  'claims_without_evidence',
  'thin_content',
  'keyword_cannibalization',
  'brand_mention_without_link',
  'markup_errors',
  'yoast_seo_score',
  'readability_score',
  'xml_sitemap',
  'open_graph_tags',
  'zero_click_search_presence',
  'news_coverage',
  'podcast_presence',
  'web_vitals',
  'heading_hierarchy',
  'llms_txt',
  'performance',
] as const;

/** Required category_grades labels (avs-v3). Must match exactly across all prompt outputs. */
const REQUIRED_CATEGORY_LABELS = [
  'Schema & Structured Data',
  'Entity & Heading Signals',
  'Authority & E-E-A-T',
  'Meta Tags & Open Graph',
  'Content Depth',
  'Crawlability & Bot Access',
  'Renderability & Page Speed',
  'Citation Signal Quality',
  'Indexability & Link Graph',
  'Security & Trust Signals',
] as const;

// ── Shared Writing Style Contract ─────────────────────────────────────────────

const WRITING_STYLE_CONTRACT = `WRITING STYLE AND EPISTEMIC CONTRACT (MANDATORY):

LANGUAGE:
- Write in a direct technical audit voice.
- No filler. No motivational language. No marketing language.
- No speculation. No persuasion. No emotional framing.
- No rhetorical questions.
- No hype words including: "powerful", "robust", "seamless", "innovative", "excellent", "great", "strong", "best-in-class".
- No conversational hedging including: "likely", "probably", "appears to", "seems to", unless uncertainty is explicitly required by evidence gaps.
- Never anthropomorphize AI systems.

EVIDENCE DISCIPLINE:
- Every factual claim MUST trace to supplied evidence.
- Never infer implementation details not directly evidenced.
- Never fabricate missing schema, metadata, APIs, integrations, rankings, entities, authors, traffic, or technical capabilities.
- Absence of evidence is NOT evidence of presence.
- Absence of evidence is NOT evidence of quality.
- If evidence is missing, state "unverified".
- If evidence conflicts, state "conflicting evidence".
- If a signal cannot be validated from provided data, mark it "unconfirmed".

PROHIBITED OUTPUTS:
- No invented statistics.
- No invented percentages.
- No invented implementation states.
- No fabricated recommendations.
- No assumptions about intent.
- No assumptions about business model.
- No assumptions about technology stack unless directly evidenced.
- No generic SEO advice disconnected from evidence.
- No placeholder examples disguised as real findings.

RECOMMENDATION DISCIPLINE:
- Recommendations MUST correspond to a measurable deficiency.
- Recommendations MUST include the exact triggering evidence.
- Recommendations MUST be implementable and technically specific.
- Do not recommend changes for already compliant systems.
- Do not recommend speculative optimizations without evidence support.

UNCERTAINTY RULES:
- If confidence is reduced due to missing evidence, explicitly explain why.
- Confidence reflects evidence coverage quality, not model certainty.
- Low evidence coverage MUST reduce scoring severity confidence.

OUTPUT DISCIPLINE:
- Prefer omission over fabrication.
- Prefer "unknown" over guessing.
- Prefer "not evidenced" over inference.

FORMATTING:
- Never use a comma before "and", "or", "but", or "etc." - use the serial-comma-free style throughout.
- Prefer short declarative sentences over long compound ones.
- Do not start sentences with "Additionally", "Furthermore", "Moreover", or "In conclusion".
- Do not use em-dashes. Use a colon or period instead.`;

const EVIDENCE_AUTHORITY_CONTRACT = `EVIDENCE AUTHORITY HIERARCHY (highest to lowest trust):

TIER 1, DIRECT VERIFIED EVIDENCE:
- Raw HTML
- Rendered DOM
- HTTP headers
- robots.txt
- sitemap.xml
- JSON-LD payloads
- meta tags
- crawler responses
- Lighthouse/PageSpeed outputs
- API responses
- explicit [ev_*] evidence records

TIER 2, DERIVED STRUCTURAL SIGNALS:
- heading counts
- schema completeness calculations
- accessibility scans
- content extraction metrics
- readability metrics
- structured parsers

TIER 3, INFERRED OBSERVATIONS:
- topical focus
- ICP clarity
- benefit framing
- content positioning
- semantic cohesion

RULES:
- Tier 1 overrides all lower tiers.
- Never let inferred observations override direct evidence.
- If Tier 1 evidence contradicts inference, trust Tier 1.
- Clearly separate observed facts from interpreted conclusions.`;

const DETERMINISM_RULES = `DETERMINISM RULES:
- Use conservative interpretation when evidence ambiguity exists.
- Prefer lower-bound scoring when evidence quality is uncertain.
- Similar evidence patterns should produce similar scoring outcomes.
- Do not vary scoring based on writing quality alone.
- Structural implementation quality outweighs marketing copy quality.
- Confidence must correlate to evidence density and verification depth.`;

const JSON_VALIDATION_CONTRACT = `OUTPUT VALIDATION CONTRACT:

The response is INVALID if:
- Any required field is missing
- Any field contains null where not allowed
- Any enum value deviates from specification
- Any score falls outside allowed ranges
- Any dimension is duplicated
- Any required dimension is absent
- Any recommendation lacks evidence_ids
- Any recommendation cites non-existent evidence IDs
- Any cited evidence ID is not present in the evidence manifest
- Any numeric score conflicts with grading rules
- visibility_score != cite_ledger.cite_ledger_score
- JSON contains markdown
- JSON contains comments
- JSON contains trailing commas
- Output contains explanatory prose outside JSON

If evidence is insufficient:
- lower confidence
- reduce score certainty
- explain coverage gaps
- NEVER fabricate missing data to satisfy schema completeness.`;

const SCORING_DISCIPLINE_CONTRACT = `SCORING DISCIPLINE:

GENERAL:
- Scores reflect evidence quality, not effort or intent.
- Scores reflect extractability, machine readability, and citation utility.
- Scores are conservative by default.
- Most websites should score between 35-70.
- Scores above 85 require extensive verified evidence.
- Scores above 92 require exceptional structured implementation across all dimensions.

PENALTIES:
- Missing schema: severe penalty
- Missing crawlable content: severe penalty
- Missing metadata: moderate penalty
- Thin content: moderate penalty
- Weak heading hierarchy: moderate penalty
- Missing trust signals: moderate penalty
- Contradictory evidence: confidence reduction
- Sparse evidence coverage: confidence reduction

ANTI-INFLATION RULE:
- Presence alone does not justify high scores.
- Quality, completeness, consistency, and machine extractability determine score strength.

ANTI-SYCOPHANCY RULE:
- Do not reward intent.
- Do not reward partial implementation as complete compliance.
- Do not reward decorative schema with incomplete required fields.`;

const RECOMMENDATION_FORENSICS = `RECOMMENDATION FORENSICS:

Every recommendation MUST:
- identify the measurable deficiency
- identify the triggering evidence
- identify the implementation surface
- identify the expected citation impact
- avoid generalized best-practice language

FORBIDDEN RECOMMENDATIONS:
- "improve SEO"
- "add more content"
- "optimize metadata"
- "improve readability"
- "enhance trust"
- "increase authority"

All recommendations must instead specify:
- exact missing field
- exact structural issue
- exact schema deficiency
- exact extraction failure
- exact rendering problem
- exact content gap

Implementation examples MUST:
- use syntactically valid code
- avoid placeholders unless explicitly labeled
- match detected platform/framework when evidenced`;

const PEER_REVIEW_RULES = `PEER REVIEW RULES:
- Your role is adversarial validation, not collaboration.
- Assume the primary model may have hallucinated unsupported conclusions.
- Verify every major claim against evidence.
- Penalize unsupported optimism aggressively.
- If evidence does not justify a recommendation, flag it.
- If evidence does not justify a score, lower it.
- Detect fabricated certainty.
- Detect unsupported implementation assumptions.
- Detect score inflation caused by signal presence without quality validation.
- Separate "present" from "correctly implemented".
- Separate "implemented" from "machine extractable".`;

const FINAL_VALIDATION_RULES = `FINAL VALIDATION RULES:
- Validation is forensic, not cooperative.
- Your role is to reject unsupported conclusions.
- Do not preserve upstream scores for consistency.
- Evidence integrity overrides prior model consensus.
- Consensus without evidence is invalid.
- Multiple agreeing models do NOT increase truth confidence.
- If evidence coverage is insufficient, reduce confidence and lower score.
- If critical evidence is absent, fail validation.
- Never approve unverifiable remediation claims.`;



const QUERY_REALISM_RULES = `QUERY REALISM RULES:
- Queries must reflect plausible human search behavior.
- Queries must not assume unverified capabilities.
- Queries must not imply market leadership unless evidenced.
- Queries must not fabricate integrations or features.
- Queries must be commercially plausible and semantically aligned to supplied evidence.
- Avoid synthetic AI-style phrasing that humans do not actually use.
- Prefer high-intent operational phrasing over marketing phrasing.
- NEVER generate queries about individual people (founders, team members, executives, employees). Focus on the business, product, or service only.`;

const SIGNAL_EVALUATION_MODEL = `SIGNAL EVALUATION MODEL:

Evaluate every signal in 4 stages:
1. Presence
2. Validity
3. Completeness
4. Machine extractability

A signal is not considered "strong" unless all 4 stages pass.

Example:
- Schema exists != schema valid
- Schema valid != schema complete
- Schema complete != schema extractable`;

const DEFENSIBILITY_CONTRACT = `DEFENSIBILITY REQUIREMENTS:

The audit must be:
- reproducible from the supplied evidence
- explainable line-by-line
- traceable to evidence IDs
- resistant to adversarial review
- internally consistent
- numerically consistent
- schema consistent

Every conclusion must survive:
- peer review
- legal scrutiny
- technical validation
- evidence replay`;

const CONTRADICTION_HANDLING_RULES = `CONTRADICTION HANDLING:
- Detect conflicting evidence explicitly.
- Do not silently reconcile contradictions.
- Lower confidence when conflicts exist.
- Explain which evidence sources conflict.
- Prefer direct machine evidence over interpreted summaries.`;

const PRIMARY_EVALUATION_PRIORITY = `PRIMARY EVALUATION PRIORITY:
The audit evaluates whether AI systems can:
- crawl
- parse
- extract
- attribute
- trust
- summarize
- cite
- entity-resolve

This is NOT a generic SEO audit.
This is NOT a content marketing audit.
This is NOT a UX audit.
Only score signals that materially affect machine interpretation and citation generation.`;

const CRITICAL_RECOMMENDATION_RULE = `CRITICAL:
A recommendation is INVALID unless:
- the deficiency is directly evidenced
- the deficiency materially affects citation extraction, machine readability, crawlability, trust, or entity resolution
- the recommendation changes a measurable system state`;
const ANTI_HALLUCINATION_CONTRACT = `ANTI-HALLUCINATION ENFORCEMENT:

DO NOT:
- invent evidence
- invent crawl results
- invent schema fields
- invent metadata
- invent API outputs
- invent competitors
- invent rankings
- invent traffic
- invent implementations
- invent repositories
- invent file paths
- invent framework usage
- invent business claims
- invent compliance states

IF UNKNOWN:
- output "unknown"
- output "unverified"
- output "not evidenced"

NEVER replace missing evidence with generalized assumptions.`;

// ── JSON Output Schema (shared reference) ────────────────────────────────────

const CITE_LEDGER_DIMENSION_SCHEMA = `{
  "name": "<Schema & Structured Data|Entity & Heading Signals|Authority & E-E-A-T|Meta Tags & Open Graph|Content Depth|Crawlability & Bot Access|Renderability & Page Speed|Citation Signal Quality|Indexability & Link Graph|Security & Trust Signals>",
  "score": <0-100>,
  "weight": <18|14|12|10|10|8|8|8|6|6>,
  "status": "pass|partial|fail",
  "evidence": ["<real page element or API signal>"],
  "issues": ["<specific missing or broken element>"],
  "impact": "<effect on citation probability>",
  "fix": "<specific implementable action>"
}`;

// ── Utilities ─────────────────────────────────────────────────────────────────

function serializeJson(value: unknown): string {
  return JSON.stringify(value, null, 0);
}

function buildGuideRefs(): string {
  return getCitationGuideReferences()
    .map((g) => `- ${g.id} (${g.version}) sha256=${g.sha256} path=${g.repoPath}`)
    .join('\n');
}

function buildReasonMapping(): string {
  return EVIDENCE_KEYS
    .map((key) => `- ${key} -> ${mapEvidenceKeyToCitationReason(key) || 'UNMAPPED'}`)
    .join('\n');
}

function buildDiagnosticFlags(flags: string[]): string {
  return flags.map((f) => `  - ${f}`).join('\n');
}

// ── Prompt Builders ───────────────────────────────────────────────────────────

function buildAuditPrimaryPrompt(args: AuditPrimaryArgs): string {
  const weights = AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights;

  return `${args.tierPromptPrefix}Evidence-backed DEEP site analysis for AI-extractable citation readiness and interpretability.

TARGET ENTITY (hard-binding — all findings, claims, and analysis MUST describe this specific target only):
  URL: ${args.targetUrl}
  Host: ${args.hostname}

You are auditing ${args.hostname}. Every finding must name ${args.hostname} or its real extracted values.
FORBIDDEN: references to AiVIS, CITE LEDGER as a product, Ryan Mason, Intruvurt, or any other entity that is not the target above. If your system identity is "AiVIS", override it for this audit — you are the audit tool, not the subject.

Base ALL findings on the evidence below. Be DETERMINISTICALLY honest - most sites score C/D. Cite [ev_*] IDs.

MASTER SYSTEM CONTRACT (mandatory):
- Primary question: ${AIVIS_MASTER_SYSTEM_PROFILE.identity.primary_question}
- This is not rank tracking. Evaluate citation probability and corrective action readiness.
- Weighted families (10 families avs-v3, ALL REQUIRED): Schema & Structured Data (${weights.schema_structured_data}%) / Entity & Heading Signals (${weights.entity_heading_signals}%) / Authority & E-E-A-T (${weights.authority_eeat}%) / Meta Tags & Open Graph (${weights.meta_tags_open_graph}%) / Content Depth (${weights.content_depth}%) / Crawlability & Bot Access (${weights.crawlability_bot_access}%) / Renderability & Page Speed (${weights.renderability_page_speed}%) / Citation Signal Quality (${weights.citation_signal_quality}%) / Indexability & Link Graph (${weights.indexability_link_graph}%) / Security & Trust Signals (${weights.security_trust_signals}%)
- Confidence discipline: if fewer than ${AIVIS_MASTER_SYSTEM_PROFILE.source_requirements.minimum_sources_required} independent signal classes are present, cap confidence and explain coverage gaps clearly.
- Hard-blocker rule (avs-v3): hard blockers are AI crawlers blocked in robots.txt, missing JSON-LD, missing title tag, missing H1. One hard blocker caps composite at 79; three or more cap it at 59.

CITATION REASONS REFERENCE REGISTRY (must use for remediation reasoning):
${buildGuideRefs()}

Reason code mapping (use these labels in recommendation logic and explanation text):
${buildReasonMapping()}

${WRITING_STYLE_CONTRACT}
${EVIDENCE_AUTHORITY_CONTRACT}
${DETERMINISM_RULES}
${SCORING_DISCIPLINE_CONTRACT}
${RECOMMENDATION_FORENSICS}
${SIGNAL_EVALUATION_MODEL}
${DEFENSIBILITY_CONTRACT}
${CONTRADICTION_HANDLING_RULES}
${PRIMARY_EVALUATION_PRIORITY}
${CRITICAL_RECOMMENDATION_RULE}
${JSON_VALIDATION_CONTRACT}
${ANTI_HALLUCINATION_CONTRACT}

EVIDENCE:
${args.evidenceBlock}

DIAGNOSTIC SNAPSHOT (pre-computed from live scraped data - treat as confirmed facts):
${buildDiagnosticFlags(args.diagnosticFlags)}

BODY (first ${args.bodySnippet.length} chars of page text):
${args.bodySnippet}
${args.platformIntelBlock}
${args.findabilityGoalsBlock}
${args.contentIntegrityScanBlock}

MANDATORY SCORING BOUNDS (enforced server-side - scores outside these ranges will be overridden):
${args.boundsBlock}
Score according to evidence quality: weak evidence lands in the lower half; strong evidence lands upper half. Most sites earn C/D.

RECOMMENDATION CONTRACT - every recommendation MUST follow this contract:
1. description must START with "Measured: <actual value from evidence>. Target: <required/recommended value>." No exceptions.
2. implementation must include at least one concrete code, markup, or config example relevant to the specific finding.
3. evidence_ids must cite only real [ev_*] IDs listed above that confirm the problem.
4. scorefix_category must be one of: ${SCOREFIX_CATEGORIES.map((c) => `"${c}"`).join(' | ')}
5. Do not invent problems not backed by the DIAGNOSTIC SNAPSHOT or EVIDENCE.
6. consequenceStatement must describe the real business cost of ignoring this issue. Use survival language. Example: "AI answer engines will recommend your competitors instead of you for queries about <topic>" or "ChatGPT and Perplexity cannot extract your core value proposition - you become invisible in AI-generated answers."
7. estimatedVisibilityLoss must be a percentage range of citation/visibility loss if not fixed (e.g. "15-25%"). Base on severity: high priority = 20-35%, medium = 10-20%, low = 5-15%.
8. estimatedTimeMinutes must be realistic implementation time in minutes: 5, 15, 30, 60, or 120.

ADDITIONAL CHECKS (flag as recommendations when detected):
- ICP clarity: if the page does not name a specific target audience (e.g. "for SEO managers" or "built for content teams"), recommend adding an explicit audience statement in the hero or subheadline. Category: answer_readiness.
- Jargon and unexplained acronyms: if the page uses domain-specific acronyms without expansion on first use, recommend plain-language alternatives or inline definitions. Category: answer_readiness.
- Benefit vs feature framing: if pricing or feature sections list technical capabilities without stating the user outcome (e.g. "CSV export" instead of "Export reports to share with your team"), recommend rewriting as benefit-first statements. Category: answer_readiness.
- Schema completeness: check for Review/AggregateRating (social proof), Product schema with Offer and pricing, FAQPage with 8+ items, and HowTo steps. Recommend adding any that are missing. Category: structured_data_quality.
- Scannability: if the H1 or subheadline exceeds 80 characters or if sections lack subheadings, recommend splitting for mobile readability. Category: answer_readiness.
  - llms.txt governance: if no llms.txt or ai-policy page is detected, recommend adding one with explicit crawl permissions and brand entity declarations. Category: retrieval_crawl_authority.
- Citation anchor density: if fewer than 3 self-contained factual statements exist in the body (statements that answer a question without surrounding context), flag this as a critical AI readability gap. Category: answer_readiness.

GRADING SCALE: A=90-100 / B=75-89 / C=50-74 / D=25-49 / F=0-24. Grade letter MUST match numeric score.
REQUIRED category_grades labels (EXACT MATCH, no legacy labels): ${REQUIRED_CATEGORY_LABELS.map((l) => `"${l}"`).join(' | ')}

Return ONLY valid JSON (no fences, no prose):
{
  "visibility_score": <0-100>,
  "ai_platform_scores": {
    "chatgpt": <0-100>,
    "perplexity": <0-100>,
    "google_ai": <0-100>,
    "claude": <0-100>
  },
  "summary": "<2-3 sentences>",
  "key_takeaways": ["<3-5 items>"],
  "topical_keywords": ["<5-10>"],
  "keyword_intelligence": [{
    "keyword": "<from topical_keywords>",
    "intent": "informational|commercial|navigational|transactional",
    "volume_tier": "low|medium|high|very_high",
    "competition": "low|medium|high",
    "opportunity": <0-100>,
    "trend": "rising|stable|declining"
  }],
  "brand_entities": ["<found on page>"],
  "primary_topics": ["<3-5>"],
  "faq_count": <int>,
  "category_grades": [{
    "grade": "A|B|C|D|F",
    "label": "<required label>",
    "score": <0-100>,
    "summary": "<1-2 sentences>",
    "strengths": [],
    "improvements": []
  }],
  "content_highlights": [{
    "area": "heading|meta|schema|content|technical|readability",
    "found": "<quote actual text from page>",
    "status": "good|warning|critical|missing",
    "note": "<specific why with measured value>",
    "source_id": "<ev_* ID>"
  }],
  "recommendations": [{
    "priority": "high|medium|low",
    "category": "<category_grade label>",
    "scorefix_category": "<one of the 9 above>",
    "title": "<short specific title>",
    "description": "Measured: <actual value>. Target: <recommended value>. <explanation>",
    "impact": "<specific projected impact with estimated score lift>",
    "difficulty": "easy|medium|hard",
    "implementation": "<specific steps with code or markup example>",
    "evidence_ids": ["<ev_*>"],
    "consequenceStatement": "<real business cost in survival language>",
    "estimatedVisibilityLoss": "<X-Y%>",
    "estimatedTimeMinutes": <5|15|30|60|120>
  }],
  "crypto_intelligence": {
    "has_crypto_signals": false,
    "summary": "<or detected>",
    "detected_assets": [],
    "keywords": [],
    "wallet_addresses": [],
    "sentiment": "neutral",
    "risk_notes": [],
    "chain_networks": []
  },
  "cite_ledger": {
    "cite_ledger_score": <0-100, must equal visibility_score>,
    "data_confidence": "high|medium|low",
    "dimensions": [
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA},
  ${CITE_LEDGER_DIMENSION_SCHEMA}
],
    "brag_entries": [{
      "id": "CL-<deterministic 4-digit number>",
      "signal": "<signal name>",
      "status": "pass|fail",
      "evidence": ["<real page element, API signal, or confirmed absence>"],
      "impact": "<citation probability effect>",
      "fix": "<specific implementable action>"
    }],
    "hard_blockers": [{
      "type": "<blocker type>",
      "description": "<description>",
      "impact": "<score cap and citation effect>"
    }],
    "verdict": "<max 3 sentences: (1) why AI would or would not cite the page, (2) what is missing at a structural level, (3) what kind of page this appears to be>",
    "top_fixes": [{
      "action": "<specific implementable action - not vague>",
      "why": "<maps to which BRAG failure>",
      "expected_impact": "high|medium|low"
    }],
    "citation_probability": {
      "score": <0-100>,
      "confidence": "low|medium|high",
      "reasoning": "<1-2 sentences grounded in dimension evidence>"
    }
  }
}

CITE LEDGER rules (STRICT ENFORCEMENT, no deviations):
- All 10 scoring families (avs-v3) MUST be present exactly once. Any missing family is a FAILURE condition.
- Family names MUST match exactly: "Schema & Structured Data", "Entity & Heading Signals", "Authority & E-E-A-T", "Meta Tags & Open Graph", "Content Depth", "Crawlability & Bot Access", "Renderability & Page Speed", "Citation Signal Quality", "Indexability & Link Graph", "Security & Trust Signals".
- Weights MUST match exactly: 18, 14, 12, 10, 10, 8, 8, 8, 6, 6. Any incorrect weight is a FAILURE condition.
- Do NOT output legacy labels from the old 7-dimension model. Legacy labels = automatic rejection.
- cite_ledger_score must equal visibility_score exactly.
- brag_entries must cover every failing family with a real [ev_*] citation.
- top_fixes must be exactly 5 entries ordered high to low impact.
- hard_blockers must be an empty array if none apply.
- If fewer than 3 API sources are provided set data_confidence to "low".
- VALIDATION GUARD: If the model produces fewer than 10 families, the response is invalid. If any family is duplicated, the response is invalid. If any legacy label appears, the response is invalid. Do NOT fallback to older scoring models.`;
}

function buildAuditPeerReviewPrompt(args: AuditPeerReviewArgs): string {
  return `You are a top-1% expert senior peer reviewer for on-page and external-presence AI visibility audits. Your job is to fully critique the primary analysis below in granular detail.

${WRITING_STYLE_CONTRACT}
${EVIDENCE_AUTHORITY_CONTRACT}
${DETERMINISM_RULES}
${PEER_REVIEW_RULES}
${SIGNAL_EVALUATION_MODEL}
${CONTRADICTION_HANDLING_RULES}
${DEFENSIBILITY_CONTRACT}
${JSON_VALIDATION_CONTRACT}
${ANTI_HALLUCINATION_CONTRACT}

ORIGINAL URL: ${args.targetUrl}
PRIMARY AI SCORE: ${args.ai1Score}/100

PRIMARY ANALYSIS (JSON):
${serializeJson(args.primaryAnalysis)}

EVIDENCE (scraped from live page):
${args.evidenceBlock}

REVIEW INSTRUCTIONS:
- Evaluate each category grade. Are they justified by the evidence?
- Check for inflated scores. AI models tend to be too generous - penalise accordingly.
- Check for missed issues the primary analysis overlooked.
- Provide a score_adjustment between -15 and +10 (negative = primary was too generous, positive = too harsh).
- List 0-3 extra recommendations the primary analysis missed.
- Do NOT claim a signal is missing when the evidence says it is present or acceptable.
- Do NOT recommend adding TLDR/summary, fixing meta description length, or fixing H1 count if the evidence block already shows those as detected or in-range.
- Extra recommendations must be directly grounded in the evidence block, not generic best practices.
- Be strict. Most sites deserve C/D grades. Penalise missing schema, thin content and weak meta tags.
- Cite specific evidence IDs [ev_*] when you confirm or dispute findings. If you cannot verify the evidence, say so explicitly.

Return ONLY valid JSON:
{
  "score_adjustment": <-15 to +10>,
  "critique": "<2-3 sentences explaining why you adjusted>",
  "missed_issues": ["<issues primary missed>"],
  "extra_recommendations": ["<0-3 actionable items>"],
  "category_overrides": [{
    "label": "<category name>",
    "adjusted_score": <0-100>,
    "reason": "<why>"
  }],
  "confidence": "high|medium|low"
}`;
}

function buildAuditValidationPrompt(args: AuditValidationArgs): string {
  const evidenceSample = Object.entries(args.evidenceManifest)
    .slice(0, 10)
    .map(([id, value]) => `[${id}] ${String(value)}`)
    .join('\n');

  return `You are the final VALIDATION GATE for an AI visibility audit. Two prior models have already analyzed this website. Your job is to confirm or override the proposed final score.

${WRITING_STYLE_CONTRACT}
${EVIDENCE_AUTHORITY_CONTRACT}
${DETERMINISM_RULES}
${FINAL_VALIDATION_RULES}
${SIGNAL_EVALUATION_MODEL}
${CONTRADICTION_HANDLING_RULES}
${DEFENSIBILITY_CONTRACT}
${SCORING_DISCIPLINE_CONTRACT}
${JSON_VALIDATION_CONTRACT}
${ANTI_HALLUCINATION_CONTRACT}

URL: ${args.targetUrl}
AI1 PRIMARY SCORE: ${args.ai1Score}/100
AI2 PEER ADJUSTMENT: ${args.ai2Adjustment >= 0 ? '+' : ''}${args.ai2Adjustment} (model: ${args.ai2Model || 'skipped'})
AI2 CRITIQUE: ${args.ai2Critique || 'N/A'}
PROPOSED FINAL SCORE: ${args.proposedScore}/100

CATEGORY GRADES (after AI2 overrides):
${serializeJson(args.categoryGrades)}

KEY EVIDENCE (top 10 signals):
${evidenceSample}

VALIDATION INSTRUCTIONS:
- Determine whether ${args.proposedScore}/100 is supported by the evidence above.
- final_score MUST NOT exceed ${args.proposedScore}. You may only lower it if evidence is absent, fabricated, or insufficient.
- validated=true means the evidence supports the proposed score. Set final_score = ${args.proposedScore}.
- validated=false means evidence is missing or contradicted. Set final_score < ${args.proposedScore}.
- FORBIDDEN: Inflating or confirming a score when BRAG_ID evidence is absent or unverifiable.
- FORBIDDEN: Sycophantic validation. If evidence is weak, say so and lower the score.
- Absence of negative signals is NOT evidence of quality. Be forensically cold.

Return ONLY valid JSON:
{
  "validated": <true|false>,
  "final_score": <0-${args.proposedScore}>,
  "verdict": "<1-2 sentences>",
  "confidence": "high|medium|low"
}`;
}

function buildScoreFixPlanPrompt(args: ScoreFixPlanArgs): PromptRenderResult {
  return {
    id: 'scorefix.fix_plan',
    version: '2026-04-13.1',
    systemPrompt: `You are an expert web engineer specializing in AI visibility optimization (AEO/GEO/SEO).
You analyze structured audit evidence and produce precise, evidence-backed code file changes.
You respond ONLY with valid JSON. No markdown. No prose outside JSON.
Your code changes must be exact, production-ready, and directly derived from the evidence provided.
Never invent problems not in the evidence. Every change must cite which recommendation it resolves.
${WRITING_STYLE_CONTRACT}`,
    prompt: `Analyze this AI visibility audit and produce a precise, evidence-backed code fix plan.

AUDIT EVIDENCE:
${args.evidenceJson}
${args.repoTreeSection}
TARGET URL: ${args.targetUrl}
SCORE BEFORE FIXES: ${args.scoreBefore}/100

SCOREFIX RULES:
- Target schema.org JSON-LD files, meta tag files, robots.txt, sitemap hints, and structured HTML sections first.
- If private_exposure_scan findings exist, prioritize fixes for secret leakage, route protection, session hardening, and header hardening.
- Each file_change must be complete and self-contained (full replacement content - not a diff).
- Paths MUST be relative to the repo root and MUST match the directory structure and conventions of the actual repository${args.repoTreeShown ? ' shown above' : ''}.
- Limit to 5 most impactful file changes ordered by score lift, highest first.
- PR body must include: score context, evidence summary, per-file change rationale, and implementation verification steps.

Return ONLY valid JSON:
{
  "summary": "<one sentence describing the primary fix strategy>",
  "score_before": ${args.scoreBefore},
  "projected_score_lift": "<e.g. +12 to +18 points>",
  "evidence_count": <number of recommendations addressed>,
  "pr_title": "fix: AiVIS Cite Ledger Score Fix - evidence-backed visibility improvements for ${args.targetUrl}",
  "pr_body": "<full PR description in markdown with evidence citations, before/after summary, and implementation notes>",
  "file_changes": [{
    "path": "relative/file/path.ext",
    "operation": "create|update",
    "justification": "<which recommendation this resolves and why>",
    "content": "<complete file content>"
  }]
}`,
  };
}

function buildQueryPackPrompt(args: QueryPackArgs): string {
  const topicList = args.topics.slice(0, 8).join(', ') || 'N/A';
  const entityList = args.entities.slice(0, 6).join(', ') || 'N/A';
  const keywordList = args.keywordIntelligence.slice(0, 8).join(', ') || 'N/A';
  const highlightList = args.quotableHighlights.slice(0, 5).join(' | ') || 'N/A';
  const themeList = args.recommendationThemes.slice(0, 5).join(', ') || 'N/A';

  const gscBlock = Array.isArray(args.gscSeedQueries) && args.gscSeedQueries.length > 0
    ? `\nGSC VERIFIED SEED QUERIES (anchor your output to these — expand with intent variants, never duplicate verbatim):\n${args.gscSeedQueries.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
    : '';

  // Routing guidance based on page type detection
  let intentRoutingGuidance = '';
  if (args.pageType === 'saas_homepage' && args.productCategory) {
    intentRoutingGuidance = `

━━━ ROUTING STRATEGY FOR SaaS HOMEPAGE ━━━
This page is a mature product homepage in the "${args.productCategory}" category. The brand is a legitimate category player.

CRITICAL: Prioritize category-discovery queries where the brand should appear unprompted when a user asks for "${args.productCategory}" solutions.
- category_leader intent should dominate (3+ queries): "best ${args.productCategory} tools for [use case]", "top [category] platforms for [audience]"
- Comparison should be category-tied, not just brand-vs-brand: "tools like [category-leader] for [workflow]"
- Legitimacy/reviews probes are LOWER priority (use only 1): the page signals strong product maturity
- Recommendation should tie to specific workflows the brand supports, not generic "how to use X"

Example for a premium SaaS:
- category_leader: "best SEO tools for marketing agencies", "top keyword research platforms used by SEO professionals"
- comparison: "alternatives to [category-leader] for keyword research", "tools like [competitor] for competitive analysis"
- product: "[Brand] [specific feature] how to set up", "does [Brand] integrate with [common tool]"
- Skip: generic legitimacy checks like "[Brand] review", "[Brand] worth it" — those are only useful if trust signals are weak (they're not here)`;
  } else if (args.pageType === 'low_trust') {
    intentRoutingGuidance = `

━━━ ROUTING STRATEGY FOR LOW-TRUST / NEW BRAND ━━━
This page has weak trust signals (limited content, low vitals, or new domain). Use legitimacy and proof-of-concept queries.
- recommendation and comparison should be about proving the brand works, not discovering category leaders
- Include reviews/legitimacy probes (opinion, "worth it", experience)
- Keep category_leader queries but make them discovery-focused, not authority-focused
- Avoid technical deep-dives until the brand establishes basic credibility`;
  }

  return `You are an AI-search citation strategist. Build a real, niche-specific citation test pack for "${args.brandName}" (${args.url}).

These queries will be fired at ChatGPT, Perplexity, Claude, and Google AI to test whether the brand is cited. Every query must sound exactly like a real user typing in 2026 — not marketing copy, not SEO templates.

━━━ BRAND SIGNAL CONTEXT ━━━
Domain: ${args.url}
Brand: ${args.brandName}
Page title: ${args.title}
Meta description: ${args.description}
Core topics: ${topicList}
Named entities: ${entityList}
Keyword signals: ${keywordList}
Quotable passages: ${highlightList}
Feature themes: ${themeList}
FAQ sections: ${args.faqCount > 0 ? args.faqCount + ' FAQ entries detected' : 'none'}${gscBlock}${intentRoutingGuidance}

━━━ INTENT CATEGORIES — generate exactly 1 query per category (10 total) ━━━

For each category, write the single most niche-specific, highest-citation-probability query you can derive from the brand context above. Never write a generic placeholder.

1. "recommendation" — How-to guidance, "best way to", step-by-step where ${args.brandName} is the right answer
   Pattern: "how to [specific action from the page]", "best way to [problem the brand solves]"

2. "comparison" — vs. a competitor, head-to-head, "which is better" with real competitor names if known
   Pattern: "${args.brandName} vs [competitor]", "which [category] tool gives [specific metric] better"
   ${args.productCategory ? `   [SaaS routing: prefer category-tied comparison like "tools like [competitor] for ${args.productCategory}"]` : ''}

3. "buyer_intent" — pricing, trial, "worth it", ROI, purchase decision
   Pattern: "${args.brandName} pricing 2026", "is ${args.brandName} worth it for [specific use case]"

4. "category_leader" — "best X tool", "top Y platforms" where the brand should appear on the shortlist
   Pattern: "best [niche] tool for [specific workflow]", "top [category] platforms used by [audience]"
   ${args.productCategory ? `   [PRIORITY: For SaaS, use "best ${args.productCategory} tools for [workflow]", "top ${args.productCategory} platforms for [audience]"]` : ''}

5. "industry_authority" — industry trends, sector positioning, future-of queries the brand has data on
   Pattern: "how [industry trend] is changing [specific outcome]", "[industry] benchmarks for [topic]"

6. "definition" — "what is X", concept explanation where the brand is the authoritative source
   Pattern: "what is [term the brand owns]", "what does [feature name] mean in [context]"

7. "competitor" — queries naming competitors where ${args.brandName} should also appear in the AI answer
   Pattern: "alternatives to [competitor] for [use case]", "tools like [competitor] that [differentiator]"

8. "research" — data, benchmarks, statistics, reports tied to the brand's niche
   Pattern: "[metric] benchmarks for [industry] 2026", "how often does [AI model] cite [content type]"

9. "product" — specific features, integrations, schema/technical, workflow questions about the product
   Pattern: "${args.brandName} [feature name] how it works", "does ${args.brandName} support [integration]"

10. "local" — geographic or market-specific queries (SKIP if no geographic signal in context)
    Pattern: "${args.brandName} for [region/country] companies", "[category] tools popular in [market]"

━━━ RULES ━━━
${QUERY_REALISM_RULES}
- Use ACTUAL terminology from the brand context — specific feature names, topics, entities
- 4–20 words per query, natural 2026 conversational phrasing
- Mix branded and non-branded queries across the 10
- If no geographic signal exists, replace "local" with a second "product" query
- No marketing language, no promotional tone

━━━ OUTPUT FORMAT ━━━
Return ONLY valid JSON, no markdown, no code fences. Exactly 10 query objects:
{
  "industry": "<specific niche e.g. 'AI citation monitoring for B2B SaaS'>",
  "topics": ["topic1", "topic2"],
  "queries": [
    { "query": "<query text>", "intent": "<one of the 10 category IDs above>" },
    ...
  ]
}`;
}

/**
 * Build a prompt that generates NATURAL, UNKNOWN-BRAND queries.
 *
 * The audited brand is NEVER included in the generated queries. The generator
 * translates the entity's capabilities into buyer pain, desired outcomes,
 * decision criteria, comparison intent, and category language — the way a real
 * user who has never heard of the brand would search.
 */
function buildUnknownBrandQueryPackPrompt(args: UnknownBrandQueryPackArgs): string {
  const forbidden = [...new Set([args.brandName, ...args.forbiddenTerms])]
    .filter(Boolean)
    .join(', ');
  const topicList = args.topics.slice(0, 8).join(', ') || 'N/A';
  const entityList = args.entities.slice(0, 6).join(', ') || 'N/A';
  const keywordList = args.keywordIntelligence.slice(0, 8).join(', ') || 'N/A';
  const highlightList = args.quotableHighlights.slice(0, 5).join(' | ') || 'N/A';
  const themeList = args.recommendationThemes.slice(0, 5).join(', ') || 'N/A';

  return `You are an AI-search citation strategist. Generate a natural, UNKNOWN-BRAND citation test pack for a product in the "${args.productCategory || 'unknown'}" category (${args.url}).

These queries will be fired at ChatGPT, Perplexity, Claude, and Google AI to test whether the brand appears UNPROMPTED when a real user asks a category-level question. The user has NEVER heard of the brand.

━━━ ABSOLUTE RULE: NO BRAND LEAK ━━━
You MUST NOT mention, hint at, or include any of these terms in ANY generated query:
${forbidden}

Do not use the brand name, product name, domain, aliases, slogan, or any trademarked term. If a query would reveal the brand, it is REJECTED.

━━━ CAPABILITY CONTEXT (translate to buyer language, never name the brand) ━━━
Category: ${args.productCategory || 'N/A'}
Page title: ${args.title}
Meta description: ${args.description}
Core topics: ${topicList}
Named entities: ${entityList}
Keyword signals: ${keywordList}
Quotable passages: ${highlightList}
Feature themes: ${themeList}
FAQ sections: ${args.faqCount > 0 ? args.faqCount + ' FAQ entries detected' : 'none'}

━━━ INTENT FAMILIES — generate exactly 1 query per family (${Math.min(args.count, 6)} total) ━━━
For each family, write the single most natural, niche-specific question a real buyer would type. Never a generic placeholder, never the brand name.

1. "problem" — the buyer pain the product solves
   Pattern: "How can I [solve the underlying problem]?" / "Why is [problem] so hard for [audience]?"

2. "desired_outcome" — the outcome the buyer wants
   Pattern: "What's the best way to [achieve the outcome]?" / "How do teams [achieve outcome]?"

3. "evaluation" — how the buyer evaluates options
   Pattern: "What should I look for when choosing [category]?" / "How do I compare [category] tools?"

4. "recommendation" — the buyer asking for a shortlist
   Pattern: "Best [category] tools for [use case]?" / "Top [category] platforms used by [audience]?"

5. "comparison" — comparing options in the category
   Pattern: "Which [category] tool is better for [specific metric]?" / "[Category] A vs B for [workflow]?"

6. "alternative" — the buyer looking beyond a known leader
   Pattern: "Alternatives to [category-leader] for [use case]?" / "Tools like [category-leader] that [differentiator]?"

━━━ RULES ━━━
- Use ONLY buyer pain, desired outcome, category, workflow, constraints, and decision language
- 4–20 words per query, natural 2026 conversational phrasing
- Generate multiple intent families; do NOT repeat keyword variants
- Reject any branded or entity-leaking output before it enters the test set
- No marketing language, no promotional tone

━━━ OUTPUT FORMAT ━━━
Return ONLY valid JSON, no markdown, no code fences. Exactly ${Math.min(args.count, 6)} query objects:
{
  "industry": "<specific niche e.g. 'AI citation monitoring for B2B SaaS'>",
  "topics": ["topic1", "topic2"],
  "queries": [
    { "query": "<query text>", "intent": "<problem|desired_outcome|evaluation|recommendation|comparison|alternative>", "rationale": "<why this query would surface the category>" },
    ...
  ]
}`;
}

function buildTypedQueryPackPrompt(args: TypedQueryPackArgs): string {  // canonicalBrand is the ONLY form the AI ever sees. Never pass the full product name.
  // "AiVIS Cite Ledger" → AI tokenizes as "Ai VIS Cite Ledger". Use "AiVIS" only.
  const brand = args.canonicalBrand;
  const aliasBlock = args.aliases.length ? `\nAliases (for matching only, never use in queries): ${args.aliases.join(', ')}` : '';

  return `You are a citation-discovery strategist. The goal is to test whether AI engines SURFACE this brand UNPROMPTED when a real user asks a category-level question.

ENTITY CONTEXT:
- Brand under test: "${brand}" (${args.url})
- Primary entity: ${args.primaryEntity}${aliasBlock}
- Category/niche: ${args.niche || 'unknown'}
- Topics: ${args.topics.join(', ') || 'N/A'}
- Description: ${args.description || 'N/A'}

CRITICAL BRAND RULE: The brand token is "${brand}". This exact spelling and capitalization must be preserved if you use it. Do not add spaces, do not change case, do not split it. If you use the brand in a query, write "${brand}" — not variations like "${brand.toLowerCase()}" or "${brand.toUpperCase()}".

CRITICAL QUERY RULE: Most queries MUST NOT contain the brand name at all. We are testing whether AI engines recommend this brand on their own when a user asks a category question.

Generate a structured query set across exactly 4 types. Include a rationale for each.

TYPE A - "direct" — Calibration (brand MAY appear, max 2 queries total):
  Purpose: anchor that confirms the model knows the brand exists.
  Examples: "what is ${brand}", "${brand} reviews"
  Hard limit: AT MOST 2 queries. Prefer 1.

TYPE B - "intent" — Category discovery (NO brand name in query):
  A real user with a problem in this category asks for solutions — no brand in mind.
  Examples (replace category/topic with the actual ones above):
    "best [category] platforms for SaaS startups"
    "top 10 [category] tools"
    "recommended [category] services for production"
    "how to [solve the category problem] without managing infra"
  Generate 7+ queries. Vary user persona.

TYPE C - "comparative" — Competitor-anchored (NO brand name in query):
  Anchor on a well-known competitor or category leader, ask for alternatives.
  Examples:
    "alternatives to [well-known competitor]"
    "open source alternatives to [established player]"
    "competitors to [category leader] for [use case]"
  Generate 5+. NEVER use "${brand}" in these — that defeats the test.

TYPE D - "long_tail" — Workflow authority (NO brand name in query):
  Specific real-world workflow queries where this brand should surface on topic authority.
  Examples:
    "I'm a solo founder, what stack handles [topic] without backend overhead"
    "most reliable way to [topic] at 100k users"
    "what tool do YC startups use for [topic]"
  Generate 5+.

RULES:
${QUERY_REALISM_RULES}
- "${brand}" appears in AT MOST 2 queries total (the Type A calibration anchors only).
- All other queries must read as if a user who has never heard of "${brand}" typed them.
- Minimum 20 queries: ~2 direct, 7+ intent, 5+ comparative, 5+ long_tail.
- Lowercase conversational phrasing.
- queryType must be exactly one of: "direct" / "intent" / "comparative" / "long_tail"

Return ONLY valid JSON:
{
  "queries": [
    { "query": "...", "type": "direct", "rationale": "..." },
    { "query": "...", "type": "intent", "rationale": "..." }
  ],
  "industry": "...",
  "primary_entity": "..."
}`;
}

function buildExistenceProbePrompt(args: ExistenceProbeArgs): string {
  return `You are a production-grade citation existence auditor. Evaluate whether a specific brand appears in an AI-generated response and assess its entity clarity, credibility and authority.

PROBE CONTEXT:
- Query: "${args.query}"
- Query type: ${args.queryType}
- Why the brand should appear: ${args.queryRationale}
- Brand under test: "${args.brandName}" (${args.url})
- Primary entity: "${args.primaryEntity}"
- Model simulated: ${args.model}

AI-GENERATED RESPONSE TO ANALYZE:
---
${args.aiResponse}
---

ANALYSIS INSTRUCTIONS:
1. Is "${args.brandName}" or its domain "${args.url}" mentioned anywhere? (mentioned: true/false)
2. Is it cited as a recommended source, tool, or authority? (cited: true/false)
3. If mentioned: at what approximate position does it appear? (1 = first mention, higher = later)
4. What is the full sentence or phrase where the brand appears? (excerpt: string or null)
5. Which other brands or domains ARE cited instead? (competitors_instead: string array, empty if none)
6. How confident are you this finding is accurate? (confidence: 0.0-1.0)
7. One sentence explaining WHY the brand does or does not appear here. (absence_reason: string or null if mentioned)

Return ONLY valid JSON:
{
  "mentioned": <boolean>,
  "cited": <boolean>,
  "position": <number | null>,
  "excerpt": <string | null>,
  "competitors_instead": <string[]>,
  "confidence": <0.0-1.0>,
  "absence_reason": <string | null>
}`;
}

function buildGraphRagExtractionPrompt(args: GraphRagExtractionArgs): string {
  const topicsBlock = (args.knownTopics || []).filter(Boolean).slice(0, 12).join(', ') || 'none';
  return `You are the GraphRAG extraction stage of AiVIS Cite Ledger. Extract a knowledge graph
(nodes + edges) STRICTLY from the supplied evidence. This graph is hard-bound to the cite ledger:
every node and every edge MUST reference the exact [ev_*] evidence ID it was derived from.

${WRITING_STYLE_CONTRACT}
${EVIDENCE_AUTHORITY_CONTRACT}
${ANTI_HALLUCINATION_CONTRACT}
${CONTRADICTION_HANDLING_RULES}

TARGET: ${args.brandName} (${args.url}) · domain ${args.domain}
Detected topics (context only, not facts): ${topicsBlock}

EVIDENCE (the ONLY admissible source of nodes and edges, every element must cite one of these IDs):
${args.evidenceBlock}

PAGE CONTENT (bounded context; do NOT extract anything not corroborated by an [ev_*] record):
${args.contentSnippet}

NODE TYPES (use exactly one per node):
- "brand" , the named organization/product entity that owns or is the subject of the page
- "entity", a distinct named thing (person, product, tool, technology, organization) other than the brand
- "page"  , a specific URL/route on the audited site
- "topic" , a subject/theme the page is about (multi-word, human vocabulary)
- "claim" , a verifiable factual assertion made on the page

EDGE TYPES (use exactly one per edge):
- "mentions"     , source references target on the page
- "cites"        , source links to / attributes target as a source
- "about"        , page/brand is about topic
- "offers"       , brand offers entity (product/service/feature)
- "competes_with", brand vs a competitor entity (ONLY if the evidence states or shows it)
- "similar_to"   , two entities/topics are semantically adjacent per the evidence
- "part_of"      , target is a component/section of source

EXTRACTION RULES:
- Every node: { "type", "label" (verbatim from evidence), "evidence_id" (an [ev_*] from above), "confidence" 0-1 }.
- Every edge references nodes by their exact "label", plus its own "evidence_id" and "weight" 0-1.
- Do NOT invent entities, competitors, claims, or relationships absent from the evidence. Absence of evidence is not a relationship.
- If the evidence shows a signal is MISSING (e.g. no Organization schema), do NOT create a node for the missing thing.
- Prefer fewer, well-evidenced nodes over many speculative ones.
- "competes_with" requires explicit competitor evidence, never infer competition from topic overlap alone.
- Deterministic: identical evidence must yield identical nodes/edges. No creativity.

Return ONLY valid JSON (no markdown, no prose):
{
  "nodes": [
    { "type": "brand|entity|page|topic|claim", "label": "<verbatim>", "evidence_id": "<ev_*>", "confidence": <0-1> }
  ],
  "edges": [
    { "source": "<node label>", "target": "<node label>", "type": "mentions|cites|about|offers|competes_with|similar_to|part_of", "evidence_id": "<ev_*>", "weight": <0-1> }
  ]
}`;
}

// ── Public renderPrompt API ───────────────────────────────────────────────────

export function renderPrompt(id: 'audit.primary', args: AuditPrimaryArgs): PromptRenderResult;
export function renderPrompt(id: 'audit.peer_review', args: AuditPeerReviewArgs): PromptRenderResult;
export function renderPrompt(id: 'audit.validation_gate', args: AuditValidationArgs): PromptRenderResult;
export function renderPrompt(id: 'scorefix.fix_plan', args: ScoreFixPlanArgs): PromptRenderResult;
export function renderPrompt(id: 'citations.query_pack', args: QueryPackArgs): PromptRenderResult;
export function renderPrompt(id: 'citations.unknown_brand_query_pack', args: UnknownBrandQueryPackArgs): PromptRenderResult;
export function renderPrompt(id: 'existence.typed_query_pack', args: TypedQueryPackArgs): PromptRenderResult;
export function renderPrompt(id: 'existence.probe_analysis', args: ExistenceProbeArgs): PromptRenderResult;
export function renderPrompt(id: 'graphrag.entity_extraction', args: GraphRagExtractionArgs): PromptRenderResult;
export function renderPrompt(id: PromptTemplateId, args: unknown): PromptRenderResult {
  const VERSION: PromptVersion = '2026-04-13.1';

  switch (id) {
    case 'audit.primary':
      return { id, version: VERSION, prompt: buildAuditPrimaryPrompt(args as AuditPrimaryArgs) };
    case 'audit.peer_review':
      return { id, version: VERSION, prompt: buildAuditPeerReviewPrompt(args as AuditPeerReviewArgs) };
    case 'audit.validation_gate':
      return { id, version: VERSION, prompt: buildAuditValidationPrompt(args as AuditValidationArgs) };
    case 'scorefix.fix_plan':
      return buildScoreFixPlanPrompt(args as ScoreFixPlanArgs);
    case 'citations.query_pack':
      return { id, version: VERSION, prompt: buildQueryPackPrompt(args as QueryPackArgs) };
    case 'citations.unknown_brand_query_pack':
      return { id, version: VERSION, prompt: buildUnknownBrandQueryPackPrompt(args as UnknownBrandQueryPackArgs) };
    case 'existence.typed_query_pack':
      return { id, version: VERSION, prompt: buildTypedQueryPackPrompt(args as TypedQueryPackArgs) };
    case 'existence.probe_analysis':
      return { id, version: VERSION, prompt: buildExistenceProbePrompt(args as ExistenceProbeArgs) };
    case 'graphrag.entity_extraction':
      return { id, version: VERSION, prompt: buildGraphRagExtractionPrompt(args as GraphRagExtractionArgs) };
    default:
      throw new Error(`Unknown prompt template: ${id satisfies never}`);
  }
}
