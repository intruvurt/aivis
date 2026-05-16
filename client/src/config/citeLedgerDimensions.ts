import { AlertTriangle, BarChart3, CheckCircle2, FileCode2, Layers, Search, ShieldCheck } from 'lucide-react';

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
      return 'schema';
    case 'Meta Tags & Open Graph':
      return 'metadata';
    case 'Security & Trust':
      return 'security signals';
    default:
      return methodologyName.toLowerCase();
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
    name: 'Schema and Structured Data',
    methodologyName: 'Schema & Structured Data',
    weight: 20,
    icon: FileCode2,
    detail: 'Whether your page speaks the language AI parsers use.',
    signals:
      'JSON-LD presence, type appropriateness (Organization, Article, FAQ, Product, HowTo), relationship completeness, entity references, and schema validity. AiVIS Cite Ledger evaluates over 18 schema.org types.',
    whyItMatters:
      'Structured data is the only machine-readable declaration of what a page is, who published it, and when. Without JSON-LD, AI models must infer entity identity from context and often infer incorrectly. Hard-blocker: zero structured data caps composite score at 52.',
  },
  {
    name: 'Content Depth',
    methodologyName: 'Content Depth',
    weight: 18,
    icon: Layers,
    detail: 'Whether your page has enough substance to be worth extracting.',
    signals:
      'Word count, topical coverage breadth, factual claim density, evidence presence, explanatory depth, and originality of claims.',
    whyItMatters:
      'When two sources cover the same topic, AI models preferentially extract from the source with denser, more specific claims.',
  },
  {
    name: 'Technical Trust',
    methodologyName: 'Technical Trust',
    weight: 15,
    icon: ShieldCheck,
    detail: 'Whether your delivery stack signals reliability to crawlers.',
    signals:
      'Robots.txt crawler access (GPTBot, ClaudeBot, PerplexityBot, Googlebot, Applebot-Extended), sitemap presence, llms.txt governance, canonical correctness, and machine-readable delivery paths.',
    whyItMatters:
      'If an AI crawler is blocked at robots level, the rest of the audit is irrelevant.',
  },
  {
    name: 'Meta Tags and Open Graph',
    methodologyName: 'Meta Tags & Open Graph',
    weight: 15,
    icon: BarChart3,
    detail: 'Whether page identity and intent are clearly declared.',
    signals:
      'Title specificity, meta description quality, Open Graph completeness, canonical URL consistency, hreflang presence, and image metadata.',
    whyItMatters:
      'AI models use meta descriptions and OG tags as pre-compressed summaries.',
  },
  {
    name: 'AI Readability',
    methodologyName: 'AI Readability',
    weight: 12,
    icon: Search,
    detail: 'Whether content structure is machine-extractable.',
    signals:
      'Direct answer density, Q&A structure, extractable factual claims, concise phrasing, answer completeness, and resistance to hallucination triggers.',
    whyItMatters:
      'AI answer engines extract fragments, not full pages.',
  },
  {
    name: 'Heading Structure',
    methodologyName: 'Heading Structure',
    weight: 10,
    icon: AlertTriangle,
    detail: 'Whether topic hierarchy is clear and consistent.',
    signals:
      'Single H1 presence, title-H1 alignment, heading hierarchy logic, section density, specificity of sub-headings, and question-oriented structure.',
    whyItMatters:
      'Headings are a primary structural signal for AI extraction.',
  },
  {
    name: 'Security and Trust',
    methodologyName: 'Security & Trust',
    weight: 10,
    icon: CheckCircle2,
    detail: 'Whether domain and transport signals support legitimacy.',
    signals:
      'HTTPS enforcement, mixed-content safety, certificate validity, and baseline trust signals that reduce citation risk during retrieval and rendering.',
    whyItMatters:
      'Answer systems avoid citing sources that look unstable or unsafe.',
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
  version: '2026.05.15',
  lastUpdated: '2026-05-15',
  dimensionCount: CITE_LEDGER_DIMENSIONS.length,
  weightTotal: CITE_LEDGER_DIMENSIONS.reduce((sum, dimension) => sum + dimension.weight, 0),
  weightSummary: CITE_LEDGER_WEIGHT_SUMMARY,
  compositeFormula: CITE_LEDGER_COMPOSITE_FORMULA,
  contractHash: fnv1aHash(CITE_LEDGER_CONTRACT_HASH_INPUT),
} as const;

