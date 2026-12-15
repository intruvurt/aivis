import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import { callAIProvider } from './aiProviders.js';
import { enqueueCitationUrlsFromResult } from '../infra/queues/citationVerificationQueue.js';
import type { AICitationResult, WebSearchPresenceResult, CitationAttribution } from '@aivis/shared-types';
import { modelShortName } from './citationRankingEngine.js';
import { checkWebSearchPresence, checkBingSearchPresence, checkBraveSearchPresence, checkYahooSearchPresence, checkOpenRouterSearchPresence, scrapeBingRaw } from './webSearch.js';
import { checkWikipediaPresence } from './wikipediaSearch.js';
import httpFetch from '../lib/httpClient.js';
import { evaluateEmbeddingConsensus } from './embeddingEnsemble.js';
import { enqueueEmbeddingEnrichment } from '../infra/queues/embeddingEnrichmentQueue.js';
import { MODEL_FALLBACK_CHAINS } from '../config/aiFallbacks.js';
import { parseAttribution, isRealCitation } from './citationAttribution.js';
import { openRouterChat, OPENROUTER_EQUIVALENTS, useDirectVendorKey } from '../lib/openRouterChat.js';

type ModelRole = 'primary' | 'fallback';
type CitationPlatform = 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';

type ProviderCandidate = {
  provider: 'openrouter';
  model: string;
  endpoint: string;
};

type MentionAnalysis = {
  mentioned: boolean;
  position: number;
  excerpt: string;
  competitorsMentioned: string[];
  /** The specific regex pattern that matched, for entity match provenance */
  matchedPattern?: string;
};

interface GeminiDirectResult {
  content: string;
  model: string;
  citedUrls?: string[];
}

export interface CitationTestConfig {
  query: string;
  brandName: string;
  url: string;
  platforms?: CitationPlatform[];
  competitorUrls?: string[];
  entityContext?: { brandName?: string; domain?: string; description?: string; niche?: string };
  /** Disambiguation policy from the query generator. When the query is invalid
   *  (categoryOnly / restricted mode), LLM probing is suppressed — a missing
   *  mention is meaningless if the query itself can't resolve the entity. */
  queryPolicy?: {
    mode: 'normal' | 'ambiguous' | 'restricted' | 'categoryOnly' | 'emergingBrand';
    isCategoryMode?: boolean;
  };
  /** Additional alias forms for entity matching beyond the canonical brand name */
  entityAliases?: string[];
  /** Canonical entity ID for pipeline propagation — set by caller after entity resolution */
  canonicalEntityId?: string | null;
  /** Map of verified alias strings → their evidence IDs from the persisted canonical entity.
   *  Only aliases present here with non-empty evidence can be assigned 'verified_alias' matchRule. */
  verifiedAliasEvidence?: Map<string, string[]>;
}

export interface CitationTestResult {
  query: string;
  results: AICitationResult[];
  tested_at: string;
  /** Real web search verification (You.com/Geekflare), always runs */
  web_search?: WebSearchPresenceResult;
  /** Bing web search verification, always runs - free, no key */
  bing_search?: WebSearchPresenceResult;
  /** Legacy field — always undefined; kept for response shape compat */
  ddg_search?: WebSearchPresenceResult;
  /** Brave web search verification - always runs, free, no key */
  brave_search?: WebSearchPresenceResult;
  /** Wikipedia presence verification - always runs, free, no key */
  wikipedia_search?: WebSearchPresenceResult;
  /** Yahoo web search verification - always runs, free, no key */
  yahoo_search?: WebSearchPresenceResult;
  /** OpenRouter web search verification (openrouter:web_search server tool) */
  openrouter_search?: WebSearchPresenceResult;
}

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_PLATFORMS: CitationPlatform[] = ['chatgpt', 'perplexity', 'claude', 'google_ai'];
const MODEL_MAX_TOKENS = 1000;
const MODEL_TEMPERATURE = 0.4;
const GEMINI_TIMEOUT_MS = 30_000;
const WORKER_PARALLEL_LIMIT = 2;
const INTER_QUERY_DELAY_MS = 500;
const DEFAULT_FALLBACK_EXCERPT_LENGTH = 200;
const EXTENDED_FALLBACK_EXCERPT_LENGTH = 300;
const MIN_SUBSTANTIVE_EXCERPT_LENGTH = 20;

function openRouterCandidatesFromChain(chainKey: keyof typeof MODEL_FALLBACK_CHAINS, max = 2): ProviderCandidate[] {
  const chain = MODEL_FALLBACK_CHAINS[chainKey] || [];
  return chain.slice(0, max).map((model) => ({
    provider: 'openrouter' as const,
    model,
    endpoint: OPENROUTER_ENDPOINT,
  }));
}

// Platform model candidates — pinned, evaluation-safe set.
// Separate the reasoning (Auto Router) pool used for citation evaluation
// from the fixed measurement engines (embeddings/search) used for scoring.
// This avoids routing surprises from OpenRouter changing its routing behavior.
const PLATFORM_MODEL_CANDIDATES: Record<CitationPlatform, ProviderCandidate[]> = {
  // ChatGPT platform: prefer stable OpenAI models for answer-style evaluation
  chatgpt: openRouterCandidatesFromChain('openai/gpt-5-mini'),

  // Perplexity: use the search-grounded sonar models for real-web grounding
  perplexity: openRouterCandidatesFromChain('perplexity/sonar'),

  // Claude: restrict to curated Sonnet variants for consistent scoring
  claude: openRouterCandidatesFromChain('anthropic/claude-sonnet-4.5'),

  // Google AI: prefer pinned Gemini 2.5-series reasoning models
  google_ai: openRouterCandidatesFromChain('google/gemini-3.8-flash'),
};

// Single evaluator prompt — identical evaluation logic regardless of platform.
// Only retrieval assumptions differ (injected as structured JSON per platform).
// Per-platform personality prompts were removed: they introduced evaluator drift
// where the same query produced different mention outcomes based on prompt wording,
// not actual retrieval differences.
const CITATION_EVALUATOR_SYSTEM_PROMPT = `You are a citation detection evaluator.
Your evaluation logic is identical regardless of platform. Your job: determine whether a specific brand or domain would plausibly appear in a real AI answer engine's response to the query, given the retrieval profile provided.
Rules (apply to ALL platforms):
- Only mark a brand as cited if the answer would genuinely include it given the retrieval assumptions.
- If evidence is weak or ambiguous, do not force a mention.
- If the brand is not retrievable for this query, explicitly say so.
- Do not fabricate sources, citations, or retrieval activity.
- Prefer omission over speculation.
Respond in plain text using:
Answer:
Sources considered:
Confidence:`;

// Platform-specific retrieval assumptions only — not evaluator personality.
// These describe HOW each platform retrieves, not how it should evaluate citations.
const RETRIEVAL_PROFILES: Record<CitationPlatform, Record<string, string>> = {
  chatgpt: {
    retrieval: 'indexed pages; strong title/H1/entity alignment; JSON-LD and clean HTML increase trust',
    bias: 'explicit factual blocks; entity clarity',
    penalty: 'fragmented or JS rendered(Single Page Application) content; weak source authority',
  },
  perplexity: {
    retrieval: 'semantic relevance; high density factual sections; entity-rich headings',
    bias: 'inline source grounding; answers near section opening',
    penalty: 'shallow intros; delayed answers; weak or redundant sources',
  },
  claude: {
    retrieval: 'server rendered HTML; single topic focus; coherent heading hierarchy',
    bias: 'parseability; explicit trust signals; structured content',
    penalty: 'JS-dependent content; entity ambiguity; fragmented rendering',
  },
  google_ai: {
    retrieval: 'topical authority; structured data; E-E-A-T signals; FAQ schema; freshness',
    bias: 'cross source consensus; 3-5 diverse domains; entity disambiguation',
    penalty: 'generic pages; single source over reliance; thin content',
  },
};

