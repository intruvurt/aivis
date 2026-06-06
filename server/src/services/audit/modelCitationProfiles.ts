/**
 * Model-Specific Citation Analysis , reusable, deterministic.
 *
 * Each major AI answer engine cites differently. This module encodes HOW each
 * model actually selects/cites sources (crawler, retrieval mode, the signals it
 * weighs) and scores a page PER MODEL from the real scraped evidence, then emits
 * model-specific remediation. Same evidence → same result (no model calls).
 *
 * Behaviors are grounded in documented model citation practice:
 *  - Perplexity  : live web search every query; favors freshness, clear sourcing,
 *                  structured Q&A, llms.txt; cites numbered sources.
 *  - ChatGPT     : GPTBot crawl + training + browse; entity clarity (Org schema,
 *                  sameAs), structured data, extractable answers.
 *  - Claude      : ClaudeBot web access + training; accuracy/nuance, clean heading
 *                  structure, author/authority signals, depth.
 *  - Google AI   : Google index + E-E-A-T; FAQ/HowTo schema, author/org entity,
 *    Overviews     meta quality, freshness, fast pages.
 *
 * The model's own crawler is a HARD GATE: if it is blocked, that model cannot
 * cite the page regardless of other signals, so the score is capped.
 */

import type { SSFREvidenceItem } from '../../../../shared/types.js';

export type CitationModelId = 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';

interface WeightedSignal {
  key: string;        // evidence_key
  weight: number;     // contribution to 0-100
  label: string;      // human label
  fix: string;        // model-specific remediation when missing/partial
}

interface ModelProfile {
  id: CitationModelId;
  name: string;
  /** Crawler user-agents (as keyed in ai_crawler_access) that gate this model. */
  bots: string[];
  /** One-line description of how this model retrieves/cites. */
  retrieval: string;
  signals: WeightedSignal[];
}

