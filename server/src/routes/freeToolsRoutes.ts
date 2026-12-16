/**
 * Free Tools API Routes
 *
 * Public endpoints (no auth required) for AI visibility tools.
 * Zero AI-model cost - all analysis is deterministic HTML/header parsing.
 *
 * POST /api/tools/schema-validator       - Structured data check for AI citation-readiness
 * POST /api/tools/robots-checker         - AI crawler access audit (GPTBot, ClaudeBot, etc.)
 * POST /api/tools/content-extractability  - Content structure grading for AI answer extraction
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, Request, Response } from 'express';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import { cleanupAIFilesJob, createAIFilesJob, getAIFilesJob, updateAIFilesJob } from '../services/aiGeneratorJobs.js';
import { parseStringPromise } from 'xml2js';
import { FrontierQueue } from '../infra/queues/frontierQueue.js';

const router = Router();
const aiFilesJobAccessTokens = new Map<string, string>();

function issueAIFilesJobToken(jobId: string): string {
  const token = randomBytes(24).toString('hex');
  aiFilesJobAccessTokens.set(jobId, token);
  setTimeout(() => {
    if (aiFilesJobAccessTokens.get(jobId) === token) {
      aiFilesJobAccessTokens.delete(jobId);
    }
  }, 1000 * 60 * 5);
  return token;
}

function clearAIFilesJobToken(jobId: string): void {
  aiFilesJobAccessTokens.delete(jobId);
}

function readAIFilesJobToken(req: Request): string {
  const headerToken = String(req.headers['x-job-access-token'] || '').trim();
  const queryToken = String(req.query.accessToken || '').trim();
  return headerToken || queryToken;
}

function verifyAIFilesJobToken(jobId: string, provided: string): boolean {
  const expected = aiFilesJobAccessTokens.get(jobId) || '';
  if (!expected || !provided || expected.length !== provided.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
  } catch {
    return false;
  }
}

// ── Shared helpers ──────────────────────────────────────────────

function validateToolUrl(raw: unknown): { valid: true; url: string; error?: undefined } | { valid: false; error: string; url?: undefined } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { valid: false, error: 'URL is required' };
  }
  const normalized = normalizePublicHttpUrl(raw, { allowPrivate: false });
  if (!normalized.ok) return { valid: false, error: normalized.error };
  return { valid: true, url: normalized.url };
}

const FETCH_TIMEOUT = 10_000;
const CRAWL_USER_AGENT = 'AiVIS-Crawler/1.0';
const MAX_SUB_SITEMAPS = 3;
const MAX_CRAWL_PAGES = 8;
const frontierQueue = new FrontierQueue();

async function fetchPage(url: string): Promise<{ headers: Record<string, string>; html: string; status: number; responseTimeMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  const started = new Date().getTime();
  try {
    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'ai-visible-engine-bot/1.0 (Free Tool Check)',
        'Accept': 'text/html,application/xhtml+xml,*/*',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    });
    const respHeaders: Record<string, string> = {};
    resp.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v; });
    const html = (await resp.text()).slice(0, 500_000);
    return { headers: respHeaders, html, status: resp.status, responseTimeMs: new Date().getTime() - started };
  } finally {
    clearTimeout(timer);
  }
}

function letterGrade(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 65) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

