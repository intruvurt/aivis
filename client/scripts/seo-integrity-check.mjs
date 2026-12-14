#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const distDir = path.join(clientRoot, 'dist');
const publicDir = path.join(clientRoot, 'public');
const reportPath = path.resolve(
  process.env.SEO_REPORT_PATH || path.join(clientRoot, 'seo-report.json')
);
const appSourcePath = path.join(clientRoot, 'src', 'App.tsx');
const generatedRouteManifestPath = path.join(
  clientRoot,
  'src',
  'config',
  'generatedRouteManifest.ts'
);
const liveBaseUrl = process.env.SEO_LIVE_BASE_URL || 'https://aivis.biz';
const liveFetchLimitEnv = Number(process.env.SEO_LIVE_FETCH_LIMIT || 24);
const liveFetchLimit = Number.isFinite(liveFetchLimitEnv) ? liveFetchLimitEnv : 24;
const liveFetchTimeoutMs = Number(process.env.SEO_LIVE_FETCH_TIMEOUT_MS || 15000);
const liveFetchAll = String(process.env.SEO_LIVE_FETCH_ALL || '').toLowerCase() === 'true';
const liveFetchEnabled = String(process.env.SEO_LIVE_FETCH !== 'false').toLowerCase() !== 'false';
const liveFetchConcurrencyEnv = Number(process.env.SEO_LIVE_FETCH_CONCURRENCY || 8);
const liveFetchConcurrency =
  Number.isFinite(liveFetchConcurrencyEnv) && liveFetchConcurrencyEnv > 0
    ? Math.floor(liveFetchConcurrencyEnv)
    : 8;
const SOURCE_ROUTE_SKIP_EXACT = new Set([
  '/app',
  '/auth',
  '/billing',
  '/citations',
  '/competitors',
  '/dashboard',
  '/evidence',
  '/keywords',
  '/notifications',
  '/profile',
  '/reports',
  '/reset-auth',
  '/reset-password',
  '/settings',
  '/team',
  '/analytics',
  '/admin',
  '/agency',
  '/tools',
  '/verify-email',
  '/verify-license',
  '/login',
  '/register',
]);
const SOURCE_ROUTE_SKIP_PREFIXES = ['/app/', '/tools/'];

function fail(message) {
  console.error(`[seo-integrity] ${message}`);
  process.exitCode = 1;
}

function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function normalizeRoutePath(value) {
  if (!value || value === '/') return '/';
  return value.replace(/\/+/g, '/').replace(/\/+$/, '') || '/';
}

function routePathFromFile(filePath) {
  const relativePath = path.relative(distDir, filePath).split(path.sep).join('/');
  if (relativePath === 'index.html') return '/';
  if (!relativePath.endsWith('/index.html')) return null;
  return normalizeRoutePath(`/${relativePath.slice(0, -'/index.html'.length)}`);
}

function walkHtmlRoutes(directory, results = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walkHtmlRoutes(absolutePath, results);
      continue;
    }

    if (entry.isFile() && entry.name === 'index.html') {
      const routePath = routePathFromFile(absolutePath);
      if (routePath) {
        results.push({ routePath, filePath: absolutePath });
      }
    }
  }

  return results;
}

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function parseLocs(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
}

function parseImageSitemapEntries(xml) {
  const entries = [];
  for (const match of xml.matchAll(/<url\b[\s\S]*?<\/url>/gi)) {
    const block = match[0];
    const pageLoc = (block.match(/<loc>([^<]+)<\/loc>/i) || [])[1] || '';
    const imageLocs = [...block.matchAll(/<image:loc>([^<]+)<\/image:loc>/gi)].map(
      (item) => item[1]
    );
    entries.push({ pageLoc, imageLocs });
  }
  return entries;
}

function canonicalPathFromUrl(url) {
  try {
    const parsed = new URL(url);
    const pathname = normalizeRoutePath(decodeURIComponent(parsed.pathname));
    return pathname;
  } catch {
    try {
      return normalizeRoutePath(decodeURIComponent(url));
    } catch {
      return normalizeRoutePath(url);
    }
  }
}

const CANONICAL_ALIAS_EXACT = new Set([
  '/blogs',
  '/content-extractability',
  '/language-checker',
  '/robots-checker',
  '/schema-validator',
  '/server-headers',
]);

const CANONICAL_ALIAS_PREFIXES = ['/blogs/'];

const SITEMAP_ONLY_ASSETS = new Set(['/AiVIS_WhitePaper_2026 (May).pdf']);

function isIntentionalCanonicalAlias(routePath) {
  return (
    CANONICAL_ALIAS_EXACT.has(routePath) ||
    CANONICAL_ALIAS_PREFIXES.some((prefix) => routePath.startsWith(prefix))
  );
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagText(html, tagName) {
  const match = html.match(new RegExp(`<${tagName}\\b[\\s\\S]*?>([\\s\\S]*?)</${tagName}>`, 'i'));
  return match ? stripHtml(match[1]) : '';
}

function extractMainText(html) {
  const mainMatch = html.match(/<main\b[\s\S]*?>([\s\S]*?)<\/main>/i);
  if (mainMatch) return stripHtml(mainMatch[1]);
  const articleMatch = html.match(/<article\b[\s\S]*?>([\s\S]*?)<\/article>/i);
  if (articleMatch) return stripHtml(articleMatch[1]);
  const bodyMatch = html.match(/<body\b[\s\S]*?>([\s\S]*?)<\/body>/i);
  return stripHtml(bodyMatch ? bodyMatch[1] : html);
}

function normalizeTextForSimilarity(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeForSimilarity(text) {
  const stopwords = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'your',
    'their',
    'what',
    'when',
    'where',
    'how',
    'why',
    'are',
    'was',
    'were',
    'have',
    'has',
    'had',
    'can',
    'will',
    'you',
    'our',
    'not',
    'page',
    'site',
    'ai',
    'aivis',
    'cite',
    'ledger',
    'visibility',
  ]);
  return [
    ...new Set(
      normalizeTextForSimilarity(text)
        .split(' ')
        .filter((token) => {
          if (token.length < 4) return false;
          return !stopwords.has(token);
        })
    ),
  ];
}

