import { extractJsonValue } from '../lib/jsonUtils.js';
import {
  callAIProvider,
  ALIGNMENT_PRIMARY,
  FREE_PROVIDERS,
  getObserverNonOpenRouterFallbacks,
} from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';
import { buildEntityProfile } from './entityProfile.js';
import { enrichPromptIntelligenceWithWebSearch } from './webSearchEnrichment.js';
import { enrichWithGscQueries, type GscQueryEnrichment } from './gscQueryEnrichment.js';
import { buildCitationFallbackQueries } from './systemGeneratedQueries.js';
import type { CanonicalIntent } from '@aivis/shared-types';
import { resolveIntent } from '@aivis/shared-types';

export interface QueryWithIntent {
  query: string;
  /** Canonical intent — every value must be a CanonicalIntent. Use resolveIntent() for legacy values. */
  intent: CanonicalIntent;
}

/**
 * A natural, UNKNOWN-BRAND query generated for citation testing.
 * The audited brand is never mentioned; capabilities are translated into
 * buyer pain, desired outcomes, decision criteria, and category language.
 */
export type GeneratedQueryIntent =
  | 'problem'
  | 'desired_outcome'
  | 'evaluation'
  | 'recommendation'
  | 'comparison'
  | 'alternative';

export interface GeneratedQuery {
  text: string;
  intent: GeneratedQueryIntent;
  source: 'generated';
  brandMentionAllowed: false;
  entityLeakCheck: 'passed' | 'failed';
  confidence: number;
  rationale: string;
}

/** Map GeneratedQueryIntent to CanonicalIntent for pipeline consumption. */
export function toCanonicalIntent(intent: GeneratedQueryIntent): CanonicalIntent {
  return resolveIntent(intent);
}

export interface UnknownBrandQueryResult {
  queries: GeneratedQuery[];
  industry: string;
  topics: string[];
  generatingModel?: string;
  fallback?: boolean;
}

export interface GeneratedQueries {
  queries: string[];
  queriesWithIntent?: QueryWithIntent[];
  industry: string;
  topics: string[];
  fallback?: boolean;
  generatingModel?: string;
  /** GSC-verified queries that seeded this result, if GSC was connected */
  gscVerified?: string[];
  /** Gap queries: high-impression / low-CTR terms from GSC, entity visible but not cited */
  gscGaps?: string[];
  /** Competitor pages surfaced by the web-search enrichment plugin, feed into citation parity audit */
  competitorPages?: string[];
  /** Citation patterns (e.g. topic-framing strings) observed in competitor AI answers */
  citationPatterns?: string[];
}

/**
 * Detect if a page is a product/SaaS homepage vs. content/blog vs. new/low-trust brand.
 * Used to route to category-leader queries preferentially and deprioritize legitimacy checks.
 */
function detectPageType(input: {
  title?: string;
  description?: string;
  faqCount?: number;
  contentHighlights?: Array<{ found?: string; note?: string; area?: string }>;
  webVitalsScore?: number;
}): { pageType: 'saas_homepage' | 'content_page' | 'low_trust'; productCategory?: string } {
  const title = (input.title || '').toLowerCase();
  const description = (input.description || '').toLowerCase();
  const faqSignal = (input.faqCount || 0) > 0;
  const contentHighlightCount = (input.contentHighlights || []).length;
  const webVitalsScore = input.webVitalsScore || 0;

  // SaaS homepage signals: "X helps [you/teams/engineers] [achieve outcome]", FAQ, multiple highlights, good vitals
  const saasPatterns = [
    /helps\s+(you|teams?|companies?|developers?|engineers?|businesses?|users?)\s+/,
    /platform\s+for\s+(building|creating|managing|analyzing|monitoring)/,
    /the\s+(best|top|leading)\s+\w+\s+(for|platform|tool)/,
  ];
  const matchesSaasPattern = saasPatterns.some(p => p.test(title) || p.test(description));
  const hasSaasSignals = matchesSaasPattern && faqSignal && contentHighlightCount >= 3;

  if (hasSaasSignals && webVitalsScore >= 50) {
    // Extract product category from title/description keywords
    const categoryMatch = description.match(/\b(seo|analytics|marketing|crm|billing|database|auth|devops|monitoring|testing|security|api|cms|ecommerce|saas|accounting|hr|project\s+management|collaboration|communication|design|video|streaming|ai|machine\s+learning|data|cloud|serverless|containerization)\b/);
    return {
      pageType: 'saas_homepage',
      productCategory: categoryMatch ? categoryMatch[1] : undefined,
    };
  }

  // Low trust signals: no FAQ, few highlights, poor vitals
  if (!faqSignal && contentHighlightCount < 2 && webVitalsScore < 50) {
    return { pageType: 'low_trust' };
  }

  return { pageType: 'content_page' };
}

