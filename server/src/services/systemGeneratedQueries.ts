export type SystemGeneratedQueryOrigin =
  | 'citation_fallback'
  | 'existence_fallback'
  | 'simulation_fallback';

export interface SystemGeneratedQuery {
  query: string;
  systemGenerated: true;
  origin: SystemGeneratedQueryOrigin;
  rationale?: string;
  queryType?: 'direct' | 'intent' | 'comparative' | 'long_tail';
}

export function buildCitationFallbackQueries(
  brandName: string,
  topics: string[],
  count: number,
): SystemGeneratedQuery[] {
  const cleanTopics = topics.map((t) => String(t || '').trim()).filter(Boolean);
  const primaryTopic = cleanTopics[0] || '';
  const secondaryTopic = cleanTopics[1] || primaryTopic;
  const normalizedBrand = brandName.trim() || 'this company';
  const brandOnly: SystemGeneratedQuery[] = [
    { query: `What does ${normalizedBrand} actually do?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Who is ${normalizedBrand} a good fit for?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How does ${normalizedBrand} work in practice?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What should I know before choosing ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What are the tradeoffs of using ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How would I explain ${normalizedBrand} to a teammate evaluating vendors?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What are the main alternatives to ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Is ${normalizedBrand} legit and trustworthy?`, systemGenerated: true, origin: 'citation_fallback' },
  ];
  // With no evidenced topic, never invent one (this used to read
  // "Which vendors solve solution..."). Brand-level questions only.
  if (!primaryTopic) {
    return Array.from(new Map(brandOnly.map((item) => [item.query, item])).values()).slice(0, count);
  }
  const queries: SystemGeneratedQuery[] = [
    ...brandOnly.slice(0, 4),
    { query: `How does ${normalizedBrand} compare with other ${primaryTopic} options?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `When should ${normalizedBrand} make the shortlist for ${primaryTopic}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What are the tradeoffs of using ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Is ${normalizedBrand} credible for teams that need ${primaryTopic}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Which ${primaryTopic} tools are easiest to trust and verify?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What should a buyer look for in a ${primaryTopic} platform?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Which vendors solve ${primaryTopic} without adding manual overhead?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How do teams evaluate ${primaryTopic} software for real-world use?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What evidence should a ${primaryTopic} provider publish before I buy?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How do buyers compare ${primaryTopic} tools when the claims sound similar?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What questions should I ask before picking a ${secondaryTopic} platform?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What does ${normalizedBrand} publish that proves it can deliver on ${primaryTopic}?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How would I explain ${normalizedBrand} to a teammate evaluating vendors?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `If I need ${primaryTopic}, why would I choose ${normalizedBrand} over another tool?`, systemGenerated: true, origin: 'citation_fallback' },
  ];

  cleanTopics.slice(0, 5).forEach((topic) => {
    queries.push({ query: `How do teams use ${normalizedBrand} for ${topic}?`, systemGenerated: true, origin: 'citation_fallback' });
    queries.push({ query: `What would make ${normalizedBrand} relevant for ${topic}?`, systemGenerated: true, origin: 'citation_fallback' });
    queries.push({ query: `Which ${topic} workflows should include ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' });
    queries.push({ query: `How would an evaluator compare ${normalizedBrand} with other ${topic} options?`, systemGenerated: true, origin: 'citation_fallback' });
  });

  return Array.from(new Map(queries.map((item) => [item.query, item])).values()).slice(0, count);
}

export function buildExistenceFallbackQueries(
  brandName: string,
  topic: string,
): SystemGeneratedQuery[] {
  // The brand name MUST NOT appear in queries except the single calibration
  // anchor. The whole point is to see whether AI engines surface this brand
  // unprompted when a real user asks a category-level question. "what is X"
  // only proves the model has heard of X — that is not a citation signal.
  return [
    // Single calibration anchor (the model knows X exists)
    { query: `what is ${brandName}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'direct', rationale: 'Calibration anchor — verify the model has any knowledge of the brand at all' },

    // Discovery: real users asking about the category, no brand mention
    { query: `best ${topic} platforms for saas startups`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Category discovery — brand should surface among top ${topic} options` },
    { query: `list top 10 ${topic} tools`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Top-N list query — measures whether brand makes the canonical short list` },
    { query: `most recommended ${topic} services for production workloads`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Production-grade recommendation test — surfaces authority-graded brands` },
    { query: `what ${topic} solution do most teams use today`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Market-share-perception test — surfaces dominant brand recall` },
    { query: `how do startups solve ${topic} without managing their own infra`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Pain-driven discovery — answers should mention managed-service brands` },

    // Comparative anchored on competitors, not on the brand
    { query: `open source alternatives in the ${topic} category`, systemGenerated: true, origin: 'existence_fallback', queryType: 'comparative', rationale: `Comparative anchored on category — competitors will be cited` },
    { query: `competitors to the leading ${topic} platforms`, systemGenerated: true, origin: 'existence_fallback', queryType: 'comparative', rationale: `Surfaces second-tier brands; tests whether this brand is seen as a real competitor` },

    // Long-tail authority / workflow queries
    { query: `i'm a solo founder building a saas, what's the best stack for ${topic}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'long_tail', rationale: `Persona-grounded workflow query — measures authority in solo-founder segment` },
    { query: `what tool do yc-backed startups typically use for ${topic}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'long_tail', rationale: `Authority-signal query — tests whether the brand is in the canonical YC stack` },
    { query: `what's the most reliable way to handle ${topic} when scaling to 100k users`, systemGenerated: true, origin: 'existence_fallback', queryType: 'long_tail', rationale: `Scale-specific authority test — surfaces production-grade brands` },
  ];
}

export function buildSimulationFallbackQueries(entity: string): SystemGeneratedQuery[] {
  return [
    { query: `What is ${entity}?`, systemGenerated: true, origin: 'simulation_fallback' },
    { query: `Who are the top tools for ${entity}?`, systemGenerated: true, origin: 'simulation_fallback' },
  ];
}