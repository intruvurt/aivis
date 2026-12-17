/**
 * Deterministic Grounded Finding Generator
 *
 * Produces per-dimension, value-bearing findings built ENTIRELY from the
 * target's real extracted evidence. Every clause is interpolated from the
 * scrape (host, schema @types, title text, blocked crawler names, llms/ai.txt/
 * content-signals state), so a finding is structurally incapable of describing
 * AiVIS when the target is some other site — it can only describe the bytes we
 * actually fetched.
 *
 * This is the PRIMARY user-facing narrative source. It is fully deterministic
 * (identical evidence → identical findings) and contains no model output.
 *
 * Reuses the canonical category map from scoringEngine.ts so findings never
 * drift from the score.
 */

import type {
  SSFREvidenceItem,
  ScoringCategory,
  SSFREvidenceStatus,
} from '@aivis/shared-types';
import {
  CATEGORY_EVIDENCE_KEYS,
  CATEGORY_DISPLAY_NAMES,
  CORE_CATEGORY_WEIGHTS,
} from '../../scoringEngine.js';
import { deriveConfidenceBand } from './groundingValidator.js';

export interface GroundedFinding {
  dimension: ScoringCategory;
  dimensionLabel: string;
  weight: number;
  status: 'present' | 'partial' | 'missing';
  /** Specific, value-bearing, target-grounded sentence. */
  statement: string;
  /** Evidence keys that anchor this finding (must exist in this run). */
  evidenceKeys: string[];
  /** Real extracted values, for the UI/expandable detail + validation. */
  values: Record<string, unknown>;
  /**
   * Per-key evidence statuses, captured at generation time so the public
   * page (and downstream validators) can derive per-finding confidence
   * without re-running the scrape. Keyed by evidence_key. Optional for
   * backward compatibility with tests that construct GroundedFinding
   * objects manually.
   */
  evidenceStatuses?: Record<string, SSFREvidenceStatus>;
  /**
   * Deterministic impact statement derived from weight + status. Examples
   * (for a 14-weight dimension with status='missing'):
   *   "High citation dimension missing — strongly reduces AI citation
   *    probability for this surface."
   * Optional; populated by generateGroundedFindings.
   */
  impact?: string;
  /**
   * Deterministic recommendation derived from the gaps array. When the
   * finding has no gaps, this field is undefined (no action required).
   * Optional; populated by generateGroundedFindings.
   */
  recommendation?: string;
  /**
   * Three-value confidence band derived from per-key statuses. Maps the
   * per-finding derivation defined in groundingValidator.ts:
   *   - 'high':   all evidence keys present, ≥2 keys
   *   - 'medium': ≥1 key present, no key missing
   *   - 'low':    any key missing, or only 1 evidence key total
   * Optional; populated by generateGroundedFindings.
   */
  confidence_band?: 'high' | 'medium' | 'low';
}

const WEIGHT_BY_CATEGORY = new Map<ScoringCategory, number>(
  CORE_CATEGORY_WEIGHTS.map(([cat, w]) => [cat, Math.round(w * 100)]),
);

/**
 * Display-only evidence keys surfaced in a dimension's finding but NOT part of
 * the scored CATEGORY_EVIDENCE_KEYS. Keeps the deterministic score unchanged
 * while still reporting newly-added checks (ai.txt, content-signals) to the user.
 */
const FINDING_EXTRA_KEYS: Partial<Record<ScoringCategory, string[]>> = {
  // Attach AI policy and content-signals to content depth findings for visibility
  content_depth: ['ai_txt', 'content_signals'],
  // Cloudflare Markdown for Agents impacts crawlability and ai consumption
  crawlability_bot_access: ['cf_markdown_agents'],
};

/**
 * Per-finding impact statement derived deterministically from the canonical
 * weight band (CORE_CATEGORY_WEIGHTS) and the finding's status. No LLM, no
 * invented business copy. The template is intentionally narrow so a finding
 * is structurally incapable of describing content that wasn't measured.
 */
