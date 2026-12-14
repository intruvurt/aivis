import { secureRandomChoice } from './secureRandom.js';

export type LongTailQueryCategory =
  'pain' | 'future' | 'curiosity' | 'solution' | 'business_impact' | 'comparison';

export type LongTailQueryIntent = 'urgent_help' | 'question' | 'audit' | 'fix' | 'awareness';

export interface LongTailQuery {
  query: string;
  category: LongTailQueryCategory;
  intent: LongTailQueryIntent;
  priority: 1 | 2 | 3;
}

export const longTailQueries: readonly LongTailQuery[] = [
  {
    query: 'my business website is at 1% visibility please help me',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'why is AI not citing my website at all in 2026',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'my site used to rank but now ChatGPT and Perplexity ignore it',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'ChatGPT knows my competitors but not me why',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'AI answer engines completely ignore my content what do I do',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },

  { query: 'is SEO changing faster in 2026', category: 'future', intent: 'question', priority: 2 },
  {
    query: 'what does SEO even mean anymore with AI search in 2026',
    category: 'future',
    intent: 'question',
    priority: 2,
  },
  {
    query: 'how to rank in AI answers instead of Google in 2026',
    category: 'future',
    intent: 'fix',
    priority: 1,
  },

  {
    query: 'how visible is my website to ChatGPT Claude and Perplexity',
    category: 'curiosity',
    intent: 'audit',
    priority: 1,
  },
  {
    query: 'what does AI actually see when it looks at my website',
    category: 'curiosity',
    intent: 'audit',
    priority: 1,
  },
  {
    query: 'free AI visibility audit for my website',
    category: 'curiosity',
    intent: 'audit',
    priority: 1,
  },

  {
    query: 'how to fix low AI visibility score for my website',
    category: 'solution',
    intent: 'fix',
    priority: 1,
  },
  {
    query: 'how to make my content AI-citable in 2026',
    category: 'solution',
    intent: 'fix',
    priority: 1,
  },
  { query: 'improve my cite ledger score fast', category: 'solution', intent: 'fix', priority: 1 },

  {
    query: 'how much traffic am I losing because AI doesn’t cite me',
    category: 'business_impact',
    intent: 'awareness',
    priority: 1,
  },
  {
    query: 'I pay for SEO but get zero AI traffic in 2026',
    category: 'business_impact',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'AI is stealing my content but not linking back what now',
    category: 'business_impact',
    intent: 'urgent_help',
    priority: 1,
  },

  {
    query: 'why does AI cite my competitors but not me 2026',
    category: 'comparison',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'ChatGPT cites competitors more than my business',
    category: 'comparison',
    intent: 'question',
    priority: 1,
  },
  {
    query: 'Perplexity mentions competitors but ignores my site',
    category: 'comparison',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'how do I beat my competitors in AI citations',
    category: 'comparison',
    intent: 'fix',
    priority: 1,
  },
  {
    query: 'AI visibility comparison my site vs competitors',
    category: 'comparison',
    intent: 'audit',
    priority: 1,
  },
  {
    query: 'Claude cites competitors but not my brand why',
    category: 'comparison',
    intent: 'question',
    priority: 1,
  },
  {
    query: 'Google AI Overviews favor my competitors over me',
    category: 'comparison',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'competitor AI citation analysis tool',
    category: 'comparison',
    intent: 'audit',
    priority: 2,
  },
  {
    query: 'why my competitors rank higher in AI answers 2026',
    category: 'comparison',
    intent: 'question',
    priority: 1,
  },

  {
    query: 'my small business is invisible to AI in 2026',
    category: 'pain',
    intent: 'urgent_help',
    priority: 1,
  },
  {
    query: 'how to increase AI citations for my website',
    category: 'solution',
    intent: 'fix',
    priority: 1,
  },
] as const;

export const LONG_TAIL_QUERIES = longTailQueries;

export const HOMEPAGE_HERO_QUERY_ROTATION = [
  'my business website is at 1% visibility please help me',
  'why is AI not citing my website at all in 2026',
  'why does AI cite my competitors but not me 2026',
] as const;

export const HOMEPAGE_FAQ_QUERY_SEEDS = [
  'is SEO changing faster in 2026',
  'why is my website at 1% visibility in AI answers',
  'how do I make AI actually cite my business',
  'what is a cite ledger score and why does it matter',
] as const;

export function getTopQueries(count = 10, category?: LongTailQuery['category']): LongTailQuery[] {
  const filtered = category
    ? longTailQueries.filter((entry) => entry.category === category)
    : longTailQueries;
  return filtered
    .slice()
    .sort((left, right) => left.priority - right.priority)
    .slice(0, count);
}

export function getLongTailKeywordString(limit = 12): string {
  return getTopQueries(limit)
    .map((entry) => entry.query)
    .join(', ');
}

export function getRandomQuery(): LongTailQuery {
  return secureRandomChoice(longTailQueries);
}

export default longTailQueries;
