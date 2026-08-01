#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const distDir = path.join(clientRoot, 'dist');
const publicDir = path.join(clientRoot, 'public');
const reportPath = path.resolve(
  process.env.SEO_REPORT_PATH || path.join(clientRoot, 'seo-report.json')
);

function fail(message) {
  console.error(`[seo-integrity] ${message}`);
  process.exitCode = 1;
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

  const bodyText = stripHtml(html);

  return {
    title,
    description,
    canonical,
    robots,
    h1Count,
    jsonLdCount,
    internalLinkCount,
    imageCount: imgTags.length,
    missingAltCount,
    missingDimensionCount,
    figureWithoutCaptionCount,
    bodyTextLength: bodyText.length,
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
  const childPaths = ['sitemap-core.xml', 'sitemap-blogs.xml', 'sitemap-keywords.xml'].map((name) =>
    path.join(distDir, name)
  );

  const sitemapUrls = new Set();
  const childStatuses = [];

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

  return {
    sitemapUrls: [...sitemapUrls].sort(),
    indexLocs,
    childStatuses,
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

function main() {
  const routes = loadRouteEntries();
  const routeByPath = new Map(routes.map((entry) => [entry.routePath, entry]));
  const routePaths = uniqueSorted(routes.map((entry) => entry.routePath));
  const routeMetrics = routes.map((entry) => ({
    routePath: entry.routePath,
    filePath: entry.filePath,
    ...parseHtmlMetrics(entry.html),
  }));

  const robots = parseRobotsFile();
  const sitemap = parseSitemapInventory();
  const sitemapPathSet = new Set(sitemap.sitemapUrls);

  const indexableRoutes = routeMetrics.filter((row) => !/noindex/i.test(row.robots));
  const intentionalNoindexRoutes = routeMetrics.filter((row) => /noindex/i.test(row.robots));
  const missingFromSitemap = indexableRoutes
    .filter((row) => !sitemapPathSet.has(row.routePath))
    .map((row) => row.routePath)
    .sort();
  const extraInSitemap = sitemap.sitemapUrls
    .filter((url) => !routeByPath.has(url))
    .filter((url) => !SITEMAP_ONLY_ASSETS.has(url))
    .sort();

  const routeIssues = routeMetrics.map((row) => {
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
    if (row.internalLinkCount === 0 && row.routePath !== '/') issues.push('no internal links');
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
    },
    robots,
    sitemap: {
      indexLocs: sitemap.indexLocs,
      childStatuses: sitemap.childStatuses,
    },
    drift: {
      missingFromSitemap,
      extraInSitemap,
      routeGroups: groupByTopSegment(missingFromSitemap),
    },
    routeIssues: routeIssues.filter((row) => row.issues.length > 0),
    routes: routeMetrics,
  };

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  console.log('[seo-integrity] report written to', reportPath);
  console.log(
    `[seo-integrity] rendered=${report.totals.renderedRoutes} indexable=${report.totals.indexableRoutes} sitemap=${report.totals.sitemapUrls} missing=${report.totals.missingFromSitemap} extra=${report.totals.extraInSitemap}`
  );

  if (missingFromSitemap.length > 0) {
    console.log('[seo-integrity] missing-from-sitemap sample:');
    for (const routePath of missingFromSitemap.slice(0, 25)) {
      console.log(`  - ${routePath}`);
    }
  }

  const issueSample = report.routeIssues.slice(0, 25);
  if (issueSample.length > 0) {
    console.log('[seo-integrity] route issue sample:');
    for (const row of issueSample) {
      console.log(`  - ${row.routePath}: ${row.issues.join('; ')}`);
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

main();