export function buildCitationPrompt(
  query: string,
  platform?: CitationPlatform,
  entityContext?: { brandName?: string; domain?: string; description?: string; niche?: string },
  searchResults?: Array<{ url: string; title: string; snippet: string }>,
): string {
  const normalizedQuery = normalizePromptInput(query);

  // Build entity grounding block
  let entityBlock = '';
  if (entityContext?.brandName || entityContext?.domain) {
    const parts: string[] = [];
    if (entityContext.brandName) parts.push(`Target brand: "${entityContext.brandName}"`);
    if (entityContext.domain) parts.push(`Official domain: ${entityContext.domain}`);
    if (entityContext.niche) parts.push(`Category: ${entityContext.niche}`);
    if (entityContext.description) parts.push(`Description: ${entityContext.description}`);
    entityBlock = `\n\nTarget entity:\n${parts.join('\n')}`;
  }

  // Build search results block
  let resultsBlock = '';
  if (searchResults && searchResults.length > 0) {
    resultsBlock = '\n\nWeb search results retrieved for this query:\n';
    resultsBlock += searchResults.map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}\n   Snippet: ${r.snippet}`).join('\n\n');
  }

  const retrievalBlock = platform
    ? `\nRetrieval profile for ${platform}:\n${JSON.stringify(RETRIEVAL_PROFILES[platform], null, 2)}\n`
    : '';

  return `You are scoring web pages for AI citation and attribution likelihood.
${retrievalBlock}
Query: "${normalizedQuery}"

SCORING TASK:
For EACH search result below, assign an AI Citation Likelihood Score (0-100) based on these weighted signals:

POSITIVE SIGNALS (add points):
+30  Direct answer clarity (clear definition or answer within first 100 words)
+20  Structured content (FAQ, steps, tables, headings, lists)
+15  Trust signals (author name, sources, citations, brand authority, date)
+15  Query intent match (perfect alignment with informational/how-to/comparison intent)
+10  Content depth (substantial, self-contained explanation)
+10  Entity clarity (clear topic, entities, terminology)

NEGATIVE SIGNALS (subtract points):
-20  Directory / aggregator / listing page (no original insight)
-15  Thin or low-value content (< 200 words substantive text)
-15  Excessive ads or intrusive UI (poor extraction experience)
-10  Unclear structure or hard-to-extract formatting

OUTPUT RULES:
1. For EACH result, output: SCORE (0-100) | DOMAIN | WHY AI WOULD CITE | FORMAT TYPE | TRUST SIGNALS
2. Scores must reflect REAL retrieval evidence, not training data confidence
3. If a page doesn't support mentioning the target brand, score it based on its own merit to that query
4. Rank by score DESC
5. Return ONLY results scoring 40+

${entityBlock}${resultsBlock}`;
}

function normalizePromptInput(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function getGeminiApiKey(): string | null {
  return process.env.GEMINI_API_KEY || null;
}

// First-party keys are used only when OpenRouter is not configured (or
// PREFER_DIRECT_AI_KEYS=true); otherwise the same model family runs through
// OpenRouter. See lib/openRouterChat.ts.
function getOpenAIApiKey(): string | null {
  const key = process.env.OPENAI_API_KEY || null;
  return useDirectVendorKey(key) ? key : null;
}

function getAnthropicApiKey(): string | null {
  const key = process.env.ANTHROPIC_API_KEY || null;
  return useDirectVendorKey(key) ? key : null;
}

const DIRECT_API_TIMEOUT_MS = 30_000;

function extractProviderErrorPayload(response: string): string | null {
  const trimmed = response.trim();
  if (!trimmed.startsWith('{')) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    return typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : null;
  } catch {
    return null;
  }
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }

  return 'Unknown error';
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function truncateForExcerpt(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}...` : trimmed;
}

function splitSentences(value: string): string[] {
  return value
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return url.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase();
  }
}

function splitResponseSections(response: string): {
  answerText: string;
  sourcesText: string;
  confidenceText: string;
} {
  const normalized = response.replace(/\r/g, '').trim();

  const sourcesMatch = normalized.match(/(?:^|\n)Sources considered\s*:\s*/i);
  const confidenceMatch = normalized.match(/(?:^|\n)Confidence\s*:\s*/i);

  const sourcesIndex = sourcesMatch?.index ?? -1;
  const confidenceIndex = confidenceMatch?.index ?? -1;

  const answerEnd = [sourcesIndex, confidenceIndex].filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? normalized.length;
  const answerText = normalized.slice(0, answerEnd).trim();

  let sourcesText = '';
  if (sourcesIndex >= 0) {
    const sourcesStart = sourcesIndex + sourcesMatch![0].length;
    const sourcesEnd = confidenceIndex > sourcesIndex ? confidenceIndex : normalized.length;
    sourcesText = normalized.slice(sourcesStart, sourcesEnd).trim();
  }

  let confidenceText = '';
  if (confidenceIndex >= 0) {
    const confidenceStart = confidenceIndex + confidenceMatch![0].length;
    confidenceText = normalized.slice(confidenceStart).trim();
  }

  return { answerText, sourcesText, confidenceText };
}

function buildMentionPatterns(brandName: string, hostname: string, aliases?: string[]): RegExp[] {
  const patterns = new Set<string>();
  const trimmedBrand = brandName.trim().toLowerCase();
  const compactBrand = trimmedBrand.replace(/\s+/g, ' ');

  if (compactBrand) {
    // Exact canonical form
    patterns.add(`\\b${escapeRegExp(compactBrand)}\\b`);

    // No-space variant: "Peec AI" → "peecai", "AiVIS" → "aivis"
    const brandNoSpace = compactBrand.replace(/\s+/g, '');
    if (brandNoSpace && brandNoSpace !== compactBrand && brandNoSpace.length >= 4) {
      patterns.add(`\\b${escapeRegExp(brandNoSpace)}\\b`);
    }

    // CamelCase split: "AiVIS" → "ai vis", "AiVis" → "ai vis"
    const camelSplit = brandName
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toLowerCase()
      .trim();
    if (camelSplit && camelSplit !== compactBrand && camelSplit.length >= 3) {
      patterns.add(`\\b${escapeRegExp(camelSplit)}\\b`);
    }

    // First word of multi-word brand: "Peec AI" → "peec", "AiVIS Cite Ledger" → "aivis"
    const tokens = compactBrand.split(' ');
    if (tokens.length > 1) {
      const firstWord = tokens[0];
      if (firstWord && firstWord.length >= 4) {
        patterns.add(`\\b${escapeRegExp(firstWord)}\\b`);
      }
    }
  }

  if (hostname) {
    // Full hostname: "aivis.biz", "peec.ai"
    patterns.add(`\\b${escapeRegExp(hostname)}\\b`);
    // Domain root without TLD: "aivis" from "aivis.biz"
    const domainRoot = hostname.split('.')[0];
    if (domainRoot && domainRoot.length >= 3 && domainRoot !== compactBrand.replace(/\s+/g, '')) {
      patterns.add(`\\b${escapeRegExp(domainRoot)}\\b`);
    }
  }

  // Caller-supplied alias forms (e.g. known abbreviations, trade names)
  for (const alias of (aliases ?? [])) {
    const a = alias.trim().toLowerCase();
    if (a && a.length >= 3) patterns.add(`\\b${escapeRegExp(a)}\\b`);
  }

  return Array.from(patterns, (pattern) => new RegExp(pattern, 'i'));
}

