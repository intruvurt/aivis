/**
 * Query Matrix Generator
 *
 * Generates deterministic audit queries from entity identity signals.
 * Supports both hard-coded seed lists and dynamic entity-driven generation.
 * Run at build time: npx tsx scripts/generateQueries.ts
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type IntentType = 'direct' | 'intent' | 'comparative' | 'longtail' | 'category';

interface GeneratedQuery {
  rawText: string;
  normalizedText: string;
  intent: IntentType;
  rationale: string;
  brandScoped: boolean;
}

interface Query extends GeneratedQuery {
  slug: string;
  canonical: string;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  source: 'core_product_seed' | 'public_gsc_seed' | 'entity_identity';
  dataset: 'public_marketing';
}

interface IdentityInput {
  primaryEntity: string;
  domain: string;
  h1Texts: string[];
  schemaTypes: string[];
  repeatedPhrases: string[];
  addressLocality?: string;
  businessCategory: 'software' | 'ecommerce' | 'media' | 'organization' | string;
  productTopics: string[];
  category?: string;
}

const CANONICAL_NAMES: Record<string, string> = {
  aivis: 'AiVIS Cite Ledger',
  peec: 'Peec AI',
  ranqer: 'Ranqer',
};

const TLD_QUALIFIERS: Record<string, string> = {
  ai: 'AI',
  io: 'IO',
  app: 'App',
};

const STOP_PREFIXES = [
  'sign up',
  'log in',
  'get started',
  'click here',
  'learn more',
  'read more',
  'view all',
  'see all',
];

const CORE_QUERY_INTENTS = [
  'ai visibility audit tool',
  'citation readiness test',
  'machine readability score',
  'entity authority checker',
  'schema validation for ai',
  'ai crawl audit',
  'content structuring audit',
  'json-ld markup',
  'why wont ai cite my website',
  'ai citation tracking definition',
  'answer inclusion platform',
  'semantic telemetry for ai visibility',
  'cite ledger for ai answers',
  'evidence-backed system',
  'niche discovery',
  'citation rate benchmarking',
  'authority grounding',
  'content audit for ai visibility',
  'structured data for ai answers',
  'i rank top 10 on google but can not be found in chatgpt claude or perplexity',
  'why is my website not being cited by ai',
  'how to get my website cited and attributed by ai',
  'what can AiVIS Cite Ledger do for my website',
  'how to use ai citation tracking to improve my website',
  'how to optimize my content for ai visibility',
  'i use AiVIS Cite Ledger to track citations of my website in ai answers',
  'extractability framework check',
  'visibility in chatgpt',
  'visibility in perplexity',
  'visibility in claude ai',
  'visibility in google ai overviews',
];

const GSC_QUERY_INTENTS = [
  'why might ai systems skip citing a website',
  'how do llms choose sources for answers',
  'how llms read content',
  'how to audit content for answer engine readiness',
  'how does heading structure impact ai extractability',
  'what role does structured data play in improving ai citations',
  'how can i measure extractability of a blog post',
  'how long should content be to get cited by ai',
  'optimal content length for ai citations',
  'why chatgpt ignores your site even if it is ranked on google',
  'how do i get my saas mentioned in chatgpt responses',
  'tool to track citation sources in ai answers',
  'ai citation tracking definition',
  'introduction to ai citation tracking and its importance for website visibility',
  'competitor monitoring and agentic citation testing for your brand',
  'ai citation audit service',
  'compare top 20 ai search visibility monitoring tools with cite ledger and evidence-backed deterministic system',
  'automated Github fix for ai visibility issues',
  'ai search visibility monitoring tools comparison',
  'ai visibility platform api documentation',
  'indexing consistency audit',
  'entity resolution ai',
  'semantic consistency meaning',
  'platform with ai readiness audit and ai citation tracking',
  'ai visibility auto repair',
  'audit scorefix thru github pull request',
  'seo platforms vs AiVIS Cite LEdger',
  'evidence ledger with Based Retrieval Auditable Grading or BRAG',
  'agent to agent mcp access for agentic workflows',
  'ask your seo agency about evidence-backed ai visibility monitoring and auto-repair with AiVIS Cite Ledger',
  'aivis premium api',
];

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function slugifyPhrase(input: string): string {
  return input
    .replace(/[^\w\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeQueryPhrase(input: string, brand?: string): string {
  const cleaned = slugifyPhrase(input);
  if (!brand) return cleaned;
  return cleaned.replace(new RegExp(`\\b${brand.replace(/\s+/g, '\\s+')}\\b`, 'gi'), brand).trim();
}

function isMeaningfulQuery(text: string): boolean {
  const t = text.trim();
  if (t.length < 6) return false;
  return !STOP_PREFIXES.some((p) => t.toLowerCase().startsWith(p));
}

function buildCanonicalName(identity: IdentityInput): string {
  const { primaryEntity: name, domain, businessCategory, productTopics } = identity;
  const nameLower = name.toLowerCase().replace(/\s+/g, '');

  if (CANONICAL_NAMES[nameLower]) {
    return CANONICAL_NAMES[nameLower];
  }

  let canonicalName = name.trim();

  if (businessCategory === 'software' && name.replace(/\s/g, '').length <= 6) {
    const tld = domain.split('.').pop()?.toLowerCase() ?? '';
    const tldSuffix = TLD_QUALIFIERS[tld] ?? '';
    if (tldSuffix && !canonicalName.toLowerCase().endsWith(tldSuffix.toLowerCase())) {
      canonicalName = `${canonicalName} ${tldSuffix}`;
    } else if (!tldSuffix && productTopics[0]) {
      const firstWord = productTopics[0].split(/\s+/)[0] ?? '';
      if (firstWord.length >= 2 && !canonicalName.toLowerCase().includes(firstWord.toLowerCase())) {
        canonicalName = `${canonicalName} ${firstWord}`;
      }
    }
  }

  return canonicalName.trim();
}

function generateQueryMatrix(identity: IdentityInput): GeneratedQuery[] {
  const name = identity.primaryEntity.trim();
  const canonicalName = buildCanonicalName(identity);
  const queries: GeneratedQuery[] = [];
  const seen = new Set<string>();

  const addQuery = (
    rawText: string,
    intent: IntentType,
    rationale: string,
    brandScoped = false
  ) => {
    const normalizedText = sanitizeQueryPhrase(rawText, canonicalName);
    if (!isMeaningfulQuery(normalizedText)) return;

    const dedupeKey = normalizedText.toLowerCase();
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    queries.push({
      rawText,
      normalizedText,
      intent,
      rationale,
      brandScoped,
    });
  };

  // Core identity queries
  addQuery(`what is ${name}`, 'direct', 'Core identity query', false);
  if (canonicalName !== name) {
    addQuery(`what is ${canonicalName}`, 'direct', 'Canonical identity query', true);
  }

  addQuery(`${name} reviews`, 'direct', 'Reputation query', false);
  if (canonicalName !== name) {
    addQuery(`${canonicalName} reviews`, 'direct', 'Canonical reputation query', true);
  }

  const primaryTopic = sanitizeQueryPhrase(identity.productTopics[0] ?? '');
  const hasStrongProductSignal = Boolean(primaryTopic && primaryTopic.length > 3);

  if (identity.businessCategory === 'software' || identity.businessCategory === 'organization') {
    if (hasStrongProductSignal) {
      addQuery(`${name} ${primaryTopic}`, 'intent', `Category discovery: "${primaryTopic}"`, true);
      addQuery(
        `${name} ${primaryTopic} features`,
        'intent',
        `Feature query for "${primaryTopic}"`,
        true
      );
      if (canonicalName !== name) {
        addQuery(
          `${canonicalName} ${primaryTopic}`,
          'intent',
          `Canonical category discovery: "${primaryTopic}"`,
          true
        );
        addQuery(
          `${canonicalName} ${primaryTopic} features`,
          'intent',
          `Canonical feature query for "${primaryTopic}"`,
          true
        );
      }
    } else {
      addQuery(`what does ${name} do`, 'direct', 'Brand identity probe', false);
      addQuery(`${name} features`, 'intent', 'Feature exploration', false);
      addQuery(`how to use ${name}`, 'intent', 'Usage query', false);
      addQuery(`${name} alternatives`, 'comparative', 'Alternative-seeking probe', false);
      addQuery(`${name} vs competitors`, 'comparative', 'Competitive presence probe', false);
      addQuery(`is ${name} legit`, 'longtail', 'Trust check', false);

      if (canonicalName !== name) {
        addQuery(`what does ${canonicalName} do`, 'direct', 'Canonical brand identity probe', true);
        addQuery(`${canonicalName} features`, 'intent', 'Canonical feature exploration', true);
        addQuery(`how to use ${canonicalName}`, 'intent', 'Canonical usage query', true);
        addQuery(
          `${canonicalName} alternatives`,
          'comparative',
          'Canonical alternative-seeking probe',
          true
        );
        addQuery(
          `${canonicalName} vs competitors`,
          'comparative',
          'Canonical competitive probe',
          true
        );
        addQuery(`is ${canonicalName} legit`, 'longtail', 'Canonical trust check', true);
      }
    }
  } else if (identity.businessCategory === 'ecommerce') {
    const product = sanitizeQueryPhrase(identity.h1Texts[0] ?? 'products');
    addQuery(`buy ${product}`, 'intent', 'Purchase-intent query', false);
    addQuery(`${name} shipping`, 'longtail', 'E-commerce trust query', false);
    addQuery(`is ${name} legit`, 'longtail', 'Trust/scam-check query', false);
  } else if (identity.businessCategory === 'media') {
    addQuery(`${name} shows`, 'intent', 'Content discovery query', false);
    addQuery(`${name} schedule`, 'intent', 'Schedule query', false);
    addQuery(`${name} news`, 'intent', 'News/editorial query', false);
    addQuery(`${name} entertainment`, 'intent', 'Genre query', false);
    addQuery(`${name} network`, 'direct', 'Brand disambiguation query', false);
    addQuery(`best shows on ${name}`, 'comparative', 'Ranking query', false);
  } else {
    const schemaFallback = identity.schemaTypes.find(
      (t) => t !== 'Organization' && t !== 'WebPage' && t !== 'WebSite'
    );
    const phraseCategory = identity.repeatedPhrases
      .map((p) => sanitizeQueryPhrase(p))
      .find(
        (p) =>
          p.length > 5 &&
          !/^(sign up|log in|get started|click here|learn more|read more|view all|see all)/i.test(p)
      );

    const category = phraseCategory || sanitizeQueryPhrase(schemaFallback ?? '');
    if (category && category.length > 3) {
      addQuery(category, 'category', `Category/topic query from page signals`, false);
    }

    if (identity.h1Texts[1] && !phraseCategory) {
      const secondary = sanitizeQueryPhrase(identity.h1Texts[1]);
      if (secondary && !/^(you|your)\b/i.test(secondary) && secondary.length > 3) {
        addQuery(secondary, 'category', `Secondary heading topic`, false);
      }
    }

    addQuery(`${name} vs competitors`, 'comparative', 'Comparative query', false);
    addQuery(`is ${name} legitimate`, 'longtail', 'Trust query', false);
  }

  if (
    identity.schemaTypes.includes('Organization') ||
    identity.schemaTypes.includes('Corporation')
  ) {
    addQuery(`${name} company`, 'longtail', 'Organization disambiguation query', false);
    if (canonicalName !== name) {
      addQuery(
        `${canonicalName} company`,
        'longtail',
        'Canonical organization disambiguation query',
        true
      );
    }
  }

  return queries;
}

function inferType(intent: string): 'audit' | 'checker' | 'report' | 'analysis' | 'tool' {
  const i = intent.toLowerCase();
  if (i.includes('audit')) return 'audit';
  if (i.includes('checker') || i.includes('check')) return 'checker';
  if (i.includes('report') || i.includes('score')) return 'report';
  if (
    i.includes('how ') ||
    i.includes('why ') ||
    i.includes('meaning') ||
    i.includes('definition') ||
    i.includes('comparison')
  ) {
    return 'analysis';
  }
  return 'tool';
}

function generateQueries(): Query[] {
  const queries: Query[] = [];
  const seen = new Set<string>();

  const allIntents = [
    ...CORE_QUERY_INTENTS.map((intent) => ({
      intent,
      source: 'core_product_seed' as const,
      dataset: 'public_marketing' as const,
    })),
    ...GSC_QUERY_INTENTS.map((intent) => ({
      intent,
      source: 'public_gsc_seed' as const,
      dataset: 'public_marketing' as const,
    })),
  ];

  for (const row of allIntents) {
    const slug = normalize(row.intent);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    queries.push({
      slug,
      rawText: row.intent,
      normalizedText: row.intent,
      canonical: `https://aivis.biz/query/${slug}`,
      intent: inferType(row.intent) as any,
      rationale: 'Seed query from product/GSC dataset',
      brandScoped: false,
      type: inferType(row.intent),
      source: row.source,
      dataset: row.dataset,
    });
  }

  return queries;
}

function main() {
  console.log('[QueryGen] Generating query matrix...');

  const queries = generateQueries();
  const outputDir = path.join(__dirname, '../src/generated');
  const outputFile = path.join(outputDir, 'queries.json');

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  fs.writeFileSync(outputFile, JSON.stringify(queries, null, 2));

  console.log(`[QueryGen] Generated ${queries.length} query nodes`);
  console.log(`[QueryGen] Written to ${outputFile}`);

  const typesFile = path.join(outputDir, 'queries.d.ts');
  fs.writeFileSync(
    typesFile,
    `export interface Query {
  slug: string;
  rawText: string;
  normalizedText: string;
  canonical: string;
  intent: string;
  rationale: string;
  brandScoped: boolean;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  source: 'core_product_seed' | 'public_gsc_seed' | 'entity_identity';
  dataset: 'public_marketing';
}

export declare const queries: Query[];
`
  );

  const indexFile = path.join(outputDir, 'index.ts');
  fs.writeFileSync(
    indexFile,
    `// Auto-generated by scripts/generateQueries.ts
export * from './queries.d.js';
export { default as queries } from './queries.json' assert { type: 'json' };
`
  );

  console.log('\n=== Query Matrix Summary ===');
  console.log(`Total queries: ${queries.length}`);
  console.log(`Audit type: ${queries.filter((q) => q.type === 'audit').length}`);
  console.log(`Analysis type: ${queries.filter((q) => q.type === 'analysis').length}`);
  console.log('[QueryGen] Complete');
}

main();
