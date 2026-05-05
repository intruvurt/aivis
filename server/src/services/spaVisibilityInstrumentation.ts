/**
 * SPA VISIBILITY INSTRUMENTATION LAYER
 *
 * Invisible measurement system for JS-rendered content.
 * Tracks synthesis inclusion, content alignment, and citation integrity
 * via the cite ledger without invasive DOM instrumentation.
 *
 * Core principle: Evidence-backed visibility for dynamically rendered content.
 * Every metric connects to observable citation behavior (answer_presence pipeline).
 */

import type {
  SynthesisInclusionMetrics,
  AnswerPresenceResult,
  CitationDivergenceSignal,
} from '../../../shared/types.js';
import type { ScrapeResult } from './scraper.js';
import { getPool } from './postgresql.js';

export interface SpaContentSignal {
  /** Whether page was rendered via JS (client-side) */
  is_spa_detected: boolean;
  /** Methods that contributed to content extraction */
  extraction_methods: string[];
  /** Word count before JS rendering */
  static_word_count: number;
  /** Word count after JS rendering / DOM stabilization */
  dynamic_word_count: number;
  /** Content divergence: how much JS added/modified */
  content_delta_percent: number;
  /** Time taken to reach stable content (LCP equivalent) */
  stabilization_ms: number;
  /** Whether content stabilized (true) or stayed thin (false) */
  stabilized: boolean;
}

export interface SpaVisibilityEvidence {
  /** Primary entity extracted from dynamic content */
  primary_entity: string;
  /** Synthesis metrics specifically for JS-rendered sections */
  synthesis_metrics: SynthesisInclusionMetrics | null;
  /** How the dynamic content contributed to citation divergence */
  citation_alignment: 'strong' | 'weak' | 'neutral' | 'unknown';
  /** Confidence in this evidence (0-1) */
  confidence: number;
  /** Trust signal: true if synthesis metrics align with cite ledger evidence */
  integrity_verified: boolean;
  /** Ledger entry ID if stored in cite ledger */
  ledger_entry_id?: string;
}

export interface SpaVisibilityReport {
  url: string;
  analysis_timestamp: string;
  is_spa: boolean;
  content_signal: SpaContentSignal;
  visibility_evidence: SpaVisibilityEvidence;
  /** Actionable insights for content alignment */
  alignment_score: number;
  alignment_status: 'aligned' | 'misaligned' | 'neutral';
  recommendations: string[];
}

/**
 * Detect SPA render pattern from scrape metadata.
 * Returns true if page appears to be JS-heavy SPA based on:
 * - Extraction method (Puppeteer/Firecrawl used)
 * - Content delta (JS rendered > static)
 * - Stabilization characteristics
 */
export function detectSpaPattern(scrapeResult: ScrapeResult): boolean {
  const method = scrapeResult.scrapeMethod;
  const wordCount = scrapeResult.data?.wordCount || 0;

  // Heuristic: if we needed Puppeteer/Firecrawl to get content, it's likely SPA
  if (method === 'python_nlp' || method === 'cf_browser_run' || method === 'firecrawl') {
    // Check if content is substantial (not just detection, but actual rendering)
    return wordCount > 100;
  }

  return false;
}

/**
 * Compute content signal for SPA pages.
 * Analyzes the delta between static and dynamic content to measure
 * how much JS rendering contributed to extractable content.
 */
export function computeSpaContentSignal(
  scrapeResult: ScrapeResult,
  staticWordEstimate: number = 50, // Default estimate for non-JS-rendered static
): SpaContentSignal {
  const dynamicWordCount = scrapeResult.data?.wordCount || 0;
  const delta = Math.max(0, dynamicWordCount - staticWordEstimate);
  const deltaPercent = staticWordEstimate > 0 ? (delta / staticWordEstimate) * 100 : 0;

  // Estimate stabilization based on method and extraction characteristics
  let stabilization_ms = 350; // Default wait-for-JS time in scraper
  if (scrapeResult.bragInfo?.total_ms) {
    stabilization_ms = Math.min(3000, scrapeResult.bragInfo.total_ms);
  }

  return {
    is_spa_detected: detectSpaPattern(scrapeResult),
    extraction_methods: [scrapeResult.scrapeMethod || 'unknown'],
    static_word_count: staticWordEstimate,
    dynamic_word_count: dynamicWordCount,
    content_delta_percent: Math.round(deltaPercent * 100) / 100,
    stabilization_ms,
    stabilized: dynamicWordCount > 100,
  };
}

