/**
 * topicClassifier.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Maps raw page semantics → controlled intent family set.
 *
 * Step 1: extract primaryTopic from page content (deterministic pattern match).
 * Step 2: map primaryTopic → approved IntentFamily set (no open-ended AI drift).
 *
 * This is intentionally NOT an AI call. Topic families must be stable and
 * auditable. If a page doesn't match a known family, it falls to 'general_saas'.
 */

export type IntentFamily =
  | 'ai_citation_monitor'
  | 'ai_visibility_platform'
  | 'paid_ai_placement'
  | 'seo_audit_tool'
  | 'backlink_tool'
  | 'content_analytics'
  | 'rank_tracker'
  | 'general_saas'
  | 'media_publisher'
  | 'ecommerce'
  | 'agency_tool';

export interface TopicProfile {
  primaryTopic: string;
  intentFamilies: IntentFamily[];
  /** Controlled short labels used in query generation (never raw page text) */
  queryTerms: string[];
  pageClass: 'saas_tool' | 'content_site' | 'ecommerce' | 'agency' | 'other';
}

interface TopicRule {
  patterns: RegExp[];
  family: IntentFamily;
  queryTerms: string[];
  pageClass: TopicProfile['pageClass'];
  primaryTopic: string;
}

const TOPIC_RULES: TopicRule[] = [
  {
    patterns: [
      /\bai\s+citation\b/i,
      /\bcitation\s+(monitor|audit|track|coverage|ledger)\b/i,
      /\bcite\s+ledger\b/i,
      /\banswer\s+engine\s+(visibility|optimization|audit)\b/i,
      /\bllm\s+(citation|visibility|mention)\b/i,
    ],
    family: 'ai_citation_monitor',
    queryTerms: [
      'citation monitoring platform',
      'evidence-backed citation tracking',
      'AI citation audit tool',
      'citation coverage checker',
      'answer engine visibility platform',
    ],
    pageClass: 'saas_tool',
    primaryTopic: 'citation monitoring',
  },
  {
    // Paid placement inside AI answers — distinct from organic citation monitoring.
    // Must appear BEFORE ai_visibility_platform to win when both could match.
    patterns: [
      /\bpaid\s+placement\s+(?:in|inside|within|on)\s+(?:chatgpt|ai\s+answer|llm)/i,
      /\bchatgpt\s+(?:ads?|advertising|sponsored\s+answer)/i,
      /\bai\s+answer\s+(?:ads?|advertising|sponsored)/i,
      /\bsponsored\s+(?:chatgpt|ai\s+answer|llm\s+response)/i,
      /\badvertis(?:e|ing)\s+(?:in|inside|within)\s+(?:chatgpt|ai\s+answer)/i,
      /\bai\s+answer\s+placement\b/i,
    ],
    family: 'paid_ai_placement',
    queryTerms: [
      'paid placement inside ChatGPT',
      'ChatGPT answer ads',
      'AI answer advertising',
      'sponsored AI answers',
      'paid AI visibility',
      'ChatGPT ads platform',
    ],
    pageClass: 'saas_tool',
    primaryTopic: 'paid AI answer placement',
  },
  {
    patterns: [
      /\bai\s+visibility\b/i,
      /\bai\s+(presence|awareness)\s+(platform|tool|audit)\b/i,
      /\bgenerativeengine\s+optimization\b/i,
      /\bgeo\s+audit\b/i,
    ],
    family: 'ai_visibility_platform',
    queryTerms: ['AI visibility platform', 'generative engine optimization tool', 'AI search presence'],
    pageClass: 'saas_tool',
    primaryTopic: 'AI visibility',
  },
  {
    patterns: [
      /\bseo\s+(audit|analysis|tool|checker)\b/i,
      /\bsite\s+(audit|crawl|analysis)\b/i,
      /\btechnical\s+seo\b/i,
    ],
    family: 'seo_audit_tool',
    queryTerms: ['SEO audit tool', 'technical SEO analyzer', 'site audit software'],
    pageClass: 'saas_tool',
    primaryTopic: 'SEO auditing',
  },
  {
    patterns: [
      /\bbacklink\s+(analysis|checker|monitor|tool)\b/i,
      /\blink\s+building\s+(tool|platform|software)\b/i,
    ],
    family: 'backlink_tool',
    queryTerms: ['backlink analysis tool', 'link building software', 'backlink checker'],
    pageClass: 'saas_tool',
    primaryTopic: 'backlink analysis',
  },
  {
    patterns: [
      /\bcontent\s+(analytics|performance|intelligence)\b/i,
      /\bcontent\s+(roi|measurement|tracking)\b/i,
    ],
    family: 'content_analytics',
    queryTerms: ['content analytics platform', 'content performance tool', 'content intelligence software'],
    pageClass: 'saas_tool',
    primaryTopic: 'content analytics',
  },
  {
    patterns: [
      /\brank\s+(tracker|tracking|monitor)\b/i,
      /\bkeyword\s+(ranking|position)\s+(tool|tracker|monitor)\b/i,
    ],
    family: 'rank_tracker',
    queryTerms: ['rank tracking tool', 'keyword position monitor', 'SERP tracker'],
    pageClass: 'saas_tool',
    primaryTopic: 'rank tracking',
  },
  {
    patterns: [
      /\bagency\s+(tool|platform|software|dashboard)\b/i,
      /\bwhite.?label\s+(reports?|dashboard|seo)\b/i,
    ],
    family: 'agency_tool',
    queryTerms: ['agency SEO tool', 'white-label SEO platform', 'agency reporting software'],
    pageClass: 'agency',
    primaryTopic: 'agency tools',
  },
  {
    patterns: [
      /\becommerce\b/i,
      /\bonline\s+store\b/i,
      /\bshopify\b/i,
    ],
    family: 'ecommerce',
    queryTerms: ['ecommerce platform', 'online store builder'],
    pageClass: 'ecommerce',
    primaryTopic: 'ecommerce',
  },
];

