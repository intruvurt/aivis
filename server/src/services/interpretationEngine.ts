/**
 * interpretationEngine.ts
 *
 * Single canonical transformation:
 *   AnalysisResponse + ScoreSnapshot → InterpretationModel
 *
 * This is the ONLY place 8-family radar scores are derived.
 * The client renders the stored model — it never recomputes.
 *
 * Score source priority per axis:
 *   1. grounded_findings dimension match (evidence-anchored, highest trust)
 *   2. avs.pillars normalizedScore (deterministic rule-engine output)
 *   3. ScoreSnapshot family scores (normalized from raw weights)
 *   4. AnalysisResponse field signals (schema, content, platform scores)
 *
 * All axes carry InterpretationEvidenceRef[] anchoring every value to the
 * exact source field observed — satisfying the evidence-binding contract.
 */

import type {
  InterpretationModel,
  RadarAxisScore,
  InterpretationEvidenceRef,
  GroundedFinding,
  AVSPillarKey,
  AIPlatformScores,
  ContentAnalysis,
  CategoryGrade,
} from '@shared/types.js';
import type { ScoreSnapshot, ScoreBreakdown } from './audit/ruleEngine.js';

// ─── Weights (mirrors ruleEngine FAMILY_WEIGHT) ───────────────────────────────
// Used only for normalizing ScoreBreakdown family values to 0-100.
const FAMILY_MAX: Readonly<ScoreBreakdown> = {
  crawlability: 8,
  indexability: 6,
  renderability: 8,
  metadata: 10,
  schema: 18,
  entity: 14,
  content: 10,
  citation: 8,
  trust: 6,
  authority: 12,
  ecommerce: 0,
};

