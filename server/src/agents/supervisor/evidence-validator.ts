/**
 * AiVIS Cite Ledger LAMs Supervisor, Evidence Validator
 *
 * BRAG-aligned evidence validation:
 *   Bold    → claim is specific enough to be falsifiable
 *   Relevant → claim relates to a real entity signal
 *   Accurate → supported by crawled / citation-engine evidence
 *   Grounded → traceable to a source (URL, snippet, engine)
 *
 * The validator does NOT call external APIs.
 * It works ONLY from already-crawled data inside InterceptionContext.
 * This is intentional, supervisor must be < 3s latency budget.
 */

import { randomUUID } from 'crypto';
import type {
  SupervisorClaim,
  EvidenceItem,
  EvidenceValidationResult,
  CrawledData,
  ClaimType,
} from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Claim Extractor, pull falsifiable claims from raw LLM text
// ─────────────────────────────────────────────────────────────────────────────

const SCORE_PATTERN = /(?:visibility|authority|clarity|coverage)\s+(?:score\s+(?:is|of|:)\s*)?(\d{1,3})/gi;
const CITATION_PATTERN = /(?:cited|mentioned|appears?|referenced?)\s+(?:by|in)\s+([\w\s.,'-]+)/gi;
const COMPARATIVE_PATTERN = /(?:outrank|ahead of|more visible than|better than|higher than)\s+([\w\s.'-]+)/gi;
const TEMPORAL_PATTERN = /(?:since|improved|increased|decreased|changed)\s+(?:in\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{4})/gi;
const ENTITY_PRESENCE_PATTERN = /(?:is\s+)?(?:cited|present|referenced|visible|mentioned)\s+(?:in|on|across)\s+([\w\s]+(?:ai|gpt|claude|gemini|perplexity|chatgpt|llm|models?)[\w\s]*)/gi;

function detectClaimType(text: string): ClaimType {
  if (SCORE_PATTERN.test(text)) return 'score';
  if (CITATION_PATTERN.test(text)) return 'citation';
  if (COMPARATIVE_PATTERN.test(text)) return 'comparative';
  if (TEMPORAL_PATTERN.test(text)) return 'temporal';
  if (ENTITY_PRESENCE_PATTERN.test(text)) return 'entity_presence';
  return 'factual';
}

export function extractClaims(
  scanId: string,
  llmOutput: string,
  models: string[],
): SupervisorClaim[] {
  const sentences = llmOutput
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20 && s.length < 500);

  const claims: SupervisorClaim[] = [];
  const sourceModel = models[0] ?? 'unknown';

  for (const sentence of sentences) {
    // Reset regex lastIndex before each test
    SCORE_PATTERN.lastIndex = 0;
    CITATION_PATTERN.lastIndex = 0;
    COMPARATIVE_PATTERN.lastIndex = 0;
    TEMPORAL_PATTERN.lastIndex = 0;
    ENTITY_PRESENCE_PATTERN.lastIndex = 0;

    const isAssertive =
      SCORE_PATTERN.test(sentence) ||
      CITATION_PATTERN.test(sentence) ||
      COMPARATIVE_PATTERN.test(sentence) ||
      TEMPORAL_PATTERN.test(sentence) ||
      ENTITY_PRESENCE_PATTERN.test(sentence);

    if (!isAssertive) continue;

    const claimType = detectClaimType(sentence);
    claims.push({
      id: randomUUID(),
      scanId,
      claimText: sentence,
      claimType,
      sourceModel,
      confidence: 0.8, // default, adjusted downward by validator
      evidenceRequired: true,
      extractedAt: new Date().toISOString(),
    });
  }

  return claims;
}

// ─────────────────────────────────────────────────────────────────────────────
// Evidence Matcher, score how well crawled data supports a claim
// ─────────────────────────────────────────────────────────────────────────────

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 3),
  );
}

function overlapScore(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let matches = 0;
  for (const token of a) {
    if (b.has(token)) matches++;
  }
  return matches / Math.max(a.size, b.size);
}

function scoreEvidenceItem(claim: SupervisorClaim, item: EvidenceItem): number {
  const claimTokens = tokenize(claim.claimText);
  const snippetTokens = tokenize(item.snippet);
  const base = overlapScore(claimTokens, snippetTokens);

  // Boost for citation claims that have URL evidence
  const urlBoost = claim.claimType === 'citation' && item.sourceType === 'citation_engine' ? 0.2 : 0;
  // Boost for score claims backed by direct crawl
  const scoreBoost = claim.claimType === 'score' && item.sourceType === 'web_crawl' ? 0.1 : 0;

  return Math.min(1, base + urlBoost + scoreBoost);
}

// ─────────────────────────────────────────────────────────────────────────────
// BRAG Evidence Validation, main export
// ─────────────────────────────────────────────────────────────────────────────

export function validateEvidence(
  claims: SupervisorClaim[],
  crawledData: CrawledData,
): EvidenceValidationResult[] {
  // Build evidence pool from all crawled sources
  const evidencePool: EvidenceItem[] = [
    // Page content as web_crawl evidence
    {
      url: '',
      snippet: `${crawledData.metaDescription} ${crawledData.pageText}`.slice(0, 2000),
      sourceType: 'web_crawl',
      relevanceScore: 0,
    },
    // Citation engine results
    ...crawledData.citations.map((c) => ({
      url: c.url,
      snippet: c.snippet,
      sourceType: 'citation_engine' as const,
      relevanceScore: 0,
    })),
    // Mention tracker sources as contextual evidence
    ...(crawledData.mentionSources ?? []).map((src) => ({
      url: src,
      snippet: src,
      sourceType: 'mention_tracker' as const,
      relevanceScore: 0,
    })),
  ];

  return claims.map((claim): EvidenceValidationResult => {
    // Score every evidence item against this claim
    const scoredItems = evidencePool.map((item) => ({
      ...item,
      relevanceScore: scoreEvidenceItem(claim, item),
    }));

    // Keep items with meaningful relevance (threshold 0.15)
    const relevantItems = scoredItems
      .filter((i) => i.relevanceScore >= 0.15)
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, 5);

    const topScore = relevantItems[0]?.relevanceScore ?? 0;
    const isSupported = topScore >= 0.25;

    // Adjusted confidence: model confidence ↓ if evidence is thin
    const evidenceFactor = Math.max(0, Math.min(1, topScore * 2));
    const confidenceAdjusted = Math.round(claim.confidence * evidenceFactor * 100) / 100;

    let gapReason: string | undefined;
    if (!isSupported) {
      const reasons: Record<ClaimType, string> = {
        citation: 'No citation engine result corroborates this source reference',
        score: 'Numeric score not traceable to any crawled data signal',
        entity_presence: 'Entity presence in AI answers not confirmed by citation tests',
        comparative: 'Comparative ranking not supported by parallel citation evidence',
        temporal: 'Temporal improvement claim lacks dated evidence in crawled data',
        factual: 'Claim not grounded in any retrieved evidence item',
      };
      gapReason = reasons[claim.claimType];
    }

    return {
      claimId: claim.id,
      isSupported,
      confidenceAdjusted,
      evidenceItems: relevantItems,
      gapReason,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Summary helper
// ─────────────────────────────────────────────────────────────────────────────

export function countEvidenceGaps(results: EvidenceValidationResult[]): number {
  return results.filter((r) => !r.isSupported).length;
}

