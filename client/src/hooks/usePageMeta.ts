// client/src/hooks/usePageMeta.ts
// Lightweight per-page SEO hook - sets document.title, meta description,
// canonical URL, Open Graph tags, and optional JSON-LD structured data.
// No external dependency required (replaces react-helmet for our needs).

import { useEffect } from 'react';

interface PageMeta {
  /** Page title text (page-specific subject) */
  title: string;
  /** Meta description for search engines and AI crawlers */
  description: string;
  /** Canonical path (e.g. "/pricing") - will be prefixed with https://aivis.biz */
  path?: string;
  /** Optional JSON-LD structured data object(s) */
  structuredData?: Record<string, unknown> | Record<string, unknown>[];
  /** Override OG title (defaults to title) */
  ogTitle?: string;
  /** Override OG description (defaults to description) */
  ogDescription?: string;
  /** Override OG type (defaults to website) */
  ogType?: string;
  /** Optional share image URL override */
  ogImage?: string;
  /** Optional share image alt text override */
  shareImageAlt?: string;
  /** Full document.title override - bypasses the "SITE_NAME | title" format. Use for homepage where title length (30-60 chars) matters for scoring. */
  fullTitle?: string;
  /** Set true to add noindex,follow robots meta tag */
  noIndex?: boolean;
  /** Optional article-level metadata for richer social previews */
  articleMetadata?: {
    publishedTime?: string;
    modifiedTime?: string;
    section?: string;
    tags?: string[];
    authorUrl?: string;
  };
  /** Stable page identifier for diagnostics and preview parity checks */
  uniquePageId?: string;
}

const SITE_NAME = 'AiVIS Cite Ledger';
const BASE_URL = 'https://aivis.biz';
const DEFAULT_SHARE_IMAGE = `${BASE_URL}/og-image2.png`;

function buildDocumentTitle(title: string, fullTitle?: string): string {
  const normalizedFullTitle = fullTitle?.trim();
  if (normalizedFullTitle) return normalizedFullTitle;

  const normalizedTitle = title.trim().replace(/\s+/g, ' ');
  const alreadyBranded =
    /^AiVIS Cite Ledger(\.biz)?\b/i.test(normalizedTitle) ||
    /\bAiVIS Cite Ledger(\.biz)?\b/i.test(normalizedTitle);

  return alreadyBranded ? normalizedTitle : `${normalizedTitle} | ${SITE_NAME}`;
}

function setMeta(name: string, content: string, property = false): void {
  const attr = property ? 'property' : 'name';
  let el = document.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(url: string): void {
  let el = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', url);
}

const STRUCTURED_DATA_ID = 'page-structured-data';

function readSchemaTypes(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const rawType = (value as Record<string, unknown>)['@type'];
  if (Array.isArray(rawType)) {
    return rawType.map((item) => String(item).toLowerCase()).filter(Boolean);
  }
  if (rawType) {
    return [String(rawType).toLowerCase()];
  }
  return [];
}

function readSchemaIds(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const id = (value as Record<string, unknown>)['@id'];
  if (!id) return [];
  return [String(id)];
}

function readScriptSchemaTypes(script: HTMLScriptElement): string[] {
  try {
    const parsed = JSON.parse(script.textContent || 'null');
    if (Array.isArray(parsed)) {
      return parsed.flatMap((item) => readSchemaTypes(item));
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed['@graph'])) {
      return parsed['@graph'].flatMap((item: unknown) => readSchemaTypes(item));
    }
    return readSchemaTypes(parsed);
  } catch {
    return [];
  }
}

function readScriptSchemaIds(script: HTMLScriptElement): string[] {
  try {
    const parsed = JSON.parse(script.textContent || 'null');
    if (Array.isArray(parsed)) {
      return parsed.flatMap((item) => readSchemaIds(item));
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed['@graph'])) {
      return parsed['@graph'].flatMap((item: unknown) => readSchemaIds(item));
    }
    return readSchemaIds(parsed);
  } catch {
    return [];
  }
}

function scriptContainsSchemaType(script: HTMLScriptElement, schemaType: string): boolean {
  const marker = `"@type":"${schemaType}"`;
  const normalized = (script.textContent || '').replace(/\s+/g, '');
  return normalized.includes(marker);
}

function dedupeSchemaTypeScripts(schemaType: string): void {
  const scripts = Array.from(
    document.querySelectorAll('script[type="application/ld+json"]')
  ) as HTMLScriptElement[];

  const matchingScripts = scripts.filter((script) => scriptContainsSchemaType(script, schemaType));
  if (matchingScripts.length <= 1) return;

  matchingScripts.slice(0, -1).forEach((script) => script.remove());
}

function isValidStructuredDataItem(item: Record<string, unknown>): boolean {
  const rawType = item['@type'];
  const schemaTypes = Array.isArray(rawType)
    ? rawType.map((value) => String(value).toLowerCase())
    : [String(rawType || '').toLowerCase()];

  const requiresItemListElement =
    schemaTypes.includes('itemlist') || schemaTypes.includes('breadcrumblist');

  if (requiresItemListElement) {
    const itemListElement = item.itemListElement;
    if (!Array.isArray(itemListElement) || itemListElement.length === 0) {
      return false;
    }
  }

  return true;
}