const MODEL_PROFILES: ModelProfile[] = [
  {
    id: 'perplexity',
    name: 'Perplexity',
    bots: ['PerplexityBot', 'pplxbot'],
    retrieval: 'Searches the live web on every query and cites numbered sources. Rewards freshness, clear sourcing, and structured, directly-quotable answers.',
    signals: [
      { key: 'llms_txt', weight: 14, label: 'llms.txt', fix: 'Publish an llms.txt pointing Perplexity to your best, canonical pages.' },
      { key: 'tldr_block', weight: 16, label: 'Extractable answer block', fix: 'Lead with a short, quotable answer block (TL;DR) , Perplexity quotes concise passages.' },
      { key: 'question_headings', weight: 14, label: 'Question-style headings', fix: 'Use question H2s with a direct answer in the first sentence beneath each.' },
      { key: 'external_links', weight: 12, label: 'Outbound sources', fix: 'Cite authoritative sources , Perplexity favors pages that themselves source claims.' },
      { key: 'json_ld_schemas', weight: 12, label: 'Structured data', fix: 'Add JSON-LD so Perplexity can extract and attribute the entity.' },
      { key: 'word_count', weight: 12, label: 'Content depth', fix: 'Add specific, factual depth , thin pages lose to denser sources.' },
      { key: 'meta_description', weight: 10, label: 'Meta summary', fix: 'Write a precise meta description Perplexity can use as a snippet.' },
      { key: 'sitemap', weight: 10, label: 'Sitemap (discovery/freshness)', fix: 'Keep an XML sitemap with accurate lastmod so fresh content is found fast.' },
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    bots: ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot'],
    retrieval: 'Crawls with GPTBot for training and browses for live answers. Rewards entity clarity (Organization schema + sameAs) and cleanly extractable, structured content.',
    signals: [
      { key: 'organization_schema', weight: 18, label: 'Organization schema', fix: 'Add Organization JSON-LD so ChatGPT can identify and attribute your brand.' },
      { key: 'same_as_links', weight: 16, label: 'sameAs entity links', fix: 'Add sameAs links (LinkedIn, X, GitHub, Wikidata) to disambiguate your entity.' },
      { key: 'json_ld_schemas', weight: 14, label: 'Structured data', fix: 'Add JSON-LD (Article/FAQ/Product) matching the page intent.' },
      { key: 'faq_schema', weight: 12, label: 'FAQ schema', fix: 'Add FAQPage schema , ChatGPT extracts Q&A pairs directly.' },
      { key: 'tldr_block', weight: 12, label: 'Extractable answer block', fix: 'Lead with a direct, quotable answer near the top of the page.' },
      { key: 'word_count', weight: 12, label: 'Content depth', fix: 'Provide comprehensive, specific content , thin pages are rarely cited.' },
      { key: 'heading_hierarchy', weight: 8, label: 'Heading structure', fix: 'Use a clean H1→H2→H3 hierarchy ChatGPT can parse into sections.' },
      { key: 'author_entity', weight: 8, label: 'Author entity', fix: 'Add author/Person markup to strengthen attribution.' },
    ],
  },
  {
    id: 'claude',
    name: 'Claude',
    bots: ['ClaudeBot', 'anthropic-ai', 'Anthropic-ai'],
    retrieval: 'Uses ClaudeBot for web access plus training data, optimizing for accuracy and nuance. Rewards clean structure, authoritative authorship, and factual depth.',
    signals: [
      { key: 'heading_hierarchy', weight: 16, label: 'Heading structure', fix: 'Use a single H1 and logical H2/H3 sections , Claude parses structure for accuracy.' },
      { key: 'author_entity', weight: 16, label: 'Author / authority', fix: 'Add named author + Person/Organization markup , Claude weighs authorship for trust.' },
      { key: 'word_count', weight: 14, label: 'Content depth', fix: 'Provide thorough, accurate coverage , Claude favors comprehensive sources.' },
      { key: 'external_links', weight: 12, label: 'Cited sources', fix: 'Reference authoritative sources to support factual claims.' },
      { key: 'json_ld_schemas', weight: 12, label: 'Structured data', fix: 'Add JSON-LD so Claude can resolve the entity and context.' },
      { key: 'organization_schema', weight: 12, label: 'Organization schema', fix: 'Add Organization schema for clear publisher identity.' },
      { key: 'h1_heading', weight: 10, label: 'Single clear H1', fix: 'Use exactly one descriptive H1 stating the page topic.' },
      { key: 'meta_description', weight: 8, label: 'Meta summary', fix: 'Write an accurate meta description summarizing the page.' },
    ],
  },
  {
    id: 'google_ai',
    name: 'Google AI Overviews',
    bots: ['Google-Extended', 'Googlebot'],
    retrieval: "Draws from Google's index with E-E-A-T weighting. Rewards FAQ/HowTo schema, author/organization entity signals, strong metadata, and freshness.",
    signals: [
      { key: 'faq_schema', weight: 18, label: 'FAQ schema', fix: 'Add FAQPage schema , AI Overviews heavily favor structured Q&A.' },
      { key: 'json_ld_schemas', weight: 14, label: 'Structured data', fix: 'Add Article/HowTo/Product schema matching the page.' },
      { key: 'author_entity', weight: 14, label: 'Author (E-E-A-T)', fix: 'Add author markup with credentials , E-E-A-T drives Overview inclusion.' },
      { key: 'organization_schema', weight: 12, label: 'Organization (E-E-A-T)', fix: 'Add Organization schema with logo, sameAs, and contact for trust.' },
      { key: 'meta_description', weight: 12, label: 'Meta quality', fix: 'Write a strong, specific meta description and title.' },
      { key: 'heading_hierarchy', weight: 10, label: 'Heading structure', fix: 'Use clear, descriptive headings for snippet/Overview extraction.' },
      { key: 'sitemap', weight: 10, label: 'Sitemap / freshness', fix: 'Maintain an XML sitemap with accurate lastmod for crawl freshness.' },
      { key: 'same_as_links', weight: 10, label: 'sameAs (Knowledge Graph)', fix: 'Add sameAs incl. Wikidata to strengthen Knowledge Graph entity resolution.' },
    ],
  },
];

export interface ModelCitationGap {
  label: string;
  severity: 'critical' | 'high' | 'medium';
  remediation: string;
}

export interface ModelCitationResult {
  model: CitationModelId;
  name: string;
  retrieval: string;
  /** 0-100 model-specific citation readiness. */
  score: number;
  /** Whether the model's own crawler can reach the page. */
  crawlerAccess: 'allowed' | 'blocked' | 'unknown';
  strengths: string[];
  gaps: ModelCitationGap[];
}

function evStatus(evidence: SSFREvidenceItem[], key: string): 'present' | 'partial' | 'missing' {
  const item = evidence.find((e) => e.evidence_key === key);
  if (!item) return 'missing';
  if (item.status === 'present') return 'present';
  if (item.status === 'partial') return 'partial';
  return 'missing';
}

function statusValue(s: 'present' | 'partial' | 'missing'): number {
  return s === 'present' ? 1 : s === 'partial' ? 0.5 : 0;
}

/** Resolve the model's crawler access from the ai_crawler_access evidence map. */
function crawlerAccessFor(evidence: SSFREvidenceItem[], bots: string[]): 'allowed' | 'blocked' | 'unknown' {
  const item = evidence.find((e) => e.evidence_key === 'ai_crawler_access');
  const map = (item?.value && typeof item.value === 'object' ? item.value : {}) as Record<string, boolean>;
  if (Object.keys(map).length === 0) return 'unknown';
  let sawAny = false;
  for (const bot of bots) {
    if (bot in map) {
      sawAny = true;
      if (map[bot] === false) return 'blocked';
    }
    // case-insensitive fallback
    const hit = Object.keys(map).find((k) => k.toLowerCase() === bot.toLowerCase());
    if (hit) {
      sawAny = true;
      if (map[hit] === false) return 'blocked';
    }
  }
  return sawAny ? 'allowed' : 'unknown';
}

export function analyzeModelCitation(model: CitationModelId, evidence: SSFREvidenceItem[]): ModelCitationResult {
  const profile = MODEL_PROFILES.find((p) => p.id === model)!;
  const access = crawlerAccessFor(evidence, profile.bots);

  let raw = 0;
  const strengths: string[] = [];
  const gaps: ModelCitationGap[] = [];

  for (const sig of profile.signals) {
    const st = evStatus(evidence, sig.key);
    raw += sig.weight * statusValue(st);
    if (st === 'present') {
      strengths.push(sig.label);
    } else {
      gaps.push({
        label: sig.label,
        severity: sig.weight >= 15 ? 'high' : 'medium',
        remediation: sig.fix,
      });
    }
  }

  let score = Math.round(raw);

  // Hard gate: blocked crawler caps the score and is the #1 fix.
  if (access === 'blocked') {
    score = Math.min(score, 20);
    gaps.unshift({
      label: `${profile.bots[0]} is blocked`,
      severity: 'critical',
      remediation: `Allow ${profile.bots[0]} in robots.txt , while blocked, ${profile.name} cannot crawl or cite this page at all.`,
    });
  }

  // Order gaps by severity, highest-weight first (already roughly ordered).
  const sev = (g: ModelCitationGap) => (g.severity === 'critical' ? 0 : g.severity === 'high' ? 1 : 2);
  gaps.sort((a, b) => sev(a) - sev(b));

  return {
    model: profile.id,
    name: profile.name,
    retrieval: profile.retrieval,
    score: Math.max(0, Math.min(100, score)),
    crawlerAccess: access,
    strengths,
    gaps: gaps.slice(0, 6),
  };
}

/** Analyze all four models for a page from its evidence. Deterministic. */
export function analyzeAllModels(evidence: SSFREvidenceItem[]): ModelCitationResult[] {
  return MODEL_PROFILES.map((p) => analyzeModelCitation(p.id, evidence));
}

export const MODEL_CITATION_IDS: CitationModelId[] = ['chatgpt', 'perplexity', 'claude', 'google_ai'];