const SCHEMA_VERSION = '1.0' as const;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function clamp(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

/** Safely narrow unknown to an evidence-compatible scalar. */
function ev(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

function gradeFromScore(s: number): RadarAxisScore['grade'] {
  if (s >= 80) return 'A';
  if (s >= 65) return 'B';
  if (s >= 50) return 'C';
  if (s >= 35) return 'D';
  return 'F';
}

function failureClass(score: number, label: string): string | null {
  if (score >= 65) return null;
  const key = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return score < 35 ? `CRITICAL_${key}_FAILURE` : `DEGRADED_${key}`;
}

/** Normalize a raw ScoreBreakdown family value to 0-100. */
function normFamily(scores: ScoreBreakdown, family: keyof ScoreBreakdown): number {
  const max = FAMILY_MAX[family];
  if (!max) return 0;
  return clamp((scores[family] / max) * 100);
}

/** Resolve a grounded finding to a 0-100 score and evidence ref. */
function fromGroundedFinding(
  gf: GroundedFinding[],
  dimension: string,
): { score: number; ref: InterpretationEvidenceRef } | null {
  const f = gf.find(x => x.dimension === dimension);
  if (!f) return null;
  const score = f.status === 'present' ? 100 : f.status === 'partial' ? 55 : 15;
  return {
    score,
    ref: {
      field: `grounded_findings[dimension=${dimension}].status`,
      value: f.status,
      evidenceKey: f.evidenceKeys[0] ?? dimension,
    },
  };
}

/** Read an AVS pillar normalizedScore with evidence ref. */
function fromAVSPillar(
  avs: Record<string, any> | undefined,
  key: AVSPillarKey,
): { score: number; ref: InterpretationEvidenceRef } | null {
  const p = avs?.pillars?.[key];
  if (!p) return null;
  let score: number | null = null;
  if (typeof p.normalizedScore === 'number') {
    score = clamp(p.normalizedScore);
  } else if (typeof p.score === 'number' && typeof p.maxPoints === 'number' && p.maxPoints > 0) {
    score = clamp((p.score / p.maxPoints) * 100);
  }
  if (score === null) return null;
  return {
    score,
    ref: {
      field: `avs.pillars.${key}.normalizedScore`,
      value: score,
    },
  };
}

// ─── Main export ─────────────────────────────────────────────────────────────

export function buildInterpretationModel(
  auditId: string,
  url: string,
  analysisResult: Record<string, unknown>,
  scoreSnapshot?: ScoreSnapshot,
): InterpretationModel {
  const gf: GroundedFinding[] = (analysisResult.grounded_findings as GroundedFinding[]) ?? [];
  const avs = analysisResult.avs as Record<string, any> | undefined;
  const familyScores = scoreSnapshot?.familyScores;

  // AI platform citation scores (0-100 each, post-backfill from auditWorker)
  const plat = analysisResult.ai_platform_scores as AIPlatformScores | undefined;
  const platVals = plat
    ? [plat.chatgpt, plat.perplexity, plat.google_ai, plat.claude].filter(
        (v): v is number => typeof v === 'number',
      )
    : [];
  const platAvg = platVals.length
    ? clamp(platVals.reduce((a, b) => a + b, 0) / platVals.length)
    : null;
  const platStdDev =
    platVals.length > 1
      ? (() => {
          const avg = platVals.reduce((a, b) => a + b, 0) / platVals.length;
          return Math.sqrt(
            platVals.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / platVals.length,
          );
        })()
      : null;

  // Schema markup
  const schemaScore: number | null =
    typeof (analysisResult as any).schema_markup?.schema_score?.total === 'number'
      ? clamp((analysisResult as any).schema_markup.schema_score.total)
      : null;
  const schemaTypes: string[] = (analysisResult as any).schema_markup?.schema_types ?? [];
  const hasOrgSchema = Boolean((analysisResult as any).schema_markup?.has_organization_schema);
  const hasFaqSchema = Boolean((analysisResult as any).schema_markup?.has_faq_schema);

  // Content analysis
  const content = analysisResult.content_analysis as ContentAnalysis | undefined;
  const wordCount = content?.word_count ?? 0;
  const faqCount = content?.faq_count ?? 0;
  const hasProperH1 = Boolean(content?.has_proper_h1);
  const headingCount =
    (content?.headings?.h1 ?? 0) + (content?.headings?.h2 ?? 0) + (content?.headings?.h3 ?? 0);
  const readability =
    typeof content?.readability_score === 'number' ? content.readability_score : null;

  // Domain intelligence
  const citationDomains: string[] =
    (analysisResult as any).domain_intelligence?.citation_domains ?? [];
  const citationStrength: Array<{ strength: string }> =
    (analysisResult as any).domain_intelligence?.citation_strength ?? [];
  const highStrengthCites = citationStrength.filter(c => c.strength === 'high').length;
  const primaryTopics: string[] =
    (analysisResult as any).domain_intelligence?.primary_topics ?? [];
  const brandEntities: string[] = (analysisResult.brand_entities as string[]) ?? [];

  // Category grades
  const catGrades: CategoryGrade[] = (analysisResult.category_grades as CategoryGrade[]) ?? [];
  const catScore = (...ids: string[]): number | null => {
    for (const id of ids) {
      const g = catGrades.find(
        c => c.category === id || c.label?.toLowerCase().includes(id.toLowerCase()),
      );
      if (g) return g.score;
    }
    return null;
  };

  // Stored 0-100 layer values (set by auditWorker after pipeline)
  const storedAuth =
    typeof analysisResult.authority_score === 'number'
      ? clamp(analysisResult.authority_score as number)
      : null;
  const structural =
    typeof analysisResult.structural_score === 'number'
      ? clamp(analysisResult.structural_score as number)
      : scoreSnapshot?.structural_score != null
        ? clamp(scoreSnapshot.structural_score)
        : null;

  // ── AXIS 1: Retrieval Authority ─────────────────────────────────────────────
  // Contract: authority_eeat grounded finding → AVS authority pillar → stored authority_score → family normalization
  const axis1 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch =
      fromGroundedFinding(gf, 'authority_eeat') ??
      fromGroundedFinding(gf, 'retrieval_crawl_authority');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[authority_eeat].status → ${gfMatch.ref.value}`;
    } else {
      const avsMatch = fromAVSPillar(avs, 'authority');
      if (avsMatch) {
        evidence.push(avsMatch.ref);
        value = avsMatch.score;
        computation = 'avs.pillars.authority.normalizedScore';
      } else if (storedAuth !== null) {
        evidence.push({ field: 'authority_score', value: storedAuth });
        value = storedAuth;
        computation = 'authority_score (ScoreSnapshot.authority_score / 100)';
      } else if (familyScores) {
        const v = normFamily(familyScores, 'authority');
        evidence.push({ field: 'familyScores.authority', value: familyScores.authority });
        value = v;
        computation = '(familyScores.authority / FAMILY_MAX.authority) * 100';
      } else {
        evidence.push({ field: 'visibility_score', value: ev(analysisResult.visibility_score) ?? 0 });
        value = clamp(Number(analysisResult.visibility_score ?? 0));
        computation = 'visibility_score (fallback)';
      }
    }
    if (platAvg !== null) evidence.push({ field: 'ai_platform_scores.avg', value: platAvg });
    if (storedAuth !== null && !evidence.some(e => e.field === 'authority_score')) {
      evidence.push({ field: 'authority_score', value: storedAuth });
    }

    const summary = [
      storedAuth !== null ? `Authority layer: ${storedAuth}/100` : null,
      platAvg !== null ? `Avg platform citation: ${platAvg}/100` : null,
      structural !== null ? `Structural health: ${structural}/100` : null,
    ]
      .filter(Boolean)
      .join(' · ') || `Authority score: ${value}/100`;

    return { key: 'retrieval_authority', label: 'Retrieval Authority', shortLabel: 'Authority', value, evidence, computation, summary };
  })();

  // ── AXIS 2: Semantic Compression ────────────────────────────────────────────
  // Contract: content_depth grounded finding → AVS comprehension pillar → readability + word_count blend
  const axis2 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch =
      fromGroundedFinding(gf, 'content_depth') ?? fromGroundedFinding(gf, 'answer_readiness');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[content_depth].status → ${gfMatch.ref.value}`;
    } else {
      const avsMatch = fromAVSPillar(avs, 'comprehension');
      if (avsMatch) {
        evidence.push(avsMatch.ref);
        value = avsMatch.score;
        computation = 'avs.pillars.comprehension.normalizedScore';
      } else if (readability !== null) {
        const wordSignal = clamp((wordCount / 500) * 100);
        value = clamp(readability * 0.6 + wordSignal * 0.4);
        computation = 'readability_score * 0.6 + min(word_count/500,1)*100 * 0.4';
        evidence.push(
          { field: 'content_analysis.readability_score', value: readability },
          { field: 'content_analysis.word_count', value: wordCount },
        );
      } else if (familyScores) {
        const contentN = normFamily(familyScores, 'content');
        const metaN = normFamily(familyScores, 'metadata');
        value = clamp((contentN + metaN) / 2);
        computation = '(normFamily(content) + normFamily(metadata)) / 2';
        evidence.push(
          { field: 'familyScores.content', value: familyScores.content },
          { field: 'familyScores.metadata', value: familyScores.metadata },
        );
      } else {
        value = structural ?? clamp(Number(analysisResult.visibility_score ?? 0));
        computation = 'structural_score (fallback)';
        evidence.push({ field: 'structural_score', value: structural ?? ev(analysisResult.visibility_score) });
      }
    }
    if (wordCount > 0) evidence.push({ field: 'content_analysis.word_count', value: wordCount });
    if (faqCount > 0) evidence.push({ field: 'content_analysis.faq_count', value: faqCount });

    const summary = [
      wordCount > 0 ? `${wordCount.toLocaleString()} words` : null,
      readability !== null ? `Readability: ${Math.round(readability)}/100` : null,
      faqCount > 0 ? `${faqCount} FAQs` : null,
      avs?.pillars?.comprehension?.summary ?? null,
    ]
      .filter(Boolean)
      .join(' · ') || `Semantic compression: ${value}/100`;

    return { key: 'semantic_compression', label: 'Semantic Compression', shortLabel: 'Compression', value, evidence, computation, summary };
  })();

  // ── AXIS 3: Citation Reliability ─────────────────────────────────────────────
  // Contract: citation_signal_quality grounded finding → real ai_platform_scores mean → citation domain breadth
  const axis3 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch =
      fromGroundedFinding(gf, 'citation_signal_quality') ??
      fromGroundedFinding(gf, 'external_corroboration');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[citation_signal_quality].status → ${gfMatch.ref.value}`;
    } else if (platAvg !== null && plat) {
      evidence.push(
        { field: 'ai_platform_scores.chatgpt', value: plat.chatgpt },
        { field: 'ai_platform_scores.perplexity', value: plat.perplexity },
        { field: 'ai_platform_scores.google_ai', value: plat.google_ai },
        { field: 'ai_platform_scores.claude', value: plat.claude },
      );
      value = platAvg;
      computation = 'mean(ai_platform_scores.chatgpt, perplexity, google_ai, claude)';
    } else if (citationDomains.length > 0) {
      value = clamp(citationDomains.length * 15 + highStrengthCites * 10);
      computation = 'domain_intelligence.citation_domains.length * 15 + high_strength * 10';
      evidence.push(
        { field: 'domain_intelligence.citation_domains.length', value: citationDomains.length },
        { field: 'domain_intelligence.high_strength_citation_count', value: highStrengthCites },
      );
    } else if (familyScores) {
      value = normFamily(familyScores, 'citation');
      computation = '(familyScores.citation / FAMILY_MAX.citation) * 100';
      evidence.push({ field: 'familyScores.citation', value: familyScores.citation });
    } else {
      value = 0;
      computation = 'no citation signal available';
      evidence.push({ field: 'ai_platform_scores', value: null });
    }

    const platSummary = plat
      ? `ChatGPT ${plat.chatgpt}/100 · Perplexity ${plat.perplexity}/100 · Google AI ${plat.google_ai}/100 · Claude ${plat.claude}/100`
      : null;
    const domainSummary =
      citationDomains.length > 0
        ? `${citationDomains.length} citation domain${citationDomains.length > 1 ? 's' : ''} (${highStrengthCites} high-strength)`
        : null;
    const summary = [platSummary, domainSummary].filter(Boolean).join(' · ') || `Citation signal: ${value}/100`;

    return { key: 'citation_reliability', label: 'Citation Reliability', shortLabel: 'Citation', value, evidence, computation, summary };
  })();

  // ── AXIS 4: Entity & Heading Signals ─────────────────────────────────────────
  // Contract: entity_heading_signals grounded finding → schema_score blend → family normalization
  const axis4 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch =
      fromGroundedFinding(gf, 'entity_heading_signals') ??
      fromGroundedFinding(gf, 'entity_integrity');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[entity_heading_signals].status → ${gfMatch.ref.value}`;
    } else if (schemaScore !== null) {
      const headingSignal = clamp(headingCount * 8 + (hasProperH1 ? 15 : 0));
      const entitySignal = clamp(brandEntities.length * 8);
      value = clamp(schemaScore * 0.4 + headingSignal * 0.3 + entitySignal * 0.3);
      computation = 'schema_score*0.4 + heading_signal*0.3 + entity_signal*0.3';
      evidence.push(
        { field: 'schema_markup.schema_score.total', value: schemaScore },
        { field: 'content_analysis.headings (total)', value: headingCount },
        { field: 'content_analysis.has_proper_h1', value: hasProperH1 },
        { field: 'brand_entities.length', value: brandEntities.length },
      );
    } else if (familyScores) {
      const schemaN = normFamily(familyScores, 'schema');
      const entityN = normFamily(familyScores, 'entity');
      value = clamp(schemaN * 0.6 + entityN * 0.4);
      computation = 'normFamily(schema)*0.6 + normFamily(entity)*0.4';
      evidence.push(
        { field: 'familyScores.schema', value: familyScores.schema },
        { field: 'familyScores.entity', value: familyScores.entity },
      );
    } else {
      const schemaBonus =
        (hasOrgSchema ? 20 : 0) + (hasFaqSchema ? 15 : 0) + clamp(schemaTypes.length * 5);
      value = clamp(schemaBonus + clamp(headingCount * 4));
      computation = 'schema_type_bonus + heading_count*4';
      evidence.push(
        { field: 'schema_markup.has_organization_schema', value: hasOrgSchema },
        { field: 'schema_markup.has_faq_schema', value: hasFaqSchema },
        { field: 'schema_markup.schema_types.length', value: schemaTypes.length },
      );
    }

    const summary = [
      schemaScore !== null ? `Schema: ${Math.round(schemaScore)}/100` : null,
      schemaTypes.length ? schemaTypes.slice(0, 3).join(', ') : null,
      brandEntities.length ? `${brandEntities.length} entities` : null,
      headingCount ? `${headingCount} headings` : null,
    ]
      .filter(Boolean)
      .join(' · ') || `Entity & heading signal: ${value}/100`;

    return { key: 'entity_heading_signals', label: 'Entity & Heading Signals', shortLabel: 'Entity Signals', value, evidence, computation, summary };
  })();

  // ── AXIS 5: Answer Stability ──────────────────────────────────────────────────
  // Contract: answer_readiness grounded finding → platform avg minus std-dev penalty
  const axis5 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch = fromGroundedFinding(gf, 'answer_readiness');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[answer_readiness].status → ${gfMatch.ref.value}`;
    } else if (platAvg !== null && platStdDev !== null && plat) {
      // Low variance = high stability. StdDev penalty: each σ costs 2.5 pts
      value = clamp(platAvg - Math.round(platStdDev * 2.5));
      computation = 'mean(ai_platform_scores) - stddev(ai_platform_scores)*2.5';
      evidence.push(
        { field: 'ai_platform_scores.chatgpt', value: plat.chatgpt },
        { field: 'ai_platform_scores.perplexity', value: plat.perplexity },
        { field: 'ai_platform_scores.google_ai', value: plat.google_ai },
        { field: 'ai_platform_scores.claude', value: plat.claude },
        { field: 'ai_platform_scores.stddev', value: Math.round(platStdDev * 10) / 10 },
      );
    } else if (structural !== null && storedAuth !== null) {
      value = clamp(structural * 0.6 + storedAuth * 0.4);
      computation = 'structural_score*0.6 + authority_score*0.4';
      evidence.push(
        { field: 'structural_score', value: structural },
        { field: 'authority_score', value: storedAuth },
      );
    } else if (familyScores) {
      const crawlN = normFamily(familyScores, 'crawlability');
      const schN = normFamily(familyScores, 'schema');
      value = clamp((crawlN + schN) / 2);
      computation = '(normFamily(crawlability) + normFamily(schema)) / 2';
      evidence.push(
        { field: 'familyScores.crawlability', value: familyScores.crawlability },
        { field: 'familyScores.schema', value: familyScores.schema },
      );
    } else {
      value = clamp(Number(analysisResult.visibility_score ?? 0));
      computation = 'visibility_score (fallback)';
      evidence.push({ field: 'visibility_score', value: ev(analysisResult.visibility_score) });
    }

    const summary = platAvg !== null && platStdDev !== null
      ? `Platform avg: ${platAvg}/100 · Variance σ=${Math.round(platStdDev)} (lower = more stable)`
      : [
          structural !== null ? `Structural: ${structural}/100` : null,
          storedAuth !== null ? `Authority: ${storedAuth}/100` : null,
        ].filter(Boolean).join(' · ') || `Answer stability: ${value}/100`;

    return { key: 'answer_stability', label: 'Answer Stability', shortLabel: 'Stability', value, evidence, computation, summary };
  })();

  // ── AXIS 6: Interpretation Drift ─────────────────────────────────────────────
  // Contract: interpretation_stability grounded finding → inverse of platform std-dev
  const axis6 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch = fromGroundedFinding(gf, 'interpretation_stability');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[interpretation_stability].status → ${gfMatch.ref.value}`;
    } else if (platStdDev !== null && plat) {
      // High std-dev = models disagree = high drift = low score
      value = clamp(100 - platStdDev * 2.5);
      computation = '100 - stddev(ai_platform_scores)*2.5';
      evidence.push(
        { field: 'ai_platform_scores.chatgpt', value: plat.chatgpt },
        { field: 'ai_platform_scores.perplexity', value: plat.perplexity },
        { field: 'ai_platform_scores.google_ai', value: plat.google_ai },
        { field: 'ai_platform_scores.claude', value: plat.claude },
        { field: 'ai_platform_scores.stddev', value: Math.round(platStdDev * 10) / 10 },
      );
    } else {
      const catG = catScore('interpretation', 'interpretation_stability');
      if (catG !== null) {
        value = catG;
        computation = 'category_grades[interpretation].score';
        evidence.push({ field: 'category_grades[interpretation].score', value: catG });
      } else if (structural !== null) {
        value = structural;
        computation = 'structural_score (fallback — coherent structure implies stable interpretation)';
        evidence.push({ field: 'structural_score', value: structural });
      } else {
        value = clamp(Number(analysisResult.visibility_score ?? 0));
        computation = 'visibility_score (fallback)';
        evidence.push({ field: 'visibility_score', value: ev(analysisResult.visibility_score) });
      }
    }

    let summary: string;
    if (platStdDev !== null && plat) {
      const vals = [plat.chatgpt, plat.perplexity, plat.google_ai, plat.claude];
      const min = Math.min(...vals), max = Math.max(...vals);
      const label = platStdDev < 10 ? 'Consistent.' : platStdDev < 25 ? 'Moderate divergence.' : 'Significant divergence.';
      summary = `Model spread: ${min}–${max}/100 (σ=${Math.round(platStdDev)}). ${label}`;
    } else {
      summary = `Interpretation stability: ${value}/100`;
    }

    return { key: 'interpretation_drift', label: 'Interpretation Drift', shortLabel: 'Drift', value, evidence, computation, summary };
  })();

  // ── AXIS 7: Substitution Risk ─────────────────────────────────────────────────
  // Contract: high citation coverage + domain breadth = low risk = higher score
  const axis7 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch = fromGroundedFinding(gf, 'freshness_maintenance');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[freshness_maintenance].status → ${gfMatch.ref.value}`;
    } else if (platAvg !== null && plat) {
      const breadthBonus = clamp(highStrengthCites * 5);
      value = clamp(platAvg * 0.85 + breadthBonus);
      computation = 'mean(ai_platform_scores)*0.85 + high_strength_citations*5';
      evidence.push(
        { field: 'ai_platform_scores.chatgpt', value: plat.chatgpt },
        { field: 'ai_platform_scores.perplexity', value: plat.perplexity },
        { field: 'ai_platform_scores.google_ai', value: plat.google_ai },
        { field: 'ai_platform_scores.claude', value: plat.claude },
        { field: 'domain_intelligence.high_strength_citation_count', value: highStrengthCites },
      );
    } else {
      const sonar =
        typeof analysisResult.sonar_score === 'number' ? analysisResult.sonar_score as number : null;
      if (sonar !== null) {
        value = clamp(100 - sonar * 100);
        computation = '100 - sonar_score*100';
        evidence.push({ field: 'sonar_score', value: sonar });
      } else if (citationDomains.length > 0) {
        value = clamp(citationDomains.length * 12 + highStrengthCites * 8);
        computation = 'citation_domains.length*12 + high_strength*8';
        evidence.push({ field: 'domain_intelligence.citation_domains.length', value: citationDomains.length });
      } else {
        value = clamp(Number(analysisResult.visibility_score ?? 0) * 0.7);
        computation = 'visibility_score*0.7 (fallback)';
        evidence.push({ field: 'visibility_score', value: ev(analysisResult.visibility_score) });
      }
    }

    const summary = [
      platAvg !== null ? `Avg citation: ${platAvg}/100` : null,
      highStrengthCites > 0 ? `${highStrengthCites} high-authority source${highStrengthCites > 1 ? 's' : ''}` : null,
      citationDomains.length > 0 ? `${citationDomains.length} citation domain${citationDomains.length > 1 ? 's' : ''}` : null,
    ].filter(Boolean).join(' · ') || `Substitution risk indicator: ${value}/100`;

    return { key: 'substitution_risk', label: 'Substitution Risk', shortLabel: 'Substitution', value, evidence, computation, summary };
  })();

  // ── AXIS 8: Topical Grounding ────────────────────────────────────────────────
  // Contract: structured_data_quality grounded finding → AVS freshness/crawlability → schema + topic breadth
  const axis8 = (() => {
    const evidence: InterpretationEvidenceRef[] = [];
    let value: number;
    let computation: string;

    const gfMatch =
      fromGroundedFinding(gf, 'structured_data_quality') ??
      fromGroundedFinding(gf, 'freshness_maintenance');
    if (gfMatch) {
      evidence.push(gfMatch.ref);
      value = gfMatch.score;
      computation = `grounded_findings[structured_data_quality].status → ${gfMatch.ref.value}`;
    } else {
      const avsFresh = fromAVSPillar(avs, 'freshness');
      if (avsFresh) {
        evidence.push(avsFresh.ref);
        const schemaBonus = schemaScore !== null ? Math.round(schemaScore * 0.3) : 0;
        value = clamp(avsFresh.score * 0.7 + schemaBonus);
        computation = 'avs.pillars.freshness.normalizedScore*0.7 + schema_score*0.3';
        if (schemaScore !== null) evidence.push({ field: 'schema_markup.schema_score.total', value: schemaScore });
      } else {
        const avsCrawl = fromAVSPillar(avs, 'crawlability');
        if (avsCrawl) {
          evidence.push(avsCrawl.ref);
          const schemaBonus = schemaScore !== null ? Math.round(schemaScore * 0.3) : 0;
          value = clamp(avsCrawl.score * 0.7 + schemaBonus);
          computation = 'avs.pillars.crawlability.normalizedScore*0.7 + schema_score*0.3';
        } else if (schemaScore !== null) {
          const topicSignal = clamp(primaryTopics.length * 6);
          value = clamp(schemaScore * 0.6 + topicSignal + (faqCount > 0 ? 10 : 0));
          computation = 'schema_score*0.6 + primary_topics.length*6 + faq_bonus';
          evidence.push(
            { field: 'schema_markup.schema_score.total', value: schemaScore },
            { field: 'domain_intelligence.primary_topics.length', value: primaryTopics.length },
          );
        } else if (familyScores) {
          const crawlN = normFamily(familyScores, 'crawlability');
          const indexN = normFamily(familyScores, 'indexability');
          value = clamp((crawlN + indexN) / 2);
          computation = '(normFamily(crawlability) + normFamily(indexability)) / 2';
          evidence.push(
            { field: 'familyScores.crawlability', value: familyScores.crawlability },
            { field: 'familyScores.indexability', value: familyScores.indexability },
          );
        } else {
          value = structural ?? clamp(Number(analysisResult.visibility_score ?? 0));
          computation = 'structural_score (fallback)';
          evidence.push({ field: 'structural_score', value: structural ?? ev(analysisResult.visibility_score) });
        }
      }
    }
    if (primaryTopics.length > 0) evidence.push({ field: 'domain_intelligence.primary_topics', value: primaryTopics.slice(0, 3).join(', ') });

    const summary = [
      avs?.pillars?.freshness?.summary ?? null,
      schemaScore !== null ? `Schema depth: ${Math.round(schemaScore)}/100` : null,
      primaryTopics.length > 0 ? `Topics: ${primaryTopics.slice(0, 3).join(', ')}` : null,
      faqCount > 0 ? `${faqCount} FAQs` : null,
    ].filter(Boolean).join(' · ') || `Topical grounding: ${value}/100`;

    return { key: 'topical_grounding', label: 'Topical Grounding', shortLabel: 'Grounding', value, evidence, computation, summary };
  })();

  // ── Assemble model ────────────────────────────────────────────────────────────
  const axes = [axis1, axis2, axis3, axis4, axis5, axis6, axis7, axis8];

  const radar: RadarAxisScore[] = axes.map(a => ({
    key: a.key,
    label: a.label,
    shortLabel: a.shortLabel,
    value: a.value,
    grade: gradeFromScore(a.value),
    failureClass: failureClass(a.value, a.label),
    evidence: a.evidence,
    computation: a.computation,
    evidenceSummary: a.summary,
  }));

  const overallScore = clamp(radar.reduce((s, r) => s + r.value, 0) / radar.length);

  return {
    audit_id: auditId,
    url,
    computed_at: new Date().toISOString(),
    schema_version: SCHEMA_VERSION,
    radar,
    overall_score: overallScore,
    overall_grade: gradeFromScore(overallScore),
    critical_count: radar.filter(r => r.grade === 'D' || r.grade === 'F').length,
  };
}