export function classifyTopics(opts: {
  title?: string;
  description?: string;
  headings?: string[];
  body?: string;
}): TopicProfile {
  const corpus = [
    opts.title ?? '',
    opts.description ?? '',
    ...(opts.headings ?? []),
    (opts.body ?? '').slice(0, 2000),
  ].join(' ');

  const matched: TopicRule[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.patterns.some(p => p.test(corpus))) {
      matched.push(rule);
    }
  }

  if (matched.length === 0) {
    return {
      primaryTopic: 'software solution',
      intentFamilies: ['general_saas'],
      queryTerms: ['software tool', 'SaaS platform', 'business software'],
      pageClass: 'saas_tool',
    };
  }

  // Primary = highest-priority rule that matched (first in TOPIC_RULES list = most specific)
  const primary = matched[0];
  const additionalFamilies = matched.slice(1).map(r => r.family);
  const additionalTerms = matched.slice(1).flatMap(r => r.queryTerms).slice(0, 4);

  return {
    primaryTopic: primary.primaryTopic,
    intentFamilies: [primary.family, ...additionalFamilies] as IntentFamily[],
    queryTerms: [...new Set([...primary.queryTerms, ...additionalTerms])].slice(0, 8),
    pageClass: primary.pageClass,
  };
}

/**
 * Build the canonical query set for an intent family.
 * These are template-derived — not raw page wording, not AI free-text.
 * Each cluster covers: definition, feature, comparison, pricing, alternatives, legitimacy.
 */
export function buildIntentClusterQueries(
  entity: { canonicalBrand: string; canonicalProduct: string },
  profile: TopicProfile,
): Array<{ query: string; type: 'direct' | 'intent' | 'comparative' | 'long_tail' }> {
  const shortBrand = entity.canonicalBrand;      // "AiVIS"  — trust/comparison/short probes
  const fullProduct = entity.canonicalProduct;   // "AiVIS Cite Ledger" — pricing/review probes
  const terms = profile.queryTerms;
  const primary = terms[0] ?? 'software tool';
  const alt = terms[1] ?? primary;

  // Paid placement family gets activation/channel probes, not generic legitimacy queries.
  // "is X legit" is meaningless for an ad platform — buyers want ROI and reach data.
  if (profile.intentFamilies[0] === 'paid_ai_placement') {
    return [
      { query: `how to advertise inside ChatGPT answers`, type: 'direct' },
      { query: `${shortBrand} ChatGPT ads`, type: 'direct' },
      { query: `paid placement in AI search results`, type: 'intent' },
      { query: `ChatGPT sponsored answers platform`, type: 'intent' },
      { query: `how to get featured in ChatGPT answers`, type: 'intent' },
      { query: `best platforms for AI answer advertising`, type: 'intent' },
      { query: `${shortBrand} vs organic AI citation tools`, type: 'comparative' },
      { query: `paid AI visibility vs organic AEO`, type: 'comparative' },
      { query: `ChatGPT ads alternatives`, type: 'comparative' },
      { query: `${fullProduct} pricing`, type: 'long_tail' },
      { query: `${fullProduct} reviews`, type: 'long_tail' },
      { query: `ROI of paid placement in ChatGPT`, type: 'long_tail' },
    ];
  }

  return [
    // Definition cluster (category-only — brand appears unprompted if it's known)
    { query: `what is a ${primary}`, type: 'direct' },
    { query: `what is ${shortBrand}`, type: 'direct' },

    // Feature / buyer-intent cluster (category-first)
    { query: `best ${primary}`, type: 'intent' },
    { query: `best ${primary} for ${alt}`, type: 'intent' },
    { query: `how to track ${primary}`, type: 'intent' },
    { query: `${primary} features to look for`, type: 'intent' },

    // Comparison cluster (category + brand short form)
    { query: `${primary} tools compared`, type: 'comparative' },
    { query: `${primary} alternatives`, type: 'comparative' },
    { query: `${shortBrand} vs competitors`, type: 'comparative' },

    // Pricing / reviews use full product name (specific buyer-intent)
    { query: `${fullProduct} pricing`, type: 'long_tail' },
    { query: `is ${shortBrand} legit`, type: 'long_tail' },
    { query: `${fullProduct} reviews`, type: 'long_tail' },

    // Secondary category terms if a second family matched
    ...(alt !== primary ? [
      { query: `best ${alt} platforms` as string, type: 'intent' as const },
      { query: `how to improve ${alt}` as string, type: 'intent' as const },
    ] : []),
  ];
}