/**
 * Generate relevant search queries based on website content
 * These queries will be used to test AI platform citations
 */
/** Listed OpenRouter models (catalog checked 15 Dec 2026) tried after the primary. */
export const QUERY_GEN_PAID_FALLBACKS = ['openai/gpt-4o-mini', 'deepseek/deepseek-v4-flash', 'google/gemini-3.1-flash-lite'] as const;

export async function generateQueries(
  url: string,
  content: {
    title?: string;
    description?: string;
    keywords?: string[];
    topics?: string[];
    brandName?: string;
    entities?: string[];
    contentHighlights?: Array<{ found?: string; note?: string; area?: string }>;
    recommendations?: Array<{ title?: string; category?: string }>;
    keywordIntelligence?: Array<{ keyword?: string; intent?: string }>;
    faqCount?: number;
    podcastCount?: number;
    webVitalsScore?: number;
  },
  count: number = 50,
  apiKey: string,
  /** If provided, GSC query data for this user is pulled as a deterministic prefill layer */
  userId?: string,
): Promise<GeneratedQueries> {
  const rawBrandName = content.brandName || extractBrandFromUrl(url);
  // Resolve canonical entity so all downstream query text uses the same brand form
  const { resolveEntity: resolveEnt, normalizeBrandInText: normBrand } = await import('./entityResolver.js');
  const canonicalEntity = resolveEnt({ inputBrand: rawBrandName, domain: extractBrandFromUrl(url) });
  const brandName = canonicalEntity.canonicalProduct;
  const topics = content.topics || content.keywords || [];
  const entities = Array.isArray(content.entities) ? content.entities.filter(Boolean).slice(0, 6) : [];
  const quotableHighlights = Array.isArray(content.contentHighlights)
    ? content.contentHighlights
      .map((item) => String(item?.found || item?.note || '').replace(/\s+/g, ' ').trim())
      .filter((item) => item.length >= 18 && item.length <= 140)
      .slice(0, 5)
    : [];
  const recommendationThemes = Array.isArray(content.recommendations)
    ? content.recommendations.map((item) => String(item?.title || item?.category || '').trim()).filter(Boolean).slice(0, 5)
    : [];
  const keywordIntelligence = Array.isArray(content.keywordIntelligence)
    ? content.keywordIntelligence.map((item) => String(item?.keyword || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  // ── GSC deterministic prefill ─────────────────────────────────────────────
  // Pull real search queries from GSC before touching the AI chain.
  // These are verified signals: the entity already ranks/appears for them.
  // Gap queries expose where it appears but doesn't convert, prime citation gaps.
  let gscEnrichment: GscQueryEnrichment | null = null;
  if (userId) {
    gscEnrichment = await enrichWithGscQueries({ userId, url, brandName }).catch((err: unknown) => {
      console.warn('[QueryGenerator] GSC prefill failed (non-fatal):', (err as any)?.message || err);
      return null;
    });
    if (gscEnrichment?.meta.source === 'live_gsc') {
      console.log(
        `[QueryGenerator] GSC prefill: ${gscEnrichment.verifiedQueries.length} verified, ` +
        `${gscEnrichment.naturalLanguageExpansions.length} NL expansions, ` +
        `${gscEnrichment.gapQueries.length} gap queries from ${gscEnrichment.meta.siteUrl}`,
      );
    }
  }

  // Seed the prompt context with GSC-verified queries so the AI produces tighter,
  // evidence-anchored variants rather than inferring from page copy alone.
  const gscSeedQueries = gscEnrichment
    ? [
      ...gscEnrichment.verifiedQueries.slice(0, 12),
      ...gscEnrichment.naturalLanguageExpansions.slice(0, 8),
    ]
    : [];

  // Detect page type to route query strategy
  const { pageType, productCategory } = detectPageType({
    title: content.title,
    description: content.description,
    faqCount: content.faqCount,
    contentHighlights: content.contentHighlights,
    webVitalsScore: content.webVitalsScore,
  });

  // Entity profile bridge: reason from the entity's own copy (title, meta
  // description, known topics/keywords/entities) + the /about page to derive the
  // real niche and ranked topic phrases. Deterministic, bounded, non-fatal, so
  // the 8-group pack is grounded in the actual entity profile rather than raw
  // headings, even when AI providers are down.
  const entityProfile = await buildEntityProfile({
    url,
    title: content.title,
    metaDescription: content.description,
    seedTopics: [...topics, ...keywordIntelligence, ...entities],
  }).catch((err: unknown) => {
    console.warn('[QueryGenerator] Entity profile failed (non-fatal):', (err as any)?.message || err);
    return { niche: undefined, topics: [] as string[], description: content.description };
  });

  // Merge derived topics ahead of the raw inputs, and surface the niche as a
  // leading topic seed (the query_pack prompt has no dedicated niche field).
  const groundedTopics = Array.from(
    new Set(
      [
        ...(productCategory ? [productCategory] : []),
        // deriveNiche joins its top two topics with ", "; keep them as two
        // topics so templates never read "other a, b options".
        ...(entityProfile.niche ? entityProfile.niche.split(/\s*,\s*/) : []),
        ...entityProfile.topics,
        ...topics,
      ]
        .map((t) => String(t || '').trim())
        .filter(Boolean),
    ),
  ).slice(0, 12);

  const promptConfig = renderPrompt('citations.query_pack', {
    count,
    brandName,
    url,
    title: content.title || 'N/A',
    description: content.description || entityProfile.description || 'N/A',
    topics: groundedTopics.length > 0 ? groundedTopics : topics,
    entities,
    keywordIntelligence,
    quotableHighlights,
    recommendationThemes,
    faqCount: content.faqCount || 0,
    podcastCount: content.podcastCount || 0,
    webVitalsScore: content.webVitalsScore || 0,
    gscSeedQueries,
    pageType,
    productCategory,
  });

  // Primary: use ALIGNMENT_PRIMARY (Claude Sonnet 4.5), reliable JSON output
  // Secondary: listed paid models (query generation is a Starter+ feature),
  // then FREE_PROVIDERS, then non-OpenRouter fallbacks, then templates. Until
  // 15 Dec 2026 the only fallbacks here were four retired :free models, so one
  // primary failure went straight to templates.
  const modelsToTry = [
    { provider: ALIGNMENT_PRIMARY.provider, model: ALIGNMENT_PRIMARY.model, endpoint: ALIGNMENT_PRIMARY.endpoint },
    ...QUERY_GEN_PAID_FALLBACKS.map((model) => ({
      provider: 'openrouter' as const,
      model,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    })),
    ...FREE_PROVIDERS.slice(0, 4).map((p) => ({ provider: p.provider, model: p.model, endpoint: p.endpoint })),
    ...getObserverNonOpenRouterFallbacks().map((p) => ({ provider: p.provider, model: p.model, endpoint: p.endpoint })),
  ];

  for (const { provider, model, endpoint } of modelsToTry) {
    try {
      const response = await callAIProvider({
        provider,
        model,
        prompt: promptConfig.prompt,
        apiKey,
        endpoint,
        opts: { max_tokens: 800 },
      });

      if (!response) continue;

      // Clean and parse JSON
      const parsed = extractJsonValue<any>(response);
      if (!parsed || typeof parsed !== 'object') {
        console.warn(`[QueryGen] ${model} returned no parseable JSON; trying next model`);
        continue;
      }

      if (!Array.isArray(parsed.queries) || parsed.queries.length === 0) continue;

      // Support new {query, intent} format and legacy string[] format
      const parsedWithIntent: QueryWithIntent[] = parsed.queries.map((q: unknown) => {
        let queryText = '';
        let queryIntent = 'product';

        if (q && typeof q === 'object' && 'query' in q) {
          queryText = String((q as any).query || '').trim();
          queryIntent = String((q as any).intent || 'product');
        } else {
          queryText = String(q || '').trim();
        }

        // Normalize all broken brand aliases using canonical entity resolver
        queryText = normBrand(queryText, canonicalEntity);

        return { query: queryText, intent: resolveIntent(queryIntent) };
      }).filter((q: QueryWithIntent) => q.query.length > 0);

      function escapeForRegex(str: string): string {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }

      // Optional web-search enrichment layer, never used as deterministic scoring truth.
      const enrichment = await enrichPromptIntelligenceWithWebSearch({
        brandName,
        url,
        topics,
        count: Math.min(count, 20),
      }).catch(() => null);

      // Merge priority order:
      // 1. GSC verified queries (real traffic, highest signal)
      // 2. GSC NL expansions (question-form variants of real queries)
      // 3. AI-generated queries with intent labels
      // 4. GSC gap queries (high-impression / low-CTR, citation opportunities)
      // 5. Web search enrichment (external signal)
      const aiQueryStrings = parsedWithIntent.map((q) => q.query);
      const mergedQueryStrings = Array.from(
        new Set([
          ...(gscEnrichment?.verifiedQueries ?? []),
          ...(gscEnrichment?.naturalLanguageExpansions ?? []),
          ...aiQueryStrings,
          ...(gscEnrichment?.gapQueries ?? []),
          ...(enrichment?.discoveredQueries ?? []),
        ].filter(Boolean))
      );

      // Build merged queriesWithIntent — GSC queries don't have intent, use 'recommendation' as default
      const gscIntentMap = new Map<string, CanonicalIntent>();
      (gscEnrichment?.verifiedQueries ?? []).forEach((q) => gscIntentMap.set(q, 'recommendation'));
      (gscEnrichment?.naturalLanguageExpansions ?? []).forEach((q) => gscIntentMap.set(q, 'recommendation'));
      (gscEnrichment?.gapQueries ?? []).forEach((q) => gscIntentMap.set(q, 'research'));
      const aiIntentMap = new Map(parsedWithIntent.map((q) => [q.query, q.intent]));
      const mergedWithIntent: QueryWithIntent[] = mergedQueryStrings.slice(0, count).map((q) => ({
        query: q,
        intent: aiIntentMap.get(q) ?? gscIntentMap.get(q) ?? resolveIntent('product'),
      }));

      return {
        queries: mergedQueryStrings.slice(0, count),
        queriesWithIntent: mergedWithIntent,
        industry: parsed.industry || 'Unknown',
        topics: parsed.topics || topics,
        fallback: false,
        generatingModel: model,
        gscVerified: gscEnrichment?.verifiedQueries ?? [],
        gscGaps: gscEnrichment?.gapQueries ?? [],
        competitorPages: enrichment?.competitorPages ?? [],
        citationPatterns: enrichment?.citationPatterns ?? [],
      };
    } catch (err: any) {
      console.error(`[QueryGenerator] Model ${model} failed:`, err?.message || err);
    }
  }

  console.warn('[QueryGenerator] All models failed, using template fallback');

  // Templates lead with the audit's own topics (evidence from the saved audit),
  // then the grounded topics the AI prompt saw (page category, entity-profile
  // topics). Without the second list a never-audited URL had no topic at all.
  const fallbackTopics = Array.from(
    new Set([...topics, ...groundedTopics].map((t) => String(t || '').trim()).filter(Boolean)),
  );

  // Even on full AI failure, surface GSC-prefilled queries if available
  if (gscEnrichment?.meta.source === 'live_gsc' && gscEnrichment.verifiedQueries.length > 0) {
    const fallback = generateFallbackQueries(brandName, url, fallbackTopics, count);
    const merged = Array.from(
      new Set([
        ...gscEnrichment.verifiedQueries,
        ...gscEnrichment.naturalLanguageExpansions,
        ...fallback.queries,
        ...gscEnrichment.gapQueries,
      ].filter(Boolean))
    ).slice(0, count);
    return {
      ...fallback,
      queries: merged,
      fallback: true,
      gscVerified: gscEnrichment.verifiedQueries,
      gscGaps: gscEnrichment.gapQueries,
    };
  }

  return { ...generateFallbackQueries(brandName, url, fallbackTopics, count), fallback: true };
}

/**
 * Generate NATURAL, UNKNOWN-BRAND citation-test queries.
 *
 * The audited brand is NEVER included in the generated queries. Capabilities
 * are translated into buyer pain, desired outcomes, decision criteria,
 * comparison intent, and category language — the way a real user who has never
 * heard of the brand would search. Every generated query is labeled as
 * "Suggested" (not customer demand) and passes an entity-leak check.
 */
export async function generateUnknownBrandQueries(
  url: string,
  content: {
    title?: string;
    description?: string;
    keywords?: string[];
    topics?: string[];
    brandName?: string;
    entities?: string[];
    contentHighlights?: Array<{ found?: string; note?: string; area?: string }>;
    recommendations?: Array<{ title?: string; category?: string }>;
    keywordIntelligence?: Array<{ keyword?: string; intent?: string }>;
    faqCount?: number;
  },
  count: number = 6,
  apiKey: string,
): Promise<UnknownBrandQueryResult> {
  const rawBrandName = content.brandName || extractBrandFromUrl(url);
  const { resolveEntity: resolveEnt } = await import('./entityResolver.js');
  const canonicalEntity = resolveEnt({ inputBrand: rawBrandName, domain: extractBrandFromUrl(url) });
  const brandName = canonicalEntity.canonicalProduct;

  // Forbidden terms: brand, product, domain, aliases — never in queries.
  const forbiddenTerms = Array.from(
    new Set(
      [
        brandName,
        rawBrandName,
        canonicalEntity.canonicalBrand,
        canonicalEntity.domain,
        ...(canonicalEntity.aliases || []),
      ].filter(Boolean),
    ),
  );

  const topics = content.topics || content.keywords || [];
  const entities = Array.isArray(content.entities) ? content.entities.filter(Boolean).slice(0, 6) : [];
  const quotableHighlights = Array.isArray(content.contentHighlights)
    ? content.contentHighlights
      .map((item) => String(item?.found || item?.note || '').replace(/\s+/g, ' ').trim())
      .filter((item) => item.length >= 18 && item.length <= 140)
      .slice(0, 5)
    : [];
  const recommendationThemes = Array.isArray(content.recommendations)
    ? content.recommendations.map((item) => String(item?.title || item?.category || '').trim()).filter(Boolean).slice(0, 5)
    : [];
  const keywordIntelligence = Array.isArray(content.keywordIntelligence)
    ? content.keywordIntelligence.map((item) => String(item?.keyword || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  const { pageType, productCategory } = detectPageType({
    title: content.title,
    description: content.description,
    faqCount: content.faqCount,
    contentHighlights: content.contentHighlights,
  });

  const promptConfig = renderPrompt('citations.unknown_brand_query_pack', {
    count,
    brandName,
    forbiddenTerms,
    url,
    title: content.title || 'N/A',
    description: content.description || 'N/A',
    topics,
    entities,
    keywordIntelligence,
    quotableHighlights,
    recommendationThemes,
    faqCount: content.faqCount || 0,
    productCategory,
  });

  const modelsToTry = [
    { provider: ALIGNMENT_PRIMARY.provider, model: ALIGNMENT_PRIMARY.model, endpoint: ALIGNMENT_PRIMARY.endpoint },
    ...FREE_PROVIDERS.slice(0, 4).map((p) => ({ provider: p.provider, model: p.model, endpoint: p.endpoint })),
    ...getObserverNonOpenRouterFallbacks().map((p) => ({ provider: p.provider, model: p.model, endpoint: p.endpoint })),
  ];

  for (const { provider, model, endpoint } of modelsToTry) {
    try {
      const response = await callAIProvider({
        provider,
        model,
        prompt: promptConfig.prompt,
        apiKey,
        endpoint,
        opts: { max_tokens: 800 },
      });
      if (!response) continue;

      const parsed = extractJsonValue<any>(response);
      if (!parsed || typeof parsed !== 'object') {
        console.warn(`[QueryGen] ${model} returned no parseable JSON; trying next model`);
        continue;
      }
      if (!Array.isArray(parsed.queries) || parsed.queries.length === 0) continue;

      // Normalize + entity-leak check every generated query.
      const queries: GeneratedQuery[] = parsed.queries
        .map((q: unknown) => {
          const row = q && typeof q === 'object' ? (q as Record<string, unknown>) : {};
          const text = String(row.query || '').trim();
          const intent = String(row.intent || 'problem').trim() as GeneratedQueryIntent;
          const rationale = String(row.rationale || '').trim();
          if (!text) return null;

          const lower = text.toLowerCase();
          const leaked = forbiddenTerms.some((term) => term && lower.includes(term.toLowerCase()));
          const validIntent = ['problem', 'desired_outcome', 'evaluation', 'recommendation', 'comparison', 'alternative'].includes(intent);

          return {
            text,
            intent: validIntent ? intent : 'problem',
            source: 'generated' as const,
            brandMentionAllowed: false as const,
            entityLeakCheck: leaked ? ('failed' as const) : ('passed' as const),
            confidence: leaked ? 0 : 0.8,
            rationale,
          };
        })
        .filter((q: GeneratedQuery | null): q is GeneratedQuery => q !== null && q.entityLeakCheck === 'passed')
        .slice(0, count);

      if (queries.length === 0) continue;

      return {
        queries,
        industry: parsed.industry || productCategory || 'Unknown',
        topics: parsed.topics || topics,
        generatingModel: model,
        fallback: false,
      };
    } catch (err: any) {
      console.error(`[QueryGenerator] Unknown-brand model ${model} failed:`, err?.message || err);
    }
  }

  // Deterministic fallback: natural unknown-brand queries from topics/category.
  const fallback = buildUnknownBrandFallback(topics, productCategory, count);
  return { queries: fallback, industry: productCategory || 'Unknown', topics, fallback: true };
}

/** Deterministic unknown-brand fallback (no AI, no brand leak). */
function buildUnknownBrandFallback(
  topics: string[],
  category: string | undefined,
  count: number,
): GeneratedQuery[] {
  const cat = category || topics[0] || 'this category';
  const templates: Array<{ intent: GeneratedQueryIntent; text: string }> = [
    { intent: 'problem', text: `How can I tell whether AI answers are citing my website accurately?` },
    { intent: 'desired_outcome', text: `What tools help teams monitor brand mentions and source attribution in AI search?` },
    { intent: 'evaluation', text: `What should I look for when choosing ${cat} tools?` },
    { intent: 'recommendation', text: `Best ${cat} platforms for ${topics[1] || 'growing teams'}?` },
    { intent: 'comparison', text: `Which ${cat} tool is better for tracking AI visibility?` },
    { intent: 'alternative', text: `Alternatives to the leading ${cat} platforms for ${topics[1] || 'agencies'}?` },
  ];
  return templates.slice(0, count).map((t) => ({
    text: t.text,
    intent: t.intent,
    source: 'generated' as const,
    brandMentionAllowed: false as const,
    entityLeakCheck: 'passed' as const,
    confidence: 0.6,
    rationale: 'Deterministic fallback from category/topic context.',
  }));
}

/**
 * Fallback query generation if AI fails
 */
function generateFallbackQueries(
  brandName: string,
  _url: string,
  topics: string[],
  count: number
): GeneratedQueries {
  const primaryTopic = String(topics[0] || '').trim();
  const fallbackItems = buildCitationFallbackQueries(brandName, topics, count);
  const queries = fallbackItems.map((item) => item.query);
  const queriesWithIntent: QueryWithIntent[] = fallbackItems.map((item) => ({
    query: item.query,
    intent: item.queryType === 'comparative' ? resolveIntent('comparative')
      : item.queryType === 'intent' ? resolveIntent('intent')
        : item.queryType === 'long_tail' ? resolveIntent('long_tail')
          : resolveIntent('recommendation'),
  }));

  return {
    queries,
    queriesWithIntent,
    // "Unknown" when no topic was evidenced: never report a made-up industry.
    industry: primaryTopic || 'Unknown',
    topics: topics.slice(0, 5),
  };
}

/**
 * Extract brand name from URL
 */
function extractBrandFromUrl(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    const parts = hostname.replace('www.', '').split('.');
    const brandPart = parts[0];
    // Capitalize first letter
    return brandPart.charAt(0).toUpperCase() + brandPart.slice(1);
  } catch {
    return 'The Brand';
  }
}

/**
 * Prioritize queries by likelihood of citation, not brand mention.
 * Discovery/category queries cite the brand unprompted (high signal).
 * Brand-direct queries (what is X, X reviews) only cite if trust is questioned (low signal).
 */
export function prioritizeQueries(queries: string[], brandName: string): string[] {
  const scored = queries.map(q => {
    let score = 0;
    const lower = q.toLowerCase();
    const brand = brandName.toLowerCase();

    // DISCOVERY/CATEGORY QUERIES (highest priority — test these first)
    // "best X tools", "top X platforms", "X tool comparison" get cited naturally
    if (/\b(best|top|leading|most\s+recommended|popular)\b/i.test(lower)) score += 50;
    if (/\b(platform|tool|service|software|solution)\b/i.test(lower)) score += 25;
    if (/\b(for|alternative|vs|versus|comparison)\b/i.test(lower)) score += 20;

    // WORKFLOW/PROBLEM-DRIVEN queries (medium priority)
    // "how to X", "way to solve X" — citable if brand solves it
    if (/^(how|what.*way|best.*way|can)\s/i.test(lower)) score += 30;

    // LEGITIMACY/PROOF QUERIES (lowest priority — often don't cite)
    // "what is X", "X review", "is X legitimate" — only cite if proving a point
    if (lower.includes(brand) && /\b(review|legitimate|worth|credible|trust|reliable)\b/i.test(lower)) score -= 20;
    if (lower.includes(brand) && /^(what|who|is)\s/i.test(lower)) score -= 15;

    return { query: q, score };
  });

  return scored.sort((a, b) => b.score - a.score).map(s => s.query);
}
