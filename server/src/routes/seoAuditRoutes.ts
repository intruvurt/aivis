/**
 * SEO Audit Routes , Technical SEO validation, separate from AI visibility pipeline.
 *
 * Endpoint: GET /api/seo-audit?url=...
 *
 * Checks 12 technical SEO signals without touching the AI visibility pipeline.
 * Tier gating: Observer = 6 core checks; Starter+ = all 12 checks.
 * Auth: authRequired → usageGate (read-only, no incrementUsage).
 */

import { Router, type Request, type Response } from 'express';
import * as cheerio from 'cheerio';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier } from '../../../shared/types.js';
import { sanitizeInput } from '../utils/sanitize.js';

const router = Router();

// ── Validation helpers ────────────────────────────────────────────────────────

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

function isSafeUrl(raw: string): { safe: boolean; normalised: string } {
  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol)) return { safe: false, normalised: '' };
    if (PRIVATE_HOST_RE.test(url.hostname)) return { safe: false, normalised: '' };
    return { safe: true, normalised: url.href };
  } catch {
    return { safe: false, normalised: '' };
  }
}

// ── Fetch with timeout ────────────────────────────────────────────────────────

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; AivisSEOAudit/1.0; +https://aivis.biz/about)',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      redirect: 'follow',
    });
    return res as unknown as Response;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Check definitions ─────────────────────────────────────────────────────────

export interface SeoCheckResult {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'warn';
  detail: string;
  impact: 'high' | 'medium' | 'low';
  tier_required: 'observer' | 'starter';
}

export interface SeoAuditResponse {
  url: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  checks: SeoCheckResult[];
  score_version: 'seo-v1';
  scanned_at: string;
}

// ── Main audit logic ──────────────────────────────────────────────────────────

