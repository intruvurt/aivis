/**
 * auditFormatter.ts — Standardized audit API response builder.
 *
 * Normalizes the internal audit result shape into a stable, versioned API
 * contract. Supports multiple output modes (full, summary, scores_only) for
 * bandwidth-conscious clients and stale-while-revalidate cache responses.
 *
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║ CAUSAL CONTEXT REQUIREMENT (Law of the Land)                            ║
 * ║                                                                          ║
 * │ Visibility scores must NEVER be bare numbers. Every response includes:  │
 * │  • evidenceGaps  — what's missing that blocks visibility                │
 * │  • activeFixes   — what improvements are in flight                      │
 * │  • blockingFactors — what prevents higher scores today                  │
 * │  • opportunityFactors — high-ROI fixes available                        │
 * │                                                                          ║
 * │ Voice-specific explanations (developer/founder/SMB/agency/freelancer)  │
 * │ contextualize the score to the reader's role & priorities.              │
 * │                                                                          ║
 * │ A bare score without BRAG interpretation is intentionally incomplete.   │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * IMPORTANT: This module must NEVER mutate the deterministic score. It is a
 * read-only presentation layer over the scored audit result.
 */

import { buildScoreAncestry, type ScoreAncestry } from './scoreAncestry.js';
import type { AuditModelProvenance } from '../config/modelPolicy.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type AudienceRole = 'developer' | 'founder' | 'small_business' | 'agency' | 'freelancer' | 'generic';

export interface CausalContext {
  evidenceGaps: string[];
  activeFixes: { name: string; status: 'in_progress' | 'completed' | 'pending' }[];
  blockingFactors: string[];
  opportunityFactors: string[];
}

export interface GeneratedFrom extends ScoreAncestry {
  // Brand for type distinction from ScoreAncestry
  readonly _generatedFromBrand: unique symbol;
}

export interface VoiceSpecificExplanation {
  role: AudienceRole;
  headline: string;
  keyInsights: string[];
  actionItems: string[];
  technicalNotes?: string;
  businessImpact?: string;
}

export interface AuditApiResponse {
  ok: boolean;
  version: string;
  cached: boolean;
  timestamp: string;
  url?: string;
  generated_from?: GeneratedFrom;
  scores?: Record<string, unknown>;
  categories?: Record<string, unknown>[];
  evidence?: Record<string, unknown>[];
  recommendations?: Record<string, unknown>[];
  causalContext?: CausalContext;
  voiceExplanations?: Partial<Record<AudienceRole, VoiceSpecificExplanation>>;
  raw?: Record<string, unknown>;
  entity_intro?: {
    text: string;
    name?: string;
    niche?: string;
    audience?: string[];
    confidence?: number;
  };
  /** Model provenance tracking for audit transparency */
  modelProvenance?: AuditModelProvenance;
}

type OutputMode = 'full' | 'summary' | 'scores_only';

const API_VERSION = '2.0';

// ── Normalization ─────────────────────────────────────────────────────────────

/**
 * Normalize a raw audit result into a canonical schema shape.
 *
 * Handles legacy shapes (pre-evidence-first, pre-category-score) and ensures
 * downstream consumers always see the same field names regardless of which
 * pipeline version produced the result.
 */
export function normalizeFinalAuditSchema(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...raw };

  // Ensure top-level score is present (may be nested under result/analysis)
  if (!('overallScore' in normalized) && !('overall_score' in normalized)) {
    const nested =
      (raw.result as Record<string, unknown>) ??
      (raw.analysis as Record<string, unknown>) ??
      {};
    const score =
      nested.overallScore ?? nested.overall_score ?? nested.score ?? null;
    if (score !== null) {
      normalized.overall_score = score;
    }
  }

  // Normalize category scores from various shapes
  if (!normalized.categories && raw.categoryScores) {
    normalized.categories = raw.categoryScores;
  }
  if (!normalized.categories && raw.category_scores) {
    normalized.categories = raw.category_scores;
  }

  // Normalize evidence entries
  if (!normalized.evidence && raw.evidenceEntries) {
    normalized.evidence = raw.evidenceEntries;
  }

  // Normalize recommendations
  if (!normalized.recommendations && raw.fixes) {
    normalized.recommendations = raw.fixes;
  }

  return normalized;
}

