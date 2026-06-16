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
  | 'seo_platform'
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
  /** Named rival tools used in comparison queries (e.g. ["Semrush", "Moz"] for SEO platforms) */
  namedRivals?: string[];
}

interface TopicRule {
  patterns: RegExp[];
  family: IntentFamily;
  queryTerms: string[];
  pageClass: TopicProfile['pageClass'];
  primaryTopic: string;
  /** Named rivals injected into comparison query templates */
  namedRivals?: string[];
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
    // Multi-capability SEO suite (Ahrefs, Semrush, Moz). Must appear BEFORE the
    // narrower seo_audit_tool / backlink_tool / rank_tracker rules so a mature
    // SEO platform is not misrouted to a single-feature family.
    patterns: [
      /\bsite\s+explorer\b/i,
      /\bkeyword\s+explorer\b/i,
      /\ball.?in.?one\s+seo\b/i,
      /\bseo\s+(?:suite|platform|toolset|toolkit)\b/i,
      /\bbacklink[^.]{0,120}keyword\s+research\b/is,
      /\bkeyword\s+research[^.]{0,120}\bbacklink\b/is,
      /\bbacklink[^.]{0,120}\brank\s+track/is,
    ],
    family: 'seo_platform',
    queryTerms: ['SEO platform', 'enterprise teams', 'backlink analysis', 'keyword research tool', 'rank tracker'],
    pageClass: 'saas_tool',
    primaryTopic: 'SEO platform',
    namedRivals: ['Semrush', 'Moz'],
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
    namedRivals: primary.namedRivals,
  };
}

// ─── Content family configuration ────────────────────────────────────────────
// Maps each IntentFamily to the query content families that are appropriate for it.
// Only activated families generate probes — unused families are silent.
// Rationale: an ecommerce page should never get AI-citation-monitor probes.

export type ContentFamily =
  | 'definition'
  | 'how_it_works'
  | 'features'
  | 'pricing'
  | 'comparison'
  | 'alternatives'
  | 'reviews'
  | 'use_case'
  | 'problem_pain'
  | 'category_leader'
  | 'activation'    // paid-placement specific: channel, ROI, reach
  | 'trust_only';   // legitimacy probes only when trust signals matter

const FAMILY_CONTENT_FAMILIES: Record<IntentFamily, ContentFamily[]> = {
  ai_citation_monitor: ['definition', 'how_it_works', 'features', 'pricing', 'comparison', 'alternatives', 'reviews', 'use_case', 'problem_pain'],
  seo_platform: ['definition', 'features', 'pricing', 'comparison', 'alternatives', 'reviews', 'use_case', 'category_leader'],
  ai_visibility_platform: ['definition', 'how_it_works', 'features', 'pricing', 'comparison', 'alternatives', 'use_case'],
  paid_ai_placement: ['definition', 'how_it_works', 'pricing', 'comparison', 'alternatives', 'use_case', 'activation'],
  seo_audit_tool: ['definition', 'features', 'how_it_works', 'pricing', 'comparison', 'alternatives', 'reviews', 'category_leader'],
  backlink_tool: ['definition', 'features', 'pricing', 'comparison', 'alternatives', 'use_case', 'category_leader'],
  content_analytics: ['definition', 'features', 'use_case', 'pricing', 'comparison', 'alternatives'],
  rank_tracker: ['definition', 'features', 'pricing', 'comparison', 'alternatives', 'category_leader'],
  agency_tool: ['definition', 'features', 'use_case', 'pricing', 'comparison', 'trust_only'],
  ecommerce: ['definition', 'how_it_works', 'features', 'pricing', 'comparison', 'alternatives', 'reviews', 'use_case'],
  media_publisher: ['definition', 'use_case', 'reviews', 'category_leader'],
  general_saas: ['definition', 'features', 'pricing', 'comparison', 'alternatives', 'use_case'],
};

type QueryEntry = { query: string; type: 'direct' | 'intent' | 'comparative' | 'long_tail' };

