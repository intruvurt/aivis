import { Activity, AlertTriangle, ExternalLink, FileCode2, Fingerprint, RefreshCw, Search } from 'lucide-react';

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function toPlainLanguageLabel(
  methodologyName: (typeof CITE_LEDGER_DIMENSIONS)[number]['methodologyName']
): string {
  switch (methodologyName) {
    case 'Entity Integrity':
      return 'entity identity';
    case 'Answer Readiness':
      return 'answer structure';
    case 'Structured Data Quality':
      return 'structured data';
    case 'Retrieval & Crawl Authority':
      return 'crawl authority';
    case 'Freshness & Maintenance':
      return 'content freshness';
    case 'External Corroboration':
      return 'external validation';
    case 'Interpretation Stability':
      return 'interpretation stability';
    default:
      return (methodologyName as string).toLowerCase();
  }
}

function toOxfordList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export const CITE_LEDGER_DIMENSIONS = [
  {
    name: 'Entity Integrity',
    methodologyName: 'Entity Integrity',
    weight: 22,
    icon: Fingerprint,
    detail: 'Whether your entity can be unambiguously resolved by AI models.',
    signals:
      'Organization/SoftwareApplication/WebPage schema with sameAs and identifier fields, consistent entity mentions with links to about/author pages, DefinedTerm markup for key claims, Author/Person schema with verifiable profiles.',
    whyItMatters:
      'Models must resolve "who/what this is" before trusting or citing. Weak identity leads to hallucination risk or competitor substitution. Hard-blocker: zero Entity Integrity caps composite score at 50.',
  },
  {
    name: 'Answer Readiness',
    methodologyName: 'Answer Readiness',
    weight: 20,
    icon: Search,
    detail: 'Whether your content is structured for direct, extractable answers.',
    signals:
      'Answer-first paragraphs under 60 words, TL;DR/summary blocks near the top, question-style headings with direct answers, self-contained chunks (134–167 words ideal), inline evidence with stats and sources.',
    whyItMatters:
      'Frontier models (especially RAG-heavy ones like Perplexity) extract clean, quotable passages. This is the #1 predictor of actual inclusion in generated answers.',
  },
  {
    name: 'Structured Data Quality',
    methodologyName: 'Structured Data Quality',
    weight: 17,
    icon: FileCode2,
    detail: 'Whether machine-readable markup is complete, valid, and semantically appropriate.',
    signals:
      'Valid JSON-LD with no errors, high-value schema types (FAQPage, HowTo, Product, Article, SoftwareApplication), coverage depth beyond basic fields, llms.txt with entity declarations and QA pairs, no conflicting markup.',
    whyItMatters:
      'Provides explicit ground truth that models cross-reference against text. Critical for zero-hallucination citation.',
  },
  {
    name: 'Retrieval & Crawl Authority',
    methodologyName: 'Retrieval & Crawl Authority',
    weight: 14,
    icon: Activity,
    detail: 'Whether your page is reliably discoverable and indexable by AI crawlers.',
    signals:
      'Load time under 3 seconds, core web vitals, proper canonicals and internal linking, sitemap freshness with lastmod coverage, llms.txt and robots.txt AI bot allowances, HTTPS, semantic HTML landmarks.',
    whyItMatters:
      'AI systems have strict crawl budgets and timeouts. Poor signals mean the page is never retrieved, making everything else irrelevant.',
  },
  {
    name: 'Freshness & Maintenance',
    methodologyName: 'Freshness & Maintenance',
    weight: 11,
    icon: RefreshCw,
    detail: 'Whether your content signals ongoing relevance and active stewardship.',
    signals:
      'dateModified vs datePublished delta, explicit "Last updated" indicators, content update cadence evidence, broken link rate, policy staleness.',
    whyItMatters:
      'Strong recency bias in 2026 models: 65%+ of citations target content published or updated within the last year. Stale pages suffer rapid decay in citation probability.',
  },
  {
    name: 'External Corroboration',
    methodologyName: 'External Corroboration',
    weight: 10,
    icon: ExternalLink,
    detail: 'Whether your entity and claims are validated outside the page itself.',
    signals:
      'Publisher and author authority signals, external mentions detectable via link graph diversity, Review/AggregateRating schema with real data, E-E-A-T markers (experience, expertise, authoritativeness, trustworthiness).',
    whyItMatters:
      'Models increasingly cross-check claims against external sources. External validation dramatically boosts trust score and citation probability.',
  },
  {
    name: 'Interpretation Stability',
    methodologyName: 'Interpretation Stability',
    weight: 6,
    icon: AlertTriangle,
    detail: 'Whether your entity resists misinterpretation or competitive displacement.',
    signals:
      'Low-ambiguity language, competitive substitution risk signals, consistent title and description identity, schema and content alignment, og:type and canonical URL consistency.',
    whyItMatters:
      'Prevents models from substituting competitors or hallucinating entity variations when synthesizing answers.',
  },
] as const;

export const CITE_LEDGER_WEIGHT_SUMMARY = CITE_LEDGER_DIMENSIONS
  .map((dimension) => `${dimension.methodologyName} (${dimension.weight}%)`)
  .join(', ');

export const CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY = toOxfordList(
  CITE_LEDGER_DIMENSIONS.map((dimension) => toPlainLanguageLabel(dimension.methodologyName))
);

export const CITE_LEDGER_COMPOSITE_FORMULA = CITE_LEDGER_DIMENSIONS.map(
  (dimension) => `${dimension.methodologyName} * ${(dimension.weight / 100).toFixed(2)}`
).join(' + ');

const CITE_LEDGER_CONTRACT_SOURCE = CITE_LEDGER_DIMENSIONS.map(
  (dimension) => `${dimension.methodologyName}:${dimension.weight}`
).join('|');

const CITE_LEDGER_CONTRACT_HASH_INPUT = [
  CITE_LEDGER_CONTRACT_SOURCE,
  CITE_LEDGER_WEIGHT_SUMMARY,
  CITE_LEDGER_COMPOSITE_FORMULA,
].join('||');

export const CITE_LEDGER_SCORING_MANIFEST = {
  version: '2026.06.13',
  lastUpdated: '2026-06-13',
  dimensionCount: CITE_LEDGER_DIMENSIONS.length,
  weightTotal: CITE_LEDGER_DIMENSIONS.reduce((sum, dimension) => sum + dimension.weight, 0),
  weightSummary: CITE_LEDGER_WEIGHT_SUMMARY,
  compositeFormula: CITE_LEDGER_COMPOSITE_FORMULA,
  contractHash: fnv1aHash(CITE_LEDGER_CONTRACT_HASH_INPUT),
} as const;