// ── Causal context extraction ──────────────────────────────────────────────────

/**
 * Extract causal factors (gaps, active fixes, blockers, opportunities) from
 * the audit result. Ensures scores are never bare — always contextualized.
 */
function extractCausalContext(result: Record<string, unknown>): CausalContext {
  const gaps: string[] = [];
  const fixes: { name: string; status: 'in_progress' | 'completed' | 'pending' }[] = [];
  const blockers: string[] = [];
  const opportunities: string[] = [];

  // Evidence gaps (from gapDetection or visibility analysis)
  if (Array.isArray((result.visibilityGaps as any)?.[0])) {
    gaps.push(...(result.visibilityGaps as string[]));
  }
  if (Array.isArray((result.evidenceGaps as any)?.[0])) {
    gaps.push(...(result.evidenceGaps as string[]));
  }

  // Active fixes (from citation repair or schema remediation)
  if (Array.isArray(result.activeFixes)) {
    fixes.push(
      ...(result.activeFixes as Record<string, unknown>[]).map((fix: any) => ({
        name: fix.name ?? fix.title ?? String(fix),
        status: (fix.status ?? 'pending') as 'in_progress' | 'completed' | 'pending',
      }))
    );
  }
  if (Array.isArray(result.recommendations)) {
    (result.recommendations as Record<string, unknown>[]).forEach((rec: any) => {
      if (rec.status === 'in_progress' || rec.status === 'active') {
        fixes.push({
          name: rec.name ?? rec.title ?? String(rec),
          status: 'in_progress',
        });
      }
    });
  }

  // Blocking factors (citations missing, schema gaps, authority gaps)
  if (Array.isArray(result.blockingFactors)) {
    blockers.push(...(result.blockingFactors as string[]));
  }
  if ((result.missingCitations as unknown[])?.length) {
    blockers.push(`${(result.missingCitations as unknown[]).length} critical citations missing`);
  }
  if ((result.schemaGaps as unknown[])?.length) {
    blockers.push(`${(result.schemaGaps as unknown[]).length} schema elements not found`);
  }

  // Opportunity factors (high-potential areas, low-hanging fruit)
  if (Array.isArray(result.opportunities)) {
    opportunities.push(...(result.opportunities as string[]));
  }
  if ((result.lowHangingFruit as string[])?.length) {
    opportunities.push(...(result.lowHangingFruit as string[]));
  }

  return {
    evidenceGaps: [...new Set(gaps)].slice(0, 5),
    activeFixes: fixes.slice(0, 5),
    blockingFactors: [...new Set(blockers)].slice(0, 5),
    opportunityFactors: [...new Set(opportunities)].slice(0, 5),
  };
}

// ── Voice-specific explanations ────────────────────────────────────────────────

/**
 * Generate role-specific explanations tailored to audience (developer, founder,
 * small business owner, agency, freelancer). Each voice emphasizes different
 * aspects: code/tech for developers, revenue for founders, ROI for agencies, etc.
 */