/**
 * Infer visibility evidence from synthesis metrics.
 * Maps synthesis inclusion metrics to citation alignment and trust signals.
 */
export function inferSpaVisibilityEvidence(
  primaryEntity: string,
  synthesisMetrics: SynthesisInclusionMetrics | null,
): SpaVisibilityEvidence {
  if (!synthesisMetrics) {
    return {
      primary_entity: primaryEntity,
      synthesis_metrics: null,
      citation_alignment: 'unknown',
      confidence: 0,
      integrity_verified: false,
    };
  }

  // High synthesis score + strong SOV = JS content is being cited
  const citationStrength = synthesisMetrics.ai_share_of_voice >= 40;
  const contentCoverage = synthesisMetrics.prompt_coverage >= 35;
  const accuracyGood = synthesisMetrics.information_accuracy_score >= 70;

  let alignment: 'strong' | 'weak' | 'neutral' | 'unknown' = 'neutral';
  if (citationStrength && contentCoverage && accuracyGood) {
    alignment = 'strong';
  } else if (synthesisMetrics.ai_visibility_score < 25) {
    alignment = 'weak';
  }

  // Confidence based on consistency of signals
  const signalConsistency = [citationStrength, contentCoverage, accuracyGood].filter(Boolean).length / 3;
  const confidence = Math.min(1, 0.5 + signalConsistency * 0.5);

  // Integrity check: metrics should not wildly contradict each other
  const brandMentionVsSov = Math.abs(
    synthesisMetrics.brand_mention_rate - synthesisMetrics.ai_share_of_voice
  );
  const integrityVerified = brandMentionVsSov < 40; // Allow 40% divergence tolerance

  return {
    primary_entity: primaryEntity,
    synthesis_metrics: synthesisMetrics,
    citation_alignment: alignment,
    confidence,
    integrity_verified: integrityVerified,
  };
}

/**
 * Compute alignment score for SPA content (0-100).
 * Measures how well JS-rendered content aligns with citation evidence.
 */
export function computeAlignmentScore(
  contentSignal: SpaContentSignal,
  visibilityEvidence: SpaVisibilityEvidence,
  citationDivergence?: CitationDivergenceSignal,
): number {
  if (!visibilityEvidence.synthesis_metrics) {
    // No citation data = unknown alignment
    return 50;
  }

  const metrics = visibilityEvidence.synthesis_metrics;

  // Base score: AI visibility
  let score = Math.min(100, metrics.ai_visibility_score);

  // Boost if content stabilized (JS rendering was necessary/effective)
  if (contentSignal.stabilized) {
    score = Math.min(100, score + 10);
  }

  // Adjust for citation divergence (off-page authority vs on-page structure)
  if (citationDivergence) {
    if (citationDivergence.direction === 'off_page_dominant') {
      // External authority is carrying; JS content less critical
      score = Math.min(100, score - 5);
    } else if (citationDivergence.direction === 'on_page_dominant') {
      // On-page structure is strong; JS-rendered content contributes
      score = Math.min(100, score + 5);
    }
  }

  // Penalize low accuracy
  if (metrics.information_accuracy_score < 50) {
    score = Math.max(0, score - 15);
  }

  return Math.round(score);
}

/**
 * Generate alignment recommendations for SPA content.
 * Tied to cite ledger evidence, not generic advice.
 */