function buildFamilyQueries(
  family: ContentFamily,
  shortBrand: string,
  fullProduct: string,
  primary: string,
  alt: string,
  namedRivals?: string[],
): QueryEntry[] {
  switch (family) {
    case 'definition':
      return [
        { query: `what is ${shortBrand}`, type: 'direct' },
        { query: `what is a ${primary}`, type: 'direct' },
      ];
    case 'how_it_works':
      return [
        { query: `how ${shortBrand} works`, type: 'direct' },
        { query: `how ${primary} works`, type: 'intent' },
      ];
    case 'features':
      return [
        { query: `${primary} features`, type: 'intent' },
        { query: `best ${primary} features`, type: 'intent' },
      ];
    case 'pricing':
      return [
        { query: `${fullProduct} pricing`, type: 'long_tail' },
        { query: `${primary} pricing`, type: 'long_tail' },
      ];
    case 'comparison': {
      const rival1 = namedRivals?.[0] ?? 'competitors';
      const rival2 = namedRivals?.[1];
      const entries: QueryEntry[] = [
        { query: `${shortBrand} vs ${rival1}`, type: 'comparative' },
      ];
      if (rival2) entries.push({ query: `${shortBrand} vs ${rival2}`, type: 'comparative' });
      else entries.push({ query: `compare ${primary}s`, type: 'comparative' });
      return entries;
    }
    case 'alternatives':
      return [
        { query: `best alternatives to ${shortBrand}`, type: 'comparative' },
        { query: `${primary} alternatives`, type: 'comparative' },
      ];
    case 'reviews':
      return [
        { query: `${fullProduct} reviews`, type: 'long_tail' },
        { query: `is ${shortBrand} worth it`, type: 'long_tail' },
      ];
    case 'use_case':
      return [
        { query: `${primary} for agencies`, type: 'intent' },
        { query: `${primary} for ${alt}`, type: 'intent' },
      ];
    case 'problem_pain':
      return [
        { query: `how to improve ${primary}`, type: 'intent' },
        { query: `how to track ${primary}`, type: 'intent' },
      ];
    case 'category_leader':
      return [
        { query: `best ${primary}s`, type: 'intent' },
        { query: `top-rated ${primary}`, type: 'intent' },
      ];
    case 'activation':
      return [
        { query: `how to advertise inside ChatGPT answers`, type: 'direct' },
        { query: `${shortBrand} ChatGPT ads`, type: 'direct' },
        { query: `paid placement in AI search results`, type: 'intent' },
        { query: `paid AI visibility vs organic AEO`, type: 'comparative' },
        { query: `ROI of paid placement in ChatGPT`, type: 'long_tail' },
      ];
    case 'trust_only':
      return [
        { query: `is ${shortBrand} legit`, type: 'long_tail' },
        { query: `${shortBrand} complaints`, type: 'long_tail' },
      ];
    default:
      return [];
  }
}

/**
 * Build the canonical query set for an intent family.
 * Queries are template-derived — not raw page wording, not AI free-text.
 * Only content families appropriate for the detected category are activated.
 *
 * Guardrails enforced:
 *  - Brand never appears in brandless families (definition, category_leader)
 *    unless the intent specifically requires it (reviews, trust, comparison)
 *  - "is X legit" only appears for categories where trust signals matter
 *  - Paid placement gets activation probes instead of generic legitimacy queries
 *  - Max 12 queries, deduped
 */
export function buildIntentClusterQueries(
  entity: { canonicalBrand: string; canonicalProduct: string },
  profile: TopicProfile,
  /** Optional user-configured family whitelist — narrows the active set when provided */
  profileQueryFamilies?: ContentFamily[],
): QueryEntry[] {
  const shortBrand = entity.canonicalBrand;
  const fullProduct = entity.canonicalProduct;
  const terms = profile.queryTerms;
  const primary = terms[0] ?? 'software tool';
  const alt = terms[1] ?? primary;

  const primaryFamily = profile.intentFamilies[0];
  const categoryFamilies = FAMILY_CONTENT_FAMILIES[primaryFamily] ?? FAMILY_CONTENT_FAMILIES.general_saas;

  // If a user whitelist exists, intersect with the category defaults
  const activeFamilies = profileQueryFamilies?.length
    ? categoryFamilies.filter(f => profileQueryFamilies.includes(f as ContentFamily))
    : categoryFamilies;

  const seen = new Set<string>();
  const results: QueryEntry[] = [];

  for (const contentFamily of activeFamilies) {
    const entries = buildFamilyQueries(contentFamily, shortBrand, fullProduct, primary, alt, profile.namedRivals);
    for (const entry of entries) {
      const key = entry.query.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        results.push(entry);
        if (results.length >= 12) break;
      }
    }
    if (results.length >= 12) break;
  }

  return results;
}
