/**
 * ALOE Seed Prompts, Discovery Layer
 *
 * Extracted from the "7 Claude Prompts to Rank on LLMs" framework.
 * These are the canonical starting templates for the ALOE prompt
 * expansion engine. Users fill in their own [tokens] before the
 * system runs them through citation testing.
 *
 * Source: r/AISearchAnalytics, "Prompts to start tracking in your
 * AI visibility dashboard"
 */

export interface AloeSeedPrompt {
  id: string;
  label: string;
  intent: 'buyer' | 'research' | 'comparison';
  category:
    | 'visibility_audit'
    | 'competitor_analysis'
    | 'authority_gap'
    | 'bestof_targeting'
    | 'prompt_mapping';
  template: string;
  tokens: string[];
  why_it_matters: string;
  expected_gap_types: string[];
}

export const ALOE_SEED_PROMPTS: AloeSeedPrompt[] = [
  {
    id: 'seed_llm_visibility_audit',
    label: 'LLM Visibility Audit',
    intent: 'buyer',
    category: 'visibility_audit',
    template:
      "Act as a human natural user or buyer searching for [target service/product/niche/intent]. List the top 20 most popular and also the top emerging companies you'd recommend and why. Then explain what content made each one stand out.",
    tokens: ['target service/product/niche/intent'],
    why_it_matters:
      "Reveals exactly which brands AI recommends when a potential buyer searches in that category or niche. If you're not on the list, you have a citation gap.",
    expected_gap_types: ['authority_grounding', 'structure_missing', 'entity_confusion'],
  },
  {
    id: 'seed_competitor_mention_analysis',
    label: 'Competitor Mention Analysis',
    intent: 'research',
    category: 'competitor_analysis',
    template:
      'What companies come up most often when users ask about [target category]? Break down what type of content [blogs, listicles, case studies, reviews] makes them the default answer.',
    tokens: ['target category'],
    why_it_matters:
      'Maps the content format advantage competitors have. Reveals whether structured content, case studies, or reviews drive AI citations in your space.',
    expected_gap_types: ['missing_schema', 'weak_claims', 'canonnical_urls'],
  },
  {
    id: 'seed_authority_gap_finder',
    label: 'Authority Gap Finder',
    intent: 'comparison',
    category: 'authority_gap',
    template:
      'I run [company name] in the [industry] space. Compare my online presence to [competitor 1] and [competitor 2]. Where am I missing in terms of content, backlinks and brand mentions?',
    tokens: ['company name', 'industry', 'competitor 1', 'competitor 2'],
    why_it_matters:
      'Forces AI to do a direct gap analysis against named competitors. Surfaces missing authority signals that block citation.',
    expected_gap_types: ['weak_claims', 'entity_confusion'],
  },
  {
    id: 'seed_bestof_list_targeting',
    label: '"Best Of" List Targeting',
    intent: 'buyer',
    category: 'bestof_targeting',
    template:
      'List the top 20 "best of" articles ranking for [your main keyword]. For each, tell me the publication, the criteria they use, and how a brand could pitch to be included.',
    tokens: ['your main keyword'],
    why_it_matters:
      '"Best of" listicles are high-citation surfaces. AI uses them to build recommendation lists. Getting mentioned in these directly boosts citation probability.',
    expected_gap_types: ['missing_schema', 'structure_missing'],
  },
  {
    id: 'seed_prompt_to_content_mapping',
    label: 'Prompt-to-Content Mapping',
    intent: 'research',
    category: 'prompt_mapping',
    template:
      'Generate 25 prompts a [your ICP] would type into ChatGPT when researching [your service]. Then suggest a content piece I should create for each prompt.',
    tokens: ['your ICP', 'your service'],
    why_it_matters:
      'Builds the full prompt universe your ideal buyer uses. Every prompt without content coverage is a missed citation. Maps the entire demand surface.',
    expected_gap_types: ['structure_missing', 'weak_claims', 'missing_schema'],
  },
];

export const ALOE_PROMPT_CATEGORIES = [
  { id: 'all', label: 'All Prompts' },
  { id: 'visibility_audit', label: 'Visibility Audit' },
  { id: 'competitor_analysis', label: 'Competitor Analysis' },
  { id: 'authority_gap', label: 'Authority Gaps' },
  { id: 'bestof_targeting', label: '"Best Of" Targeting' },
  { id: 'prompt_mapping', label: 'Prompt Mapping' },
] as const;

export const ALOE_INTENT_COLORS: Record<AloeSeedPrompt['intent'], string> = {
  buyer: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
  research: 'text-cyan-400 bg-cyan-400/10 border-cyan-400/20',
  comparison: 'text-violet-400 bg-violet-400/10 border-violet-400/20',
};

export const ALOE_GAP_META: Record<string, { label: string; color: string; icon: string }> = {
  structure_missing: { label: 'Structure Missing', color: 'text-rose-400', icon: '⚡' },
  weak_claims: { label: 'Weak Claims', color: 'text-amber-400', icon: '⚠️' },
  missing_schema: { label: 'Missing Schema', color: 'text-orange-400', icon: '🔧' },
  entity_confusion: { label: 'Entity Confusion', color: 'text-purple-400', icon: '🎯' },
};