async function runSeoAudit(
  url: string,
  tier: CanonicalTier,
): Promise<SeoAuditResponse> {
  const checks: SeoCheckResult[] = [];
  const isStarterPlus = meetsMinimumTier(tier, 'starter');

  // Fetch the page
  const pageRes = await fetchWithTimeout(url);
  const html = pageRes ? await (pageRes as unknown as globalThis.Response).text().catch(() => '') : '';
  const $ = html ? cheerio.load(html) : null;

  // ── Check 1: HTTPS (high impact, all tiers) ───────────────────────────────
  {
    const httpsEnforced = url.startsWith('https://');
    checks.push({
      id: 'https',
      label: 'HTTPS Enforced',
      status: httpsEnforced ? 'pass' : 'fail',
      detail: httpsEnforced
        ? 'Page is served over HTTPS.'
        : 'Page is not served over HTTPS. AI crawlers and search engines deprioritise insecure URLs.',
      impact: 'high',
      tier_required: 'observer',
    });
  }

  // ── Check 2: Title tag (high impact, all tiers) ───────────────────────────
  {
    const title = $?.('title').first().text().trim() ?? '';
    const len = title.length;
    let status: SeoCheckResult['status'] = 'fail';
    let detail = 'No <title> tag found. Title is required for search engine indexing.';
    if (len > 0 && len <= 60) {
      status = 'pass';
      detail = `Title is ${len} characters , within optimal 1–60 character range.`;
    } else if (len > 60) {
      status = 'warn';
      detail = `Title is ${len} characters , exceeds 60 characters and may be truncated in search results.`;
    }
    checks.push({ id: 'title_tag', label: 'Title Tag', status, detail, impact: 'high', tier_required: 'observer' });
  }

  // ── Check 3: Meta description (high impact, all tiers) ────────────────────
  {
    const desc = $?.('meta[name="description"]').attr('content')?.trim() ?? '';
    const len = desc.length;
    let status: SeoCheckResult['status'] = 'fail';
    let detail = 'No meta description found. Descriptions are used in search snippets and AI context extraction.';
    if (len >= 120 && len <= 160) {
      status = 'pass';
      detail = `Meta description is ${len} characters , within optimal 120–160 character range.`;
    } else if (len > 0 && len < 120) {
      status = 'warn';
      detail = `Meta description is ${len} characters , too short. Aim for 120–160 characters for full snippet display.`;
    } else if (len > 160) {
      status = 'warn';
      detail = `Meta description is ${len} characters , exceeds 160 characters and will be truncated.`;
    }
    checks.push({ id: 'meta_description', label: 'Meta Description', status, detail, impact: 'high', tier_required: 'observer' });
  }

  // ── Check 4: H1 tag (high impact, all tiers) ─────────────────────────────
  {
    const h1s = $?.('h1') ?? null;
    const count = h1s?.length ?? 0;
    let status: SeoCheckResult['status'] = 'fail';
    let detail = 'No H1 heading found. H1 signals the primary topic of the page to search engines and AI models.';
    if (count === 1) {
      status = 'pass';
      detail = `H1 is present: "${h1s?.first().text().trim().slice(0, 60) ?? ''}"`;
    } else if (count > 1) {
      status = 'warn';
      detail = `${count} H1 tags found. Use exactly one H1 per page , multiple H1s weaken topic signal.`;
    }
    checks.push({ id: 'h1_tag', label: 'H1 Heading', status, detail, impact: 'high', tier_required: 'observer' });
  }

  // ── Check 5: Canonical tag (medium impact, all tiers) ─────────────────────
  {
    const canonical = $?.('link[rel="canonical"]').attr('href')?.trim() ?? '';
    let status: SeoCheckResult['status'] = canonical ? 'pass' : 'warn';
    let detail = canonical
      ? `Canonical tag points to: ${canonical.slice(0, 80)}`
      : 'No canonical tag found. Without a canonical, search engines may index duplicate variations of this URL.';
    checks.push({ id: 'canonical', label: 'Canonical Tag', status, detail, impact: 'medium', tier_required: 'observer' });
  }

  // ── Check 6: Viewport meta tag (medium impact, all tiers) ─────────────────
  {
    const viewport = $?.('meta[name="viewport"]').attr('content')?.trim() ?? '';
    const present = viewport.length > 0;
    checks.push({
      id: 'viewport',
      label: 'Viewport Meta Tag',
      status: present ? 'pass' : 'fail',
      detail: present
        ? `Viewport is set: "${viewport}"`
        : 'No viewport meta tag. Required for mobile-first indexing and proper rendering on mobile AI assistants.',
      impact: 'medium',
      tier_required: 'observer',
    });
  }

  // ── Starter+ checks ───────────────────────────────────────────────────────
  if (isStarterPlus) {
    // Check 7: Robots.txt
    {
      const origin = new URL(url).origin;
      const robotsRes = await fetchWithTimeout(`${origin}/robots.txt`);
      const robotsOk = robotsRes !== null && (robotsRes as unknown as globalThis.Response).status < 400;
      checks.push({
        id: 'robots_txt',
        label: 'Robots.txt',
        status: robotsOk ? 'pass' : 'warn',
        detail: robotsOk
          ? 'robots.txt is accessible at site root.'
          : 'robots.txt not found or inaccessible. AI crawlers look for this file to determine crawl permissions.',
        impact: 'high',
        tier_required: 'starter',
      });
    }

    // Check 8: XML Sitemap
    {
      const origin = new URL(url).origin;
      const sitemapRes = await fetchWithTimeout(`${origin}/sitemap.xml`);
      const sitemapOk = sitemapRes !== null && (sitemapRes as unknown as globalThis.Response).status < 400;
      checks.push({
        id: 'sitemap',
        label: 'XML Sitemap',
        status: sitemapOk ? 'pass' : 'warn',
        detail: sitemapOk
          ? 'sitemap.xml found at site root.'
          : 'No sitemap.xml found at /sitemap.xml. Sitemaps help search engines discover and index all pages.',
        impact: 'medium',
        tier_required: 'starter',
      });
    }

    // Check 9: Open Graph tags
    {
      const ogTitle = $?.('meta[property="og:title"]').attr('content')?.trim() ?? '';
      const ogDesc = $?.('meta[property="og:description"]').attr('content')?.trim() ?? '';
      const ogImage = $?.('meta[property="og:image"]').attr('content')?.trim() ?? '';
      const ogCount = [ogTitle, ogDesc, ogImage].filter(Boolean).length;
      let status: SeoCheckResult['status'] = ogCount >= 3 ? 'pass' : ogCount > 0 ? 'warn' : 'fail';
      let detail = ogCount >= 3
        ? 'Open Graph tags present (title, description, image).'
        : ogCount > 0
        ? `Only ${ogCount}/3 key Open Graph tags found. Add og:title, og:description, and og:image.`
        : 'No Open Graph tags found. OG tags improve link preview quality in AI-generated content and social contexts.';
      checks.push({ id: 'og_tags', label: 'Open Graph Tags', status, detail, impact: 'medium', tier_required: 'starter' });
    }

    // Check 10: Structured data (JSON-LD)
    {
      const scripts = $?.('script[type="application/ld+json"]') ?? null;
      const count = scripts?.length ?? 0;
      const types: string[] = [];
      scripts?.each((_i, el) => {
        if (!$) return;
        try {
          const parsed = JSON.parse($(el).html() ?? '{}') as { '@type'?: string | string[] };
          const t = parsed['@type'];
          if (t) types.push(Array.isArray(t) ? t.join(',') : String(t));
        } catch { /* skip */ }
      });
      checks.push({
        id: 'structured_data',
        label: 'Structured Data (JSON-LD)',
        status: count > 0 ? 'pass' : 'fail',
        detail: count > 0
          ? `${count} JSON-LD block(s) found , types: ${types.join(', ') || 'undetected'}.`
          : 'No JSON-LD structured data found. Schema markup is the single highest-impact signal for AI citation readiness.',
        impact: 'high',
        tier_required: 'starter',
      });
    }

    // Check 11: lang attribute
    {
      const lang = $?.('html').attr('lang')?.trim() ?? '';
      checks.push({
        id: 'lang_attribute',
        label: 'HTML lang Attribute',
        status: lang ? 'pass' : 'warn',
        detail: lang
          ? `Language declared as "${lang}".`
          : 'No lang attribute on <html>. Language declaration helps AI models apply correct language models for extraction.',
        impact: 'low',
        tier_required: 'starter',
      });
    }

    // Check 12: Image alt text coverage
    {
      const allImgs = $?.('img') ?? null;
      const total = allImgs?.length ?? 0;
      const withAlt = $?.('img[alt]')?.length ?? 0;
      const ratio = total > 0 ? withAlt / total : 1;
      let status: SeoCheckResult['status'] = ratio >= 0.9 ? 'pass' : ratio >= 0.5 ? 'warn' : 'fail';
      let detail = total === 0
        ? 'No images found on page.'
        : `${withAlt}/${total} images have alt text (${Math.round(ratio * 100)}% coverage).${ratio < 0.9 ? ' Alt text supports AI content understanding and accessibility.' : ''}`;
      checks.push({ id: 'image_alt', label: 'Image Alt Text', status, detail, impact: 'low', tier_required: 'starter' });
    }
  }

  // ── Score calculation ─────────────────────────────────────────────────────
  const weights: Record<SeoCheckResult['impact'], number> = { high: 3, medium: 2, low: 1 };
  let totalWeight = 0;
  let earnedWeight = 0;
  for (const check of checks) {
    const w = weights[check.impact];
    totalWeight += w;
    if (check.status === 'pass') earnedWeight += w;
    else if (check.status === 'warn') earnedWeight += w * 0.5;
  }
  const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
  const grade: SeoAuditResponse['grade'] =
    score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F';

  return {
    url,
    score,
    grade,
    checks,
    score_version: 'seo-v1',
    scanned_at: new Date().toISOString(),
  };
}

// ── Route handler ─────────────────────────────────────────────────────────────

router.get(
  '/',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const rawUrl = (req.query['url'] as string | undefined) ?? '';
    const sanitised = sanitizeInput(rawUrl.trim());

    if (!sanitised) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    const { safe, normalised } = isSafeUrl(sanitised);
    if (!safe) {
      res.status(400).json({ error: 'Invalid or disallowed URL' });
      return;
    }

    const tier: CanonicalTier = ((req as Request & { user?: { tier?: string } }).user?.tier ?? 'observer') as CanonicalTier;

    try {
      const result = await runSeoAudit(normalised, tier);
      res.json(result);
    } catch (err) {
      console.error('[seoAudit] Error:', err);
      res.status(500).json({ error: 'SEO audit failed. Please try again.' });
    }
  }
);

export default router;