function jaccardSimilarity(leftTokens, rightTokens) {
  if (leftTokens.length === 0 || rightTokens.length === 0) return 0;
  const left = new Set(leftTokens);
  const right = new Set(rightTokens);
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function pathDepth(routePath) {
  if (!routePath || routePath === '/') return 0;
  return routePath.split('/').filter(Boolean).length;
}

function routeClusterKey(routePath) {
  if (!routePath || routePath === '/') return '/';
  const parts = routePath.split('/').filter(Boolean);
  return `/${parts[0] || ''}`;
}

function canonicalizeHref(href, routePath) {
  if (!href) return null;
  if (href.startsWith('#')) return null;
  if (/^(mailto|tel|javascript|data):/i.test(href)) return null;

  try {
    const base = new URL(
      routePath === '/'
        ? liveBaseUrl
        : `${liveBaseUrl}${routePath.endsWith('/') ? routePath : `${routePath}/`}`
    );
    const url = new URL(href, base);
    if (!/^https?:$/i.test(url.protocol)) return null;
    if (url.hostname !== 'aivis.biz' && url.hostname !== new URL(liveBaseUrl).hostname) return null;
    url.hash = '';
    url.search = '';
    const pathname = normalizeRoutePath(decodeURIComponent(url.pathname));
    if (!pathname) return '/';
    return pathname;
  } catch {
    return null;
  }
}

function extractInternalLinks(html, routePath, knownRoutes) {
  const links = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi)) {
    const href = match[1];
    const canonicalPath = canonicalizeHref(href, routePath);
    if (!canonicalPath) continue;
    if (knownRoutes && !knownRoutes.has(canonicalPath)) continue;
    links.add(canonicalPath);
  }
  return [...links].sort();
}

function extractSourceRoutesFromApp() {
  if (!fs.existsSync(appSourcePath)) {
    return [];
  }

  const text = readText(appSourcePath);
  const routes = [];
  for (const match of text.matchAll(/path="(\/[^"]*)"/g)) {
    const routePath = normalizeRoutePath(match[1]);
    const window = text.slice(match.index || 0, (match.index || 0) + 220);
    if (window.includes('<Navigate')) continue;
    routes.push(routePath);
  }
  return [...new Set(routes)]
    .filter((routePath) => routePath && !routePath.includes(':') && !routePath.includes('*'))
    .filter(
      (routePath) =>
        !SOURCE_ROUTE_SKIP_EXACT.has(routePath) &&
        !SOURCE_ROUTE_SKIP_PREFIXES.some((prefix) => routePath.startsWith(prefix))
    )
    .sort();
}

