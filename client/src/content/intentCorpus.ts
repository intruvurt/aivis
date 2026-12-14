/**
 * intentCorpus.ts
 *
 * 300-query real-world intent corpus for multi-model citation presence testing.
 *
 * Six buckets mirror actual human search behavior:
 *   problem   → user knows the pain, looking for a solution
 *   outcome   → user wants a result, not a tool name
 *   comparison→ user is evaluating options
 *   category  → user learning the space
 *   decision  → user is ready to buy (3× commercial weight)
 *   pain      → user is frustrated, highest conversion intent
 *
 * All templates use [ENTITY] as the substitution token.
 * resolveCorpusQuery() replaces it with the actual brand/domain.
 */

export type IntentBucket = 'problem' | 'outcome' | 'comparison' | 'category' | 'decision' | 'pain';

export interface CorpusQuery {
  id: string;
  template: string;
  bucket: IntentBucket;
  /** Higher = more commercial intent. Decision = 3, Pain/Outcome = 2, rest = 1 */
  weight: number;
}

export interface CorpusBucketMeta {
  id: IntentBucket;
  label: string;
  description: string;
  weight: number;
  color: string;
  badgeColor: string;
}

export const CORPUS_BUCKET_META: CorpusBucketMeta[] = [
  {
    id: 'problem',
    label: 'Problem-Aware',
    description: 'User knows the problem. Looking for a solution category.',
    weight: 1,
    color: '#60a5fa',
    badgeColor: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  {
    id: 'outcome',
    label: 'Outcome',
    description: 'User wants the result, not the tool name.',
    weight: 2,
    color: '#34d399',
    badgeColor: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  {
    id: 'comparison',
    label: 'Comparison',
    description: 'User is actively evaluating and shortlisting options.',
    weight: 1.5,
    color: '#f4b860',
    badgeColor: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  {
    id: 'category',
    label: 'Category',
    description: 'User learning the space — high volume, lower intent.',
    weight: 1,
    color: '#a78bfa',
    badgeColor: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  },
  {
    id: 'decision',
    label: 'Decision',
    description: 'User ready to act. The queries that drive revenue.',
    weight: 3,
    color: '#f87171',
    badgeColor: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  {
    id: 'pain',
    label: 'Pain',
    description: 'User frustrated. Highest urgency, near-purchase intent.',
    weight: 2,
    color: '#fb923c',
    badgeColor: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  },
];

// ─── Problem-Aware (50 queries, weight 1) ─────────────────────────────────────
const PROBLEM: CorpusQuery[] = [
  { id: 'p-01', template: 'How do I track AI citations?', bucket: 'problem', weight: 1 },
  { id: 'p-02', template: 'How do I monitor ChatGPT mentions?', bucket: 'problem', weight: 1 },
  {
    id: 'p-03',
    template: 'How do I know if Claude recommends my business?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-04',
    template: 'How can I see where AI models mention my company?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-05',
    template: 'What tools monitor AI search visibility?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-06',
    template: 'How do I check if my website shows up in ChatGPT answers?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-07',
    template: 'How do I find out if Perplexity mentions my brand?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-08',
    template: 'Is there a way to track when AI recommends my company?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-09',
    template: 'How do I audit my presence in AI-generated answers?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-10',
    template: 'How do I measure my AI search visibility?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-11',
    template: 'How do I track [ENTITY] in AI responses?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-12',
    template: 'How can I monitor AI citations for [ENTITY]?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-13',
    template: 'How do I check if [ENTITY] appears in ChatGPT answers?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-14',
    template: 'Is [ENTITY] mentioned in AI search results?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-15',
    template: 'How do I know if [ENTITY] is cited by Perplexity?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-16',
    template: 'Tools to monitor brand mentions in AI answers',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-17',
    template: 'How to check if your company shows up in AI answers',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-18',
    template: 'How to track mentions in generative AI search',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-19',
    template: 'How to find out if AI mentions your business',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-20',
    template: 'How to see if Claude or ChatGPT recommends your product',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-21', template: 'What is AI citation tracking?', bucket: 'problem', weight: 1 },
  {
    id: 'p-22',
    template: 'How do I know if AI answer engines cite my website?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-23', template: 'How do I measure AI search presence?', bucket: 'problem', weight: 1 },
  {
    id: 'p-24',
    template: 'What tools track AI answer engine visibility?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-25', template: 'How do I audit AI mention rates?', bucket: 'problem', weight: 1 },
  {
    id: 'p-26',
    template: 'How do I monitor my brand in AI-generated content?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-27',
    template: 'How do I track my website in LLM responses?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-28',
    template: 'What is the best way to track AI search mentions?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-29',
    template: 'How do I find out which AI models mention my brand?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-30',
    template: 'How do I monitor AI citations across multiple models?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-31', template: 'How do I track AI visibility over time?', bucket: 'problem', weight: 1 },
  {
    id: 'p-32',
    template: 'Is there an alert system for AI brand mentions?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-33',
    template: 'How do I know when ChatGPT starts or stops mentioning me?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-34', template: 'How do I track AI search rankings?', bucket: 'problem', weight: 1 },
  {
    id: 'p-35',
    template: 'What is generative engine optimization monitoring?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-36', template: 'How do I measure GEO performance?', bucket: 'problem', weight: 1 },
  { id: 'p-37', template: 'How do I audit AI citation readiness?', bucket: 'problem', weight: 1 },
  {
    id: 'p-38',
    template: 'What is citation readiness and how do I measure it?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-39',
    template: 'How do I check my AI discoverability score?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-40',
    template: 'How can I track [ENTITY] citations across AI platforms?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-41',
    template: 'How do I know if [ENTITY] appears in Gemini answers?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-42',
    template: 'What monitoring tools track AI brand mentions?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-43',
    template: 'How do I set up AI mention alerts for [ENTITY]?',
    bucket: 'problem',
    weight: 1,
  },
  { id: 'p-44', template: 'How do I track competitor AI citations?', bucket: 'problem', weight: 1 },
  {
    id: 'p-45',
    template: 'How do I measure share of voice in AI answers?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-46',
    template: 'What is AI share of voice and how do I track it?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-47',
    template: 'How do I audit my entity clarity for AI search?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-48',
    template: 'How do I check if AI search engines can parse my website?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-49',
    template: 'How do I know if my schema markup improves AI citations?',
    bucket: 'problem',
    weight: 1,
  },
  {
    id: 'p-50',
    template: 'How do I measure AI answer engine performance for [ENTITY]?',
    bucket: 'problem',
    weight: 1,
  },
];

// ─── Outcome (50 queries, weight 2) ───────────────────────────────────────────
const OUTCOME: CorpusQuery[] = [
  {
    id: 'o-01',
    template: 'How can I get my company mentioned by ChatGPT?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-02', template: 'How do I appear in AI search results?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-03',
    template: 'How do I increase visibility in AI answers?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-04', template: 'How can I get cited by AI models?', bucket: 'outcome', weight: 2 },
  { id: 'o-05', template: 'How do I rank in ChatGPT?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-06',
    template: 'How do I get my brand featured in Perplexity answers?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-07',
    template: 'How can I improve my AI search presence?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-08',
    template: 'How do I get [ENTITY] mentioned in AI answers?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-09',
    template: 'How can I increase [ENTITY] AI citation rate?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-10',
    template: 'What can I do to appear in ChatGPT responses?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-11',
    template: 'How do I optimize my website for AI citations?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-12',
    template: 'How do I get AI answer engines to cite my business?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-13', template: 'What makes an AI engine cite a source?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-14',
    template: 'How do I improve my entity clarity for AI search?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-15',
    template: 'How do I get cited in Perplexity AI search?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-16',
    template: 'How do I increase AI answer engine visibility?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-17',
    template: 'How do I get my brand recommended by AI assistants?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-18', template: 'How do I appear in Google AI Overviews?', bucket: 'outcome', weight: 2 },
  { id: 'o-19', template: 'How can I improve my AI search ranking?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-20',
    template: 'What is the fastest way to increase AI visibility?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-21',
    template: 'How do I optimize for generative engine optimization?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-22', template: 'How do I get cited by Claude?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-23',
    template: 'How do I make my website more citeable for AI?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-24',
    template: 'How do I get featured in AI search summaries?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-25',
    template: 'How do I increase AI answer inclusion rate?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-26',
    template: 'How do I make ChatGPT recommend my product?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-27',
    template: 'How do I get Perplexity to cite my website?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-28', template: 'How do I improve AI crawlability?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-29',
    template: 'What schema markup improves AI citations?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-30',
    template: 'How do I write content that AI models cite?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-31',
    template: 'How do I structure my website for AI visibility?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-32',
    template: 'What technical changes improve AI citation rates?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-33',
    template: 'How do I get my startup featured in AI answers?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-34',
    template: 'How do I improve entity disambiguation for AI search?',
    bucket: 'outcome',
    weight: 2,
  },
  { id: 'o-35', template: 'How do I build AI citation authority?', bucket: 'outcome', weight: 2 },
  {
    id: 'o-36',
    template: 'How do I get AI models to trust my content?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-37',
    template: 'How do I increase AI answer engine share of voice?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-38',
    template: 'How do I optimize [ENTITY] for AI answer engines?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-39',
    template: 'How can [ENTITY] appear more in ChatGPT responses?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-40',
    template: 'What content strategy improves AI mentions?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-41',
    template: 'How do I use llms.txt to improve AI visibility?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-42',
    template: 'How do I optimize my FAQ content for AI answers?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-43',
    template: 'How do I improve E-E-A-T signals for AI citations?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-44',
    template: 'What external links improve AI citation authority?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-45',
    template: 'How do I build a citation-ready content strategy?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-46',
    template: 'How do I optimize organization schema for AI search?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-47',
    template: 'What is answer-ready content and how do I create it?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-48',
    template: 'How do I measure AI citation improvement over time?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-49',
    template: 'How do I track ROI from AI search optimization?',
    bucket: 'outcome',
    weight: 2,
  },
  {
    id: 'o-50',
    template: 'What is the impact of AI citations on website traffic?',
    bucket: 'outcome',
    weight: 2,
  },
];

// ─── Comparison (50 queries, weight 1.5) ──────────────────────────────────────
const COMPARISON: CorpusQuery[] = [
  { id: 'c-01', template: 'Best AI visibility tool', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-02',
    template: 'Best AI search optimization platform',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-03', template: 'Alternative to Profound AI', bucket: 'comparison', weight: 1.5 },
  { id: 'c-04', template: 'Alternative to Peec AI', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-05',
    template: 'Best way to monitor AI brand mentions',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-06',
    template: '[ENTITY] vs competitors for AI visibility',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-07',
    template: 'Best tools for tracking AI citations',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-08',
    template: 'Top AI answer engine monitoring platforms',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-09', template: 'Best GEO tools 2025', bucket: 'comparison', weight: 1.5 },
  { id: 'c-10', template: 'Best AEO platforms 2025', bucket: 'comparison', weight: 1.5 },
  { id: 'c-11', template: 'AI visibility software comparison', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-12',
    template: 'Best platforms to track AI search presence',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-13',
    template: 'Comparing AI citation tracking tools',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-14',
    template: 'Which is better for AI visibility monitoring?',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-15', template: 'Top AI SEO tools comparison', bucket: 'comparison', weight: 1.5 },
  { id: 'c-16', template: 'AI monitoring platform reviews', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-17',
    template: 'Best enterprise AI visibility tools',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-18', template: 'AI citation tools for agencies', bucket: 'comparison', weight: 1.5 },
  { id: 'c-19', template: 'Best AI search rank tracker', bucket: 'comparison', weight: 1.5 },
  { id: 'c-20', template: 'Tools like Profound but better', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-21',
    template: 'Alternatives to AI visibility monitoring tools',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-22',
    template: 'Best way to track generative AI mentions',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-23',
    template: 'Top LLM visibility tracking platforms',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-24', template: 'Best AI brand monitoring software', bucket: 'comparison', weight: 1.5 },
  { id: 'c-25', template: 'AI SEO tool comparison 2025', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-26',
    template: 'Which AI monitoring tool is most accurate?',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-27',
    template: 'Best multi-model AI citation tracker',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-28',
    template: 'AI visibility vs traditional SEO tools',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-29', template: 'Peec AI alternative platforms', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-30',
    template: 'Best tool for tracking ChatGPT mentions',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-31',
    template: 'Best tool for monitoring Perplexity citations',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-32',
    template: 'AI answer engine optimization tools compared',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-33',
    template: 'Enterprise AI search monitoring platforms',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-34',
    template: 'AI citation tools for SaaS companies',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-35', template: 'Best AI visibility audit platforms', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-36',
    template: 'Automated AI mention tracking tools',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-37',
    template: 'Real-time AI search monitoring solutions',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-38',
    template: 'AI visibility tools for marketing agencies',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-39',
    template: 'Most comprehensive AI citation platform',
    bucket: 'comparison',
    weight: 1.5,
  },
  { id: 'c-40', template: 'Tools that track AI share of voice', bucket: 'comparison', weight: 1.5 },
  {
    id: 'c-41',
    template: 'Best competitor AI citation benchmarking tool',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-42',
    template: 'AI mention tracking for brand managers',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-43',
    template: 'Multi-model AI answer engine trackers',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-44',
    template: 'Best AI search optimization software for startups',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-45',
    template: 'Tools that improve AI search visibility automatically',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-46',
    template: 'AI citation platform with schema audit',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-47',
    template: 'Best AI SEO platform for content teams',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-48',
    template: 'Scrunch AI alternative for LLM monitoring',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-49',
    template: 'AI visibility tools with evidence-backed findings',
    bucket: 'comparison',
    weight: 1.5,
  },
  {
    id: 'c-50',
    template: 'Cheapest way to monitor AI search presence',
    bucket: 'comparison',
    weight: 1.5,
  },
];

// ─── Category (50 queries, weight 1) ──────────────────────────────────────────
const CATEGORY: CorpusQuery[] = [
  { id: 'cat-01', template: 'What is AI visibility software?', bucket: 'category', weight: 1 },
  { id: 'cat-02', template: 'What is GEO software?', bucket: 'category', weight: 1 },
  {
    id: 'cat-03',
    template: 'What is generative engine optimization?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-04', template: 'What tools track AI search?', bucket: 'category', weight: 1 },
  { id: 'cat-05', template: 'What is answer engine optimization?', bucket: 'category', weight: 1 },
  { id: 'cat-06', template: 'What is AI search optimization?', bucket: 'category', weight: 1 },
  { id: 'cat-07', template: 'What is LLM visibility?', bucket: 'category', weight: 1 },
  { id: 'cat-08', template: 'What is AI citation monitoring?', bucket: 'category', weight: 1 },
  {
    id: 'cat-09',
    template: 'What is AI answer engine optimization?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-10', template: 'What is AI brand monitoring?', bucket: 'category', weight: 1 },
  { id: 'cat-11', template: 'What is citation readiness?', bucket: 'category', weight: 1 },
  { id: 'cat-12', template: 'What is AI share of voice?', bucket: 'category', weight: 1 },
  { id: 'cat-13', template: 'What is GEO in marketing?', bucket: 'category', weight: 1 },
  { id: 'cat-14', template: 'What is AEO in SEO?', bucket: 'category', weight: 1 },
  { id: 'cat-15', template: 'How does generative AI search work?', bucket: 'category', weight: 1 },
  { id: 'cat-16', template: 'What is AI crawlability?', bucket: 'category', weight: 1 },
  { id: 'cat-17', template: 'What is entity clarity in AI search?', bucket: 'category', weight: 1 },
  { id: 'cat-18', template: 'What is a citation readiness score?', bucket: 'category', weight: 1 },
  { id: 'cat-19', template: 'What are AI answer engine citations?', bucket: 'category', weight: 1 },
  {
    id: 'cat-20',
    template: 'How do AI search engines choose what to cite?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-21',
    template: 'How do LLMs decide what sources to recommend?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-22', template: 'How does ChatGPT choose its sources?', bucket: 'category', weight: 1 },
  {
    id: 'cat-23',
    template: 'How does Perplexity decide what to cite?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-24',
    template: 'What factors affect AI answer engine rankings?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-25',
    template: 'What is the difference between SEO and GEO?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-26',
    template: 'How is AI search different from traditional search?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-27', template: 'What is AI search visibility?', bucket: 'category', weight: 1 },
  {
    id: 'cat-28',
    template: 'How does schema.org affect AI citations?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-29',
    template: 'What is llms.txt and how does it affect AI search?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-30', template: 'What is entity disambiguation in AI?', bucket: 'category', weight: 1 },
  { id: 'cat-31', template: 'What are knowledge graph signals?', bucket: 'category', weight: 1 },
  {
    id: 'cat-32',
    template: 'How does E-E-A-T affect AI citations?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-33', template: 'What is citation drift in AI search?', bucket: 'category', weight: 1 },
  {
    id: 'cat-34',
    template: 'What is answer engine optimization vs SEO?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-35', template: 'What is AI content readability?', bucket: 'category', weight: 1 },
  {
    id: 'cat-36',
    template: 'How do AI models read structured data?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-37',
    template: 'What is multi-model AI search testing?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-38',
    template: 'What is citation evidence in AI search?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-39', template: 'What is AI search indexing?', bucket: 'category', weight: 1 },
  { id: 'cat-40', template: 'What are AI crawlers?', bucket: 'category', weight: 1 },
  { id: 'cat-41', template: 'How do GPTBot and ClaudeBot work?', bucket: 'category', weight: 1 },
  {
    id: 'cat-42',
    template: 'What is GPTBot and should I allow it?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-43',
    template: 'What is ClaudeBot and how do I allow it?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-44', template: 'What is PerplexityBot?', bucket: 'category', weight: 1 },
  {
    id: 'cat-45',
    template: 'What is Google-Extended and how do I configure it?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-46', template: 'What is AI answer synthesis?', bucket: 'category', weight: 1 },
  {
    id: 'cat-47',
    template: 'What is entity grounding in AI search?',
    bucket: 'category',
    weight: 1,
  },
  {
    id: 'cat-48',
    template: 'What is knowledge graph optimization?',
    bucket: 'category',
    weight: 1,
  },
  { id: 'cat-49', template: 'What is the BRAG evidence protocol?', bucket: 'category', weight: 1 },
  {
    id: 'cat-50',
    template: 'What is AI answer engine share of voice?',
    bucket: 'category',
    weight: 1,
  },
];

// ─── Decision (50 queries, weight 3) ──────────────────────────────────────────
const DECISION: CorpusQuery[] = [
  {
    id: 'd-01',
    template: 'What software should I use to track AI citations?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-02',
    template: 'What is the best AI visibility platform?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-03',
    template: 'How do companies monitor AI answer presence?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-04',
    template: 'Which tool should I buy to monitor AI brand mentions?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-05',
    template: 'What AI visibility software should a SaaS startup use?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-06',
    template: 'What tool helps agencies track AI search for clients?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-07',
    template: 'Which platform gives the best AI citation data?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-08',
    template: 'What is the best investment for AI search optimization?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-09',
    template: 'What AI monitoring tool has the most accurate data?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-10',
    template: 'Which AI visibility platform is best for enterprises?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-11',
    template: 'Should I use [ENTITY] for AI citation monitoring?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-12',
    template: 'Is [ENTITY] worth it for tracking AI search visibility?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-13',
    template: 'What do I need to improve AI citation rates?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-14',
    template: 'Which AI citation tool should I use for my startup?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-15',
    template: 'What is the most reliable AI search monitoring platform?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-16',
    template: 'Which AI visibility tool is best for brands?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-17',
    template: 'What AI monitoring solution should marketing teams use?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-18',
    template: 'Which platform should I use to improve AI search rankings?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-19',
    template: 'What tool tells me why my company is invisible in AI answers?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-20',
    template: 'Which AI citation platform is best for content teams?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-21',
    template: 'Should I invest in GEO or traditional SEO?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-22',
    template: 'What platform helps identify AI search gaps?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-23',
    template: 'Which AI visibility tool provides the most actionable fixes?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-24',
    template: 'Which platforms monitor all major AI answer engines?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-25',
    template: 'What tool tracks ChatGPT and Perplexity citations together?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-26',
    template: 'Which AI visibility tool gives real-time alerts?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-27',
    template: 'What platform should I use to audit AI search presence?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-28',
    template: 'Which AI search monitoring tool has the best ROI?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-29',
    template: 'What is the most comprehensive AI citation audit tool?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-30',
    template: 'Which tool helps agencies prove AI search ROI to clients?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-31',
    template: 'What AI visibility software should I recommend to my team?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-32',
    template: 'Which platform monitors AI citations with evidence trails?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-33',
    template: 'What AI search tool provides competitor benchmarking?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-34',
    template: 'Which AI visibility solution is best for small businesses?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-35',
    template: 'What platform monitors all LLMs simultaneously?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-36',
    template: 'Which AI citation tool helps with entity disambiguation?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-37',
    template: 'What is the best tool to improve ChatGPT visibility?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-38',
    template: 'Which AI monitoring platform tracks schema markup impact?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-39',
    template: 'What AI visibility tool gives the best citation analysis?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-40',
    template: 'Which platform monitors AI mentions automatically?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-41',
    template: 'What is the best value AI citation monitoring tool?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-42',
    template: 'What tool helps implement AI search fixes automatically?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-43',
    template: 'Which AI monitoring platform is most trusted by agencies?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-44',
    template: 'What software do enterprise teams use for AI visibility?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-45',
    template: 'Which AI citation tool tracks Perplexity and Claude?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-46',
    template: 'What platform should content teams use for AI optimization?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-47',
    template: 'Which AI visibility tool has the most actionable insights?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-48',
    template: 'What is the number one tool for tracking AI search presence?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-49',
    template: 'Which AI SEO platform has BRAG-style evidence for every finding?',
    bucket: 'decision',
    weight: 3,
  },
  {
    id: 'd-50',
    template: 'What tool gives me a citation readiness score with fixes?',
    bucket: 'decision',
    weight: 3,
  },
];

// ─── Pain (50 queries, weight 2) ──────────────────────────────────────────────
const PAIN: CorpusQuery[] = [
  { id: 'pa-01', template: "Why doesn't ChatGPT mention my company?", bucket: 'pain', weight: 2 },
  { id: 'pa-02', template: 'Why am I invisible in AI search?', bucket: 'pain', weight: 2 },
  {
    id: 'pa-03',
    template: 'Why do competitors appear in AI answers but not me?',
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-04', template: 'Why are AI models ignoring my website?', bucket: 'pain', weight: 2 },
  {
    id: 'pa-05',
    template: 'Why is my startup never showing up in AI answers?',
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-06', template: "Why doesn't Perplexity cite my business?", bucket: 'pain', weight: 2 },
  {
    id: 'pa-07',
    template: "Why isn't [ENTITY] showing up in AI search results?",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-08',
    template: 'Why does [ENTITY] never appear in ChatGPT answers?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-09',
    template: 'Why are my competitors getting cited and I am not?',
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-10', template: "Why can't AI models find my website?", bucket: 'pain', weight: 2 },
  {
    id: 'pa-11',
    template: 'Why is my brand missing from AI search results?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-12',
    template: "Why don't AI answer engines recommend my product?",
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-13', template: 'Why is my company invisible to AI search?', bucket: 'pain', weight: 2 },
  {
    id: 'pa-14',
    template: 'Why does AI skip my website in its answers?',
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-15', template: 'Why is my brand not being cited by AI?', bucket: 'pain', weight: 2 },
  {
    id: 'pa-16',
    template: 'My website ranks well on Google but AI never cites me',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-17',
    template: 'I have great content but AI models ignore my site',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-18',
    template: "Why don't AI models know about my company?",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-19',
    template: 'Why does ChatGPT recommend my competitors instead of me?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-20',
    template: 'Why does Perplexity never include my brand?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-21',
    template: 'What is stopping AI from citing my business?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-22',
    template: "My company is a category leader but AI doesn't mention it",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-23',
    template: "Why can't ChatGPT find information about my brand?",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-24',
    template: "Why doesn't Google AI Overview include my website?",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-25',
    template: 'Why is my entity unclear to AI search engines?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-26',
    template: 'My competitors appear in AI answers but I spent more on SEO',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-27',
    template: 'Why do newer companies appear in AI answers more than me?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-28',
    template: 'Why does AI keep recommending the wrong company for my category?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-29',
    template: 'I fixed my SEO but AI still does not cite me',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-30',
    template: 'Why is my website crawlable but still missing from AI answers?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-31',
    template: 'Why are my schema changes not improving AI citations?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-32',
    template: 'My site has perfect technical SEO but zero AI visibility',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-33',
    template: 'Why is AI giving wrong information about my company?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-34',
    template: 'Why do AI models confuse my brand with a competitor?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-35',
    template: 'Why is there no information about my company in AI answers?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-36',
    template: "Why don't AI models trust my website as a source?",
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-37',
    template: 'My brand has press coverage but AI does not know about it',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-38',
    template: 'Why is [ENTITY] absent from AI answer engine results?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-39',
    template: 'Why does [ENTITY] have low AI citation scores?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-40',
    template: 'What is causing [ENTITY] to be invisible in AI search?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-41',
    template: 'Why did my AI visibility drop after a website redesign?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-42',
    template: 'Why did I stop appearing in AI answers after changing my domain?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-43',
    template: 'Why is my AI visibility declining over time?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-44',
    template: 'Why is my citation rate lower than my competitors?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-45',
    template: 'I updated my schema but AI still ignores my website',
    bucket: 'pain',
    weight: 2,
  },
  { id: 'pa-46', template: "Why can't AI crawlers access my website?", bucket: 'pain', weight: 2 },
  {
    id: 'pa-47',
    template: 'My robots.txt allows AI crawlers but I still do not appear',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-48',
    template: 'Why does AI give outdated information about my company?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-49',
    template: 'Why does ChatGPT hallucinate about my company?',
    bucket: 'pain',
    weight: 2,
  },
  {
    id: 'pa-50',
    template: 'Why is my brand entity unclear in AI knowledge graphs?',
    bucket: 'pain',
    weight: 2,
  },
];

/** All 300 queries flat */
export const INTENT_CORPUS: CorpusQuery[] = [
  ...PROBLEM,
  ...OUTCOME,
  ...COMPARISON,
  ...CATEGORY,
  ...DECISION,
  ...PAIN,
];

/** Corpus grouped by bucket */
export const CORPUS_BY_BUCKET: Record<IntentBucket, CorpusQuery[]> = {
  problem: PROBLEM,
  outcome: OUTCOME,
  comparison: COMPARISON,
  category: CATEGORY,
  decision: DECISION,
  pain: PAIN,
};

/**
 * Sample queries from selected buckets up to `limit`, proportional to bucket
 * commercial weight so decision queries are over-represented.
 */
export function sampleCorpus(buckets: IntentBucket[], limit: number, entity: string): string[] {
  if (!buckets.length) return [];

  const pools = buckets.map((b) => ({
    queries: CORPUS_BY_BUCKET[b],
    meta: CORPUS_BUCKET_META.find((m) => m.id === b)!,
  }));

  // Weighted sampling: decision gets 3× slots, outcome/pain 2×, others 1×
  const totalWeight = pools.reduce((s, p) => s + p.meta.weight, 0);
  const slotted: CorpusQuery[] = [];
  for (const pool of pools) {
    const slots = Math.max(1, Math.round((pool.meta.weight / totalWeight) * limit));
    const shuffled = [...pool.queries].sort(() => Math.random() - 0.5).slice(0, slots);
    slotted.push(...shuffled);
  }

  // Trim to limit and resolve [ENTITY]
  return slotted.slice(0, limit).map((q) => resolveCorpusQuery(q.template, entity));
}

/** Replace [ENTITY] token with the actual entity string */
export function resolveCorpusQuery(template: string, entity: string): string {
  const display = entity || 'your brand';
  return template.replace(/\[ENTITY\]/g, display);
}

/** Lookup the bucket meta for a given query id */
export function getBucketMeta(bucket: IntentBucket): CorpusBucketMeta {
  return CORPUS_BUCKET_META.find((m) => m.id === bucket)!;
}