function deriveImpact(
  dimensionLabel: string,
  weight: number,
  status: GroundedFinding['status'],
): string {
  // Weight band aligns with the avs-v3 public scoring model (sum = 100).
  const weightBand: 'high' | 'medium' | 'low' =
    weight >= 14 ? 'high' : weight >= 10 ? 'medium' : 'low';

  if (status === 'present') {
    return weightBand === 'high'
      ? `Major ${dimensionLabel.toLowerCase()} dimension is in place; consolidation, not correction, is the leverage.`
      : `${dimensionLabel} is present; refinement at the edge is the remaining leverage.`;
  }

  if (status === 'missing') {
    return weightBand === 'high'
      ? `${dimensionLabel} is missing in a high-weight dimension — this directly suppresses AI citation probability.`
      : `${dimensionLabel} is absent; closing this gap is necessary before citation probability can improve.`;
  }

  // status === 'partial'
  return weightBand === 'high'
    ? `${dimensionLabel} is partially present in a high-weight dimension — high-leverage to complete.`
    : `${dimensionLabel} is partially present; closing the gap is incremental, not blocking.`;
}

/**
 * Per-finding recommendation derived from the gaps array captured during
 * generation. When the finding has no gaps, returns undefined (no action
 * required). Recommendation text is the first gap clause phrased as a
 * directive, prefixed with the dimension label for context.
 */