function generateVoiceExplanations(
  normalized: Record<string, unknown>,
  causalContext: CausalContext,
): Partial<Record<AudienceRole, VoiceSpecificExplanation>> {
  const score = (normalized.overall_score ?? 0) as number;
  const hasActiveFixes = causalContext.activeFixes.length > 0;
  const blockerCount = causalContext.blockingFactors.length;

  return {
    developer: {
      role: 'developer',
      headline: score < 50
        ? `Visibility issue: Missing ${blockerCount} technical signals`
        : `Good technical foundation. ${hasActiveFixes ? `${causalContext.activeFixes.length} fixes in progress.` : 'Schema optimization available.'}`,
      keyInsights: [
        `Current score: ${score}/100`,
        ...causalContext.blockingFactors.slice(0, 2),
        ...causalContext.opportunityFactors.slice(0, 2),
      ],
      actionItems: causalContext.activeFixes
        .filter(f => f.status === 'pending')
        .map(f => `Implement: ${f.name}`),
      technicalNotes: `${causalContext.evidenceGaps.length} evidence gaps identified. See schema compliance report.`,
    },

    founder: {
      role: 'founder',
      headline: score < 40
        ? `🚨 Visibility gap hurting acquisition`
        : score < 70
          ? `⚠️ Growth being left on table`
          : `✓ Strong market positioning`,
      keyInsights: [
        `Current visibility score: ${score}/100`,
        `ROI blocker: ${causalContext.blockingFactors[0] ?? 'authority gaps'}`,
        `Quick wins: ${causalContext.opportunityFactors.slice(0, 2).join(', ') || 'schema updates'}`,
      ],
      businessImpact: `Each 10-point visibility increase → ~${Math.round(score < 50 ? 15 : 8)}% more qualified inbound`,
      actionItems: hasActiveFixes
        ? [`${causalContext.activeFixes.length} fixes in progress — track completion`]
        : [`Prioritize: ${causalContext.blockingFactors[0] ?? 'visibility optimization'}`],
    },

    small_business: {
      role: 'small_business',
      headline: score < 60
        ? `Your competitors are more visible online`
        : `Good online presence. Room to strengthen.`,
      keyInsights: [
        `Visibility rank: ${Math.round(score)}%`,
        `Main issue: ${causalContext.blockingFactors[0] ?? 'incomplete online profile'}`,
        `Easy fix: ${causalContext.opportunityFactors[0] ?? 'add missing business details'}`,
      ],
      businessImpact: `Better visibility = more calls/emails/leads from local search`,
      actionItems: causalContext.activeFixes.length > 0
        ? [`Continue with: ${causalContext.activeFixes[0]?.name}`]
        : [`Start with: ${causalContext.opportunityFactors[0] ?? 'complete your business profile'}`],
    },

    agency: {
      role: 'agency',
      headline: `Client visibility audit: ${score < 50 ? 'Significant opportunity' : 'Strong baseline'} (Score: ${score}/100)`,
      keyInsights: [
        `Visibility baseline: ${score}/100`,
        `${blockerCount} blocking factors vs. competitor average of 2-3`,
        `ROI on fixes: ${causalContext.opportunityFactors.length > 0 ? 'High' : 'Moderate'}`,
      ],
      businessImpact: `Visibility improvement = ${score < 50 ? '20-30%' : '8-15%'} traffic lift typical for this baseline`,
      actionItems: [
        `Present: ${causalContext.blockingFactors.slice(0, 2).join(' + ') || 'visibility gaps'} to client`,
        `Propose: ${causalContext.activeFixes.length > 0 ? 'execute pending fixes' : 'quarterly optimization plan'}`,
      ],
    },

    freelancer: {
      role: 'freelancer',
      headline: `Portfolio visibility: ${score < 50 ? 'Needs work' : 'Looking good'}`,
      keyInsights: [
        `Current visibility: ${score}/100`,
        `Clients find you via: ${causalContext.opportunityFactors[0] ?? 'portfolio + social'}`,
        `Gap: ${causalContext.blockingFactors[0] ?? 'limited case studies'}`,
      ],
      actionItems: [
        `Add: ${causalContext.opportunityFactors[0] ?? 'case studies with results'}`,
        `Optimize: ${causalContext.blockingFactors[0] ?? 'portfolio for SEO'}`,
      ],
    },
  };
}

// ── Response builder ──────────────────────────────────────────────────────────

/**
 * Build a standardized API response from a cached or fresh audit result.
 *
 * IMPORTANT: Scores are NEVER bare. All responses include causal context
 * (evidence gaps, active fixes, blocking/opportunity factors) and can include
 * voice-specific explanations when requested.
 *
 * @param result    The audit result (from cache or fresh pipeline).
 * @param mode      Output verbosity: 'full' | 'summary' | 'scores_only'.
 * @param fromCache Whether this result came from cache.
 * @param audience  Optional: generate voice-specific explanations for role.
 */