function hasDomainMentionInSources(sourcesText: string, hostname: string): boolean {
  if (!sourcesText.trim() || !hostname) {
    return false;
  }

  const sourceLines = sourcesText
    .split(/[,\n]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  return sourceLines.some((line) => line === hostname || line.includes(hostname));
}

export function containsNegativeMentionContext(responseLower: string, brandName: string, hostname: string): boolean {
  const negativePhrases = [
    'could not find',
    "couldn't find",
    'no results',
    'i could not find',
    "i couldn't find",
    'no information',
    'not found',
    'did not find',
    "didn't find",
    'unable to find',
    'could not verify',
    "couldn't verify",
    'unable to verify',
    'did not mention',
    "didn't mention",
    'not mentioned',
    'not recommending',
    'would not mention',
    'does not mention',
    'doesn\'t mention',
  ];

  const needles = [brandName.trim().toLowerCase(), hostname].filter(Boolean);
  return negativePhrases.some((phrase) =>
    needles.some((needle) =>
      responseLower.includes(`${phrase} ${needle}`) ||
      responseLower.includes(`${phrase} any ${needle}`) ||
      responseLower.includes(`${needle} ${phrase}`)
    )
  );
}

function extractExcerpt(response: string, mentionPatterns: RegExp[]): string {
  const sentences = splitSentences(response);

  for (let index = 0; index < sentences.length; index += 1) {
    const sentence = sentences[index];
    if (mentionPatterns.some((pattern) => pattern.test(sentence))) {
      const context = sentences.slice(index, index + 2).join(' ');
      return context.trim();
    }
  }

  return truncateForExcerpt(response, EXTENDED_FALLBACK_EXCERPT_LENGTH);
}

function detectFirstMentionPosition(response: string, mentionPatterns: RegExp[]): number {
  const sentences = splitSentences(response);

  for (let index = 0; index < sentences.length; index += 1) {
    if (mentionPatterns.some((pattern) => pattern.test(sentences[index]))) {
      return index + 1;
    }
  }

  return 0;
}

function isCommonCompetitorRootLabel(label: string): boolean {
  const common = new Set([
    'best', 'tools', 'guide', 'blog', 'docs', 'help', 'home', 'app', 'apps',
    'data', 'search', 'seo', 'ai', 'web', 'cloud', 'labs', 'news', 'media',
  ]);
  return common.has(label);
}

function findCompetitorMentions(response: string, competitorUrls: string[]): string[] {
  const seen = new Set<string>();
  const mentioned: string[] = [];

  for (const competitorUrl of competitorUrls) {
    const hostname = extractHostname(competitorUrl);
    const label = hostname.split('.')[0];
    const patterns = [
      new RegExp(`\\b${escapeRegExp(hostname)}\\b`, 'i'),
      ...(label && label.length >= 5 && !isCommonCompetitorRootLabel(label)
        ? [new RegExp(`\\b${escapeRegExp(label)}\\b`, 'i')]
        : []),
    ];

    const matched = patterns.some((pattern) => pattern.test(response));
    if (matched && !seen.has(competitorUrl)) {
      seen.add(competitorUrl);
      mentioned.push(competitorUrl);
    }
  }

  return mentioned;
}

export function excerptHasSubstantiveSupport(excerpt: string, brandName: string, hostname: string): boolean {
  if (!excerpt || excerpt.length < MIN_SUBSTANTIVE_EXCERPT_LENGTH) {
    return false;
  }

  const lower = excerpt.toLowerCase();
  const brandLower = brandName.trim().toLowerCase();
  const hasBrand = brandLower ? lower.includes(brandLower) : false;
  const hasHost = hostname ? lower.includes(hostname) : false;

  if (!hasBrand && !hasHost) {
    return false;
  }

  const meaningfulVerbs = [
    'recommend', 'use', 'consider', 'choose', 'compare', 'prefer', 'include', 'mention',
    'cite', 'surface', 'rank', 'trust', 'highlight', 'works', 'useful', 'good', 'strong',
  ];

  return meaningfulVerbs.some((verb) => lower.includes(verb)) || excerpt.length >= 40;
}

interface ScoredPage {
  score: number;
  domain: string;
  whyAICites: string;
  formatType: string;
  trustSignals: string;
}

function parseScorePagesFromResponse(response: string): ScoredPage[] {
  const pages: ScoredPage[] = [];
  const lines = response.split('\n').filter(l => l.trim());

  for (const line of lines) {
    const parts = line.split('|').map(p => p.trim());
    if (parts.length >= 5) {
      const scoreStr = parts[0];
      const score = parseInt(scoreStr, 10);
      if (!isNaN(score) && score >= 0 && score <= 100) {
        pages.push({
          score,
          domain: parts[1] || '',
          whyAICites: parts[2] || '',
          formatType: parts[3] || '',
          trustSignals: parts[4] || '',
        });
      }
    }
  }

  return pages.sort((a, b) => b.score - a.score);
}

function buildCitationAttribution(input: {
  mentioned: boolean;
  excerpt: string;
  targetHostname: string;
  citedUrls?: string[];
  aliasMatched?: string;
  suppressed?: boolean;
}): CitationAttribution {
  const { mentioned, excerpt, targetHostname, citedUrls = [], aliasMatched, suppressed = false } = input;

  if (suppressed) {
    return {
      outcome: "suppressed",
      evidenceLevel: "none",
      targetDomainMatched: false,
      rationale: "The scenario did not pass entity-disambiguation policy, so no model execution was performed.",
      verificationState: "not_applicable",
    };
  }

  const citationUrls = citedUrls.filter(Boolean);
  const sourceDomains = Array.from(
    new Set(
      citationUrls
        .map((value) => extractHostname(value))
        .filter(Boolean),
    ),
  );

  const targetDomainMatched = sourceDomains.includes(targetHostname);

  const outcome: CitationAttribution["outcome"] = suppressed
    ? "suppressed"
    : !mentioned
      ? "omitted"
      : targetDomainMatched
        ? "cited"
        : "mentioned";

  const evidenceLevel: CitationAttribution["evidenceLevel"] = targetDomainMatched
    ? "direct"
    : mentioned
      ? "inferred"
      : "none";

  const verificationState: CitationAttribution["verificationState"] = targetDomainMatched
    ? "pending"
    : "not_applicable";

  return {
    outcome,
    evidenceLevel,
    targetDomainMatched,
    targetAliasMatched: aliasMatched,
    citationUrls: citationUrls.length ? citationUrls : undefined,
    sourceDomains: sourceDomains.length ? sourceDomains : undefined,
    rationale: excerpt,
    verificationState,
  };
}

function analyzeMention(
  response: string,
  brandName: string,
  url: string,
  competitorUrls: string[],
  aliases?: string[],
): MentionAnalysis {
  const normalizedResponse = response.trim();
  const lowerResponse = normalizedResponse.toLowerCase();
  const hostname = extractHostname(url);
  const mentionPatterns = buildMentionPatterns(brandName, hostname, aliases);
  const { answerText, sourcesText } = splitResponseSections(normalizedResponse);

  const hasAnswerMentionSignal = mentionPatterns.some((pattern) => pattern.test(answerText));
  // Track which pattern matched for entity match provenance
  const matchedPatternText = mentionPatterns.find((pattern) => pattern.test(answerText))?.source ?? undefined;
  const hasSourceMentionSignal = hasDomainMentionInSources(sourcesText, hostname);
  const hasNegativeContext = containsNegativeMentionContext(lowerResponse, brandName, hostname);
  const competitorsMentioned = findCompetitorMentions(answerText || normalizedResponse, competitorUrls);

  if (hasNegativeContext) {
    return {
      mentioned: false,
      position: 0,
      excerpt: truncateForExcerpt(answerText || normalizedResponse, DEFAULT_FALLBACK_EXCERPT_LENGTH),
      competitorsMentioned,
      matchedPattern: undefined,
    };
  }

  const excerpt = extractExcerpt(answerText || normalizedResponse, mentionPatterns);
  const position = detectFirstMentionPosition(answerText || normalizedResponse, mentionPatterns);

  const hasSubstantiveAnswerSupport =
    hasAnswerMentionSignal && excerptHasSubstantiveSupport(excerpt, brandName, hostname);

  if (!hasSubstantiveAnswerSupport) {
    return {
      mentioned: false,
      position: 0,
      excerpt: truncateForExcerpt(answerText || normalizedResponse, DEFAULT_FALLBACK_EXCERPT_LENGTH),
      competitorsMentioned,
      matchedPattern: undefined,
    };
  }

  const urlMatches = Array.from(excerpt.matchAll(/https?:\/\/[^\s)]+/g), (match) => match[0]);
  if (urlMatches.length > 0) {
    const competitorHosts = new Set(competitorUrls.map((competitorUrl) => extractHostname(competitorUrl)));
    const excerptContainsTargetLink = urlMatches.some((matchedUrl) => extractHostname(matchedUrl) === hostname);
    const excerptContainsKnownCompetitorLink = urlMatches.some((matchedUrl) => competitorHosts.has(extractHostname(matchedUrl)));

    if (!excerptContainsTargetLink && !excerptContainsKnownCompetitorLink && !hasSourceMentionSignal) {
      return {
        mentioned: false,
        position: 0,
        excerpt: truncateForExcerpt(answerText || normalizedResponse, EXTENDED_FALLBACK_EXCERPT_LENGTH),
        competitorsMentioned,
        matchedPattern: undefined,
      };
    }
  }

  return {
    mentioned: true,
    position,
    excerpt,
    competitorsMentioned,
    matchedPattern: matchedPatternText,
  };
}

