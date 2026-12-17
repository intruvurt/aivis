// client/src/hooks/usePageMeta.ts
// Lightweight per-page SEO hook - sets document.title, meta description,
// canonical URL, Open Graph tags, and optional JSON-LD structured data.
// No external dependency required (replaces react-helmet for our needs).

import { useEffect } from 'react';
import ENTITY_FACTS from '../seo/entityFacts.json';
import { buildCanonicalUrl } from '../lib/canonical.js';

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
const DEFAULT_SHARE_IMAGE = `${BASE_URL}/og-image.png`;

function buildDocumentTitle(title: string, fullTitle?: string): string {
  const normalizedFullTitle = fullTitle?.trim();
  if (normalizedFullTitle) return normalizedFullTitle;

  const normalizedTitle = title.trim().replace(/\s+/g, ' ');
  const alreadyBranded =
    /^AiVIS Cite Ledger(\.biz)?\b/i.test(normalizedTitle) ||
    /\bAiVIS Cite Ledger(\.biz)?\b/i.test(normalizedTitle);

  const isInstalledAppShell =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (typeof navigator !== 'undefined' &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  if (isInstalledAppShell) {
    return normalizedTitle;
  }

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
  // Never remove the permanent static homepage schema (data-static-schema), it
  // must always remain in the DOM for JS-rendering crawlers/auditors. Deduping
  // here (e.g. FAQPage) was silently deleting it, which is why the audit kept
  // reading Schema = 0 even though the static JSON-LD is served.
  const scripts = Array.from(
    document.head.querySelectorAll(
      'script[type="application/ld+json"]:not([data-static-schema]):not([data-rh])'
    )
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

function flattenStructuredData(
  data: Record<string, unknown> | Record<string, unknown>[] | undefined
): Record<string, unknown>[] {
  if (!data) return [];

  const queue = Array.isArray(data) ? [...data] : [data];
  const output: Record<string, unknown>[] = [];

  while (queue.length > 0) {
    const next = queue.shift();
    if (!next || typeof next !== 'object') continue;

    const graph = (next as Record<string, unknown>)['@graph'];
    if (Array.isArray(graph)) {
      graph.forEach((entry) => {
        if (entry && typeof entry === 'object') {
          queue.push(entry as Record<string, unknown>);
        }
      });
      const shallow = { ...(next as Record<string, unknown>) };
      delete shallow['@graph'];
      if (Object.keys(shallow).length > 0 && shallow['@type']) {
        output.push(shallow);
      }
      continue;
    }

    output.push(next as Record<string, unknown>);
  }

  return output;
}

function stripContext(item: Record<string, unknown>): Record<string, unknown> {
  const clone = { ...item };
  delete clone['@context'];
  return clone;
}

function getNodeId(item: Record<string, unknown>): string | null {
  const id = item['@id'];
  return id ? String(id) : null;
}

function hasSchemaType(item: Record<string, unknown>, schemaType: string): boolean {
  const normalized = schemaType.toLowerCase();
  return readSchemaTypes(item).includes(normalized);
}

function getBaseGraphNodes(params: {
  canonicalUrl: string;
  title: string;
  description: string;
}): Record<string, unknown>[] {
  const organizationId = `${BASE_URL}/#organization`;
  const websiteId = `${BASE_URL}/#website`;
  const webPageId = `${params.canonicalUrl}#webpage`;

  return [
    {
      '@type': 'Organization',
      '@id': organizationId,
      name: ENTITY_FACTS.name,
      alternateName: [...ENTITY_FACTS.alternateName],
      url: ENTITY_FACTS.url,
      disambiguatingDescription: ENTITY_FACTS.disambiguatingDescription,
      sameAs: [...ENTITY_FACTS.sameAs],
    },
    {
      '@type': 'WebSite',
      '@id': websiteId,
      name: 'AiVIS Cite Ledger',
      url: BASE_URL,
      publisher: {
        '@id': organizationId,
      },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${BASE_URL}/?target={url}`,
        'query-input': 'required name=url',
      },
    },
    {
      '@type': 'WebPage',
      '@id': webPageId,
      url: params.canonicalUrl,
      name: params.title,
      description: params.description,
      isPartOf: {
        '@id': websiteId,
      },
      about: {
        '@id': organizationId,
      },
    },
  ];
}

function setStructuredData(
  data: Record<string, unknown> | Record<string, unknown>[] | undefined,
  defaults: { canonicalUrl: string; title: string; description: string },
  options?: { includeBaseGraph?: boolean }
): void {
  // Remove previous page-level structured data
  document.querySelectorAll(`script[data-page-schema]`).forEach((el) => el.remove());

  const rawItems = flattenStructuredData(data);
  const normalizedItems = rawItems
    .filter(isValidStructuredDataItem)
    .map((item) => stripContext(item));

  const includeBaseGraph = options?.includeBaseGraph !== false;
  const baseNodes = includeBaseGraph ? getBaseGraphNodes(defaults) : [];
  const itemsById = new Map<string, Record<string, unknown>>();
  const typelessItems: Record<string, unknown>[] = [];

  [...baseNodes, ...normalizedItems].forEach((item) => {
    const id = getNodeId(item);
    if (id) {
      itemsById.set(id, item);
      return;
    }
    typelessItems.push(item);
  });

  const items = [...itemsById.values(), ...typelessItems];

  const hasWebPage = items.some((item) => hasSchemaType(item, 'WebPage'));
  const hasWebsite = items.some((item) => hasSchemaType(item, 'WebSite'));
  const hasOrganization = items.some((item) => hasSchemaType(item, 'Organization'));

  if (includeBaseGraph && !hasOrganization) {
    items.push(baseNodes[0]);
  }
  if (includeBaseGraph && !hasWebsite) {
    items.push(baseNodes[1]);
  }

  const mainEntityCandidate = items.find((item) => {
    const types = readSchemaTypes(item);
    if (types.length === 0) return false;
    const excluded = new Set(['organization', 'website', 'webpage', 'breadcrumblist']);
    return !types.every((type) => excluded.has(type));
  });

  if (includeBaseGraph && !hasWebPage) {
    const webPageNode = { ...baseNodes[2] };
    if (mainEntityCandidate && getNodeId(mainEntityCandidate)) {
      webPageNode.mainEntity = {
        '@id': getNodeId(mainEntityCandidate),
      };
    }
    items.push(webPageNode);
  } else if (mainEntityCandidate) {
    const mainEntityId = getNodeId(mainEntityCandidate);
    if (mainEntityId) {
      const webPage = items.find((item) => hasSchemaType(item, 'WebPage'));
      if (webPage && !webPage.mainEntity) {
        webPage.mainEntity = {
          '@id': mainEntityId,
        };
      }
    }
  }

  if (items.length === 0) return;

  const incomingTypes = new Set(items.flatMap((item) => readSchemaTypes(item)));
  const incomingIds = new Set(items.flatMap((item) => readSchemaIds(item)));

  if (incomingTypes.size > 0 || incomingIds.size > 0) {
    document.head
      // Never touch the permanent static homepage schema (data-static-schema):
      // removing it leaves JS-rendering crawlers/auditors with zero structured
      // data when the client-side injection isn't captured, which read as
      // Schema=0 in the audit. Keep it alongside any page-injected schema.
      // Only search <head>, and skip react-helmet tags (data-rh): JSON-LD
      // <script> elements rendered by React components live in <body> and are
      // owned by React. Removing one here makes React throw
      // "removeChild: The node to be removed is not a child of this node"
      // when that page unmounts (seen on /app/score-fix via LazyChunkBoundary).
      .querySelectorAll(
        'script[type="application/ld+json"]:not([data-page-schema]):not([data-static-schema]):not([data-rh])'
      )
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

  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.setAttribute('data-page-schema', 'true');
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': items,
  }).replace(/</g, '\\u003c');
  document.head.appendChild(script);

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

    // Canonical URL uses the same public page form as the prerender output.
    const canonicalUrl = buildCanonicalUrl(path);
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
    setMeta('twitter:site', '@aivis_biz');
    setMeta('twitter:creator', '@aivis_biz');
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
    setStructuredData(structuredData, {
      canonicalUrl,
      title: ogTitle || title,
      description: ogDescription || description,
    });

    // Cleanup on unmount - restore defaults
    return () => {
      document.title = buildDocumentTitle(title, fullTitle);
      setMeta('robots', 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
      setStructuredData(
        undefined,
        {
          canonicalUrl,
          title: ogTitle || title,
          description: ogDescription || description,
        },
        { includeBaseGraph: false }
      );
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