export function buildAuditApiResponse(
  result: Record<string, unknown>,
  mode: string = 'full',
  fromCache: boolean = false,
  audience?: AudienceRole | AudienceRole[],
): AuditApiResponse {
  const outputMode = (['full', 'summary', 'scores_only'].includes(mode)
    ? mode
    : 'full') as OutputMode;

  const normalized = normalizeFinalAuditSchema(result);
  const causalContext = extractCausalContext(normalized);
  const responseTimestamp = new Date().toISOString();

  const response: AuditApiResponse = {
    ok: true,
    version: API_VERSION,
    cached: fromCache,
    timestamp: responseTimestamp,
    url: String(normalized.url || normalized.targetUrl || ''),
  };

  response.generated_from = buildScoreAncestry(normalized, responseTimestamp) as GeneratedFrom | undefined;

  // Scores ALWAYS include causal context
  response.scores = {
    overall: normalized.overall_score ?? normalized.overallScore ?? null,
    categories: normalized.categories ?? null,
  };
  response.causalContext = causalContext;

  // Generate a concise entity intro when entity discovery info is present.
  // This provides a short, user-facing paragraph (name, niche, audience, confidence)
  // which is useful to display above scores in the UI.
  const entityDiscovery = (result as any).entity_discovery || (result as any).entityDiscovery || (normalized as any).entity_discovery;
  if (entityDiscovery && typeof entityDiscovery === 'object') {
    const identity = (entityDiscovery.identityGraph || entityDiscovery.identity_graph || entityDiscovery.profile || {}) as any;
    const name = String(identity.entityName || identity.detectedEntity || '') || '';
    const niche = String(identity.niche || identity.primaryNiche || '') || '';
    const audience = Array.isArray(identity.audience || identity.targetAudience)
      ? (identity.audience || identity.targetAudience)
      : [];
    const confidence = Number(identity.confidenceScore ?? identity.entityConfidence ?? 0);
    const audienceText = Array.isArray(audience) && audience.length ? audience.slice(0, 3).join(', ') : 'a broad audience';
    const industry = String(identity.industry || '') || '';
    const introText = name
      ? `${name} is ${industry ? `a ${industry.toLowerCase()} ` : ''}${niche ? `in the “${niche}” niche ` : ''}that serves ${audienceText}. Profile confidence: ${Math.round(confidence)}%.`
      : undefined;
    if (introText) {
      response.entity_intro = {
        text: introText,
        name: name || undefined,
        niche: niche || undefined,
        audience: Array.isArray(audience) ? audience : undefined,
        confidence: Number.isFinite(confidence) ? Math.round(confidence) : undefined,
      };
    }
  }

  if (outputMode === 'scores_only') {
    return response;
  }

  // Summary adds recommendations
  response.recommendations = Array.isArray(normalized.recommendations)
    ? (normalized.recommendations as Record<string, unknown>[])
    : undefined;

  if (outputMode === 'summary') {
    // Optionally include voice explanations even in summary mode
    if (audience) {
      const roles = Array.isArray(audience) ? audience : [audience];
      const explanations = generateVoiceExplanations(normalized, causalContext);
      response.voiceExplanations = Object.fromEntries(
        roles
          .map(r => [r, explanations[r]])
          .filter(([, v]) => v !== undefined)
      ) as Partial<Record<AudienceRole, VoiceSpecificExplanation>>;
    }
    return response;
  }

  // Full mode includes everything
  response.evidence = Array.isArray(normalized.evidence)
    ? (normalized.evidence as Record<string, unknown>[])
    : undefined;

  // Generate voice explanations for all roles if requested
  if (audience) {
    const roles = Array.isArray(audience) ? audience : [audience];
    const explanations = generateVoiceExplanations(normalized, causalContext);
    response.voiceExplanations = Object.fromEntries(
      roles
        .map(r => [r, explanations[r]])
        .filter(([, v]) => v !== undefined)
    ) as Partial<Record<AudienceRole, VoiceSpecificExplanation>>;
  }

  // Include model provenance if available in the result
  const modelProvenance = (result as any).modelProvenance || (normalized as any).modelProvenance;
  if (modelProvenance && typeof modelProvenance === 'object') {
    response.modelProvenance = modelProvenance as AuditModelProvenance;
  }

  response.raw = normalized;

  return response;
}
