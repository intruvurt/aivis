import { callAIProvider, ALIGNMENT_PRIMARY, FREE_PROVIDERS } from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';
import { enrichPromptIntelligenceWithWebSearch } from './webSearchEnrichment.js';

export interface GeneratedQueries {
  queries: string[];
  industry: string;
  topics: string[];
  fallback?: boolean;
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
  apiKey: string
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

      // Optional enrichment layer only. This never replaces deterministic audit scoring.
      const enrichment = await enrichPromptIntelligenceWithWebSearch({
        brandName,
        url,
        topics,
        count: Math.min(count, 20),
      }).catch(() => null);

      const mergedQueries = Array.from(
        new Set([
          ...parsed.queries.map((q: unknown) => String(q || '').trim()),
          ...(enrichment?.discoveredQueries || []),
        ].filter(Boolean))
      );

      return {
        queries: mergedQueries.slice(0, count),
        industry: parsed.industry || 'Unknown',
        topics: parsed.topics || topics,
        fallback: false,
      };
    } catch (err: any) {
      console.error(`[QueryGenerator] Model ${model} failed:`, err?.message || err);
    }
  }

  console.warn('[QueryGenerator] All models failed — using template fallback');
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
