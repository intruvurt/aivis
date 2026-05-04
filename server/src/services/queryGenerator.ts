import { callAIProvider, ALIGNMENT_PRIMARY, FREE_PROVIDERS } from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';
import { enrichPromptIntelligenceWithWebSearch } from './webSearchEnrichment.js';
import { enrichWithGscQueries, type GscQueryEnrichment } from './gscQueryEnrichment.js';

export interface GeneratedQueries {
  queries: string[];
  industry: string;
  topics: string[];
  fallback?: boolean;
  /** GSC-verified queries that seeded this result, if GSC was connected */
  gscVerified?: string[];
  /** Gap queries: high-impression / low-CTR terms from GSC — entity visible but not cited */
  gscGaps?: string[];
  /** Competitor pages surfaced by the web-search enrichment plugin — feed into citation parity audit */
  competitorPages?: string[];
  /** Citation patterns (e.g. topic-framing strings) observed in competitor AI answers */
  citationPatterns?: string[];
}

/**
 * Generate relevant search queries based on website content
 * These queries will be used to test AI platform citations
 */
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
  const brandName = content.brandName || extractBrandFromUrl(url);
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
  // Gap queries expose where it appears but doesn't convert — prime citation gaps.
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

  const promptConfig = renderPrompt('citations.query_pack', {
    count,
    brandName,
    url,
    title: content.title || 'N/A',
    description: content.description || 'N/A',
    topics,
    entities,
    keywordIntelligence,
    quotableHighlights,
    recommendationThemes,
    faqCount: content.faqCount || 0,
    podcastCount: content.podcastCount || 0,
    webVitalsScore: content.webVitalsScore || 0,
    gscSeedQueries,
  });

  // Primary: use ALIGNMENT_PRIMARY (GPT-5 Nano) — reliable JSON output
  // Secondary: iterate FREE_PROVIDERS chain before falling back to templates.
  // FREE_PROVIDERS is ordered: non-Google models first (guardrail-safe), Google last.
  const modelsToTry = [
    { model: ALIGNMENT_PRIMARY.model, endpoint: ALIGNMENT_PRIMARY.endpoint },
    ...FREE_PROVIDERS.slice(0, 4).map((p) => ({ model: p.model, endpoint: p.endpoint })),
  ];

  for (const { model, endpoint } of modelsToTry) {
    try {
      const response = await callAIProvider({
        provider: 'openrouter',
        model,
        prompt: promptConfig.prompt,
        apiKey,
        endpoint,
        opts: { max_tokens: 1200 },
      });

      if (!response) continue;

      // Clean and parse JSON
      const cleaned = response.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
      const parsed = JSON.parse(cleaned);

      if (!Array.isArray(parsed.queries) || parsed.queries.length === 0) continue;

      // Optional web-search enrichment layer — never used as deterministic scoring truth.
      const enrichment = await enrichPromptIntelligenceWithWebSearch({
        brandName,
        url,
        topics,
        count: Math.min(count, 20),
      }).catch(() => null);

      // Merge priority order:
      // 1. GSC verified queries (real traffic — highest signal)
      // 2. GSC NL expansions (question-form variants of real queries)
      // 3. AI-generated queries (inferred from page content)
      // 4. GSC gap queries (high-impression / low-CTR — citation opportunities)
      // 5. Web search enrichment (external signal)
      const mergedQueries = Array.from(
        new Set([
          ...(gscEnrichment?.verifiedQueries ?? []),
          ...(gscEnrichment?.naturalLanguageExpansions ?? []),
          ...parsed.queries.map((q: unknown) => String(q || '').trim()),
          ...(gscEnrichment?.gapQueries ?? []),
          ...(enrichment?.discoveredQueries ?? []),
        ].filter(Boolean))
      );

      return {
        queries: mergedQueries.slice(0, count),
        industry: parsed.industry || 'Unknown',
        topics: parsed.topics || topics,
        fallback: false,
        gscVerified: gscEnrichment?.verifiedQueries ?? [],
        gscGaps: gscEnrichment?.gapQueries ?? [],
        competitorPages: enrichment?.competitorPages ?? [],
        citationPatterns: enrichment?.citationPatterns ?? [],
      };
    } catch (err: any) {
      console.error(`[QueryGenerator] Model ${model} failed:`, err?.message || err);
    }
  }

  console.warn('[QueryGenerator] All models failed — using template fallback');

  // Even on full AI failure, surface GSC-prefilled queries if available
  if (gscEnrichment?.meta.source === 'live_gsc' && gscEnrichment.verifiedQueries.length > 0) {
    const fallback = generateFallbackQueries(brandName, url, topics, count);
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

  return { ...generateFallbackQueries(brandName, url, topics, count), fallback: true };
}