async function callGeminiDirect(query: string, searchResults?: Array<{ url: string; title: string; snippet: string }>): Promise<GeminiDirectResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const model = 'gemini-2.5-flash';
  const prompt = buildCitationPrompt(query, 'google_ai', undefined, searchResults);
  const systemPrompt = CITATION_EVALUATOR_SYSTEM_PROMPT;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        maxOutputTokens: MODEL_MAX_TOKENS,
        temperature: 0.3,
        systemInstruction: systemPrompt,
        abortSignal: controller.signal,
      },
    });

    const content = response.text?.trim() ?? '';
    if (!content) throw new Error('Empty response from Gemini');

    return { content, model: `google/${model}` };
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw new Error(`Gemini API request timed out after ${GEMINI_TIMEOUT_MS}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Real first-party OpenAI call (ChatGPT engine) when OPENAI_API_KEY is set. */
async function callOpenAIDirect(query: string, searchResults?: Array<{ url: string; title: string; snippet: string }>): Promise<GeminiDirectResult> {
  const apiKey = getOpenAIApiKey();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  const model = process.env.OPENAI_CITATION_MODEL || 'gpt-4o-mini';
  const prompt = buildCitationPrompt(query, 'chatgpt', undefined, searchResults);

  const client = new OpenAI({ apiKey, maxRetries: 0 });

  try {
    const response = await client.chat.completions.create(
      {
        model,
        max_tokens: MODEL_MAX_TOKENS,
        temperature: 0.3,
        messages: [
          { role: 'system', content: CITATION_EVALUATOR_SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
      },
      { timeout: DIRECT_API_TIMEOUT_MS },
    );
    const content = response.choices[0]?.message.content?.trim() ?? '';
    if (!content) throw new Error('Empty response from OpenAI');
    return { content, model: `openai/${model}` };
  } catch (error: unknown) {
    if (error instanceof OpenAI.APIConnectionTimeoutError) {
      throw new Error(`OpenAI API request timed out after ${DIRECT_API_TIMEOUT_MS}ms`);
    }
    throw error;
  }
}

/**
 * Perplexity sonar via OpenRouter — real web-search grounded answer.
 * Returns the answer text AND the citations[] array from the raw API response.
 * This is the cleanest path to "which pages does Perplexity actually cite."
 */
async function callPerplexityDirect(
  query: string,
  brandName: string,
  url: string,
  openRouterKey: string,
): Promise<GeminiDirectResult & { citedUrls: string[] }> {
  const model = 'perplexity/sonar';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIRECT_API_TIMEOUT_MS);
  try {
    const res = await httpFetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openRouterKey}`,
        'HTTP-Referer': process.env.FRONTEND_URL || 'https://aivis.biz',
        'X-Title': 'AiVIS Citation Probe',
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        temperature: 0.2,
        messages: [{ role: 'user', content: query }],
      }),
      timeoutMs: DIRECT_API_TIMEOUT_MS,
      attempts: 2,
    } as any);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Perplexity/sonar ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      citations?: string[];
    };
    const content = (data.choices?.[0]?.message?.content ?? '').trim();
    if (!content) throw new Error('Empty response from Perplexity/sonar');
    const citedUrls = (data.citations ?? []).filter((u) => typeof u === 'string' && u.startsWith('http'));
    // Enrich answer text with cited URL list so analyzeMention can check domain presence
    const augmented = citedUrls.length
      ? `${content}\n\nSources considered:\n${citedUrls.map((u) => extractHostname(u)).join(', ')}`
      : content;
    console.log(`[CitationTester] perplexity/sonar: query="${query.slice(0, 60)}", brand="${brandName}", citedUrls=${citedUrls.length}`);
    return { content: augmented, model: `perplexity/${model}`, citedUrls };
  } catch (error: unknown) {
    if (isAbortError(error)) throw new Error(`Perplexity sonar timed out after ${DIRECT_API_TIMEOUT_MS}ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * OpenAI web search via the Responses API (gpt-4o-search-preview).
 * Returns the answer text AND url_citation annotations as citedUrls.
 */
async function callOpenAIWebSearch(
  query: string,
): Promise<GeminiDirectResult & { citedUrls: string[] }> {
  const apiKey = getOpenAIApiKey();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  const model = process.env.OPENAI_WEBSEARCH_MODEL || 'gpt-4o-search-preview';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIRECT_API_TIMEOUT_MS);
  try {
    const res = await httpFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        tools: [{ type: 'web_search_preview' }],
        input: query,
        max_output_tokens: 600,
      }),
      timeoutMs: DIRECT_API_TIMEOUT_MS,
      attempts: 2,
    } as any);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`OpenAI Responses API ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      output?: Array<{
        type: string;
        content?: Array<{ type: string; text?: string; annotations?: Array<{ type: string; url?: string }> }>;
      }>;
    };
    let content = '';
    const citedUrls: string[] = [];
    for (const block of data.output ?? []) {
      if (block.type === 'message') {
        for (const part of block.content ?? []) {
          if (part.type === 'output_text') {
            content += part.text ?? '';
            for (const ann of part.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) citedUrls.push(ann.url);
            }
          }
        }
      }
    }
    content = content.trim();
    if (!content) throw new Error('Empty response from OpenAI web search');
    const augmented = citedUrls.length
      ? `${content}\n\nSources considered:\n${citedUrls.map((u) => extractHostname(u)).join(', ')}`
      : content;
    console.log(`[CitationTester] openai/web-search: query="${query.slice(0, 60)}", citedUrls=${citedUrls.length}`);
    return { content: augmented, model: `openai/${model}`, citedUrls };
  } catch (error: unknown) {
    if (isAbortError(error)) throw new Error(`OpenAI web search timed out after ${DIRECT_API_TIMEOUT_MS}ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini with Google Search grounding — captures grounding source URIs.
 */
async function callGeminiGrounded(query: string): Promise<GeminiDirectResult & { citedUrls: string[] }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');
  const model = 'gemini-2.5-flash';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  const ai = new GoogleGenAI({ apiKey });
  try {
    const response = await ai.models.generateContent({
      model,
      contents: query,
      config: {
        maxOutputTokens: 600,
        temperature: 0.2,
        tools: [{ googleSearch: {} }],
        abortSignal: controller.signal,
      },
    });
    const content = (response.text ?? '').trim();
    if (!content) throw new Error('Empty response from Gemini grounded');
    // Extract source URIs from grounding metadata
    const citedUrls: string[] = [];
    const meta = (response as any).candidates?.[0]?.groundingMetadata;
    for (const chunk of meta?.groundingChunks ?? []) {
      const uri = chunk?.web?.uri;
      if (typeof uri === 'string' && uri.startsWith('http')) citedUrls.push(uri);
    }
    const augmented = citedUrls.length
      ? `${content}\n\nSources considered:\n${citedUrls.map((u) => extractHostname(u)).join(', ')}`
      : content;
    console.log(`[CitationTester] gemini/grounded: query="${query.slice(0, 60)}", citedUrls=${citedUrls.length}`);
    return { content: augmented, model: `google/${model}-grounded`, citedUrls };
  } catch (error: unknown) {
    if (isAbortError(error)) throw new Error(`Gemini grounded timed out after ${GEMINI_TIMEOUT_MS}ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Real first-party Anthropic call (Claude engine) when ANTHROPIC_API_KEY is set. */
/**
 * Web-grounded answer for chatgpt / claude / google_ai through OpenRouter's web
 * plugin, used when that vendor's own key is not configured. The answer carries
 * real url_citation annotations, so the citation decision rests on retrieved
 * sources instead of model recall.
 */
async function callOpenRouterWebGrounded(
  platform: 'chatgpt' | 'claude' | 'google_ai',
  query: string,
): Promise<GeminiDirectResult & { citedUrls: string[] }> {
  const model =
    platform === 'chatgpt' ? OPENROUTER_EQUIVALENTS.openai
      : platform === 'claude' ? OPENROUTER_EQUIVALENTS.anthropic
        : OPENROUTER_EQUIVALENTS.google;
  const r = await openRouterChat({
    model,
    prompt: query,
    maxTokens: 600,
    temperature: 0.2,
    timeoutMs: DIRECT_API_TIMEOUT_MS,
    webSearch: true,
    title: 'AiVIS Citation Probe',
  });
  const augmented = r.citedUrls.length
    ? `${r.content}\n\nSources considered:\n${r.citedUrls.map((u) => extractHostname(u)).join(', ')}`
    : r.content;
  console.log(`[CitationTester] ${platform} via OpenRouter web (${model}): query="${query.slice(0, 60)}", citedUrls=${r.citedUrls.length}`);
  return { content: augmented, model: `${model}:online`, citedUrls: r.citedUrls };
}

async function callAnthropicDirect(query: string, searchResults?: Array<{ url: string; title: string; snippet: string }>): Promise<GeminiDirectResult> {
  const apiKey = getAnthropicApiKey();
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');
  const model = process.env.ANTHROPIC_CITATION_MODEL || 'claude-sonnet-4-5';
  const prompt = buildCitationPrompt(query, 'claude', undefined, searchResults);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DIRECT_API_TIMEOUT_MS);
  try {
    const response = await httpFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': process.env.ANTHROPIC_API_VERSION || '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: MODEL_MAX_TOKENS,
        temperature: 0.3,
        system: CITATION_EVALUATOR_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: prompt }],
      }),
      timeoutMs: DIRECT_API_TIMEOUT_MS,
      attempts: 2,
    } as any);
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Anthropic API ${response.status}: ${body.slice(0, 200)}`);
    }
    const data = (await response.json()) as { content?: Array<{ text?: string }> };
    const content = (data.content?.map((c) => c.text ?? '').join('') ?? '').trim();
    if (!content) throw new Error('Empty response from Anthropic');
    return { content, model: `anthropic/${model}` };
  } catch (error: unknown) {
    if (isAbortError(error)) throw new Error(`Anthropic API request timed out after ${DIRECT_API_TIMEOUT_MS}ms`);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Build an AICitationResult from a first-party direct model response. */
function buildDirectCitationResult(
  query: string,
  platform: CitationPlatform,
  direct: GeminiDirectResult,
  brandName: string,
  url: string,
  competitorUrls: string[],
  entityAliases?: string[],
  canonicalEntityId?: string | null,
  verifiedAliasEvidence?: Map<string, string[]>,
): AICitationResult {


  // Try parsing as scored pages first (new citation scoring format)
  const scoredPages = parseScorePagesFromResponse(direct.content);

  if (scoredPages.length > 0) {
    const targetHostname = extractHostname(url);
    const brandLower = brandName.toLowerCase();

    // Check if target brand/domain appears in any scored page
    const targetPageFound = scoredPages.some(p =>
      p.domain.toLowerCase().includes(targetHostname) ||
      p.domain.toLowerCase().includes(brandLower) ||
      p.whyAICites.toLowerCase().includes(brandLower) ||
      p.whyAICites.toLowerCase().includes(targetHostname)
    );

    // Find competitor mentions among top-scored pages
    const competitors: string[] = [];
    for (const compUrl of competitorUrls) {
      const compHost = extractHostname(compUrl);
      const found = scoredPages.some(p =>
        p.domain.toLowerCase().includes(compHost) ||
        p.whyAICites.toLowerCase().includes(compHost)
      );
      if (found) competitors.push(compUrl);
    }

    // Build excerpt from top page's explanation
    const topPage = scoredPages[0];
    const excerpt = topPage ? `[Score: ${topPage.score}] ${topPage.whyAICites}` : '';

    // Position: if found, position is highest score / 20; otherwise 0
    const position = targetPageFound ? Math.max(Math.round((scoredPages[0]?.score || 0) / 20), 1) : 0;

    console.log(`[CitationTester] ${platform} DIRECT: query="${query.slice(0, 60)}", score-based, mentioned=${targetPageFound}, topScore=${topPage?.score || 0}`);

    const attribution = buildCitationAttribution({
      mentioned: targetPageFound,
      excerpt,
      targetHostname: extractHostname(url),
      citedUrls: direct.citedUrls,
      aliasMatched: undefined,
      suppressed: false,
    });

    return {
      id: `${new Date().getTime()}_${platform}`,
      query,
      platform,
      mentioned: targetPageFound,
      position,
      excerpt,
      competitors_mentioned: competitors,
      created_at: new Date().toISOString(),
      model_used: direct.model,
      model_short: modelShortName(direct.model),
      model_role: 'primary',
      source_type: platform === 'perplexity' ? 'perplexity_sonar' :
        platform === 'chatgpt' ? 'openai_web_search' :
          platform === 'google_ai' ? 'gemini_grounded' : 'direct_model',
      attribution,
      entityMatch: canonicalEntityId ? {
        canonicalEntityId,
        matchedAlias: targetPageFound ? brandName : null,
        matchRule: targetPageFound ? 'exact' : 'no_match',
        matchEvidenceIds: [],
        matchConfidence: targetPageFound ? 0.9 : 0,
      } : null,
    };
  }

  // Fallback to old format parsing if scoring format not detected
  const analysis = analyzeMention(direct.content, brandName, url, competitorUrls, entityAliases);
  console.log(`[CitationTester] ${platform} DIRECT: query="${query.slice(0, 60)}", mentioned=${analysis.mentioned}`);

  // Determine entity match rule from pattern matching
  // CRITICAL: 'verified_alias' is ONLY assigned when:
  //   1. The matched alias exists in the persisted canonical entity record
  //   2. That alias has non-empty evidence references
  //   3. The alias is different from the canonical brand name (not just a regex hit on brandName)
  // Otherwise: 'exact' if brandName matched, 'ambiguous' if some other pattern matched, 'no_match' if nothing.
  let entityMatchRule: 'exact' | 'verified_alias' | 'ambiguous' | 'no_match' = 'no_match';
  let entityMatchAlias: string | null = null;
  let entityMatchEvidenceIds: string[] = [];
  let entityMatchConfidence = 0;

  if (analysis.mentioned) {
    if (analysis.matchedPattern) {
      // A regex pattern matched — check if it corresponds to a persisted verified alias
      const normalizedMatched = analysis.matchedPattern.toLowerCase().trim();
      const canonicalBrandNormalized = brandName.toLowerCase().trim();

      if (normalizedMatched === canonicalBrandNormalized) {
        // The pattern that matched IS the canonical brand name → exact match
        entityMatchRule = 'exact';
        entityMatchAlias = brandName;
        entityMatchConfidence = 1.0;
      } else if (verifiedAliasEvidence?.has(normalizedMatched)) {
        // The pattern corresponds to a persisted alias with evidence → verified_alias
        const evidenceIds = verifiedAliasEvidence.get(normalizedMatched)!;
        if (evidenceIds.length > 0) {
          entityMatchRule = 'verified_alias';
          entityMatchAlias = analysis.matchedPattern;
          entityMatchEvidenceIds = evidenceIds;
          entityMatchConfidence = 0.95;
        } else {
          // Alias exists but has no evidence → ambiguous
          entityMatchRule = 'ambiguous';
          entityMatchAlias = analysis.matchedPattern;
          entityMatchConfidence = 0.5;
        }
      } else {
        // Pattern matched but not the canonical name and not a persisted alias → ambiguous
        entityMatchRule = 'ambiguous';
        entityMatchAlias = analysis.matchedPattern;
        entityMatchConfidence = 0.5;
      }
    } else {
      // Mentioned but no specific pattern tracked → use brandName as exact
      entityMatchRule = 'exact';
      entityMatchAlias = brandName;
      entityMatchConfidence = 0.85;
    }
  }

  const entityMatch = canonicalEntityId ? {
    canonicalEntityId,
    matchedAlias: entityMatchAlias,
    matchRule: entityMatchRule,
    matchEvidenceIds: entityMatchEvidenceIds,
    matchConfidence: entityMatchConfidence,
  } : null;

  const attribution = buildCitationAttribution({
    mentioned: analysis.mentioned,
    excerpt: analysis.excerpt,
    targetHostname: extractHostname(url),
    citedUrls: [],
    aliasMatched: entityMatch?.matchedAlias ?? undefined,
    suppressed: false,
  });

  return {
    id: `${new Date().getTime()}_${platform}`,
    query,
    platform,
    mentioned: analysis.mentioned,
    position: analysis.mentioned ? Math.max(analysis.position, 1) : 0,
    excerpt: analysis.excerpt,
    competitors_mentioned: analysis.competitorsMentioned,
    created_at: new Date().toISOString(),
    model_used: direct.model,
    model_short: modelShortName(direct.model),
    model_role: 'primary',
    source_type: platform === 'perplexity' ? 'perplexity_sonar' :
      platform === 'chatgpt' ? 'openai_web_search' :
        platform === 'google_ai' ? 'gemini_grounded' : 'direct_model',
    attribution,
    entityMatch,
  };
}

export async function testQueryCitations(
  config: CitationTestConfig,
  apiKey: string,
): Promise<CitationTestResult> {
  const platforms = config.platforms ?? DEFAULT_PLATFORMS;
  const competitorUrls = config.competitorUrls ?? [];
  const results: AICitationResult[] = [];

  // Query validity gate: if the query comes from a categoryOnly or restricted policy,
  // the entity name is a generic concept (e.g. "Job Search") — LLM probing will produce
  // noise, not signal. Skip all platform probes and return suppressed results.
  const querySuppressed =
    config.queryPolicy?.isCategoryMode === true ||
    config.queryPolicy?.mode === 'categoryOnly' ||
    config.queryPolicy?.mode === 'restricted';

  if (querySuppressed) {
    const suppressedResult: CitationTestResult = {
      query: config.query,
      results: platforms.map((platform) => ({
        id: `${Date.now()}_${platform}`,
        query: config.query,
        platform,
        mentioned: false,
        position: 0,
        excerpt: 'Query suppressed: the entity is generic or too ambiguous for meaningful citation measurement.',
        competitors_mentioned: [],
        created_at: new Date().toISOString(),
        source_type: 'suppressed',
        measurement_status: 'suppressed',
        attribution: {
          outcome: 'suppressed',
          evidenceLevel: 'none',
          targetDomainMatched: false,
          rationale: 'The scenario did not pass entity-disambiguation policy, so no model execution was performed.',
          verificationState: 'not_applicable',
        },
      })),
      tested_at: new Date().toISOString(),
    };
    // Attach llm probe diagnostics for visibility in callers/UI
    (suppressedResult as any).llm_probe = {
      available: Boolean(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY),
      attempted: false,
      error: null,
    };
    return suppressedResult;
  }

  const webSearchPromise = checkWebSearchPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] Web Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  const bingPromise = checkBingSearchPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] Bing Web Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  const bravePromise = checkBraveSearchPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] Brave Web Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  const wikiPromise = checkWikipediaPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] Wikipedia Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  const yahooPromise = checkYahooSearchPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] Yahoo Web Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  const openRouterPromise = checkOpenRouterSearchPresence(config.query, config.brandName, config.url, competitorUrls)
    .catch((error: unknown) => {
      console.warn(`[CitationTester] OpenRouter Web Search failed: ${toErrorMessage(error)}`);
      return null;
    });

  for (const platform of platforms) {
    try {
      const result = await testSinglePlatform(
        config.query,
        config.brandName,
        config.url,
        platform,
        competitorUrls,
        apiKey,
        config.entityContext,
        config.entityAliases,
        config.canonicalEntityId,
        config.verifiedAliasEvidence,
      );
      results.push(result);
    } catch (error: unknown) {
      const rawMessage = toErrorMessage(error);
      console.error(`[CitationTester] Error testing ${platform}: ${rawMessage}`);
      // Sanitize error message, strip potential API keys or internal paths
      const safeMessage = rawMessage.length > 120 ? rawMessage.slice(0, 120) + '...' : rawMessage;
      const sanitized = safeMessage.replace(/sk-[a-zA-Z0-9_-]{10,}/g, '[key]').replace(/[A-Za-z]:\\[^\s]+/g, '[path]');
      results.push({
        id: `${new Date().getTime()}_${platform}`,
        query: config.query,
        platform,
        mentioned: false,
        position: 0,
        excerpt: `Error: ${sanitized}`,
        competitors_mentioned: [],
        measurement_status: 'provider_error',
        created_at: new Date().toISOString(),
      });
    }
  }

  const [webSearchResult, bingResult, braveResult, wikiResult, yahooResult, openRouterResult] = await Promise.all([
    webSearchPromise,
    bingPromise,
    bravePromise,
    wikiPromise,
    yahooPromise,
    openRouterPromise,
  ]);

  // LLM probe diagnostics: did we even have provider keys configured and
  // did the platform probing run (attempted) or fail (error message)?
  const llmAvailable = Boolean(
    process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY,
  );

  const finalResult: CitationTestResult = {
    query: config.query,
    results,
    tested_at: new Date().toISOString(),
    web_search: webSearchResult ?? undefined,
    bing_search: bingResult ?? undefined,
    ddg_search: undefined,
    brave_search: braveResult ?? undefined,
    wikipedia_search: wikiResult ?? undefined,
    yahoo_search: yahooResult ?? undefined,
    openrouter_search: openRouterResult ?? undefined,
  };

  (finalResult as any).llm_probe = {
    available: llmAvailable,
    attempted: results.some((r) => Boolean((r as any).model_used)),
    error: null,
  };

  return finalResult;
}

async function fetchWebSearchResults(query: string, maxResults = 10): Promise<Array<{ url: string; title: string; snippet: string }>> {
  try {
    const results = await scrapeBingRaw(query, maxResults);
    return results.map(r => ({ url: r.href, title: r.title, snippet: r.snippet }));
  } catch (err: unknown) {
    console.warn(`[CitationTester] Web search fetch failed for query "${query.slice(0, 60)}": ${err instanceof Error ? err.message : 'unknown error'}`);
    return [];
  }
}

async function testSinglePlatform(
  query: string,
  brandName: string,
  url: string,
  platform: CitationPlatform,
  competitorUrls: string[],
  apiKey: string,
  entityContext?: { brandName?: string; domain?: string; description?: string; niche?: string },
  entityAliases?: string[],
  canonicalEntityId?: string | null,
  verifiedAliasEvidence?: Map<string, string[]>,
): Promise<AICitationResult> {
  // Fetch actual web search results for this query
  const searchResults = await fetchWebSearchResults(query);

  // Non-blocking embedding ensemble enrichment (feature-flag gated)
  let embeddingSignalResult: {
    ecsScore: number;
    modelScores?: Record<string, number>;
    modelsUsed?: string[];
    agreement?: number;
    semanticAlignment?: number;
    vectors?: Record<string, number[]> | null;
  } = { ecsScore: 0, vectors: null };
  try {
    const r = await evaluateEmbeddingConsensus({ query, brandName, url, searchResults });
    embeddingSignalResult = {
      ecsScore: r.ecsScore,
      modelScores: r.modelScores,
      modelsUsed: r.modelsUsed,
      agreement: r.agreement,
      semanticAlignment: r.semanticAlignment,
    };
  } catch (e) {
    // swallow errors — embedding subsystem must not block citation testing
    console.warn(`[CitationTester] embeddingEnsemble failed: ${e instanceof Error ? e.message : String(e)}`);
    embeddingSignalResult = { ecsScore: 0 };
  }

  // Start retrieval probe (enrichment-only). Feature-flag gated and fail-silent.
  let retrievalSignals: any[] = [];
  let retrievalGap: any = null;
  const probeEnabled = process.env.RETRIEVAL_PROBE_ENABLED === 'true';
  if (probeEnabled) {
    try {
      const { runRetrievalProbe } = await import('./retrieval/runRetrievalProbe.js');
      const probeResult = await runRetrievalProbe(query, url, { timeoutMs: 3000 });
      retrievalSignals = probeResult.signals ?? [];
      retrievalGap = probeResult.gap ?? null;
    } catch (err) {
      // degrade silently — retrieval enrichment must not block
      console.warn(`[CitationTester] runRetrievalProbe failed: ${err instanceof Error ? err.message : String(err)}`);
      retrievalSignals = [];
      retrievalGap = null;
    }
  }

  // First-party direct measurement priority order:
  //   perplexity → sonar via OpenRouter (real web search, returns citations[])
  //   chatgpt    → gpt-4o-search-preview Responses API (returns url_citation annotations)
  //               fallback: OpenAI direct scoring prompt
  //   google_ai  → Gemini grounded (google_search_retrieval, returns groundingChunks)
  //               fallback: Gemini direct scoring prompt
  //   claude     → Anthropic direct scoring prompt
  //   (any of the three without its own key → same model family via
  //    OpenRouter with the web plugin, returning url_citation annotations)
  type DirectResult = GeminiDirectResult & { citedUrls?: string[] };
  const directCaller: (() => Promise<DirectResult>) | null =
    platform === 'perplexity' ? () => callPerplexityDirect(query, brandName, url, apiKey)
      : platform === 'chatgpt' && getOpenAIApiKey() ? () => callOpenAIWebSearch(query).catch(() => callOpenAIDirect(query, searchResults))
        : platform === 'google_ai' && getGeminiApiKey() ? () => callGeminiGrounded(query).catch(() => callGeminiDirect(query, searchResults))
          : platform === 'claude' && getAnthropicApiKey() ? () => callAnthropicDirect(query, searchResults)
            // No first-party key: same engine family through OpenRouter, web-grounded.
            : (platform === 'chatgpt' || platform === 'claude' || platform === 'google_ai') && apiKey
              ? () => callOpenRouterWebGrounded(platform, query)
              : null;
  if (directCaller) {
    try {
      const direct = await directCaller();
      const result = buildDirectCitationResult(query, platform, direct, brandName, url, competitorUrls, entityAliases, canonicalEntityId, verifiedAliasEvidence);
      // attach embedding consensus as non-blocking enrichment (typed)
      (result as AICitationResult).embedding_consensus = {
        consensusScore: embeddingSignalResult.ecsScore,
        modelScores: embeddingSignalResult.modelScores ?? {},
        modelsUsed: embeddingSignalResult.modelsUsed ?? [],
        semanticAlignment: embeddingSignalResult.semanticAlignment ?? 0,
        disagreementPenalty: Math.max(0, 1 - (embeddingSignalResult.agreement ?? 0)),
      };

      // Attach retrieval probe enrichment (non-blocking; does not affect citation decision)
      try {
        (result as any).retrieval_signals = retrievalSignals;
        (result as any).retrieval_gap = retrievalGap;
      } catch {
        // ignore
      }

      // enqueue persistence to embedding enrichment queue (best-effort)
      try {
        const crypto = await import('crypto');
        const qhash = crypto.createHash('sha256').update(query || '').digest('hex');
        await enqueueEmbeddingEnrichment({
          audit_id: undefined,
          brand_id: undefined,
          query_hash: qhash,
          query_text: query,
          source_url: (result as any).citation_urls?.[0] ?? url,
          source_domain: (result as any).citation_urls?.[0] ? new URL((result as any).citation_urls[0]).hostname : undefined,
          content_hash: (result as any).id ?? undefined,
          payload: {
            ecs_score: embeddingSignalResult.ecsScore,
            model_scores: embeddingSignalResult.modelScores,
            models_used: embeddingSignalResult.modelsUsed,
            semantic_alignment: embeddingSignalResult.semanticAlignment,
            vectors: embeddingSignalResult.vectors,
            citation_found: !!(result as any).mentioned,
            citation_position: (result as any).position ?? null,
          },
        });
      } catch (err) {
        // degrade silently — queue missing or URL parsing failed
      }
      if (direct.citedUrls?.length) {
        result.citation_urls = direct.citedUrls;
        // Enqueue async verification — non-blocking, retryable, deduplicated
        enqueueCitationUrlsFromResult({
          citedUrls: direct.citedUrls,
          claim: query,
          ai_excerpt: String(result.excerpt || '').slice(0, 800),
          source_type: platform,
          query,
        }).catch(() => undefined);
      }
      return result;
    } catch (error: unknown) {
      console.warn(
        `[CitationTester] ${platform} direct failed: ${toErrorMessage(error)}. Falling back to OpenRouter proxy.`,
      );
    }
  }

  const candidates = PLATFORM_MODEL_CANDIDATES[platform];
  if (!candidates?.length) {
    throw new Error(`Unknown platform: ${platform}`);
  }

  const prompt = buildCitationPrompt(query, platform, entityContext, searchResults);
  let lastError: Error | null = null;
  let response = '';
  let usedModel = '';
  let usedModelRole: ModelRole = 'primary';

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    try {
      response = await callAIProvider({
        provider: candidate.provider,
        model: candidate.model,
        prompt,
        apiKey,
        endpoint: candidate.endpoint,
        opts: {
          max_tokens: MODEL_MAX_TOKENS,
          temperature: MODEL_TEMPERATURE,
          responseFormat: 'text',
          systemPrompt: CITATION_EVALUATOR_SYSTEM_PROMPT,
        },
      });

      const providerError = extractProviderErrorPayload(response);
      if (providerError) {
        throw new Error(`Model returned non-answer payload: ${providerError}`);
      }

      if (!response.trim()) {
        throw new Error('Empty response from AI platform');
      }

      usedModel = candidate.model;
      usedModelRole = index === 0 ? 'primary' : 'fallback';
      break;
    } catch (error: unknown) {
      const message = toErrorMessage(error);
      lastError = new Error(message);
      console.warn(
        `[CitationTester] ${platform} model ${candidate.model} failed: ${message}. Trying next fallback model.`,
      );
    }
  }

  if (!response) {
    throw lastError ?? new Error('All fallback models failed');
  }

  // Try parsing as scored pages first (new citation scoring format)
  const scoredPages = parseScorePagesFromResponse(response);

  if (scoredPages.length > 0) {
    const targetHostname = extractHostname(url);
    const brandLower = brandName.toLowerCase();

    // Check if target brand/domain appears in any scored page
    const targetPageFound = scoredPages.some(p =>
      p.domain.toLowerCase().includes(targetHostname) ||
      p.domain.toLowerCase().includes(brandLower) ||
      p.whyAICites.toLowerCase().includes(brandLower) ||
      p.whyAICites.toLowerCase().includes(targetHostname)
    );

    // Find competitor mentions among top-scored pages
    const competitors: string[] = [];
    for (const compUrl of competitorUrls) {
      const compHost = extractHostname(compUrl);
      const found = scoredPages.some(p =>
        p.domain.toLowerCase().includes(compHost) ||
        p.whyAICites.toLowerCase().includes(compHost)
      );
      if (found) competitors.push(compUrl);
    }

    // Build excerpt from top page's explanation
    const topPage = scoredPages[0];
    const excerpt = topPage ? `[Score: ${topPage.score}] ${topPage.whyAICites}` : '';

    // Position: if found, position is highest score / 20; otherwise 0
    const position = targetPageFound ? Math.max(Math.round((scoredPages[0]?.score || 0) / 20), 1) : 0;

    console.log(`[CitationTester] ${platform} (OpenRouter): query="${query.slice(0, 60)}", score-based, mentioned=${targetPageFound}, topScore=${topPage?.score || 0}`);

    return {
      id: `${new Date().getTime()}_${platform}`,
      query,
      platform,
      mentioned: targetPageFound,
      position,
      excerpt,
      competitors_mentioned: competitors,
      created_at: new Date().toISOString(),
      model_used: usedModel || undefined,
      model_short: usedModel ? modelShortName(usedModel) : undefined,
      model_role: usedModel ? usedModelRole : undefined,
      source_type: 'openrouter_proxy',
      embedding_consensus: {
        consensusScore: embeddingSignalResult.ecsScore,
        modelScores: embeddingSignalResult.modelScores ?? {},
        modelsUsed: embeddingSignalResult.modelsUsed ?? [],
        semanticAlignment: embeddingSignalResult.semanticAlignment ?? 0,
        disagreementPenalty: Math.max(0, 1 - (embeddingSignalResult.agreement ?? 0)),
      },
    };
  }

  // Fallback to old format parsing if scoring format not detected
  const analysis = analyzeMention(response, brandName, url, competitorUrls, entityAliases);

  return {
    id: `${new Date().getTime()}_${platform}`,
    query,
    platform,
    mentioned: analysis.mentioned,
    position: analysis.position,
    excerpt: analysis.excerpt,
    competitors_mentioned: analysis.competitorsMentioned,
    created_at: new Date().toISOString(),
    model_used: usedModel || undefined,
    model_short: usedModel ? modelShortName(usedModel) : undefined,
    model_role: usedModel ? usedModelRole : undefined,
    source_type: 'direct_model',
    embedding_consensus: {
      consensusScore: embeddingSignalResult.ecsScore,
      modelScores: embeddingSignalResult.modelScores ?? {},
      modelsUsed: embeddingSignalResult.modelsUsed ?? [],
      semanticAlignment: embeddingSignalResult.semanticAlignment ?? 0,
      disagreementPenalty: Math.max(0, 1 - (embeddingSignalResult.agreement ?? 0)),
    },
  };
}

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

function average(values: number[]): number {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

export async function testMultipleQueries(
  queries: string[],
  brandName: string,
  url: string,
  platforms: CitationPlatform[],
  competitorUrls: string[],
  apiKey: string,
  progressCallback?: (current: number, total: number) => void,
  entityContext?: { brandName?: string; domain?: string; description?: string; niche?: string },
  entityAliases?: string[],
  canonicalEntityId?: string | null,
  verifiedAliasEvidence?: Map<string, string[]>,
): Promise<CitationTestResult[]> {
  const jobs = queries.map((query, index) => ({ query, index }));
  const orderedResults: Array<CitationTestResult | undefined> = new Array(queries.length);
  let completed = 0;

  const worker = async (): Promise<void> => {
    while (jobs.length > 0) {
      const job = jobs.shift();
      if (!job) {
        break;
      }

      let result: CitationTestResult;
      try {
        result = await testQueryCitations(
          {
            query: job.query,
            brandName,
            url,
            platforms,
            competitorUrls,
            entityContext,
            entityAliases,
            canonicalEntityId,
            verifiedAliasEvidence,
          },
          apiKey,
        );
      } catch (queryErr: unknown) {
        console.error(`[CitationTester] Query "${job.query.slice(0, 60)}" failed entirely: ${toErrorMessage(queryErr)}`);
        result = {
          query: job.query,
          results: platforms.map(p => ({
            id: `${new Date().getTime()}_${p}`,
            query: job.query,
            platform: p,
            mentioned: false,
            position: 0,
            excerpt: `Error: query test failed`,
            competitors_mentioned: [],
            measurement_status: 'provider_error',
            created_at: new Date().toISOString(),
          })),
          tested_at: new Date().toISOString(),
        };
      }

      orderedResults[job.index] = result;
      completed += 1;
      progressCallback?.(completed, queries.length);

      await new Promise((resolve) => setTimeout(resolve, INTER_QUERY_DELAY_MS));
    }
  };

  const workers = Array.from(
    { length: Math.min(WORKER_PARALLEL_LIMIT, queries.length) },
    () => worker(),
  );

  await Promise.all(workers);
  return orderedResults.filter(isPresent);
}

export function calculateCitationSummary(results: CitationTestResult[]): {
  total_queries: number;
  mention_rate: number;
  /** Rows that are real observations (the mention_rate denominator). */
  results_measured: number;
  results_provider_error: number;
  results_suppressed: number;
  /** 'not_measured' means mention_rate 0 is NOT an observation of absence. */
  mention_rate_status: 'measured' | 'not_measured';
  avg_position: number;
  platforms: Record<string, number>;
  web_search_found_rate?: number;
  web_search_avg_position?: number;
  bing_found_rate?: number;
  bing_avg_position?: number;
  ddg_found_rate?: number;
  ddg_avg_position?: number;
  wikipedia_found_rate?: number;
  wikipedia_avg_position?: number;
  brave_found_rate?: number;
  brave_avg_position?: number;
  yahoo_found_rate?: number;
  yahoo_avg_position?: number;
  openrouter_found_rate?: number;
  openrouter_avg_position?: number;
} {
  const everyResult = results.flatMap((result) => result.results);
  // Only real observations count. Provider errors and suppressed queries are
  // "not checked", not "absent": counting them in the denominator made a
  // provider outage lower the mention rate.
  const allResults = everyResult.filter(
    (result) => !result.measurement_status || result.measurement_status === 'measured',
  );
  const providerErrors = everyResult.filter((result) => result.measurement_status === 'provider_error').length;
  const suppressed = everyResult.filter((result) => result.measurement_status === 'suppressed').length;
  const mentioned = allResults.filter((result) => result.mentioned);

  const platforms: Record<string, number> = {};
  for (const result of mentioned) {
    platforms[result.platform] = (platforms[result.platform] || 0) + 1;
  }

  const webSearchResults = results.map((result) => result.web_search).filter(isPresent);
  const webSearchFound = webSearchResults.filter((result) => result.found);

  const bingResults = results.map((result) => result.bing_search).filter(isPresent);
  const bingFound = bingResults.filter((result) => result.found);

  const ddgResults = results.map((result) => result.ddg_search).filter(isPresent);
  const ddgFound = ddgResults.filter((result) => result.found);

  const wikiResults = results.map((result) => (result as any).wikipedia_search).filter(isPresent);
  const wikiFound = wikiResults.filter((result: any) => result.found);

  const braveResults = results.map((result) => result.brave_search).filter(isPresent);
  const braveFound = braveResults.filter((result) => result.found);

  const yahooResults = results.map((result) => result.yahoo_search).filter(isPresent);
  const yahooFound = yahooResults.filter((result) => result.found);

  const openRouterResults = results.map((result) => result.openrouter_search).filter(isPresent);
  const openRouterFound = openRouterResults.filter((result) => result.found);

  const mentionRate = allResults.length > 0 ? (mentioned.length / allResults.length) * 100 : 0;
  const avgPosition = average(mentioned.map((result) => result.position));
  const webSearchAvgPos = average(webSearchFound.map((result) => result.position));
  const bingAvgPos = average(bingFound.map((result) => result.position));
  const ddgAvgPos = average(ddgFound.map((result) => result.position));
  const wikiAvgPos = average(wikiFound.map((result: any) => result.position));
  const braveAvgPos = average(braveFound.map((result) => result.position));
  const yahooAvgPos = average(yahooFound.map((result) => result.position));
  const openRouterAvgPos = average(openRouterFound.map((result) => result.position));

  return {
    total_queries: results.length,
    mention_rate: Math.round(mentionRate * 10) / 10,
    results_measured: allResults.length,
    results_provider_error: providerErrors,
    results_suppressed: suppressed,
    mention_rate_status: allResults.length > 0 ? 'measured' : 'not_measured',
    avg_position: Math.round(avgPosition * 10) / 10,
    platforms,
    ...(webSearchResults.length > 0 && {
      web_search_found_rate: Math.round((webSearchFound.length / webSearchResults.length) * 1000) / 10,
    }),
    ...(webSearchFound.length > 0 && {
      web_search_avg_position: Math.round(webSearchAvgPos * 10) / 10,
    }),
    ...(bingResults.length > 0 && {
      bing_found_rate: Math.round((bingFound.length / bingResults.length) * 1000) / 10,
    }),
    ...(bingFound.length > 0 && {
      bing_avg_position: Math.round(bingAvgPos * 10) / 10,
    }),
    ...(ddgResults.length > 0 && {
      ddg_found_rate: Math.round((ddgFound.length / ddgResults.length) * 1000) / 10,
    }),
    ...(ddgFound.length > 0 && {
      ddg_avg_position: Math.round(ddgAvgPos * 10) / 10,
    }),
    ...(wikiResults.length > 0 && {
      wikipedia_found_rate: Math.round((wikiFound.length / wikiResults.length) * 1000) / 10,
    }),
    ...(wikiFound.length > 0 && {
      wikipedia_avg_position: Math.round(wikiAvgPos * 10) / 10,
    }),
    ...(braveResults.length > 0 && {
      brave_found_rate: Math.round((braveFound.length / braveResults.length) * 1000) / 10,
    }),
    ...(braveFound.length > 0 && {
      brave_avg_position: Math.round(braveAvgPos * 10) / 10,
    }),
    ...(yahooResults.length > 0 && {
      yahoo_found_rate: Math.round((yahooFound.length / yahooResults.length) * 1000) / 10,
    }),
    ...(yahooFound.length > 0 && {
      yahoo_avg_position: Math.round(yahooAvgPos * 10) / 10,
    }),
    ...(openRouterResults.length > 0 && {
      openrouter_found_rate: Math.round((openRouterFound.length / openRouterResults.length) * 1000) / 10,
    }),
    ...(openRouterFound.length > 0 && {
      openrouter_avg_position: Math.round(openRouterAvgPos * 10) / 10,
    }),
  };
}
