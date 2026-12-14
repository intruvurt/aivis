/**
 * Real Platform Verification Tests
 *
 * Actual platform behavior testing via live APIs (Signal+ tier only).
 * Tests whether pages are actually cited by Claude, Perplexity, etc.
 *
 * Results are cached 7 days to avoid redundant API calls.
 * Failures are graceful — audit completes regardless.
 */

import redis from '../config/redis.js';
import { openRouterChat, citesDomain, hasOpenRouterKey, OPENROUTER_EQUIVALENTS } from '../lib/openRouterChat.js';

export interface RealPlatformTestResult {
  platform: 'claude' | 'perplexity';
  cited: boolean;
  score: number; // 0-100
  excerpt?: string;
  duration: number;
  timestamp: string;
  cached: boolean;
  error?: string;
}

/**
 * Test whether Claude actually cites this page via web_fetch
 *
 * Process:
 * 1. Fetch page content
 * 2. Call Claude API with web_fetch
 * 3. Ask Claude to summarize and cite the page
 * 4. Parse response: did Claude cite the source URL or domain?
 * 5. Return true/false result
 */
export async function testClaudeWebFetch(
  auditId: string,
  url: string,
  htmlContent: string,
): Promise<RealPlatformTestResult> {
  const start = Date.now();
  const cacheKey = `real_test:claude:${new URL(url).hostname}`;

  // Check cache first (7 days)
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const result = JSON.parse(cached) as RealPlatformTestResult;
      result.cached = true;
      return result;
    }
  } catch (e) {
    // Cache miss, proceed with real test
  }

  try {
    // Extract domain for citation detection
    const domain = new URL(url).hostname;
    const domainWithoutWww = domain.replace(/^www\./, '');

    // Ask Claude (via OpenRouter, web plugin on) about the site WITHOUT handing
    // it the page. Only a retrieved source on this domain counts as a citation;
    // the domain merely appearing in the answer text does not, because the
    // question itself names it.
    const r = await openRouterChat({
      model: OPENROUTER_EQUIVALENTS.anthropic,
      prompt: `Search the web and summarize what ${domainWithoutWww} is and what it offers. Cite your sources.`,
      maxTokens: 500,
      timeoutMs: 30_000,
      webSearch: true,
      title: 'AiVIS Real Platform Test',
    });
    const responseText = r.content;
    const duration = Date.now() - start;
    const cited = citesDomain(r.citedUrls, domainWithoutWww);

    const result: RealPlatformTestResult = {
      platform: 'claude',
      cited,
      score: cited ? 100 : 0,
      excerpt: responseText.substring(0, 200),
      duration,
      timestamp: new Date().toISOString(),
      cached: false,
    };

    // Cache result for 7 days
    try {
      await redis.setex(cacheKey, 7 * 86400, JSON.stringify(result));
    } catch (e) {
      console.error(`[realPlatformTests] Failed to cache Claude test result:`, e);
    }

    return result;
  } catch (error) {
    const duration = Date.now() - start;
    return {
      platform: 'claude',
      cited: false,
      score: 0,
      duration,
      timestamp: new Date().toISOString(),
      cached: false,
      error: String(error),
    };
  }
}

/**
 * Test whether Perplexity Sonar cites this page
 *
 * Process:
 * 1. Call Perplexity API (if available)
 * 2. Query: "Based on [domain], what is [topic]?"
 * 3. Parse response citations
 * 4. Check if domain appears in citations
 *
 * Note: Requires PERPLEXITY_API_KEY environment variable
 */
