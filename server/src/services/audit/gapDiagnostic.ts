/**
 * gapDiagnostic.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Computes the gap between structural health (page-side) and citation coverage
 * (live ecosystem outcome) and attributes it to one or more root causes.
 *
 * Key invariant: structural_score is a property of the PAGE.
 *                citation_coverage is a property of the ECOSYSTEM.
 * The gap between them is diagnostic, not punitive. A page can be structurally
 * excellent and still have low citation coverage for reasons unrelated to code.
 */

import type { EvidenceItem } from './evidenceLedger.js';
import type { RuleResult } from './ruleEngine.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export type GapCauseCode =
  | 'entity_ambiguity'
  | 'weak_authority'
  | 'poor_query_fit'
  | 'missing_comparative_coverage'
  | 'insufficient_citation_phrasing'
  | 'distribution_gap'
  | 'insufficient_data';

export interface CitationGapCause {
  code: GapCauseCode;
  label: string;
  description: string;
  /** 0-1 confidence that this is the actual cause */
  confidence: number;
  /** One-line remediation action */
  remediation: string;
  /** Evidence IDs that support this diagnosis */
  evidenceIds: string[];
}

export type GapSeverity = 'none' | 'minor' | 'moderate' | 'significant' | 'severe';

export interface CitationGap {
  /** Page-only structural health (0-100) */
  structural_score: number;
  /** Live citation rate (0-100, null if not yet measured) */
  citation_coverage: number | null;
  /** structural_score - citation_coverage (null if citation_coverage unknown) */
  gap_points: number | null;
  severity: GapSeverity;
  causes: CitationGapCause[];
  summary: string;
  /** Whether citation data is from live probes or estimated */
  citation_basis: 'measured' | 'partial' | 'estimated' | 'unavailable';
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function gapSeverity(gap: number): GapSeverity {
  if (gap < 5) return 'none';
  if (gap < 20) return 'minor';
  if (gap < 35) return 'moderate';
  if (gap < 50) return 'significant';
  return 'severe';
}

function evidenceVal<T>(
  evidenceMap: Map<string, EvidenceItem>,
  key: string,
): T | undefined {
  return evidenceMap.get(key)?.value as T | undefined;
}

function evidenceId(evidenceMap: Map<string, EvidenceItem>, key: string): string | undefined {
  return evidenceMap.get(key)?.evidence_id;
}

// ─── Cause attribution ────────────────────────────────────────────────────────

function attributeCauses(
  structuralScore: number,
  citationCoverage: number,
  evidenceMap: Map<string, EvidenceItem>,
  ruleResults: RuleResult[],
): CitationGapCause[] {
  const causes: CitationGapCause[] = [];

  // ── Entity ambiguity ──────────────────────────────────────────────────────
  // Signs: no Organization schema, no sameAs, brand variance in metadata
  const structured = evidenceVal<Record<string, unknown>>(evidenceMap, 'structured_data');
  const entityRule = ruleResults.find(r => r.family === 'entity' && !r.passed && r.severity === 'critical');
  // evidenceLedger stores types (not uniqueTypes); fall back to checking raw JSON-LD
  const types = (structured?.types as string[] | undefined) ?? (structured?.uniqueTypes as string[] | undefined) ?? [];
  const hasOrgSchema = types.some(t => /Organization|Person/i.test(t));
  // Derive sameAs presence from raw JSON-LD since same_as_links is not emitted by evidenceLedger
  const rawJsonLd = (structured?.raw as Record<string, unknown>[] | undefined) ?? [];
  const hasSameAs = rawJsonLd.some(entity => {
    const sa = entity['sameAs'];
    return Array.isArray(sa) ? sa.length > 0 : typeof sa === 'string' && sa.trim().length > 0;
  });

  if (!hasOrgSchema || !hasSameAs || entityRule) {
    const entityIds = [
      evidenceId(evidenceMap, 'structured_data'),
      evidenceId(evidenceMap, 'json_ld_completeness'),
    ].filter((id): id is string => !!id);
    causes.push({
      code: 'entity_ambiguity',
      label: 'Entity ambiguity',
      description: 'AI models cannot confidently resolve which entity this page represents. Missing Organization schema, sameAs links, or inconsistent brand tokens make the page invisible to entity-grounding systems.',
      confidence: !hasOrgSchema && !hasSameAs ? 0.9 : 0.6,
      remediation: 'Add Organization or Person JSON-LD with sameAs links to Wikidata, LinkedIn, and Crunchbase.',
      evidenceIds: entityIds,
    });
  }

  // ── Weak authority ────────────────────────────────────────────────────────
  // Signs: authority family score low, no KG entity, not in SERP top-10, few backlinks
  const authorityRules = ruleResults.filter(r => r.family === 'authority' && !r.passed);
  const backlinks = evidenceVal<Record<string, unknown>>(evidenceMap, 'backlink_authority');
  // Referring domains are only known when backlink evidence was collected.
  // Before 15 Dec 2026 a missing value counted as 0, so every audit without
  // backlink data got this cause with "Current referring domains: unknown".
  const referringDomainsRaw = backlinks?.referring_domains;
  const referringDomains = typeof referringDomainsRaw === 'number' && Number.isFinite(referringDomainsRaw)
    ? referringDomainsRaw
    : null;
  const hasWikidataOrWikipedia = rawJsonLd.some((entity) => {
    const sa = entity['sameAs'];
    const list = Array.isArray(sa) ? sa : typeof sa === 'string' ? [sa] : [];
    return list.some((u) => typeof u === 'string' && /wikidata\.org|wikipedia\.org/i.test(u));
  });

  if (authorityRules.length >= 2 || (referringDomains !== null && referringDomains < 10)) {
    const authIds = authorityRules.flatMap(r => r.evidenceIds);
    if (evidenceId(evidenceMap, 'backlink_authority')) {
      authIds.push(evidenceId(evidenceMap, 'backlink_authority')!);
    }
    causes.push({
      code: 'weak_authority',
      label: 'Weak external authority',
      description: referringDomains !== null
        ? `AI models weight third-party citation signals heavily. Pages with fewer than ~50 referring domains rarely appear in AI answers even when structurally perfect. Current referring domains: ${referringDomains}.`
        : `${authorityRules.length} authority check(s) failed on this page. AI models weight third-party citation signals heavily; referring-domain counts were not measured for this audit.`,
      confidence: authorityRules.length >= 3 ? 0.88 : 0.65,
      remediation: hasWikidataOrWikipedia
        ? 'Build backlinks from industry publications, directories, and partnership pages, and keep the existing Wikidata/Wikipedia record linked and current.'
        : 'Build backlinks from industry publications, directories, and partnership pages. Pursue a Wikipedia or Wikidata entity record.',
      evidenceIds: [...new Set(authIds)],
    });
  }

  // ── Poor query fit ────────────────────────────────────────────────────────
  // Signs: topic classification is vague, no question-style headings, no FAQ schema
  const questionH2s = evidenceVal<Record<string, unknown>>(evidenceMap, 'question_h2s');
  const hasFAQ = structured?.hasFAQ === true;
  const questionCount = (questionH2s?.count as number ?? 0);

  if (!hasFAQ && questionCount < 2) {
    const qIds = [
      evidenceId(evidenceMap, 'question_h2s'),
      evidenceId(evidenceMap, 'structured_data'),
    ].filter((id): id is string => !!id);
    causes.push({
      code: 'poor_query_fit',
      label: 'Poor query fit',
      description: 'The page lacks question-style headings and FAQ schema that make content directly matchable to natural-language queries. AI models prefer pages that mirror how users ask questions.',
      confidence: 0.7,
      remediation: 'Add H2 headings as questions ("What is X?", "How does X work?") and a FAQPage schema block for your top 5 queries.',
      evidenceIds: qIds,
    });
  }

  // ── Missing comparative coverage ─────────────────────────────────────────
  // Signs: no competitor mentions, no alternatives section, no comparison content
  const wordCount = typeof evidenceMap.get('word_count')?.value === 'number'
    ? (evidenceMap.get('word_count')!.value as number)
    : 0;
  const linkProfile = evidenceVal<Record<string, number>>(evidenceMap, 'link_profile');
  const externalLinks = linkProfile?.external ?? 0;

  // Heuristic: thin content + no external citations = likely missing comparative depth
  if (wordCount < 800 && externalLinks < 3) {
    causes.push({
      code: 'missing_comparative_coverage',
      label: 'Missing comparative coverage',
      description: 'AI models frequently cite pages in response to comparison queries ("X vs Y", "best alternatives"). Pages without competitive context, alternatives sections, or comparison tables are invisible to these high-volume query types.',
      confidence: 0.6,
      remediation: 'Add a comparison table, alternatives section, or "X vs competitors" content block with at least 3 named alternatives.',
      evidenceIds: [
        evidenceId(evidenceMap, 'word_count'),
        evidenceId(evidenceMap, 'link_profile'),
      ].filter((id): id is string => !!id),
    });
  }

  // ── Insufficient citation phrasing ────────────────────────────────────────
  // Signs: no TL;DR, meta description too short or absent, no summary block
  const metaDesc = evidenceMap.get('meta_description');
  const tldr = evidenceVal<Record<string, unknown>>(evidenceMap, 'tldr_block');
  const metaLen = typeof metaDesc?.value === 'string' ? metaDesc.value.length : 0;
  const hasTldr = tldr?.present === true;

  if (!hasTldr || metaLen < 100) {
    const phrasingIds = [
      evidenceId(evidenceMap, 'meta_description'),
      evidenceId(evidenceMap, 'tldr_block'),
    ].filter((id): id is string => !!id);
    causes.push({
      code: 'insufficient_citation_phrasing',
      label: 'Insufficient citation-ready phrasing',
      description: 'AI models extract short, self-contained answers. Pages without a TL;DR block or a rich meta description (100-160 chars) lack the extractable snippet that gets quoted in AI responses.',
      confidence: !hasTldr ? 0.75 : 0.5,
      remediation: 'Add a TL;DR box at the top of the page and expand the meta description to 120-155 characters with a concise definition of the product/topic.',
      evidenceIds: phrasingIds,
    });
  }

  // ── Distribution gap ─────────────────────────────────────────────────────
  // Signs: structural score is high but citation coverage is still low —
  // the page is ready but hasn't been distributed to the right audiences.
  if (structuralScore >= 70 && citationCoverage < 25 && causes.length < 2) {
    causes.push({
      code: 'distribution_gap',
      label: 'Distribution gap',
      description: 'The page is structurally ready but still largely uncited. This typically means the content hasn\'t reached the distribution channels (press, podcasts, industry roundups) that AI models mine for citation candidates.',
      confidence: 0.55,
      remediation: 'Pursue earned media: get quoted in industry articles, submit to curated directories, and participate in community Q&A sites where AI models index answers.',
      evidenceIds: [],
    });
  }

  // Sort by confidence descending, return top 4
  return causes.sort((a, b) => b.confidence - a.confidence).slice(0, 4);
}

function buildSummary(
  structural: number,
  citation: number | null,
  gap: number | null,
  severity: GapSeverity,
  causes: CitationGapCause[],
): string {
  if (citation === null) {
    return `Structural health is ${structural}/100. Run a live citation probe to measure citation coverage and diagnose any gap.`;
  }

  if (severity === 'none') {
    return `Structural health (${structural}/100) aligns with citation coverage (${citation}/100). Focus on expanding breadth across more query types and models.`;
  }

  const topCause = causes[0];
  if (!topCause) {
    // No cause was attributed from the collected evidence: say so rather
    // than assert where the gap lies (aivis.biz 15 Dec 2026: "severe" gap,
    // causes [], summary blamed "the ecosystem").
    return `Structural health is ${structural}/100 but citation coverage is only ${citation}/100 — a ${gap!}-point gap. No cause could be attributed from the evidence collected in this audit.`;
  }
  return `Structural health is ${structural}/100 but citation coverage is only ${citation}/100 — a ${gap!}-point gap. Primary driver: ${topCause.label.toLowerCase()}. The page is technically ready; the gap is in the ecosystem, not the code.`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface AIPlatformScoresInput {
  chatgpt?: number;
  perplexity?: number;
  google_ai?: number;
  claude?: number;
}

/**
 * Derive a single citation_coverage score (0-100) from per-platform scores.
 * Uses measured scores weighted by platform market share when available.
 */
export function computeCitationCoverage(
  aiPlatformScores: AIPlatformScoresInput | undefined,
  basis: string | undefined,
): number | null {
  if (!aiPlatformScores || basis === 'unavailable') return null;

  const weights: Array<{ key: keyof AIPlatformScoresInput; w: number }> = [
    { key: 'chatgpt', w: 0.40 },
    { key: 'google_ai', w: 0.30 },
    { key: 'perplexity', w: 0.20 },
    { key: 'claude', w: 0.10 },
  ];

  let total = 0;
  let weightSum = 0;
  for (const { key, w } of weights) {
    const val = aiPlatformScores[key];
    if (typeof val === 'number' && val >= 0 && val <= 100) {
      total += val * w;
      weightSum += w;
    }
  }

  if (weightSum === 0) return null;
  return Math.round((total / weightSum) * 10) / 10;
}

/**
 * Compute the full gap diagnostic given a structural score, citation coverage,
 * evidence items, and rule results.
 *
 * Citation_coverage may be null when no live probes have run yet.
 */
export function computeGapDiagnostic(opts: {
  structural_score: number;
  citation_coverage: number | null;
  citation_basis: 'measured' | 'partial' | 'estimated' | 'unavailable';
  evidence: EvidenceItem[];
  ruleResults: RuleResult[];
}): CitationGap {
  const { structural_score, citation_coverage, citation_basis, evidence, ruleResults } = opts;

  const evidenceMap = new Map<string, EvidenceItem>();
  for (const item of evidence) evidenceMap.set(item.key, item);

  const gap_points = citation_coverage !== null
    ? Math.round((structural_score - citation_coverage) * 10) / 10
    : null;

  const severity = gap_points !== null ? gapSeverity(gap_points) : 'none';

  const causes = citation_coverage !== null
    ? attributeCauses(structural_score, citation_coverage, evidenceMap, ruleResults)
    : [{
        code: 'insufficient_data' as GapCauseCode,
        label: 'No live citation data yet',
        description: 'Citation coverage has not been measured for this page. Run a live citation probe to get a full gap diagnosis.',
        confidence: 1,
        remediation: 'Trigger a live citation audit to measure model-specific citation rates.',
        evidenceIds: [],
      }];

  return {
    structural_score,
    citation_coverage,
    gap_points,
    severity,
    causes,
    summary: buildSummary(structural_score, citation_coverage, gap_points, severity, causes),
    citation_basis,
  };
}
