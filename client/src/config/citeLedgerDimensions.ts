import {
  Activity,
  AlertTriangle,
  BarChart3,
  ExternalLink,
  FileCode2,
  Fingerprint,
  RefreshCw,
  Search,
  ShieldCheck,
  Zap,
} from 'lucide-react';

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
    case 'Schema & Structured Data':
      return 'structured data quality';
    case 'Entity & Heading Signals':
      return 'entity clarity';
    case 'Authority & E-E-A-T':
      return 'authority and E-E-A-T';
    case 'Meta Tags & Open Graph':
      return 'metadata completeness';
    case 'Content Depth':
      return 'content depth';
    case 'Crawlability & Bot Access':
      return 'crawlability and bot access';
    case 'Renderability & Page Speed':
      return 'renderability and page speed';
    case 'Citation Signal Quality':
      return 'citation signal quality';
    case 'Indexability & Link Graph':
      return 'indexability and link graph';
    case 'Security & Trust Signals':
      return 'security and trust signals';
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
    name: 'Schema & Structured Data',
    methodologyName: 'Schema & Structured Data',
    weight: 18,
    icon: FileCode2,
    detail: 'Whether JSON-LD structured data is present, complete, and semantically accurate.',
    signals:
      'JSON-LD presence (hard blocker if absent), schema type coverage and multi-type diversity, entity and relationship completeness, structured data syntax validity, high-value types (Organization, SoftwareApplication, FAQPage, HowTo, Article).',
    whyItMatters:
      'Provides explicit machine-readable ground truth that AI systems cross-reference against page text. Missing JSON-LD is a hard blocker — a single absence caps the composite score at 79.',
  },
  {
    name: 'Entity & Heading Signals',
    methodologyName: 'Entity & Heading Signals',
    weight: 14,
    icon: Fingerprint,
    detail:
      'Whether the page declares a clear, unambiguous entity identity with proper heading structure.',
    signals:
      'Single H1 presence (hard blocker if absent), H2 section structure, title-to-OG title semantic consistency, entity declaration clarity, sameAs completeness, founder/author schema with verifiable profiles.',
    whyItMatters:
      'AI models must resolve "who or what this entity is" before attributing or citing. Ambiguous identity leads to hallucination risk or competitor substitution in generated answers.',
  },
  {
    name: 'Authority & E-E-A-T',
    methodologyName: 'Authority & E-E-A-T',
    weight: 12,
    icon: ShieldCheck,
    detail:
      'Off-page authority signals that AI systems evaluate when determining citation trustworthiness.',
    signals:
      'Knowledge Graph entity record, SERP top-10 organic presence, featured snippet or knowledge panel ownership, external source citations on-page, Review and AggregateRating schema with real data, E-E-A-T markers.',
    whyItMatters:
      'AI systems increasingly cross-check claims against external authority signals. Strong authority dramatically increases citation probability on competitive and contested queries.',
  },
  {
    name: 'Meta Tags & Open Graph',
    methodologyName: 'Meta Tags & Open Graph',
    weight: 10,
    icon: Search,
    detail:
      'Metadata completeness for AI extraction, crawler identification, and social graph parsing.',
    signals:
      'Title tag (hard blocker if absent), meta description, OG title and description, OG image, HTML lang attribute, hreflang targeting.',
    whyItMatters:
      'Missing title tag is a hard blocker. Metadata is the first extraction target for AI crawlers — incomplete metadata reduces entity resolution confidence before the body is parsed.',
  },
  {
    name: 'Content Depth',
    methodologyName: 'Content Depth',
    weight: 10,
    icon: BarChart3,
    detail: 'Whether the page contains sufficient substance for AI systems to extract and cite.',
    signals:
      'Word count of at least 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence, answer-first paragraphs under 60 words, self-contained extractable chunks.',
    whyItMatters:
      'RAG-heavy systems like Perplexity extract clean, quotable passages. Thin pages below 300 words are deprioritized even when their schema and metadata are complete.',
  },
  {
    name: 'Crawlability & Bot Access',
    methodologyName: 'Crawlability & Bot Access',
    weight: 8,
    icon: Activity,
    detail: 'Whether AI crawlers can access, retrieve, and index this page.',
    signals:
      'robots.txt accessibility, AI crawler permissions — GPTBot, ClaudeBot, PerplexityBot, Google-Extended (hard blocker if any blocked), llms.txt advisory file presence and quality.',
    whyItMatters:
      'Blocked AI crawlers are a hard blocker. A single disallow rule targeting AI bots prevents citation entirely — the rest of the optimization stack becomes irrelevant.',
  },
  {
    name: 'Renderability & Page Speed',
    methodologyName: 'Renderability & Page Speed',
    weight: 8,
    icon: Zap,
    detail:
      'Technical rendering signals that affect AI retrieval reliability and extraction completeness.',
    signals:
      'Page load time under 3 seconds, LCP under 2500 ms, images present, image alt text coverage of at least 80%, semantic HTML landmarks, no render-blocking critical content.',
    whyItMatters:
      'AI systems have strict crawl budgets and timeouts. Pages that load slowly or require JavaScript rendering for critical content are often partially or not retrieved.',
  },
  {
    name: 'Citation Signal Quality',
    methodologyName: 'Citation Signal Quality',
    weight: 8,
    icon: ExternalLink,
    detail: 'Signals that make the page easier for AI systems to quote, excerpt, and attribute.',
    signals:
      'Meta description length 110–155 chars, meta and OG description semantic consistency, TL;DR block positioned near page top, answer blocks with clear attribution anchors.',
    whyItMatters:
      'Answer engines select the most extractable passages when multiple sources cover the same topic. Clear extraction signals tip citation decisions toward your content over competitors.',
  },
  {
    name: 'Indexability & Link Graph',
    methodologyName: 'Indexability & Link Graph',
    weight: 6,
    icon: RefreshCw,
    detail:
      'Link graph signals that reinforce page authority, discoverability and topical context.',
    signals:
      'Canonical URL set correctly, internal links present, external links to authoritative sources, XML sitemap accessibility, sitemap lastmod freshness.',
    whyItMatters:
      'Link graph context helps AI site crawlers situate a page within a knowledge domain. Missing canonicals or isolated pages with no internal or external links reduce extraction confidence.',
  },
  {
    name: 'Security & Trust Signals',
    methodologyName: 'Security & Trust Signals',
    weight: 6,
    icon: AlertTriangle,
    detail: 'Trust infrastructure that AI systems verify before citing a source.',
    signals:
      'HTTPS canonical URL, language and hreflang consistency, zero evidence contradictions between schema and on-page content, policy and contact pages.',
    whyItMatters:
      'HTTP pages and schema-content contradictions generate trust penalties in retrieval pipelines. Even a technically complete page loses citation probability when trust signals contradict each other.',
  },
] as const;

export const CITE_LEDGER_WEIGHT_SUMMARY = CITE_LEDGER_DIMENSIONS.map(
  (dimension) => `${dimension.methodologyName} (${dimension.weight}%)`
).join(', ');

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
  version: '2026.06.21',
  lastUpdated: '2026-06-21',
  dimensionCount: CITE_LEDGER_DIMENSIONS.length,
  weightTotal: CITE_LEDGER_DIMENSIONS.reduce((sum, dimension) => sum + dimension.weight, 0),
  weightSummary: CITE_LEDGER_WEIGHT_SUMMARY,
  compositeFormula: CITE_LEDGER_COMPOSITE_FORMULA,
  contractHash: fnv1aHash(CITE_LEDGER_CONTRACT_HASH_INPUT),
} as const;
