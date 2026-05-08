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
  const primaryTopic = topics[0] || 'solution';
  const secondaryTopic = topics[1] || primaryTopic;
  const normalizedBrand = brandName.trim() || 'this company';
  const queries: SystemGeneratedQuery[] = [
    { query: `What does ${normalizedBrand} actually do?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `Who is ${normalizedBrand} a good fit for?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `How does ${normalizedBrand} work in practice?`, systemGenerated: true, origin: 'citation_fallback' },
    { query: `What should I know before choosing ${normalizedBrand}?`, systemGenerated: true, origin: 'citation_fallback' },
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

  topics.slice(0, 5).forEach((topic) => {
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
  return [
    { query: `what is ${brandName}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'direct', rationale: 'Direct brand recognition test' },
    { query: `${brandName} review`, systemGenerated: true, origin: 'existence_fallback', queryType: 'direct', rationale: 'Trust and legitimacy signal' },
    { query: `is ${brandName} legit`, systemGenerated: true, origin: 'existence_fallback', queryType: 'direct', rationale: 'Credibility probe' },
    { query: `best tools for ${topic}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: `Brand competes in ${topic} space` },
    { query: `how to use ${topic} effectively`, systemGenerated: true, origin: 'existence_fallback', queryType: 'intent', rationale: 'Problem-solution intent' },
    { query: `${brandName} vs alternatives`, systemGenerated: true, origin: 'existence_fallback', queryType: 'comparative', rationale: 'Competitive positioning probe' },
    { query: `alternatives to ${brandName}`, systemGenerated: true, origin: 'existence_fallback', queryType: 'comparative', rationale: 'Comparative market test' },
    { query: `what tools help with ${topic} for teams`, systemGenerated: true, origin: 'existence_fallback', queryType: 'long_tail', rationale: 'Long-tail AI-style query test' },
  ];
}

export function buildSimulationFallbackQueries(entity: string): SystemGeneratedQuery[] {
  return [
    { query: `What is ${entity}?`, systemGenerated: true, origin: 'simulation_fallback' },
    { query: `Who are the top tools for ${entity}?`, systemGenerated: true, origin: 'simulation_fallback' },
  ];
}