/**
 * Fallback query generation if AI fails
 */
function generateFallbackQueries(
  brandName: string,
  url: string,
  topics: string[],
  count: number
): GeneratedQueries {
  const primaryTopic = topics[0] || 'solution';
  const secondaryTopic = topics[1] || primaryTopic;
  const normalizedBrand = brandName.trim() || 'this company';
  const queries: string[] = [
    `What does ${normalizedBrand} actually do?`,
    `Who is ${normalizedBrand} a good fit for?`,
    `How does ${normalizedBrand} work in practice?`,
    `What should I know before choosing ${normalizedBrand}?`,
    `How does ${normalizedBrand} compare with other ${primaryTopic} options?`,
    `When should ${normalizedBrand} make the shortlist for ${primaryTopic}?`,
    `What are the tradeoffs of using ${normalizedBrand}?`,
    `Is ${normalizedBrand} credible for teams that need ${primaryTopic}?`,
    `Which ${primaryTopic} tools are easiest to trust and verify?`,
    `What should a buyer look for in a ${primaryTopic} platform?`,
    `Which vendors solve ${primaryTopic} without adding manual overhead?`,
    `How do teams evaluate ${primaryTopic} software for real-world use?`,
    `What evidence should a ${primaryTopic} provider publish before I buy?`,
    `How do buyers compare ${primaryTopic} tools when the claims sound similar?`,
    `What questions should I ask before picking a ${secondaryTopic} platform?`,
    `What does ${normalizedBrand} publish that proves it can deliver on ${primaryTopic}?`,
    `How would I explain ${normalizedBrand} to a teammate evaluating vendors?`,
    `If I need ${primaryTopic}, why would I choose ${normalizedBrand} over another tool?`,
  ];

  topics.slice(0, 5).forEach(topic => {
    queries.push(`How do teams use ${normalizedBrand} for ${topic}?`);
    queries.push(`What would make ${normalizedBrand} relevant for ${topic}?`);
    queries.push(`Which ${topic} workflows should include ${normalizedBrand}?`);
    queries.push(`How would an evaluator compare ${normalizedBrand} with other ${topic} options?`);
  });

  return {
    queries: Array.from(new Set(queries)).slice(0, count),
    industry: primaryTopic || 'General',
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
 * Filter queries to those most likely to mention the brand
 * (Used to reduce API costs - test top queries first)
 */
export function prioritizeQueries(queries: string[], brandName: string): string[] {
  // Sort by likelihood of brand mention
  const scored = queries.map(q => {
    let score = 0;
    const lower = q.toLowerCase();
    const brand = brandName.toLowerCase();

    // Direct brand mention = highest priority
    if (lower.includes(brand)) score += 100;

    // Question words suggest informational queries (good for citations)
    if (/^(what|how|why|when|where|who|which|can|does|is)\s/i.test(q)) score += 20;

    // Comparison/alternative queries often mention multiple brands
    if (/\b(vs|versus|alternative|compare|better|best)\b/i.test(lower)) score += 15;

    // Review/opinion queries
    if (/\b(review|opinion|thoughts|experience|worth)\b/i.test(lower)) score += 10;

    return { query: q, score };
  });

  return scored.sort((a, b) => b.score - a.score).map(s => s.query);
}