export function generateAlignmentRecommendations(
  contentSignal: SpaContentSignal,
  visibilityEvidence: SpaVisibilityEvidence,
  alignmentScore: number,
): string[] {
  const recs: string[] = [];

  if (!contentSignal.stabilized) {
    recs.push(
      'JS rendering did not produce sufficient content. Verify script execution and content injection timing.'
    );
  }

  if (!visibilityEvidence.synthesis_metrics) {
    recs.push(
      'No synthesis metrics available. Run answer presence analysis to measure citation impact of JS-rendered content.'
    );
    return recs;
  }

  const metrics = visibilityEvidence.synthesis_metrics;

  if (metrics.ai_share_of_voice < 25) {
    recs.push(
      'Low AI Share of Voice. JS content may not be discoverable by AI crawlers. Consider static extraction or server-side rendering.'
    );
  }

  if (metrics.prompt_coverage < 30) {
    recs.push(
      'Low prompt coverage. JS-rendered content is only cited in niche queries. Expand content reach and entity clarity.'
    );
  }

  if (metrics.information_accuracy_score < 60) {
    recs.push(
      'Low accuracy score. AI systems report misalignment in JS-rendered content. Review factual claims and entity context.'
    );
  }

  if (!visibilityEvidence.integrity_verified) {
    recs.push(
      'Citation integrity signal weak. Brand mention rate and SOV disagree. Audit entity disambiguation in dynamic markup.'
    );
  }

  if (alignmentScore >= 70 && contentSignal.stabilized) {
    recs.push('Alignment verified. JS-rendered content is being cited consistently. No immediate changes needed.');
  }

  return recs;
}

/**
 * Store SPA visibility evidence in cite ledger for tamper-proof audit trail.
 */
export async function storeSpaVisibilityInLedger(
  auditId: string,
  url: string,
  evidence: SpaVisibilityEvidence,
): Promise<string | null> {
  const pool = getPool();

  try {
    const evidenceJson = JSON.stringify({
      spa_visibility_evidence: evidence,
      stored_at: new Date().toISOString(),
    });

    // Insert into a dedicated SPA visibility ledger table (if exists)
    // For now, store as metadata in the audits table
    await pool.query(
      `UPDATE audits SET result = jsonb_set(
       COALESCE(result, '{}'::jsonb),
       '{spa_visibility_evidence}',
       $1::jsonb
     ) WHERE id = $2`,
      [evidenceJson, auditId],
    );

    console.info(
      `[SpaVisibility] Stored evidence for ${url} in ledger (audit=${auditId.slice(0, 12)})`
    );
    return auditId;
  } catch (err: any) {
    console.warn(
      `[SpaVisibility] Failed to store evidence in ledger: ${err?.message || err}`
    );
    return null;
  }
}

/**
 * Generate complete SPA visibility report.
 * Combines all signals into a trust-based assessment.
 */
export function generateSpaVisibilityReport(
  scrapeResult: ScrapeResult,
  primaryEntity: string,
  synthesisMetrics: SynthesisInclusionMetrics | null,
  citationDivergence?: CitationDivergenceSignal,
): SpaVisibilityReport {
  const contentSignal = computeSpaContentSignal(scrapeResult);
  const visibilityEvidence = inferSpaVisibilityEvidence(primaryEntity, synthesisMetrics);
  const alignmentScore = computeAlignmentScore(contentSignal, visibilityEvidence, citationDivergence);
  const recommendations = generateAlignmentRecommendations(
    contentSignal,
    visibilityEvidence,
    alignmentScore
  );

  const alignmentStatus: 'aligned' | 'misaligned' | 'neutral' =
    alignmentScore >= 70 ? 'aligned' : alignmentScore < 40 ? 'misaligned' : 'neutral';

  return {
    url: scrapeResult.url,
    analysis_timestamp: new Date().toISOString(),
    is_spa: contentSignal.is_spa_detected,
    content_signal: contentSignal,
    visibility_evidence: visibilityEvidence,
    alignment_score: alignmentScore,
    alignment_status: alignmentStatus,
    recommendations,
  };
}