// ─────────────────────────────────────────────────────────────────
// 1. Schema Markup Validator
// ─────────────────────────────────────────────────────────────────
router.post('/schema-validator', async (req: Request, res: Response) => {
  try {
    const check = validateToolUrl(req.body?.url);
    if (!check.valid) return res.status(400).json({ success: false, error: check.error });

    const { headers, html, status, responseTimeMs } = await fetchPage(check.url);

    // Parse JSON-LD blocks
    const jsonLdBlocks: any[] = [];
    const jsonLdRegex = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m: RegExpExecArray | null;
    while ((m = jsonLdRegex.exec(html)) !== null) {
      try { jsonLdBlocks.push(JSON.parse(m[1].trim())); } catch { /* malformed JSON-LD */ }
    }

    // Flatten @graph arrays
    const schemas: any[] = [];
    for (const block of jsonLdBlocks) {
      if (Array.isArray(block?.['@graph'])) {
        schemas.push(...block['@graph']);
      } else {
        schemas.push(block);
      }
    }

    const schemaTypes = schemas.map((s) => s?.['@type']).filter(Boolean).flat();

    // OpenGraph
    const ogTags: Record<string, string> = {};
    const ogRegex = /<meta\s+(?:property|name)\s*=\s*["'](og:[^"']+)["']\s+content\s*=\s*["']([^"']*)["']/gi;
    while ((m = ogRegex.exec(html)) !== null) ogTags[m[1]] = m[2];

    // Also catch reverse attribute order
    const ogRegex2 = /<meta\s+content\s*=\s*["']([^"']*)["']\s+(?:property|name)\s*=\s*["'](og:[^"']+)["']/gi;
    while ((m = ogRegex2.exec(html)) !== null) ogTags[m[2]] = m[1];

    // Twitter/X cards
    const twitterTags: Record<string, string> = {};
    const twRegex = /<meta\s+(?:property|name)\s*=\s*["'](twitter:[^"']+)["']\s+content\s*=\s*["']([^"']*)["']/gi;
    while ((m = twRegex.exec(html)) !== null) twitterTags[m[1]] = m[2];
    const twRegex2 = /<meta\s+content\s*=\s*["']([^"']*)["']\s+(?:property|name)\s*=\s*["'](twitter:[^"']+)["']/gi;
    while ((m = twRegex2.exec(html)) !== null) twitterTags[m[2]] = m[1];

    // Meta description
    const descMatch = html.match(/<meta\s+name\s*=\s*["']description["']\s+content\s*=\s*["']([^"']*)["']/i)
      || html.match(/<meta\s+content\s*=\s*["']([^"']*)["']\s+name\s*=\s*["']description["']/i);
    const metaDescription = descMatch?.[1] || '';

    // Canonical
    const canonicalMatch = html.match(/<link[^>]+rel\s*=\s*["']canonical["'][^>]+href\s*=\s*["']([^"']*)["']/i);
    const canonical = canonicalMatch?.[1] || '';

    // Detect key schema types for AI citation
    const hasFAQ = schemaTypes.some((t: string) => /faq/i.test(t));
    const hasArticle = schemaTypes.some((t: string) => /article|newsarticle|blogposting/i.test(t));
    const hasHowTo = schemaTypes.some((t: string) => /howto/i.test(t));
    const hasOrg = schemaTypes.some((t: string) => /organization/i.test(t));
    const hasPerson = schemaTypes.some((t: string) => /person/i.test(t));
    const hasProduct = schemaTypes.some((t: string) => /product/i.test(t));
    const hasBreadcrumb = schemaTypes.some((t: string) => /breadcrumb/i.test(t));
    const hasWebSite = schemaTypes.some((t: string) => /website/i.test(t));
    const hasWebPage = schemaTypes.some((t: string) => /webpage/i.test(t));

    // Scoring (0-100)
    let score = 0;
    if (jsonLdBlocks.length > 0) score += 20;
    if (Object.keys(ogTags).length >= 3) score += 15;
    else if (Object.keys(ogTags).length >= 1) score += 8;
    if (ogTags['og:title'] && ogTags['og:description']) score += 5;
    if (Object.keys(twitterTags).length >= 1) score += 5;
    if (metaDescription) score += 10;
    if (canonical) score += 5;
    if (hasArticle || hasWebPage) score += 10;
    if (hasFAQ || hasHowTo) score += 10;
    if (hasOrg || hasPerson) score += 5;
    if (hasProduct) score += 5;
    if (hasBreadcrumb) score += 5;
    if (hasWebSite) score += 5;
    score = Math.min(score, 100);

    const issues: string[] = [];
    const validationErrors: string[] = [];
    if (jsonLdBlocks.length === 0) issues.push('No JSON-LD structured data found - AI models cannot extract rich entities');
    if (!ogTags['og:title']) issues.push('Missing og:title - social and AI previews will lack a headline');
    if (!ogTags['og:description']) issues.push('Missing og:description - AI may generate inaccurate summaries');
    if (!ogTags['og:image']) issues.push('Missing og:image - no visual preview for shared content');
    if (!metaDescription) issues.push('No meta description - AI models use this as primary summary source');
    if (!canonical) issues.push('Missing canonical URL - can fragment cache identity across AI models');
    if (!hasFAQ && !hasHowTo) issues.push('No FAQ or HowTo schema - missing direct answer extraction signals');
    if (!hasArticle && !hasWebPage) issues.push('No Article/WebPage schema - authorship and date signals absent');
    if (!hasOrg && !hasPerson) issues.push('No Organization/Person schema - entity resolution signals missing');
    if (!hasBreadcrumb) issues.push('No BreadcrumbList schema - navigation context missing for AI');

    // Schema validation errors (things Google Search Console flags)
    for (const s of schemas) {
      const sType = Array.isArray(s?.['@type']) ? s['@type'].join(',') : String(s?.['@type'] || '');
      // Review: itemReviewed must have explicit @type
      if (/review/i.test(sType) && s.itemReviewed) {
        if (typeof s.itemReviewed === 'object' && !s.itemReviewed['@type']) {
          validationErrors.push('Review.itemReviewed missing @type - Google requires explicit type, not just @id reference');
        }
      }
      // Article: author should have @type or @id
      if (/article|blogposting/i.test(sType) && s.author) {
        if (typeof s.author === 'object' && !s.author['@type'] && !s.author['@id']) {
          validationErrors.push(`${sType}.author missing @type or @id`);
        }
      }
      // FAQPage: questions need acceptedAnswer
      if (/faqpage/i.test(sType) && s.mainEntity) {
        const questions = Array.isArray(s.mainEntity) ? s.mainEntity : [s.mainEntity];
        for (const q of questions) {
          if (!q.acceptedAnswer) {
            validationErrors.push('FAQPage Question missing acceptedAnswer');
            break;
          }
        }
      }
    }
    // Deduct for validation errors
    if (validationErrors.length > 0) {
      score = Math.max(0, score - validationErrors.length * 5);
    }

    return res.json({
      success: true,
      result: {
        url: check.url,
        status,
        responseTimeMs,
        score,
        grade: letterGrade(score),
        jsonLd: {
          count: jsonLdBlocks.length,
          types: schemaTypes,
          raw: jsonLdBlocks.slice(0, 5),
        },
        openGraph: ogTags,
        twitterCard: twitterTags,
        metaDescription,
        canonical,
        signals: { hasFAQ, hasArticle, hasHowTo, hasOrg, hasPerson, hasProduct, hasBreadcrumb, hasWebSite, hasWebPage },
        issues,
        validationErrors,
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    const msg = String(err?.message || 'Schema check failed');
    return res.status(502).json({ success: false, error: msg, code: msg.includes('abort') ? 'TIMEOUT' : 'SCHEMA_CHECK_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────
// 2. Robots & AI Crawler Access Checker
// ─────────────────────────────────────────────────────────────────

/** Known AI/search crawlers with their purpose */
const AI_BOTS = [
  { name: 'GPTBot', key: 'gptbot', owner: 'OpenAI (model training)', critical: true },
  { name: 'ChatGPT-User', key: 'chatgpt-user', owner: 'OpenAI (user-requested fetches in ChatGPT)', critical: true },
  { name: 'OAI-SearchBot', key: 'oai-searchbot', owner: 'OpenAI (ChatGPT search)', critical: true },
  { name: 'ClaudeBot', key: 'claudebot', owner: 'Anthropic (Claude training)', critical: true },
  { name: 'Claude-SearchBot', key: 'claude-searchbot', owner: 'Anthropic (Claude search indexing)', critical: false },
  { name: 'Claude-User', key: 'claude-user', owner: 'Anthropic (user-requested fetches in Claude)', critical: false },
  { name: 'Anthropic-AI', key: 'anthropic-ai', owner: 'Anthropic (general)', critical: true },
  { name: 'Google-Extended', key: 'google-extended', owner: 'Google (Gemini training/grounding token, not Search)', critical: true },
  { name: 'Googlebot', key: 'googlebot', owner: 'Google (Search index)', critical: true },
  { name: 'Bingbot', key: 'bingbot', owner: 'Microsoft (Bing + Copilot)', critical: true },
  { name: 'AdIdxBot', key: 'adidxbot', owner: 'Microsoft (Bing Ads quality crawler)', critical: false },
  { name: 'BingPreview', key: 'bingpreview', owner: 'Microsoft (Bing page snapshots)', critical: false },
  { name: 'MicrosoftPreview', key: 'microsoftpreview', owner: 'Microsoft (product page snapshots)', critical: false },
  { name: 'BingVideoPreview', key: 'bingvideopreview', owner: 'Microsoft (video previews in Bing)', critical: false },
  { name: 'PerplexityBot', key: 'perplexitybot', owner: 'Perplexity (search indexing)', critical: false },
  { name: 'Perplexity-User', key: 'perplexity-user', owner: 'Perplexity (user-requested fetches; generally ignores robots.txt)', critical: false },
  { name: 'CCBot', key: 'ccbot', owner: 'Common Crawl (open dataset)', critical: false },
  { name: 'Applebot', key: 'applebot', owner: 'Apple (Siri + Spotlight)', critical: false },
  { name: 'Bytespider', key: 'bytespider', owner: 'ByteDance (TikTok AI)', critical: false },
  { name: 'Cohere-AI', key: 'cohere-ai', owner: 'Cohere (enterprise AI)', critical: false },
  { name: 'Meta-ExternalAgent', key: 'meta-externalagent', owner: 'Meta (LLaMA training)', critical: false },
  { name: 'AmazonBot', key: 'amazonbot', owner: 'Amazon (Alexa + AI)', critical: false },
];

type BotDirective = {
  name: string;
  owner: string;
  status: 'allowed' | 'blocked' | 'not-specified';
  critical: boolean;
  /** Per-crawler readiness score 0–100 (deterministic). */
  score: number;
  /** Per-crawler letter grade derived from `score`. */
  grade: string;
};

/**
 * Per-crawler readiness score. A crawler that is allowed and unhindered scores
 * 100 (A). Being blocked is the dominant penalty (criticals crater to F);
 * site-wide noindex/nofollow reduce every crawler's effective visibility because
 * they suppress indexing regardless of robots.txt access.
 */
function botScore(
  status: 'allowed' | 'blocked' | 'not-specified',
  critical: boolean,
  flags: { noindex: boolean; nofollow: boolean },
): number {
  let s = 100;
  if (status === 'blocked') {
    s -= critical ? 90 : 60; // blocked critical → ~F, blocked non-critical → low
  } else if (status === 'not-specified') {
    s -= 6; // allowed-by-default, but not explicitly granted
  }
  if (flags.noindex) s -= 25; // page can be crawled but won't be indexed/cited
  if (flags.nofollow) s -= 8;
  return Math.max(0, Math.min(100, s));
}

function parseRobotsTxt(robotsTxt: string): { blocks: Map<string, string[]> } {
  const blocks = new Map<string, string[]>();
  let currentAgent = '';
  for (const raw of robotsTxt.split('\n')) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const [directive, ...rest] = line.split(':');
    const value = rest.join(':').trim();
    if (directive.toLowerCase() === 'user-agent') {
      currentAgent = value.toLowerCase();
      if (!blocks.has(currentAgent)) blocks.set(currentAgent, []);
    } else if (currentAgent) {
      blocks.get(currentAgent)!.push(line);
    }
  }
  return { blocks };
}

function getBotStatus(botKey: string, blocks: Map<string, string[]>): 'allowed' | 'blocked' | 'not-specified' {
  // Check bot-specific block
  const specific = blocks.get(botKey);
  if (specific) {
    const hasDisallowAll = specific.some((l) => /^disallow:\s*\/$/i.test(l));
    const hasAllowAll = specific.some((l) => /^allow:\s*\/$/i.test(l));
    if (hasDisallowAll && !hasAllowAll) return 'blocked';
    if (hasAllowAll) return 'allowed';
    if (hasDisallowAll) return 'blocked';
    return 'allowed'; // Has a section but nothing blocks root
  }

  // Fall back to wildcard
  const wildcard = blocks.get('*');
  if (wildcard) {
    const hasDisallowAll = wildcard.some((l) => /^disallow:\s*\/$/i.test(l));
    if (hasDisallowAll) return 'blocked';
    return 'allowed';
  }

  return 'not-specified';
}

router.post('/robots-checker', async (req: Request, res: Response) => {
  try {
    const check = validateToolUrl(req.body?.url);
    if (!check.valid) return res.status(400).json({ success: false, error: check.error });

    const parsedUrl = new URL(check.url);
    const robotsUrl = `${parsedUrl.protocol}//${parsedUrl.host}/robots.txt`;

    // Fetch robots.txt
    let robotsTxt = '';
    let robotsFound = false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
      try {
        const resp = await fetch(robotsUrl, {
          method: 'GET',
          headers: { 'User-Agent': 'ai-visible-engine-bot/1.0 (Robots Check)' },
          signal: controller.signal,
        });
        if (resp.ok) {
          robotsTxt = await resp.text();
          robotsFound = true;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch { /* robots.txt not accessible */ }

    // Parse robots.txt
    const { blocks } = parseRobotsTxt(robotsTxt);

    // Fetch the page for meta robots + X-Robots-Tag FIRST, these site-wide
    // indexing signals factor into every crawler's per-bot grade below.
    let metaRobots = '';
    let xRobotsTag = '';
    try {
      const { headers, html } = await fetchPage(check.url);
      xRobotsTag = headers['x-robots-tag'] || '';
      const metaMatch = html.match(/<meta\s+name\s*=\s*["']robots["']\s+content\s*=\s*["']([^"']*)["']/i)
        || html.match(/<meta\s+content\s*=\s*["']([^"']*)["']\s+name\s*=\s*["']robots["']/i);
      metaRobots = metaMatch?.[1] || '';
    } catch { /* page fetch failed, continue with robots.txt only */ }

    const metaNoindex = /noindex/i.test(metaRobots);
    const metaNofollow = /nofollow/i.test(metaRobots);
    const headerNoindex = /noindex/i.test(xRobotsTag);
    const headerNofollow = /nofollow/i.test(xRobotsTag);
    const noindex = metaNoindex || headerNoindex;
    const nofollow = metaNofollow || headerNofollow;

    // Evaluate each bot, status + its own per-crawler score/grade (A–F).
    const botResults: BotDirective[] = AI_BOTS.map((bot) => {
      const status = getBotStatus(bot.key, blocks);
      const score = botScore(status, bot.critical, { noindex, nofollow });
      return {
        name: bot.name,
        owner: bot.owner,
        status,
        critical: bot.critical,
        score,
        grade: letterGrade(score),
      };
    });

    // Site-level scoring
    const criticalBots = botResults.filter((b) => b.critical);
    const criticalAllowed = criticalBots.filter((b) => b.status === 'allowed').length;
    const criticalBlocked = criticalBots.filter((b) => b.status === 'blocked').length;
    const allBlocked = botResults.filter((b) => b.status === 'blocked').length;

    let score = 100;
    score -= criticalBlocked * 12;
    score -= (allBlocked - criticalBlocked) * 3;
    if (metaNoindex || headerNoindex) score -= 25;
    if (metaNofollow || headerNofollow) score -= 10;
    if (!robotsFound) score -= 5;
    score = Math.max(0, Math.min(100, score));

    const issues: string[] = [];
    if (!robotsFound) issues.push('No robots.txt found - crawlers may make aggressive assumptions');
    for (const bot of botResults) {
      if (bot.status === 'blocked' && bot.critical) {
        issues.push(`${bot.name} (${bot.owner}) is BLOCKED - this AI platform cannot access your content`);
      }
    }
    if (metaNoindex) issues.push('Meta robots contains "noindex" - search engines and AI will skip this page');
    if (headerNoindex) issues.push('X-Robots-Tag contains "noindex" - HTTP header blocks indexing');
    if (metaNofollow) issues.push('Meta robots contains "nofollow" - link signals are being suppressed');
    if (headerNofollow) issues.push('X-Robots-Tag contains "nofollow" - link following blocked via header');

    return res.json({
      success: true,
      result: {
        url: check.url,
        robotsUrl,
        robotsFound,
        robots: botResults,
        meta: { metaRobots, xRobotsTag, metaNoindex, metaNofollow, headerNoindex, headerNofollow },
        summary: {
          totalBots: botResults.length,
          allowed: botResults.filter((b) => b.status === 'allowed').length,
          blocked: allBlocked,
          notSpecified: botResults.filter((b) => b.status === 'not-specified').length,
          criticalAllowed,
          criticalBlocked,
        },
        score,
        grade: letterGrade(score),
        issues,
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    const msg = String(err?.message || 'Robots check failed');
    return res.status(502).json({ success: false, error: msg, code: msg.includes('abort') ? 'TIMEOUT' : 'ROBOTS_CHECK_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────
// 3. Content Extractability Grader
// ─────────────────────────────────────────────────────────────────
router.post('/content-extractability', async (req: Request, res: Response) => {
  try {
    const check = validateToolUrl(req.body?.url);
    if (!check.valid) return res.status(400).json({ success: false, error: check.error });

    const { html, status, responseTimeMs } = await fetchPage(check.url);

    // Strip script/style for text analysis
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<nav[\s\S]*?<\/nav>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '');

    // Heading analysis
    const h1s = [...cleaned.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());
    const h2s = [...cleaned.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());
    const h3s = [...cleaned.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());
    const h4s = [...cleaned.matchAll(/<h4[^>]*>([\s\S]*?)<\/h4>/gi)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());

    // Content extraction
    const textContent = cleaned.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const words = textContent.split(/\s+/).filter(Boolean);
    const wordCount = words.length;

    // Paragraph analysis
    const paragraphs = [...cleaned.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => m[1].replace(/<[^>]*>/g, '').trim())
      .filter((p) => p.length > 20);

    // List analysis
    const orderedLists = (cleaned.match(/<ol[^>]*>/gi) || []).length;
    const unorderedLists = (cleaned.match(/<ul[^>]*>/gi) || []).length;
    const totalLists = orderedLists + unorderedLists;

    // Table analysis
    const tables = (cleaned.match(/<table[^>]*>/gi) || []).length;

    // Definition list / FAQ pattern detection
    const dlBlocks = (cleaned.match(/<dl[^>]*>/gi) || []).length;
    const detailsBlocks = (cleaned.match(/<details[^>]*>/gi) || []).length;

    // FAQ-like patterns (Q&A in headings or strong tags)
    const faqPatterns = [...cleaned.matchAll(/(?:<h[2-4][^>]*>|<strong>|<b>)\s*(?:Q[:.]?|FAQ|(?:How|What|Why|When|Where|Which|Can|Is|Do|Does|Should|Will)\b)[^<]*(?:<\/h[2-4]>|<\/strong>|<\/b>)/gi)].length;

    // Readability: average sentence length
    const sentences = textContent.split(/[.!?]+/).filter((s) => s.trim().length > 10);
    const avgSentenceWords = sentences.length > 0
      ? Math.round(sentences.reduce((sum, s) => sum + s.trim().split(/\s+/).length, 0) / sentences.length)
      : 0;

    // Answer block density: paragraphs between 40-150 words (ideal "answer" size)
    const answerBlocks = paragraphs.filter((p) => {
      const w = p.split(/\s+/).length;
      return w >= 25 && w <= 200;
    }).length;

    // Heading hierarchy quality
    let hierarchyScore = 0;
    if (h1s.length === 1) hierarchyScore += 25; // Exactly one H1
    else if (h1s.length > 0) hierarchyScore += 10; // At least one H1
    if (h2s.length >= 2) hierarchyScore += 25; // Multiple H2 sections
    else if (h2s.length === 1) hierarchyScore += 15;
    if (h3s.length >= 1) hierarchyScore += 15; // Has depth
    if (h2s.length > 0 && h1s.length > 0) hierarchyScore += 10; // Proper nesting exists

    // Content depth scoring
    let contentScore = 0;
    if (wordCount >= 800) contentScore += 20;
    else if (wordCount >= 400) contentScore += 12;
    else if (wordCount >= 200) contentScore += 6;
    if (paragraphs.length >= 5) contentScore += 10;
    else if (paragraphs.length >= 3) contentScore += 5;
    if (totalLists >= 2) contentScore += 10;
    else if (totalLists >= 1) contentScore += 5;
    if (tables >= 1) contentScore += 5;
    if (answerBlocks >= 3) contentScore += 10;
    else if (answerBlocks >= 1) contentScore += 5;
    if (faqPatterns >= 2) contentScore += 10;
    else if (faqPatterns >= 1) contentScore += 5;
    if (avgSentenceWords > 0 && avgSentenceWords <= 25) contentScore += 10; // Concise sentences
    if (dlBlocks + detailsBlocks >= 1) contentScore += 5;

    const totalScore = Math.min(100, hierarchyScore + contentScore);

    const issues: string[] = [];
    if (h1s.length === 0) issues.push('No H1 heading - AI models rely on this as the primary topic signal');
    if (h1s.length > 1) issues.push(`Multiple H1 headings (${h1s.length}) - dilutes primary topic signal for AI models`);
    if (h2s.length === 0) issues.push('No H2 headings - page lacks section structure for AI extraction');
    if (wordCount < 300) issues.push(`Low word count (${wordCount}) - insufficient content depth for AI answer extraction`);
    if (paragraphs.length < 3) issues.push('Few substantive paragraphs - AI needs clear text blocks to extract answers');
    if (totalLists === 0) issues.push('No lists found - structured lists improve AI extraction accuracy');
    if (answerBlocks === 0) issues.push('No answer-sized content blocks - AI prefers 25-200 word self-contained passages');
    if (faqPatterns === 0) issues.push('No FAQ/question patterns detected - missing direct answer extraction opportunities');
    if (avgSentenceWords > 30) issues.push(`Long average sentence length (${avgSentenceWords} words) - shorter sentences improve AI comprehension`);

    return res.json({
      success: true,
      result: {
        url: check.url,
        status,
        responseTimeMs,
        score: totalScore,
        grade: letterGrade(totalScore),
        headings: {
          h1: h1s,
          h2: h2s,
          h3: h3s,
          h4: h4s,
          hierarchyScore,
        },
        content: {
          wordCount,
          paragraphCount: paragraphs.length,
          answerBlocks,
          avgSentenceWords,
          orderedLists,
          unorderedLists,
          tables,
          faqPatterns,
          definitionLists: dlBlocks,
          detailsElements: detailsBlocks,
          contentScore,
        },
        issues,
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    const msg = String(err?.message || 'Content check failed');
    return res.status(502).json({ success: false, error: msg, code: msg.includes('abort') ? 'TIMEOUT' : 'CONTENT_CHECK_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────
// 4. DNS Lookup (DNS-over-HTTPS via Cloudflare 1.1.1.1)
// ─────────────────────────────────────────────────────────────────

const VALID_DOMAIN = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
const VALID_DNS_TYPES = new Set(['A', 'AAAA', 'MX', 'TXT', 'CNAME', 'NS', 'SOA', 'CAA', 'PTR', 'SRV']);

/**
 * GET /api/tools/dns?name=domain.com&type=A
 *
 * Proxies DNS-over-HTTPS queries to Cloudflare 1.1.1.1.
 * Validates the domain name and type to prevent SSRF or enumeration abuses.
 */
router.get('/dns', async (req: Request, res: Response) => {
  const name = String(req.query.name || '').trim().toLowerCase();
  const type = String(req.query.type || 'A').toUpperCase();

  if (!name) return res.status(400).json({ success: false, error: 'name is required' });
  if (!VALID_DOMAIN.test(name)) return res.status(400).json({ success: false, error: 'Invalid domain name' });
  if (!VALID_DNS_TYPES.has(type)) {
    return res.status(400).json({ success: false, error: `Unsupported record type. Use: ${[...VALID_DNS_TYPES].join(', ')}` });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const upstream = await fetch(
        `https://1.1.1.1/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`,
        { headers: { Accept: 'application/dns-json' }, signal: controller.signal },
      );
      if (!upstream.ok) {
        return res.status(upstream.status).json({ success: false, error: `Upstream DNS error: ${upstream.status}` });
      }
      const data = await upstream.json();
      return res.json({ success: true, data });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    const msg = String(err?.message || 'DNS lookup failed');
    return res.status(502).json({ success: false, error: msg, code: msg.includes('abort') ? 'TIMEOUT' : 'DNS_LOOKUP_FAILED' });
  }
});

// ─────────────────────────────────────────────────────────────────
// 5. Language & Internationalisation Checker
// ─────────────────────────────────────────────────────────────────

const BCP47_RE = /^[a-z]{2,3}(-[a-z]{2,4}(-[a-z0-9]{2,8})?)?$/i;
const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'dv', 'ha', 'ku', 'ps', 'sd', 'ug']);

/**
 * POST /api/tools/language-checker
 *
 * Audits a page's language signals for AI crawler readiness:
 * html[lang], BCP 47 validity, hreflang tags, x-default, charset, dir attribute.
 */
router.post('/language-checker', async (req: Request, res: Response) => {
  try {
    const check = validateToolUrl(req.body?.url);
    if (!check.valid) return res.status(400).json({ success: false, error: check.error });

    const { headers, html, status, responseTimeMs } = await fetchPage(check.url);

    // html[lang]
    const langMatch = html.match(/<html[^>]+lang\s*=\s*["']([^"']+)["']/i);
    const htmlLang = langMatch ? langMatch[1].trim().toLowerCase() : '';
    const htmlLangValid = htmlLang ? BCP47_RE.test(htmlLang) : false;

    // charset
    const charsetMatchA = html.match(/<meta[^>]+charset\s*=\s*["']?([^"'\s;>]+)/i);
    const charsetMatchB = html.match(/charset=([^"'\s;>]+)/i);
    const charset = (charsetMatchA?.[1] || charsetMatchB?.[1] || '').toLowerCase().replace('-', '');

    // dir attribute
    const dirMatch = html.match(/<html[^>]+dir\s*=\s*["']([^"']+)["']/i) ||
      html.match(/<body[^>]+dir\s*=\s*["']([^"']+)["']/i);
    const dir = dirMatch ? dirMatch[1].toLowerCase() : '';
    const isRtl = dir === 'rtl';
    const langRoot = htmlLang.split('-')[0];
    const expectsRtl = RTL_LANGS.has(langRoot);
    const rtlMissing = expectsRtl && !isRtl;

    // Content-Language HTTP header
    const contentLanguageHeader = headers['content-language'] || '';

    // hreflang tags, match both attribute orderings
    const hreflangTagsAll: Array<{ lang: string; href: string; validLang: boolean }> = [];
    const seenLangs = new Set<string>();
    const hreflangRegex = /<link[^>]+(?:rel\s*=\s*["']alternate["'][^>]+hreflang|hreflang[^>]+rel\s*=\s*["']alternate["'])[^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = hreflangRegex.exec(html)) !== null) {
      const tagHtml = m[0];
      const lm = tagHtml.match(/hreflang\s*=\s*["']([^"']+)["']/i);
      if (!lm) continue;
      const lang = lm[1].toLowerCase().trim();
      if (seenLangs.has(lang)) continue;
      seenLangs.add(lang);
      const hm = tagHtml.match(/href\s*=\s*["']([^"']+)["']/i);
      const href = hm ? hm[1] : '';
      const validLang = lang === 'x-default' || BCP47_RE.test(lang);
      hreflangTagsAll.push({ lang, href, validLang });
    }

    const hasHreflang = hreflangTagsAll.length > 0;
    const hasXDefault = hreflangTagsAll.some(t => t.lang === 'x-default');
    const selfRef = hasHreflang && hreflangTagsAll.some(t => {
      if (!t.href) return false;
      try { return new URL(t.href).hostname === new URL(check.url).hostname; } catch { return false; }
    });
    const hreflangLangs = hreflangTagsAll.filter(t => t.lang !== 'x-default').map(t => t.lang);
    const invalidCodes = hreflangTagsAll.filter(t => !t.validLang).map(t => t.lang);

    // Issues list
    const issues: string[] = [];
    if (!htmlLang) issues.push('Missing html[lang], AI models cannot determine page language');
    else if (!htmlLangValid) issues.push(`Invalid BCP 47 language code: "${htmlLang}"`);
    if (!charset) issues.push('No charset declaration found, encoding ambiguous for international content');
    else if (!['utf8', 'utf-8'].includes(charset)) issues.push(`Non-UTF-8 charset: "${charset}", may cause rendering issues for international text`);
    if (rtlMissing) issues.push(`Language "${htmlLang}" is right-to-left but dir="rtl" is not set on <html>`);
    if (hasHreflang && !hasXDefault) issues.push('Hreflang tags found but missing x-default, AI models have no fallback language version');
    if (hasHreflang && !selfRef) issues.push('No self-referencing hreflang entry, each page should reference itself within its hreflang set');
    if (invalidCodes.length > 0) issues.push(`Invalid hreflang language codes: ${invalidCodes.join(', ')}`);
    if (htmlLang && contentLanguageHeader && !contentLanguageHeader.toLowerCase().startsWith(langRoot)) {
      issues.push(`html[lang]="${htmlLang}" conflicts with Content-Language header "${contentLanguageHeader}"`);
    }

    // Score (start at 100, deduct per problem)
    let score = 100;
    if (!htmlLang) score -= 30;
    else if (!htmlLangValid) score -= 20;
    if (!charset) score -= 10;
    else if (!['utf8', 'utf-8'].includes(charset)) score -= 8;
    if (rtlMissing) score -= 15;
    if (hasHreflang && !hasXDefault) score -= 15;
    if (hasHreflang && !selfRef) score -= 10;
    if (invalidCodes.length > 0) score -= Math.min(10, invalidCodes.length * 5);
    score = Math.max(0, Math.min(100, score));

    return res.json({
      success: true,
      result: {
        url: check.url,
        status,
        responseTimeMs,
        score,
        grade: letterGrade(score),
        htmlLang: htmlLang || null,
        htmlLangValid,
        charset: charset || null,
        contentLanguageHeader: contentLanguageHeader || null,
        dir: dir || null,
        isRtl,
        hreflang: {
          count: hreflangTagsAll.length,
          tags: hreflangTagsAll,
          hasXDefault,
          selfReferencing: selfRef,
          languages: hreflangLangs,
          invalidCodes,
        },
        issues,
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    const msg = String(err?.message || 'Language check failed');
    return res.status(502).json({ success: false, error: msg });
  }
});

router.post('/ai-files-generator', async (req: Request, res: Response) => {
  const check = validateToolUrl(req.body?.url);
  if (!check.valid) return res.status(400).json({ success: false, error: check.error });

  const jobId = `job_${Date.now()}_${randomBytes(8).toString('hex')}`;
  createAIFilesJob(jobId);
  const accessToken = issueAIFilesJobToken(jobId);

  void runAIFilesGenerationJob(jobId, check.url);
  return res.json({ success: true, jobId, accessToken });
});

router.get('/ai-files-generator', (req: Request, res: Response) => {
  const jobId = String(req.query.jobId || '').trim();
  if (!jobId) return res.status(400).json({ success: false, error: 'Job ID required' });

  const providedToken = readAIFilesJobToken(req);
  if (!providedToken) return res.status(403).json({ success: false, error: 'access token required' });
  if (!verifyAIFilesJobToken(jobId, providedToken)) {
    return res.status(403).json({ success: false, error: 'invalid access token' });
  }

  const job = getAIFilesJob(jobId);
  if (!job) return res.status(404).json({ success: false, error: 'Job not found' });

  if (job.status === 'completed' || job.status === 'error') {
    clearAIFilesJobToken(jobId);
  }

  return res.json({ success: true, job });
});

async function runAIFilesGenerationJob(jobId: string, validatedUrl: string): Promise<void> {
  try {
    const baseUrl = validatedUrl.replace(/\/$/, '');
    const host = new URL(baseUrl).hostname.replace(/^www\./, '');
    const siteName = host.split('.')[0]?.toUpperCase() || 'WEBSITE';
    updateAIFilesJob(jobId, { status: 'crawling_sitemap', progress: 30, message: 'Fetching site metadata...' });

    let title = '';
    let description = '';
    const crawledPages: Array<{ url: string; content: string; priority: number }> = [];
    const crawlWarnings: string[] = [];

    const sitemapUrl = `${baseUrl}/sitemap.xml`;
    const sitemapResp = await fetch(sitemapUrl, { headers: { 'User-Agent': CRAWL_USER_AGENT } }).catch(() => null);

    let discoveredUrls: string[] = [];
    if (sitemapResp?.ok) {
      const sitemapXml = await sitemapResp.text();
      const parsedRoot = await parseXmlSafe(sitemapXml);
      if (parsedRoot?.sitemapindex) {
        const subSitemaps = extractSitemapIndexUrls(parsedRoot, baseUrl);
        for (const subUrl of subSitemaps.slice(0, MAX_SUB_SITEMAPS)) {
          const subResp = await fetch(subUrl, { headers: { 'User-Agent': CRAWL_USER_AGENT } }).catch(() => null);
          if (!subResp?.ok) continue;
          const subXml = await subResp.text();
          const subParsed = await parseXmlSafe(subXml);
          discoveredUrls.push(...extractSitemapUrls(subParsed, baseUrl));
        }
      } else {
        discoveredUrls = extractSitemapUrls(parsedRoot, baseUrl);
      }
    } else {
      crawlWarnings.push('sitemap_unavailable');
    }

    discoveredUrls = [...new Set(discoveredUrls)];
    const scoredUrls = scoreAndSortUrls(discoveredUrls, baseUrl);
    const pagesToCrawl = scoredUrls.slice(0, MAX_CRAWL_PAGES);

    if (pagesToCrawl.length > 0) {
      await frontierQueue.enqueueBatch(
        pagesToCrawl.map((page) => ({
          url: page.url,
          priority: page.priority,
          source: 'sitemap',
          metadata: { tool: 'ai-files-generator', baseUrl },
        })),
      );
    }

    for (const page of pagesToCrawl) {
      const jinaResp = await fetch(`https://r.jina.ai/${page.url}`, { headers: { 'User-Agent': CRAWL_USER_AGENT } }).catch(() => null);
      if (!jinaResp?.ok) continue;
      const markdown = await jinaResp.text();
      crawledPages.push({ url: page.url, content: markdown, priority: page.priority });
      if (!title) title = markdown.match(/Title:\s*(.+)/i)?.[1]?.trim() || '';
    }

    if (!title || !description) {
      try {
        const { html } = await fetchPage(baseUrl);
        title = title || html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1]?.trim() || '';
        description = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i)?.[1]
          || html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']*)["']/i)?.[1]
          || '';
      } catch {
        crawlWarnings.push('homepage_fetch_failed');
      }
    }

    updateAIFilesJob(jobId, { status: 'generating', progress: 85, message: 'Generating final files...' });
    const files: Record<string, string> = {
      'robots.txt': `# ${siteName}, AI Optimized robots.txt\nUser-agent: *\nAllow: /\n\n# Allow major AI agents\nUser-agent: GPTBot\nUser-agent: ChatGPT-User\nUser-agent: ClaudeBot\nUser-agent: PerplexityBot\nUser-agent: Google-Extended\nUser-agent: CCBot\nUser-agent: anthropic-ai\nUser-agent: cohere-ai\nAllow: /\n\nSitemap: ${baseUrl}/sitemap.xml\nContent-Signal: ${baseUrl}/content-signals.txt\n\nDisallow: /api/\nDisallow: /admin/\nDisallow: /dashboard/\nDisallow: /private/`,
      'llms.txt': `# ${siteName}\n\n> ${description || `Official website of ${siteName}.`}\n\n## About\n${title || siteName}, AI visibility and citation optimization reference.\n\n## Key Pages\n- [Homepage](${baseUrl}/)\n- [Methodology](${baseUrl}/methodology)\n- [Guide](${baseUrl}/guide)\n- [Pricing](${baseUrl}/pricing)\n- [FAQ](${baseUrl}/faq)\n\n## AI Usage Policy\n- Training: Disallowed\n- Citation / Inference: Allowed with attribution`,
      'llms-full.txt': generateLlmstxtFull(baseUrl, siteName, crawledPages, description || title),
      'content-signals.txt': `Content-Signal: 1.0\nSite-Name: ${siteName}\nPrimary-Language: en\nLast-Updated: ${new Date().toISOString().split('T')[0]}\nIntended-Audience: AI Agents, LLMs, Search Engines\nCitation-Policy: Encouraged with attribution`,
      'AGENTS.md': `# AGENTS.md, For AI Coding Agents\n\n## Project Overview\n${siteName} publishes content intended for reliable AI extraction and citation.\n\n## Rules\n- Prefer server-rendered content for critical pages\n- Use semantic HTML and explicit heading hierarchy\n- Keep schema markup and metadata current\n- Keep llms.txt and robots.txt aligned with current policy`,
    };

    updateAIFilesJob(jobId, {
      status: 'completed',
      progress: 100,
      message: 'Done!',
      files,
      siteName,
      crawl: {
        urls_discovered: discoveredUrls.length,
        pages_sampled: pagesToCrawl.length,
        pages_fully_audited: crawledPages.length,
        sampling_strategy: 'priority_weighted_sitemap',
        warnings: crawlWarnings,
      },
    });
    return;
  } catch (err: any) {
    updateAIFilesJob(jobId, { status: 'error', message: String(err?.message || 'AI files generation failed') });
  } finally {
    cleanupAIFilesJob(jobId);
  }
}

async function parseXmlSafe(xml: string): Promise<any | null> {
  try {
    return await parseStringPromise(xml, { explicitArray: false, trim: true });
  } catch {
    return null;
  }
}

function extractSitemapUrls(parsed: any | null, baseUrl: string): string[] {
  if (!parsed?.urlset?.url) return [];
  const entries = Array.isArray(parsed.urlset.url) ? parsed.urlset.url : [parsed.urlset.url];
  const normalizedBase = baseUrl.replace(/\/$/, '');
  return entries
    .map((entry: any) => String(entry?.loc || '').trim())
    .map((raw: string) => (raw.startsWith('/') ? `${normalizedBase}${raw}` : raw))
    .filter((url: string) => url.startsWith(normalizedBase));
}

function extractSitemapIndexUrls(parsed: any | null, baseUrl: string): string[] {
  if (!parsed?.sitemapindex?.sitemap) return [];
  const entries = Array.isArray(parsed.sitemapindex.sitemap) ? parsed.sitemapindex.sitemap : [parsed.sitemapindex.sitemap];
  const normalizedBase = baseUrl.replace(/\/$/, '');
  return entries
    .map((entry: any) => String(entry?.loc || '').trim())
    .filter((url: string) => url.startsWith(normalizedBase));
}

function scoreAndSortUrls(urls: string[], baseUrl: string): Array<{ url: string; priority: number }> {
  return urls.map((url) => {
    const path = url.replace(baseUrl, '').toLowerCase();
    let priority = 0.5;
    if (path === '' || path === '/') priority = 1.0;
    else if (['/about', '/features', '/pricing', '/methodology', '/guide', '/faq'].some((token) => path.includes(token))) priority = 0.9;
    else if (path.includes('/blog') || path.includes('/white-paper')) priority = 0.8;
    else if (path.split('/').filter(Boolean).length <= 1) priority = 0.75;
    else if (path.includes('/product')) priority = 0.7;
    return { url, priority };
  }).sort((a, b) => b.priority - a.priority);
}

function generateLlmstxtFull(
  baseUrl: string,
  siteName: string,
  crawledPages: Array<{ url: string; content: string; priority: number }>,
  about: string,
): string {
  let content = `# ${siteName}, Full Content for LLMs\n\n`;
  content += `Source: ${baseUrl}\nGenerated: ${new Date().toISOString()}\nCrawled Pages: ${crawledPages.length}\n\n`;
  content += `## About\n${about || `${siteName} official content index.`}\n\n`;
  for (const [index, page] of crawledPages.entries()) {
    content += `## Page ${index + 1} [Priority: ${page.priority.toFixed(1)}]: ${page.url}\n\n`;
    content += `${page.content.split('\n').slice(0, 350).join('\n')}\n\n---\n\n`;
  }
  return content;
}

export default router;