export async function testPerplexitySonar(
  auditId: string,
  url: string,
  _htmlContent: string,
): Promise<RealPlatformTestResult> {
  const start = Date.now();
  const cacheKey = `real_test:perplexity:${new URL(url).hostname}`;

  // Check cache first
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const result = JSON.parse(cached) as RealPlatformTestResult;
      result.cached = true;
      return result;
    }
  } catch (e) {
    // Cache miss
  }

  const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
  if (!apiKey) {
    const duration = Date.now() - start;
    return {
      platform: 'perplexity',
      cited: false,
      score: 0,
      duration,
      timestamp: new Date().toISOString(),
      cached: false,
      error: 'OpenRouter API key not configured',
    };
  }

  try {
    const domain = new URL(url).hostname;
    const domainWithoutWww = domain.replace(/^www\./, '');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    let responseText = '';
    let citations: string[] = [];
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://aivis.biz',
          'X-OpenRouter-Title': 'AiVIS Cite Ledger',
        },
        body: JSON.stringify({
          model: 'perplexity/sonar',
          messages: [
            {
              role: 'user',
              content: `Search the web and tell me what you know about ${domain}. Include the source URL in your response if you reference it.`,
            },
          ],
          max_tokens: 400,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        // Do not record (and cache) a failed call as "not cited".
        throw new Error(`perplexity/sonar HTTP ${resp.status}: ${body.slice(0, 200)}`);
      }
      {
        const data = await resp.json() as any;
        responseText = data?.choices?.[0]?.message?.content || '';
        // Perplexity/sonar returns citations in a separate field
        citations = (data?.citations as string[] | undefined) || [];
      }
    } catch (fetchErr) {
      clearTimeout(timeout);
      throw fetchErr;
    }

    const duration = Date.now() - start;

    // The prompt names the domain, so the answer text mentioning it proves
    // nothing. Only a returned source on this domain counts.
    const cited = citesDomain(citations, domainWithoutWww);

    const result: RealPlatformTestResult = {
      platform: 'perplexity',
      cited,
      score: cited ? 100 : 0,
      excerpt: responseText.substring(0, 200),
      duration,
      timestamp: new Date().toISOString(),
      cached: false,
    };

    try {
      await redis.setex(cacheKey, 7 * 86400, JSON.stringify(result));
    } catch (e) {
      console.error('[realPlatformTests] Failed to cache Perplexity result:', e);
    }

    return result;
  } catch (error) {
    const duration = Date.now() - start;
    return {
      platform: 'perplexity',
      cited: false,
      score: 0,
      duration,
      timestamp: new Date().toISOString(),
      cached: false,
      error: String(error),
    };
  }
}

/**
 * Run all available real tests for a domain (Signal+ tier only)
 */
export async function runAllRealTests(
  auditId: string,
  url: string,
  htmlContent: string,
): Promise<RealPlatformTestResult[]> {
  const results: RealPlatformTestResult[] = [];

  // Both tests run through OpenRouter (Claude and Perplexity Sonar models).
  if (!hasOpenRouterKey()) {
    return results;
  }

  try {
    const claudeResult = await testClaudeWebFetch(auditId, url, htmlContent);
    results.push(claudeResult);
  } catch (e) {
    console.error(`[realPlatformTests] Claude test failed for ${url}:`, e);
  }

  // Perplexity via OpenRouter sonar — runs whenever OpenRouter key is available
  const openRouterKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
  if (openRouterKey) {
    try {
      const perplexityResult = await testPerplexitySonar(auditId, url, htmlContent);
      results.push(perplexityResult);
    } catch (e) {
      console.error(`[realPlatformTests] Perplexity test failed for ${url}:`, e);
    }
  }

  return results;
}

/**
 * Get cached test results for a domain
 */
export async function getCachedTestResults(
  url: string,
): Promise<RealPlatformTestResult[]> {
  const domain = new URL(url).hostname;
  const results: RealPlatformTestResult[] = [];

  for (const platform of ['claude', 'perplexity'] as const) {
    try {
      const cached = await redis.get(`real_test:${platform}:${domain}`);
      if (cached) {
        results.push(JSON.parse(cached) as RealPlatformTestResult);
      }
    } catch (e) {
      // Cache miss — skip
    }
  }

  return results;
}

/**
 * Clear cached test results for a domain (for manual refresh)
 */
export async function invalidateCachedTests(url: string): Promise<void> {
  const domain = new URL(url).hostname;
  try {
    await redis.del(`real_test:claude:${domain}`);
    await redis.del(`real_test:perplexity:${domain}`);
  } catch (e) {
    console.error(`[realPlatformTests] Failed to invalidate cache for ${url}:`, e);
  }
}