function setStructuredData(data: Record<string, unknown> | Record<string, unknown>[] | undefined): void {
  // Remove previous page-level structured data
  document.querySelectorAll(`script[data-page-schema]`).forEach((el) => el.remove());

  if (!data) return;

  const rawItems = Array.isArray(data) ? data : [data];
  const items = rawItems.filter(isValidStructuredDataItem);
  if (items.length === 0) return;

  const incomingTypes = new Set(items.flatMap((item) => readSchemaTypes(item)));
  const incomingIds = new Set(items.flatMap((item) => readSchemaIds(item)));

  if (incomingTypes.size > 0 || incomingIds.size > 0) {
    document
      .querySelectorAll('script[type="application/ld+json"]:not([data-page-schema])')
      .forEach((scriptEl) => {
        const script = scriptEl as HTMLScriptElement;
        const existingTypes = readScriptSchemaTypes(script);
        const existingIds = readScriptSchemaIds(script);
        const hasTypeCollision = existingTypes.some((type) => incomingTypes.has(type));
        const hasIdCollision = existingIds.some((id) => incomingIds.has(id));
        if (hasTypeCollision || hasIdCollision) {
          script.remove();
        }
      });
  }

  items.forEach((item) => {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-page-schema', 'true');
    script.textContent = JSON.stringify(item).replace(/</g, '\\u003c');
    document.head.appendChild(script);
  });

  // Defensive guard for stale prerender or injected scripts: keep exactly one FAQPage block.
  dedupeSchemaTypeScripts('FAQPage');
}

/**
 * Sets per-page SEO metadata. Call at the top of every public page component.
 *
 * @example
 * usePageMeta({
 *   title: 'AI Visibility Audit Pricing Plans',
 *   description: 'Compare AiVIS Cite Ledger pricing tiers...',
 *   path: '/pricing',
 * });
 */
export function usePageMeta({
  title,
  description,
  path,
  structuredData,
  ogTitle,
  ogDescription,
  ogType,
  ogImage,
  shareImageAlt,
  fullTitle,
  noIndex,
  articleMetadata,
  uniquePageId,
}: PageMeta): void {
  useEffect(() => {
    // Document title - use fullTitle if provided (for homepage with strict 30-60 char requirement)
    document.title = buildDocumentTitle(title, fullTitle);

    // Meta description
    setMeta('description', description);

    // Robots (noindex support)
    if (noIndex) {
      setMeta('robots', 'noindex, follow');
    } else {
      setMeta('robots', 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
    }

    // Canonical URL — strip trailing slashes for consistency (Google treats /path and /path/ as distinct URLs)
    const normalizedPath = path && path !== '/' ? path.replace(/\/+$/, '') : path;
    const canonicalUrl = !normalizedPath || normalizedPath === '/' ? BASE_URL : `${BASE_URL}${normalizedPath}`;
    setCanonical(canonicalUrl);

    // Open Graph
    setMeta('og:type', ogType || 'website', true);
    setMeta('og:site_name', 'AiVIS Cite Ledger', true);
    setMeta('og:title', ogTitle || title, true);
    setMeta('og:description', ogDescription || description, true);
    setMeta('og:url', canonicalUrl, true);
    setMeta('og:locale', 'en_US', true);
    const shareImage = ogImage || DEFAULT_SHARE_IMAGE;
    const shareImageAltText = shareImageAlt || 'AiVIS Cite Ledger | CITE LEDGER evidence preview';
    setMeta('og:image', shareImage, true);
    setMeta('og:image:secure_url', shareImage, true);
    setMeta('og:image:type', 'image/png', true);
    setMeta('og:image:width', '1200', true);
    setMeta('og:image:height', '630', true);
    setMeta('og:image:alt', shareImageAltText, true);
    setMeta('article:publisher', 'https://www.linkedin.com/company/aivisbiz', true);

    if (articleMetadata?.publishedTime) {
      setMeta('article:published_time', articleMetadata.publishedTime, true);
    }
    if (articleMetadata?.modifiedTime) {
      setMeta('article:modified_time', articleMetadata.modifiedTime, true);
    }
    if (articleMetadata?.section) {
      setMeta('article:section', articleMetadata.section, true);
    }
    if (articleMetadata?.tags?.length) {
      setMeta('article:tag', articleMetadata.tags.join(', '), true);
    }
    if (articleMetadata?.authorUrl) {
      setMeta('article:author', articleMetadata.authorUrl, true);
    }
    if (uniquePageId) {
      setMeta('aivis:page-id', uniquePageId, true);
    }

    // Twitter
    setMeta('twitter:card', 'summary_large_image');
    setMeta('twitter:site', '@dobleduche');
    setMeta('twitter:creator', '@dobleduche');
    setMeta('twitter:title', ogTitle || title);
    setMeta('twitter:description', ogDescription || description);
    setMeta('twitter:image', shareImage);
    setMeta('twitter:image:alt', shareImageAltText);

    // Platform-specific preview hints consumed by social scrapers.
    setMeta('linkedin:title', ogTitle || title);
    setMeta('linkedin:description', ogDescription || description);
    setMeta('linkedin:image', shareImage);
    setMeta('reddit:title', ogTitle || title);
    setMeta('reddit:description', ogDescription || description);
    setMeta('reddit:image', shareImage);
    setMeta('instagram:title', ogTitle || title);
    setMeta('instagram:description', ogDescription || description);
    setMeta('instagram:image', shareImage);
    setMeta('tiktok:title', ogTitle || title);
    setMeta('tiktok:description', ogDescription || description);
    setMeta('tiktok:image', shareImage);

    // Per-page structured data
    setStructuredData(structuredData);

    // Cleanup on unmount - restore defaults
    return () => {
      document.title = buildDocumentTitle(title, fullTitle);
      setMeta('robots', 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
      setStructuredData(undefined);
    };
  }, [
    title,
    description,
    path,
    ogTitle,
    ogDescription,
    ogType,
    ogImage,
    shareImageAlt,
    structuredData,
    fullTitle,
    noIndex,
    articleMetadata,
    uniquePageId,
  ]);
}