function deriveRecommendation(
  dimensionLabel: string,
  gaps: string[],
  status: GroundedFinding['status'],
): string | undefined {
  if (gaps.length === 0 || status === 'present') return undefined;
  // Use the first gap clause as the actionable directive. Strip any trailing
  // period for consistency; the template supplies punctuation.
  const firstGap = gaps[0].replace(/\.\s*$/, '').trim();
  return `${dimensionLabel}: ${firstGap}.`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function isPresent(s: SSFREvidenceStatus): boolean {
  return s === 'present';
}

/**
 * Per-key clause builder. Returns a short, real-value-bearing phrase, or null
 * if the key is unknown. Splits into "have" (positive) and "gap" (missing)
 * so the category sentence can read naturally.
 */
function describeKey(
  item: SSFREvidenceItem,
): { have?: string; gap?: string } {
  const v = item.value;
  const ok = isPresent(item.status);

  switch (item.evidence_key) {
    case 'json_ld_schemas': {
      const types = asArray(v).map(String).filter(Boolean);
      return types.length
        ? { have: `${types.length} JSON-LD type${types.length === 1 ? '' : 's'} (${types.slice(0, 6).join(', ')})` }
        : { gap: 'no JSON-LD structured data' };
    }
    case 'organization_schema':
      return ok ? { have: 'Organization/LocalBusiness schema' } : { gap: 'no Organization schema (entity resolution signals missing)' };
    case 'same_as_links': {
      const links = asArray(v).map(String);
      return links.length
        ? { have: `${links.length} sameAs entity link${links.length === 1 ? '' : 's'}` }
        : { gap: 'no sameAs entity links' };
    }
    case 'author_entity':
      return ok ? { have: 'author/Person entity' } : { gap: 'no author entity' };
    case 'faq_schema':
      return ok ? { have: 'FAQPage schema' } : { gap: 'no FAQ schema' };
    case 'schema_depth':
      return ok ? {} : { gap: 'shallow schema graph (no @id/relationship depth)' };
    case 'title_tag':
      return typeof v === 'string' && v.trim()
        ? { have: `title "${v.trim().slice(0, 70)}"` }
        : { gap: 'no <title>' };
    case 'meta_description':
      return typeof v === 'string' && v.trim()
        ? (ok ? { have: 'a meta description' } : { gap: 'a weak meta description (length out of 50–160)' })
        : { gap: 'no meta description' };
    case 'og_tags': {
      const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
      const missing = ['title', 'description', 'image'].filter((k) => !o[k]);
      return missing.length ? { gap: `incomplete Open Graph (missing og:${missing.join(', og:')})` } : { have: 'complete Open Graph tags' };
    }
    case 'twitter_card':
      return ok ? {} : { gap: 'no Twitter card' };
    case 'lang_attribute':
      return ok ? {} : { gap: 'no <html lang>' };
    case 'h1_heading': {
      const h1s = asArray(v);
      if (h1s.length === 1) return { have: 'a single H1' };
      if (h1s.length === 0) return { gap: 'no H1' };
      return { gap: `${h1s.length} H1 tags (should be 1)` };
    }
    case 'heading_hierarchy': {
      const o = (v && typeof v === 'object' ? v : {}) as { h1?: number; h2?: number; h3?: number };
      return ok ? { have: `heading outline (H1×${o.h1 ?? 0}, H2×${o.h2 ?? 0}, H3×${o.h3 ?? 0})` } : { gap: 'thin heading hierarchy' };
    }
    case 'robots_txt':
      return ok ? { have: 'a robots.txt' } : { gap: 'no robots.txt' };
    case 'ai_crawler_access': {
      const access = (v && typeof v === 'object' ? v : {}) as Record<string, boolean>;
      const blocked = Object.entries(access).filter(([, allowed]) => allowed === false).map(([name]) => name);
      if (Object.keys(access).length === 0) return { gap: 'AI crawler access undetermined (no robots rules)' };
      return blocked.length
        ? { gap: `blocks ${blocked.length} AI crawler${blocked.length === 1 ? '' : 's'} (${blocked.slice(0, 6).join(', ')})` }
        : { have: 'all major AI crawlers allowed' };
    }
    case 'llms_txt':
      return ok ? { have: 'an llms.txt' } : { gap: 'no llms.txt' };
    case 'ai_txt': {
      if (!ok) return { gap: 'no ai.txt AI-usage policy' };
      const p = (v && typeof v === 'object' ? v : {}) as { aiTraining?: string };
      return { have: p.aiTraining ? `an ai.txt (AI-training: ${p.aiTraining})` : 'an ai.txt policy' };
    }
    case 'content_signals': {
      if (!ok) return { gap: 'no content-signals.txt declaration' };
      const s = (v && typeof v === 'object' ? v : {}) as { search?: string; aiInput?: string; aiTrain?: string };
      const parts = [s.search && `search=${s.search}`, s.aiInput && `ai-input=${s.aiInput}`, s.aiTrain && `ai-train=${s.aiTrain}`].filter(Boolean);
      return { have: `content-signals (${parts.join(', ') || 'declared'})` };
    }
    case 'cf_markdown_agents': {
      if (!ok) return { gap: 'Cloudflare Markdown for Agents not enabled (edge HTML→Markdown conversion unavailable)' };
      const cf = (v && typeof v === 'object' ? v : {}) as { contentSignal?: string; aiTrain?: string; aiInput?: string; markdownTokens?: number; jsonLdPreserved?: boolean };
      const parts: string[] = [];
      if (cf.aiTrain) parts.push(`ai-train=${cf.aiTrain}`);
      if (cf.aiInput) parts.push(`ai-input=${cf.aiInput}`);
      if (cf.markdownTokens) parts.push(`${cf.markdownTokens} tokens`);
      if (cf.jsonLdPreserved) parts.push('JSON-LD preserved');
      return { have: `Cloudflare Markdown for Agents enabled${parts.length ? ` (${parts.join(', ')})` : ''}` };
    }
    case 'sitemap':
      return ok ? { have: 'a sitemap' } : { gap: 'no sitemap' };
    case 'canonical_url':
      return ok ? { have: 'a canonical URL' } : { gap: 'no canonical URL' };
    case 'performance':
      return ok ? {} : { gap: 'weak performance signals' };
    case 'internal_links':
      return ok ? {} : { gap: 'sparse internal linking' };
    case 'word_count':
      return typeof v === 'number' && v > 0
        ? (ok ? { have: `${v} words of body content` } : { gap: `thin content (${v} words)` })
        : { gap: 'no crawlable body text' };
    case 'question_headings':
      return ok ? { have: 'question-style headings' } : {};
    case 'tldr_block':
      return ok ? { have: 'a TL;DR/answer block' } : { gap: 'no TL;DR/answer block' };
    case 'external_links':
      return ok ? {} : { gap: 'no outbound citations' };
    case 'image_alt_coverage': {
      // No images is not an alt-text problem (rule R04 passes it); reporting
      // "low alt-text coverage" next to "no images" contradicted itself
      // (appscout.co, 17 Dec 2026).
      const total = Number((v as { total?: number } | null)?.total ?? 0);
      if (total === 0) return {};
      return ok ? {} : { gap: 'low image alt-text coverage' };
    }
    case 'link_diversity':
      return ok ? {} : { gap: 'low link diversity' };
    default:
      return {};
  }
}

/**
 * Generate one grounded finding per CITE LEDGER dimension from the target's
 * real evidence. Findings whose category has no evidence in this run are
 * skipped (never fabricated).
 */
export function generateGroundedFindings(
  targetUrl: string,
  evidence: SSFREvidenceItem[],
): GroundedFinding[] {
  const host = hostOf(targetUrl);
  const byKey = new Map<string, SSFREvidenceItem>();
  for (const item of evidence) {
    // Keep the highest-signal item per key (present > partial > others).
    const existing = byKey.get(item.evidence_key);
    if (!existing || isPresent(item.status)) byKey.set(item.evidence_key, item);
  }

  const findings: GroundedFinding[] = [];

  for (const [dimension, keys] of Object.entries(CATEGORY_EVIDENCE_KEYS) as [ScoringCategory, string[]][]) {
    // Scored items drive status (parity with the deterministic score); extra
    // items are display-only (e.g. ai.txt/content-signals) and never affect status.
    const scoredItems = keys.map((k) => byKey.get(k)).filter((i): i is SSFREvidenceItem => Boolean(i));
    const extraItems = (FINDING_EXTRA_KEYS[dimension] ?? [])
      .map((k) => byKey.get(k))
      .filter((i): i is SSFREvidenceItem => Boolean(i));
    // A key can be both scored and display-only for a dimension; list it once
    // (cf_markdown_agents printed its gap twice in one finding, 16 Dec 2026).
    const scoredKeys = new Set(scoredItems.map((i) => i.evidence_key));
    const items = [...scoredItems, ...extraItems.filter((i) => !scoredKeys.has(i.evidence_key))];
    if (items.length === 0) continue; // never invent a finding without evidence

    const have: string[] = [];
    const gaps: string[] = [];
    const values: Record<string, unknown> = {};
    const evidenceKeys: string[] = [];
    const evidenceStatuses: Record<string, SSFREvidenceStatus> = {};

    for (const item of items) {
      evidenceKeys.push(item.evidence_key);
      values[item.evidence_key] = item.value;
      evidenceStatuses[item.evidence_key] = item.status;
      const { have: h, gap } = describeKey(item);
      if (h && !have.includes(h)) have.push(h);
      if (gap && !gaps.includes(gap)) gaps.push(gap);
    }

    const statusBasis = scoredItems.length ? scoredItems : items;
    const presentCount = statusBasis.filter((i) => isPresent(i.status)).length;
    const status: GroundedFinding['status'] =
      presentCount === statusBasis.length ? 'present' : presentCount === 0 ? 'missing' : 'partial';

    const label = CATEGORY_DISPLAY_NAMES[dimension];
    // "Exposes no signals" is only true when no scored check passed. A
    // dimension scoring 63-100 said it on appscout.co (17 Dec 2026) because
    // its passing checks have no positive phrase.
    const haveClause = have.length
      ? `${host} has ${have.join(', ')}`
      : presentCount > 0
        ? `${host} passes ${presentCount} of ${statusBasis.length} checks for this dimension`
        : `${host} exposes no signals for this dimension`;
    const gapClause = gaps.length ? `. Gaps: ${gaps.join('; ')}.` : '.';
    const statement = `${label}, ${haveClause}${gapClause}`;

    // Stage 3: derive per-finding impact + recommendation + confidence_band
    // deterministically from the same evidence array we just enumerated.
    // No LLM, no fabricated copy — these fields are templates over data
    // already in scope. Confidence derivation lives in groundingValidator.ts
    // so the validation gate owns the definition; the result is cached on
    // the finding for downstream consumers.
    const weight = WEIGHT_BY_CATEGORY.get(dimension) ?? 0;
    const impact = deriveImpact(label, weight, status);
    const recommendation = deriveRecommendation(label, gaps, status);
    const confidence_band = deriveConfidenceBand(evidenceStatuses, evidenceKeys);

    findings.push({
      dimension,
      dimensionLabel: label,
      weight,
      status,
      statement,
      evidenceKeys,
      values,
      evidenceStatuses,
      impact,
      recommendation,
      confidence_band,
    });
  }

  // Highest-weight, most-broken dimensions first (actionability ordering).
  findings.sort((a, b) => {
    const sev = (f: GroundedFinding) => (f.status === 'missing' ? 2 : f.status === 'partial' ? 1 : 0);
    return sev(b) - sev(a) || b.weight - a.weight;
  });

  return findings;
}