async function loadGeneratedRouteManifestRoutes() {
  if (!fs.existsSync(generatedRouteManifestPath)) {
    return [];
  }

  const result = await build({
    entryPoints: [generatedRouteManifestPath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  });

  const tmpFile = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    `seo-generated-route-manifest-${process.pid}-${Date.now()}.mjs`
  );
  fs.writeFileSync(tmpFile, result.outputFiles[0].text, 'utf8');

  try {
    const mod = await import(pathToFileURL(tmpFile).href);
    const manifest = Array.isArray(mod.GENERATED_ROUTE_MANIFEST)
      ? mod.GENERATED_ROUTE_MANIFEST
      : [];
    return manifest
      .map((routePath) => normalizeRoutePath(routePath))
      .filter((routePath) => routePath && !routePath.includes(':') && !routePath.includes('*'));
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function selectLiveProbeRoutes(routeMetrics, sourceRoutes) {
  const byPath = new Map(routeMetrics.map((row) => [row.routePath, row]));
  const sourceSet = new Set(sourceRoutes);
  const candidates = routeMetrics
    .filter((row) => !/noindex/i.test(row.robots))
    .filter((row) => row.routePath !== '/')
    .filter((row) => sourceSet.has(row.routePath))
    .sort((a, b) => {
      const depthDelta = pathDepth(b.routePath) - pathDepth(a.routePath);
      if (depthDelta !== 0) return depthDelta;
      return b.bodyTextLength - a.bodyTextLength || a.routePath.localeCompare(b.routePath);
    });

  const importantRoutes = [
    '/about',
    '/pricing',
    '/methodology',
    '/ai-visibility-engineering',
    '/query',
    '/platforms',
    '/problems',
    '/signals',
    '/compare',
  ].filter((routePath) => byPath.has(routePath));

  const ordered = [...importantRoutes, ...candidates.map((row) => row.routePath)].filter(
    (routePath, index, list) => list.indexOf(routePath) === index
  );

  if (liveFetchAll || liveFetchLimit <= 0) {
    return ordered;
  }

  return ordered.slice(0, liveFetchLimit);
}

async function fetchLiveRouteMetrics(routePath) {
  const requestUrl = new URL(routePath, liveBaseUrl).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), liveFetchTimeoutMs);

  try {
    const response = await fetch(requestUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +https://www.google.com/bot.html)',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const html = await response.text();
    const metrics = parseHtmlMetrics(html);
    return {
      routePath,
      requestUrl,
      finalUrl: response.url,
      redirected: response.redirected,
      status: response.status,
      ok: response.ok,
      contentLength: Number(response.headers.get('content-length') || html.length),
      title: metrics.title,
      canonical: metrics.canonical,
      h1Count: metrics.h1Count,
      h1Text: metrics.h1Text,
      bodyTextLength: metrics.bodyTextLength,
      challengeDetected:
        /just a moment|cloudflare|cf-chl|attention required/i.test(html) ||
        (response.headers.get('server')?.toLowerCase().includes('cloudflare') && !response.ok),
    };
  } catch (error) {
    return {
      routePath,
      requestUrl,
      finalUrl: requestUrl,
      redirected: false,
      status: 0,
      ok: false,
      contentLength: 0,
      title: '',
      canonical: '',
      h1Count: 0,
      h1Text: '',
      bodyTextLength: 0,
      challengeDetected: false,
      error: error?.name === 'AbortError' ? 'timeout' : error?.message || String(error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildInternalLinkGraph(routeMetrics, routePaths) {
  const knownRoutes = new Set(routePaths);
  const graphRows = routeMetrics.map((row) => ({
    ...row,
    outgoingLinks: extractInternalLinks(row.rawHtml, row.routePath, knownRoutes),
  }));

  const incomingCounts = new Map(routePaths.map((routePath) => [routePath, 0]));
  for (const row of graphRows) {
    for (const target of row.outgoingLinks) {
      if (incomingCounts.has(target)) {
        incomingCounts.set(target, incomingCounts.get(target) + 1);
      }
    }
  }

  return graphRows.map((row) => {
    const incomingLinks = incomingCounts.get(row.routePath) || 0;
    const clusterKey = routeClusterKey(row.routePath);
    const clusterRoot = clusterKey === '/' ? '/' : clusterKey;
    return {
      ...row,
      incomingLinks,
      outgoingLinkCount: row.outgoingLinks.length,
      clusterKey,
      clusterRoot,
      orphanScore: Number((incomingLinks === 0 ? 1 : 1 / (incomingLinks + 1)).toFixed(2)),
    };
  });
}

function detectDuplicateContent(routeGraphRows) {
  const candidates = routeGraphRows.filter((row) => !/noindex/i.test(row.robots));
  const exactFingerprintGroups = new Map();
  const nearDuplicatePairs = [];

  for (const row of candidates) {
    const fingerprint = sha256(normalizeTextForSimilarity(row.mainText || row.bodyText || ''));
    row.contentFingerprint = fingerprint;
    if (!exactFingerprintGroups.has(fingerprint)) {
      exactFingerprintGroups.set(fingerprint, []);
    }
    exactFingerprintGroups.get(fingerprint).push(row.routePath);
    row.similarityTokens = tokenizeForSimilarity(row.mainText || row.bodyText || '');
  }

  const rowsByCluster = new Map();
  for (const row of candidates) {
    const clusterKey = row.clusterKey || routeClusterKey(row.routePath);
    if (!rowsByCluster.has(clusterKey)) rowsByCluster.set(clusterKey, []);
    rowsByCluster.get(clusterKey).push(row);
  }

  for (const group of rowsByCluster.values()) {
    for (let leftIndex = 0; leftIndex < group.length; leftIndex += 1) {
      const left = group[leftIndex];
      for (let rightIndex = leftIndex + 1; rightIndex < group.length; rightIndex += 1) {
        const right = group[rightIndex];
        if ((left.bodyTextLength || 0) < 400 || (right.bodyTextLength || 0) < 400) continue;
        const similarity = jaccardSimilarity(left.similarityTokens, right.similarityTokens);
        if (similarity >= 0.9) {
          nearDuplicatePairs.push({
            left: left.routePath,
            right: right.routePath,
            similarity: Number(similarity.toFixed(3)),
            clusterKey: left.clusterKey,
          });
        }
      }
    }
  }

  const exactDuplicateGroups = [...exactFingerprintGroups.entries()]
    .filter(([, routes]) => routes.length > 1)
    .map(([fingerprint, routes]) => ({ fingerprint, routes }))
    .sort((a, b) => b.routes.length - a.routes.length || a.routes[0].localeCompare(b.routes[0]));

  return {
    exactDuplicateGroups,
    nearDuplicatePairs,
  };
}

function checkImageFilename(src) {
  const filename =
    String(src || '')
      .split('/')
      .pop()
      ?.split('?')[0]
      ?.split('#')[0] || '';

  const badPatterns = [/^img\d+/i, /^image\d+/i, /^screenshot\d+/i, /^[a-f0-9]{20,}$/i];

  return {
    filename,
    optimized: filename ? !badPatterns.some((pattern) => pattern.test(filename)) : false,
  };
}

function scoreAltText(alt) {
  if (!alt) return 0;

  let score = 100;

  if (alt.length < 20) score -= 30;
  if (alt.length > 150) score -= 20;
  if (/image|photo|picture|graphic/i.test(alt)) score -= 30;

  return Math.max(score, 0);
}

function inferImageFormat(src) {
  const filename = checkImageFilename(src).filename.toLowerCase();
  const extension = filename.split('.').pop() || '';
  return extension;
}

function checkLoadingAttributes(image) {
  const src = image.src || '';
  const isHero = /(?:hero|banner|cover|lead|open-graph|og-image)/i.test(src);
  const expectedLoading = isHero ? 'eager' : 'lazy';
  const expectedDecoding = 'async';
  const expectedFetchPriority = isHero ? 'high' : 'auto';

  return {
    isHero,
    expectedLoading,
    expectedDecoding,
    expectedFetchPriority,
  };
}

function parseImageNodes(html) {
  const nodes = [];
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const getAttr = (name) =>
      (tag.match(new RegExp(`\\b${name}=(['"])(.*?)\\1`, 'i')) || [])[2] || '';
    const src = getAttr('src');
    const alt = getAttr('alt');
    const loading = getAttr('loading');
    const decoding = getAttr('decoding');
    const fetchpriority = getAttr('fetchpriority');
    const width = getAttr('width');
    const height = getAttr('height');
    const { filename, optimized } = checkImageFilename(src);
    const format = inferImageFormat(src);
    const altScore = scoreAltText(alt);
    const loadingRules = checkLoadingAttributes({ src });

    nodes.push({
      tag,
      src,
      alt,
      loading,
      decoding,
      fetchpriority,
      width,
      height,
      filename,
      format,
      optimizedFilename: optimized,
      altScore,
      loadingRules,
    });
  }

  return nodes;
}

function isOptimizedImageFormat(format, filename) {
  if (!format) return false;
  if (['webp', 'avif', 'svg'].includes(format)) return true;
  if (['png'].includes(format)) {
    return (
      /logo|icon|favicon|mask|transparent/i.test(filename) ||
      /original|source|master/i.test(filename)
    );
  }
  if (['jpg', 'jpeg', 'gif'].includes(format)) {
    return /original|source|master/i.test(filename);
  }
  return false;
}

function buildImageAudit(routeGraphRows) {
  const imageRows = [];
  const perRoute = [];
  const globalSrcMap = new Map();
  const ogImageAssets = new Map();

  for (const row of routeGraphRows) {
    const imageNodes = parseImageNodes(row.rawHtml || '');
    const duplicateSourcesOnPage = new Set();
    const seenSources = new Set();
    const routeIssues = [];
    const missingAlt = [];
    const lowQualityAlt = [];
    const badFilenames = [];
    const nonOptimizedFormats = [];
    const missingDimensions = [];
    const missingLazyLoading = [];
    const missingDecoding = [];
    const missingFetchPriority = [];

    for (const image of imageNodes) {
      if (image.src) {
        if (seenSources.has(image.src)) duplicateSourcesOnPage.add(image.src);
        seenSources.add(image.src);
        if (!globalSrcMap.has(image.src)) globalSrcMap.set(image.src, []);
        globalSrcMap.get(image.src).push(row.routePath);
      }

      if (!image.alt) {
        missingAlt.push({ routePath: row.routePath, src: image.src || '' });
      } else if (image.altScore < 70) {
        lowQualityAlt.push({
          routePath: row.routePath,
          src: image.src || '',
          altScore: image.altScore,
        });
        routeIssues.push(`low quality alt text (${image.altScore})`);
      }

      if (!image.filename || !image.optimizedFilename) {
        badFilenames.push({
          routePath: row.routePath,
          src: image.src || '',
          filename: image.filename,
        });
      }

      const format = (image.format || '').toLowerCase();
      if (!isOptimizedImageFormat(format, image.filename || '')) {
        nonOptimizedFormats.push({
          routePath: row.routePath,
          src: image.src || '',
          format: format || 'unknown',
        });
      }

      if (!image.width || !image.height) {
        missingDimensions.push({ routePath: row.routePath, src: image.src || '' });
      }

      const expected = image.loadingRules;
      if (image.loading !== expected.expectedLoading) {
        missingLazyLoading.push({
          routePath: row.routePath,
          src: image.src || '',
          expected: expected.expectedLoading,
          actual: image.loading || '',
        });
      }
      if (image.decoding !== expected.expectedDecoding) {
        missingDecoding.push({
          routePath: row.routePath,
          src: image.src || '',
          expected: expected.expectedDecoding,
          actual: image.decoding || '',
        });
      }
      if (expected.expectedFetchPriority === 'high' && image.fetchpriority !== 'high') {
        missingFetchPriority.push({
          routePath: row.routePath,
          src: image.src || '',
          expected: 'high',
          actual: image.fetchpriority || '',
        });
      }
    }

    if (row.ogImage) {
      if (!ogImageAssets.has(row.ogImage)) ogImageAssets.set(row.ogImage, []);
      ogImageAssets.get(row.ogImage).push(row.routePath);
    }

    const missingCaptions =
      row.figureWithoutCaptionCount > 0
        ? [{ routePath: row.routePath, count: row.figureWithoutCaptionCount }]
        : [];

    perRoute.push({
      routePath: row.routePath,
      imageCount: imageNodes.length,
      duplicateSourcesOnPage: [...duplicateSourcesOnPage],
      missingAlt,
      lowQualityAlt,
      badFilenames,
      nonOptimizedFormats,
      missingDimensions,
      missingCaptions,
      missingLazyLoading,
      missingDecoding,
      missingFetchPriority,
    });

    imageRows.push({
      routePath: row.routePath,
      imageCount: imageNodes.length,
      images: imageNodes,
    });
  }

  const duplicateImageSources = [...globalSrcMap.entries()]
    .filter(([, routes]) => routes.length > 1)
    .map(([src, routes]) => ({ src, routes }));

  const duplicateOgImages = [...ogImageAssets.entries()]
    .filter(([, routes]) => routes.length > 1)
    .map(([src, routes]) => ({ src, routes }));

  const missingOgImages = routeGraphRows
    .filter((row) => !/noindex/i.test(row.robots) && row.routePath !== '/' && !row.ogImage)
    .map((row) => row.routePath);

  const duplicateImageRoutes = perRoute
    .filter((row) => row.duplicateSourcesOnPage.length > 0)
    .map((row) => ({
      routePath: row.routePath,
      duplicateSourcesOnPage: row.duplicateSourcesOnPage,
    }));

  const routesWithInlineImages = perRoute.filter((row) => row.imageCount > 0).length;
  const routesWithOgImage = routeGraphRows.filter((row) => !!row.ogImage).length;
  const inlineImageTotal = imageRows.reduce((sum, row) => sum + row.imageCount, 0);
  const coverage = {
    routesAudited: routeGraphRows.length,
    routesWithInlineImages,
    routesWithOgImage,
    inlineImageTotal,
    mode: inlineImageTotal > 0 ? 'inline-image-audit' : 'og-image-only',
    note:
      inlineImageTotal > 0
        ? 'Inline image checks (alt, dimensions, loading, decoding, filename, format) were applied.'
        : 'No inline <img> tags were detected in prerendered HTML. Alt and dimension checks are not currently applicable for this build output.',
  };

  return {
    total: inlineImageTotal,
    missingAlt: perRoute.flatMap((row) => row.missingAlt),
    lowQualityAlt: perRoute.flatMap((row) => row.lowQualityAlt),
    badFilenames: perRoute.flatMap((row) => row.badFilenames),
    missingDimensions: perRoute.flatMap((row) => row.missingDimensions),
    missingCaptions: perRoute.flatMap((row) => row.missingCaptions),
    nonOptimizedFormats: perRoute.flatMap((row) => row.nonOptimizedFormats),
    missingOgImages,
    missingLazyLoading: perRoute.flatMap((row) => row.missingLazyLoading),
    missingDecoding: perRoute.flatMap((row) => row.missingDecoding),
    missingFetchPriority: perRoute.flatMap((row) => row.missingFetchPriority),
    duplicateImageSources,
    duplicateOgImages,
    ogImageAssets: [...ogImageAssets.entries()].map(([src, routes]) => ({ src, routes })),
    duplicateImageRoutes,
    coverage,
    priorities: [
      {
        label: 'OpenGraph image coverage',
        count: missingOgImages.length,
        routes: missingOgImages.slice(0, 20),
      },
      {
        label: 'Alt quality',
        count: perRoute.reduce(
          (sum, row) => sum + row.lowQualityAlt.length + row.missingAlt.length,
          0
        ),
        routes: perRoute
          .filter((row) => row.lowQualityAlt.length > 0 || row.missingAlt.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'Missing dimensions',
        count: perRoute.reduce((sum, row) => sum + row.missingDimensions.length, 0),
        routes: perRoute
          .filter((row) => row.missingDimensions.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'Filename cleanup',
        count: perRoute.reduce((sum, row) => sum + row.badFilenames.length, 0),
        routes: perRoute
          .filter((row) => row.badFilenames.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'WebP/AVIF migration',
        count: perRoute.reduce((sum, row) => sum + row.nonOptimizedFormats.length, 0),
        routes: perRoute
          .filter((row) => row.nonOptimizedFormats.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'Captions / figures',
        count: perRoute.reduce((sum, row) => sum + row.missingCaptions.length, 0),
        routes: perRoute
          .filter((row) => row.missingCaptions.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'Lazy loading / decoding',
        count: perRoute.reduce(
          (sum, row) => sum + row.missingLazyLoading.length + row.missingDecoding.length,
          0
        ),
        routes: perRoute
          .filter((row) => row.missingLazyLoading.length > 0 || row.missingDecoding.length > 0)
          .slice(0, 20)
          .map((row) => row.routePath),
      },
      {
        label: 'Duplicate image sources',
        count:
          duplicateImageSources.length + duplicateImageRoutes.length + duplicateOgImages.length,
        routes: [...duplicateImageRoutes.slice(0, 20).map((row) => row.routePath)],
      },
      {
        label: 'Inline image audit coverage',
        count: inlineImageTotal > 0 ? 0 : routeGraphRows.length,
        routes: inlineImageTotal > 0 ? [] : routeGraphRows.slice(0, 20).map((row) => row.routePath),
      },
    ],
    routes: perRoute,
  };
}

function listSourceFiles(rootDir) {
  const files = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git')
          continue;
        stack.push(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!/\.(ts|tsx|js|jsx|md|mdx)$/i.test(entry.name)) continue;
      files.push(absolute);
    }
  }
  return files;
}

function detectSourceImageMetadata(sourceRoot) {
  const sourceFiles = listSourceFiles(sourceRoot);
  const imgRecords = [];
  const featuredImageRecords = [];

  for (const filePath of sourceFiles) {
    const text = readText(filePath);
    const relPath = path.relative(clientRoot, filePath).split(path.sep).join('/');

    for (const match of text.matchAll(/<img\b[\s\S]*?>/gi)) {
      const tag = match[0];
      const attrValue = (name) => {
        const quoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*(['"])(.*?)\\1`, 'i'));
        if (quoted?.[2]) return quoted[2].trim();
        const expr = tag.match(new RegExp(`\\b${name}\\s*=\\s*\\{([^}]*)\\}`, 'i'));
        if (expr?.[1]) return `{${expr[1].trim()}}`;
        return '';
      };
      const hasAttr = (name) => new RegExp(`\\b${name}\\s*=`, 'i').test(tag);

      const src = attrValue('src');
      const alt = attrValue('alt');
      const width = attrValue('width');
      const height = attrValue('height');
      const loading = attrValue('loading');
      const decoding = attrValue('decoding');
      const fetchpriority = attrValue('fetchpriority');
      const filenameMeta = checkImageFilename(src);
      const format = inferImageFormat(src);

      imgRecords.push({
        filePath: relPath,
        src,
        alt,
        width,
        height,
        loading,
        decoding,
        fetchpriority,
        filename: filenameMeta.filename,
        optimizedFilename: filenameMeta.optimized,
        format,
        altScore: scoreAltText(alt),
        hasAltAttribute: hasAttr('alt'),
        hasWidthAttribute: hasAttr('width'),
        hasHeightAttribute: hasAttr('height'),
      });
    }

    for (const block of text.matchAll(/featuredImage\s*:\s*\{([\s\S]*?)\}/gi)) {
      const payload = block[1];
      const fieldValue = (field) => {
        const quoted = payload.match(new RegExp(`${field}\\s*:\\s*(['"])(.*?)\\1`, 'i'));
        if (quoted?.[2]) return quoted[2].trim();
        const numberValue = payload.match(new RegExp(`${field}\\s*:\\s*(\\d+)`, 'i'));
        if (numberValue?.[1]) return numberValue[1];
        return '';
      };
      const url = fieldValue('url');
      const alt = fieldValue('alt');
      const width = fieldValue('width');
      const height = fieldValue('height');
      const filenameMeta = checkImageFilename(url);
      featuredImageRecords.push({
        filePath: relPath,
        url,
        alt,
        width,
        height,
        filename: filenameMeta.filename,
        optimizedFilename: filenameMeta.optimized,
        format: inferImageFormat(url),
        altScore: scoreAltText(alt),
        hasAltAttribute: Boolean(alt),
        hasWidthAttribute: Boolean(width),
        hasHeightAttribute: Boolean(height),
      });
    }
  }

  const combined = [
    ...imgRecords.map((row) => ({ type: 'img', ...row })),
    ...featuredImageRecords.map((row) => ({ type: 'featuredImage', src: row.url, ...row })),
  ];

  const missingAlt = combined.filter((row) => !row.hasAltAttribute);
  const lowQualityAlt = combined.filter(
    (row) => row.hasAltAttribute && row.alt && !row.alt.startsWith('{') && row.altScore < 70
  );
  const missingDimensions = combined.filter(
    (row) => !row.hasWidthAttribute || !row.hasHeightAttribute
  );
  const badFilenames = combined.filter((row) => row.src && !row.optimizedFilename);
  const nonOptimizedFormats = combined.filter(
    (row) =>
      row.src && !isOptimizedImageFormat((row.format || '').toLowerCase(), row.filename || '')
  );

  return {
    filesScanned: sourceFiles.length,
    imgTagCount: imgRecords.length,
    featuredImageCount: featuredImageRecords.length,
    totalImageDefinitions: combined.length,
    missingAlt: missingAlt.slice(0, 500),
    lowQualityAlt: lowQualityAlt.slice(0, 500),
    missingDimensions: missingDimensions.slice(0, 500),
    badFilenames: badFilenames.slice(0, 500),
    nonOptimizedFormats: nonOptimizedFormats.slice(0, 500),
  };
}

function countMatches(text, regex) {
  return (text.match(regex) || []).length;
}

function parseHtmlMetrics(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || '';
  const description =
    (html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1]?.trim() ||
    '';
  const canonical =
    (html.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i) || [])[1]?.trim() || '';
  const robots =
    (html.match(/<meta\s+name=["']robots["']\s+content=["']([^"']*)["']/i) || [])[1]?.trim() || '';
  const h1Text = extractTagText(html.match(/<h1\b[\s\S]*?<\/h1>/i)?.[0] || '', 'h1');
  const h1Count = countMatches(html, /<h1\b/gi);
  const jsonLdCount = countMatches(html, /<script\s+type=["']application\/ld\+json["']/gi);
  const internalLinkCount = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1])
    .filter((href) => href.startsWith('/') || href.startsWith('https://aivis.biz/')).length;

  const imgTags = [...html.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0]);
  let missingAltCount = 0;
  let missingDimensionCount = 0;
  for (const tag of imgTags) {
    if (!/\salt=(['"])[\s\S]*?\1/i.test(tag)) {
      missingAltCount += 1;
    }
    if (!/\swidth=(['"])?[^\s>]+\1?/i.test(tag) || !/\sheight=(['"])?[^\s>]+\1?/i.test(tag)) {
      missingDimensionCount += 1;
    }
  }

  const figureBlocks = [...html.matchAll(/<figure\b[\s\S]*?<\/figure>/gi)].map((m) => m[0]);
  const figureWithoutCaptionCount = figureBlocks.filter(
    (figure) => /<img\b/i.test(figure) && !/<figcaption\b/i.test(figure)
  ).length;

  const mainText = extractMainText(html);
  const bodyText = stripHtml(html);
  const ogImage =
    (html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
      [])[1]?.trim() || '';
  const lazyImageCount = [...html.matchAll(/<img\b[^>]*\bloading=["']lazy["'][^>]*>/gi)].length;
  const imageFileNames = [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1])
    .filter((src) => !/^data:/i.test(src));

  return {
    title,
    description,
    canonical,
    robots,
    h1Count,
    h1Text,
    jsonLdCount,
    internalLinkCount,
    imageCount: imgTags.length,
    missingAltCount,
    missingDimensionCount,
    figureWithoutCaptionCount,
    ogImage,
    lazyImageCount,
    imageFileNames,
    mainText,
    bodyTextLength: bodyText.length,
    bodyText,
  };
}

function loadRouteEntries() {
  if (!fs.existsSync(distDir)) {
    fail(`dist directory not found at ${distDir}. Run the client build first.`);
    return [];
  }

  return walkHtmlRoutes(distDir).map((entry) => ({
    ...entry,
    html: readText(entry.filePath),
  }));
}

function parseRobotsFile() {
  const robotsPath = path.join(distDir, 'robots.txt');
  if (!fs.existsSync(robotsPath)) {
    return { present: false, allowsRoot: false, sitemapLine: '' };
  }

  const robotsText = readText(robotsPath);
  return {
    present: true,
    allowsRoot: /^(Allow|allow):\s*\/\s*$/im.test(robotsText),
    sitemapLine: robotsText.match(/^Sitemap:\s*(.+)$/im)?.[1]?.trim() || '',
    raw: robotsText,
  };
}

function parseSitemapInventory() {
  const sitemapPath = path.join(distDir, 'sitemap.xml');
  const sitemapIndexPath = path.join(distDir, 'sitemap-index.xml');
  const childPaths = [
    'sitemap-core.xml',
    'sitemap-blogs.xml',
    'sitemap-keywords.xml',
    'sitemap-images.xml',
  ].map((name) => path.join(distDir, name));

  const sitemapUrls = new Set();
  const childStatuses = [];
  let imageSitemap = {
    path: path.join(distDir, 'sitemap-images.xml'),
    exists: false,
    urlEntryCount: 0,
    totalImageCount: 0,
    routesWithImages: [],
    entries: [],
  };

  if (fs.existsSync(sitemapPath)) {
    for (const loc of parseLocs(readText(sitemapPath))) {
      sitemapUrls.add(canonicalPathFromUrl(loc));
    }
  }

  const indexLocs = fs.existsSync(sitemapIndexPath) ? parseLocs(readText(sitemapIndexPath)) : [];
  for (const childPath of childPaths) {
    childStatuses.push({
      filePath: childPath,
      exists: fs.existsSync(childPath),
    });
  }

  const imageSitemapPath = path.join(distDir, 'sitemap-images.xml');
  if (fs.existsSync(imageSitemapPath)) {
    const imageSitemapXml = readText(imageSitemapPath);
    const imageEntries = parseImageSitemapEntries(imageSitemapXml);
    imageSitemap = {
      path: imageSitemapPath,
      exists: true,
      urlEntryCount: imageEntries.length,
      totalImageCount: imageEntries.reduce((sum, row) => sum + row.imageLocs.length, 0),
      routesWithImages: uniqueSorted(
        imageEntries
          .filter((row) => row.imageLocs.length > 0)
          .map((row) => canonicalPathFromUrl(row.pageLoc))
          .filter(Boolean)
      ),
      entries: imageEntries
        .filter((row) => row.pageLoc)
        .map((row) => ({
          routePath: canonicalPathFromUrl(row.pageLoc),
          imageLocs: row.imageLocs,
        })),
    };
  }

  return {
    sitemapUrls: [...sitemapUrls].sort(),
    indexLocs,
    childStatuses,
    imageSitemap,
  };
}

function buildImageSitemapValidation(routeGraphRows, sitemapInventory) {
  const imageSitemap = sitemapInventory.imageSitemap || {
    exists: false,
    routesWithImages: [],
    urlEntryCount: 0,
    totalImageCount: 0,
  };
  const routesWithImages = new Set(imageSitemap.routesWithImages || []);

  const candidateRoutes = routeGraphRows
    .filter((row) => !/noindex/i.test(row.robots))
    .filter((row) => row.routePath !== '/');

  const highValuePatterns = [
    /^\/tools(?:\/|$)/i,
    /^\/reports(?:\/|$)/i,
    /^\/landing(?:\/|$)/i,
    /^\/guide(?:\/|$)/i,
  ];

  const highValueRoutes = candidateRoutes
    .filter((row) => highValuePatterns.some((pattern) => pattern.test(row.routePath)))
    .map((row) => row.routePath);

  const missingHighValueRoutes = highValueRoutes.filter(
    (routePath) => !routesWithImages.has(routePath)
  );

  return {
    exists: imageSitemap.exists,
    urlEntryCount: imageSitemap.urlEntryCount || 0,
    totalImageCount: imageSitemap.totalImageCount || 0,
    highValueRoutes,
    missingHighValueRoutes,
    coveragePct:
      highValueRoutes.length > 0
        ? Number(
            (
              (highValueRoutes.length - missingHighValueRoutes.length) /
              highValueRoutes.length
            ).toFixed(4)
          )
        : 1,
  };
}

function uniqueSorted(values) {
  return [...new Set(values)].sort();
}

function groupByTopSegment(routes) {
  const groups = new Map();
  for (const route of routes) {
    const segment = route === '/' ? '/' : route.split('/').filter(Boolean)[0] || 'root';
    groups.set(segment, (groups.get(segment) || 0) + 1);
  }
  return [...groups.entries()]
    .map(([segment, count]) => ({ segment, count }))
    .sort((a, b) => b.count - a.count || a.segment.localeCompare(b.segment));
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function main() {
  const [sourceStaticRoutes, generatedManifestRoutes] = await Promise.all([
    Promise.resolve(extractSourceRoutesFromApp()),
    loadGeneratedRouteManifestRoutes(),
  ]);
  const sourceRoutes = uniqueSorted([...sourceStaticRoutes, ...generatedManifestRoutes]);
  const sourceRouteSet = new Set(sourceRoutes);

  const routes = loadRouteEntries();
  const routeByPath = new Map(routes.map((entry) => [entry.routePath, entry]));
  const routePaths = uniqueSorted(routes.map((entry) => entry.routePath));
  const routePathSet = new Set(routePaths);
  const routeMetrics = routes.map((entry) => ({
    routePath: entry.routePath,
    filePath: entry.filePath,
    rawHtml: entry.html,
    ...parseHtmlMetrics(entry.html),
  }));

  const routeGraphRows = buildInternalLinkGraph(routeMetrics, routePaths);
  const duplicateContent = detectDuplicateContent(routeGraphRows);
  const imageAudit = buildImageAudit(routeGraphRows);
  const sourceImageAudit = detectSourceImageMetadata(path.join(clientRoot, 'src'));
  const imageAuditByRoute = new Map(imageAudit.routes.map((row) => [row.routePath, row]));

  const liveProbeRoutes = liveFetchEnabled
    ? selectLiveProbeRoutes(routeGraphRows, sourceRoutes)
    : [];
  const liveProbeResults =
    liveProbeRoutes.length > 0
      ? await mapWithConcurrency(liveProbeRoutes, liveFetchConcurrency, fetchLiveRouteMetrics)
      : [];
  const liveProbeByRoute = new Map(liveProbeResults.map((row) => [row.routePath, row]));

  const robots = parseRobotsFile();
  const sitemap = parseSitemapInventory();
  const imageSitemapValidation = buildImageSitemapValidation(routeGraphRows, sitemap);
  const sitemapPathSet = new Set(sitemap.sitemapUrls);

  const sourceWithoutPrerender = sourceRoutes
    .filter((routePath) => !routePathSet.has(routePath))
    .filter((routePath) => !isIntentionalCanonicalAlias(routePath))
    .sort();
  const prerenderWithoutSource = routePaths
    .filter((routePath) => !sourceRouteSet.has(routePath))
    .filter((routePath) => !isIntentionalCanonicalAlias(routePath))
    .sort();
  const sitemapWithoutSource = sitemap.sitemapUrls
    .filter((routePath) => !sourceRouteSet.has(routePath))
    .filter((routePath) => !SITEMAP_ONLY_ASSETS.has(routePath))
    .sort();

  const routeDuplicateNotes = new Map();
  for (const group of duplicateContent.exactDuplicateGroups) {
    for (const routePath of group.routes) {
      if (!routeDuplicateNotes.has(routePath)) routeDuplicateNotes.set(routePath, []);
      routeDuplicateNotes
        .get(routePath)
        .push(`duplicate content fingerprint (${group.routes.length} pages)`);
    }
  }
  for (const pair of duplicateContent.nearDuplicatePairs) {
    if (!routeDuplicateNotes.has(pair.left)) routeDuplicateNotes.set(pair.left, []);
    if (!routeDuplicateNotes.has(pair.right)) routeDuplicateNotes.set(pair.right, []);
    routeDuplicateNotes
      .get(pair.left)
      .push(`near-duplicate content similarity ${pair.similarity} with ${pair.right}`);
    routeDuplicateNotes
      .get(pair.right)
      .push(`near-duplicate content similarity ${pair.similarity} with ${pair.left}`);
  }

  const indexableRoutes = routeGraphRows.filter((row) => !/noindex/i.test(row.robots));
  const intentionalNoindexRoutes = routeGraphRows.filter((row) => /noindex/i.test(row.robots));
  const missingFromSitemap = indexableRoutes
    .filter((row) => !sitemapPathSet.has(row.routePath))
    .map((row) => row.routePath)
    .sort();
  const extraInSitemap = sitemap.sitemapUrls
    .filter((url) => !routeByPath.has(url))
    .filter((url) => !SITEMAP_ONLY_ASSETS.has(url))
    .sort();

  const routeIssues = routeGraphRows.map((row) => {
    const issues = [];
    if (!row.title) issues.push('missing title');
    if (!row.description) issues.push('missing meta description');
    if (!row.canonical) issues.push('missing canonical');
    if (
      row.canonical &&
      canonicalPathFromUrl(row.canonical) !== row.routePath &&
      !isIntentionalCanonicalAlias(row.routePath)
    ) {
      issues.push(`canonical mismatch -> ${row.canonical}`);
    }
    if (row.h1Count !== 1) issues.push(`expected 1 h1, found ${row.h1Count}`);
    if (row.jsonLdCount === 0) issues.push('missing JSON-LD');
    if (row.incomingLinks === 0 && row.routePath !== '/') {
      issues.push(`orphan page (incomingLinks=0, orphanScore=${row.orphanScore})`);
    }
    if (row.outgoingLinkCount === 0 && row.routePath !== '/') issues.push('no internal links');
    if (pathDepth(row.routePath) > 1 && row.clusterRoot && row.routePath !== row.clusterRoot) {
      if (!row.outgoingLinks.includes(row.clusterRoot)) {
        issues.push(`missing pillar link -> ${row.clusterRoot}`);
      }
    }
    if (row.bodyTextLength < 500 && !/noindex/i.test(row.robots)) {
      issues.push(`thin body text (${row.bodyTextLength} chars)`);
    }
    if (row.missingAltCount > 0) issues.push(`missing alt text on ${row.missingAltCount} image(s)`);
    if (row.missingDimensionCount > 0) {
      issues.push(`missing dimensions on ${row.missingDimensionCount} image(s)`);
    }
    if (row.figureWithoutCaptionCount > 0) {
      issues.push(`figure without caption (${row.figureWithoutCaptionCount})`);
    }
    if (!row.ogImage && !/noindex/i.test(row.robots) && row.routePath !== '/') {
      issues.push('missing og:image');
    }

    const imageRoute = imageAuditByRoute.get(row.routePath);
    if (imageRoute) {
      if (imageRoute.missingAlt.length > 0)
        issues.push(`missing alt text on ${imageRoute.missingAlt.length} image(s)`);
      if (imageRoute.badFilenames.length > 0)
        issues.push(`bad image filenames (${imageRoute.badFilenames.length})`);
      if (imageRoute.nonOptimizedFormats.length > 0)
        issues.push(`non-optimized image formats (${imageRoute.nonOptimizedFormats.length})`);
      if (imageRoute.missingDimensions.length > 0)
        issues.push(`missing image dimensions (${imageRoute.missingDimensions.length})`);
      if (imageRoute.missingCaptions.length > 0)
        issues.push(`missing figure captions (${imageRoute.missingCaptions[0].count || 0})`);
      if (imageRoute.missingLazyLoading.length > 0)
        issues.push(`loading attribute mismatch (${imageRoute.missingLazyLoading.length})`);
      if (imageRoute.missingDecoding.length > 0)
        issues.push(`decoding attribute mismatch (${imageRoute.missingDecoding.length})`);
      if (imageRoute.missingFetchPriority.length > 0)
        issues.push(`fetchpriority mismatch (${imageRoute.missingFetchPriority.length})`);
      if (imageRoute.duplicateSourcesOnPage.length > 0) {
        issues.push(
          `duplicate image sources on page (${imageRoute.duplicateSourcesOnPage.length})`
        );
      }
    }
    if (routeDuplicateNotes.has(row.routePath)) {
      issues.push(...routeDuplicateNotes.get(row.routePath));
    }

    const live = liveProbeByRoute.get(row.routePath);
    if (live) {
      if (live.error) {
        issues.push(`live fetch failed (${live.error})`);
      } else {
        if (!live.ok) issues.push(`live status ${live.status}`);
        if (live.challengeDetected) issues.push('live Cloudflare challenge detected');
        if (!live.title) issues.push('live title missing');
        if (!live.canonical) issues.push('live canonical missing');
        if (live.h1Count !== 1) issues.push(`live expected 1 h1, found ${live.h1Count}`);
        if (live.bodyTextLength < 500)
          issues.push(`live thin body text (${live.bodyTextLength} chars)`);
        const liveCanonical = canonicalPathFromUrl(live.canonical || live.finalUrl);
        const finalUrlPath = canonicalPathFromUrl(live.finalUrl);
        if (liveCanonical !== finalUrlPath) {
          issues.push(`live canonical mismatch -> ${live.canonical}`);
        }
      }
    }
    return { ...row, issues };
  });

  const fatalIssues = [];
  if (!robots.present) fatalIssues.push('robots.txt is missing from dist');
  if (!robots.allowsRoot) fatalIssues.push('robots.txt does not clearly allow /');
  if (!robots.sitemapLine) fatalIssues.push('robots.txt does not reference a sitemap');
  if (sitemap.indexLocs.length === 0)
    fatalIssues.push('sitemap-index.xml has no child sitemap references');
  for (const child of sitemap.childStatuses) {
    if (!child.exists) {
      fatalIssues.push(`${path.basename(child.filePath)} is missing`);
    }
  }
  for (const missing of missingFromSitemap) {
    fatalIssues.push(`indexable route missing from sitemap: ${missing}`);
  }
  for (const routePath of sourceWithoutPrerender) {
    fatalIssues.push(`source route missing from prerender output: ${routePath}`);
  }
  for (const row of routeIssues) {
    if (
      row.issues.some(
        (issue) =>
          issue.startsWith('missing title') ||
          issue.startsWith('missing meta description') ||
          issue.startsWith('missing canonical') ||
          issue.startsWith('canonical mismatch') ||
          issue.startsWith('expected 1 h1') ||
          issue.startsWith('missing JSON-LD')
      )
    ) {
      fatalIssues.push(`${row.routePath}: ${row.issues.join('; ')}`);
    }
  }

  const liveProbeSummary = {
    enabled: liveProbeRoutes.length > 0,
    baseUrl: liveBaseUrl,
    concurrency: liveFetchConcurrency,
    requestedRoutes: liveProbeRoutes,
    results: liveProbeResults,
    failures: liveProbeResults.filter((row) => row.error || !row.ok || row.challengeDetected),
  };

  const inventory = {
    sourceRoutes,
    prerenderRoutes: routePaths,
    sitemapRoutes: sitemap.sitemapUrls,
    sourceWithoutPrerender,
    prerenderWithoutSource,
    sitemapWithoutSource,
  };

  const graph = {
    routes: routeGraphRows.map((row) => ({
      routePath: row.routePath,
      clusterKey: row.clusterKey,
      clusterRoot: row.clusterRoot,
      incomingLinks: row.incomingLinks,
      outgoingLinks: row.outgoingLinks,
      outgoingLinkCount: row.outgoingLinkCount,
      orphanScore: row.orphanScore,
      contentFingerprint: row.contentFingerprint,
    })),
    orphanRoutes: routeGraphRows
      .filter((row) => row.incomingLinks === 0 && row.routePath !== '/')
      .map((row) => row.routePath),
    duplicateContent: duplicateContent,
  };

  const routeSnapshots = routeGraphRows.map(({ rawHtml: _rawHtml, similarityTokens: _similarityTokens, ...row }) => row);
  const routeIssueReport = routeIssues
    .filter((row) => row.issues.length > 0)
    .map(({ rawHtml: _rawHtml, similarityTokens: _similarityTokens, ...row }) => row);

  if (sourceImageAudit.totalImageDefinitions > 0) {
    console.log(
      `[seo-integrity] source-image-audit total=${sourceImageAudit.totalImageDefinitions} missingAlt=${sourceImageAudit.missingAlt.length} lowQualityAlt=${sourceImageAudit.lowQualityAlt.length} missingDimensions=${sourceImageAudit.missingDimensions.length}`
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    distDir,
    publicDir,
    totals: {
      renderedRoutes: routePaths.length,
      indexableRoutes: indexableRoutes.length,
      intentionalNoindexRoutes: intentionalNoindexRoutes.length,
      sitemapUrls: sitemap.sitemapUrls.length,
      missingFromSitemap: missingFromSitemap.length,
      extraInSitemap: extraInSitemap.length,
      sourceWithoutPrerender: sourceWithoutPrerender.length,
      prerenderWithoutSource: prerenderWithoutSource.length,
      sitemapWithoutSource: sitemapWithoutSource.length,
      duplicateContentGroups: duplicateContent.exactDuplicateGroups.length,
      nearDuplicatePairs: duplicateContent.nearDuplicatePairs.length,
      liveProbeRoutes: liveProbeRoutes.length,
    },
    inventory,
    robots,
    sitemap: {
      indexLocs: sitemap.indexLocs,
      childStatuses: sitemap.childStatuses,
      imageSitemap: sitemap.imageSitemap,
    },
    drift: {
      missingFromSitemap,
      extraInSitemap,
      routeGroups: groupByTopSegment(missingFromSitemap),
      sourceWithoutPrerender,
      prerenderWithoutSource,
      sitemapWithoutSource,
    },
    graph,
    liveProbe: liveProbeSummary,
    images: {
      ...imageAudit,
      sitemapValidation: imageSitemapValidation,
    },
    sourceImages: sourceImageAudit,
    routeIssues: routeIssueReport,
    routes: routeSnapshots,
  };

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  console.log('[seo-integrity] report written to', reportPath);
  console.log(
    `[seo-integrity] rendered=${report.totals.renderedRoutes} indexable=${report.totals.indexableRoutes} sitemap=${report.totals.sitemapUrls} missing=${report.totals.missingFromSitemap} extra=${report.totals.extraInSitemap} source-missing=${report.totals.sourceWithoutPrerender} dup=${report.totals.duplicateContentGroups} live=${report.totals.liveProbeRoutes}`
  );

  if (missingFromSitemap.length > 0) {
    console.log('[seo-integrity] missing-from-sitemap sample:');
    for (const routePath of missingFromSitemap.slice(0, 25)) {
      console.log(`  - ${routePath}`);
    }
  }

  const issueSample = routeIssueReport.slice(0, 25);
  if (issueSample.length > 0) {
    console.log('[seo-integrity] route issue sample:');
    for (const row of issueSample) {
      console.log(`  - ${row.routePath}: ${row.issues.join('; ')}`);
    }
  }

  if (liveProbeResults.length > 0) {
    const liveIssueSample = liveProbeResults
      .filter((row) => row.error || !row.ok || row.challengeDetected)
      .slice(0, 10);
    if (liveIssueSample.length > 0) {
      console.log('[seo-integrity] live crawl issue sample:');
      for (const row of liveIssueSample) {
        const note =
          row.error ||
          `status=${row.status} redirected=${row.redirected} title=${row.title || '(missing)'}`;
        console.log(`  - ${row.routePath}: ${note}`);
      }
    }
  }

  if (fatalIssues.length > 0) {
    console.error('[seo-integrity] fatal issues detected:');
    for (const issue of fatalIssues.slice(0, 40)) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  console.log('[seo-integrity] PASS');
}

await main();
