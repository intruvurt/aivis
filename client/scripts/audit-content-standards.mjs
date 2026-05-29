import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(clientRoot, '..');

const BLOG_MIN_WORDS = 2200;
const PAGE_MIN_WORDS = 2000;
const LEAD_MIN_WORDS = 60;
const LEAD_MAX_WORDS = 80;
const MIN_EXTERNAL_SOURCES = 2;

const KEY_PUBLIC_PAGES = [
  { label: 'home', file: 'src/pages/Landing.tsx', minWords: PAGE_MIN_WORDS },
  { label: 'about', file: 'src/pages/AboutPage.tsx', minWords: PAGE_MIN_WORDS },
  { label: 'methodology', file: 'src/pages/MethodologyPage.tsx', minWords: PAGE_MIN_WORDS },
  {
    label: 'benchmark',
    file: 'src/pages/AiVisibilityPlatformBenchmark2026Page.tsx',
    minWords: PAGE_MIN_WORDS,
  },
  { label: 'benchmark-alt', file: 'src/pages/AiVisibilityBenchmark.tsx', minWords: PAGE_MIN_WORDS },
  {
    label: 'feature-workflow',
    file: 'src/pages/PlatformWorkflowPage.tsx',
    minWords: PAGE_MIN_WORDS,
  },
  {
    label: 'tool-schema-validator',
    file: 'src/pages/SchemaValidatorPage.tsx',
    minWords: PAGE_MIN_WORDS,
  },
  {
    label: 'tool-content-extractability',
    file: 'src/pages/ContentExtractabilityPage.tsx',
    minWords: PAGE_MIN_WORDS,
  },
  {
    label: 'tool-robots-checker',
    file: 'src/pages/RobotsCheckerPage.tsx',
    minWords: PAGE_MIN_WORDS,
  },
];

function readFile(relativePath, base = clientRoot) {
  return fs.readFileSync(path.join(base, relativePath), 'utf8');
}

function countWords(text) {
  return String(text || '')
    .replace(/[`*_>#|()[\]{}]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean).length;
}

function normalizeText(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTopLevelObjects(source, arrayToken, endToken) {
  const startIndex = source.indexOf(arrayToken);
  if (startIndex === -1) return [];
  const endIndex = endToken ? source.indexOf(endToken, startIndex) : source.length;
  const segment = source.slice(startIndex, endIndex === -1 ? source.length : endIndex);

  const objects = [];
  let depth = 0;
  let objectStart = -1;
  let quote = null;
  let escaped = false;

  for (let i = 0; i < segment.length; i += 1) {
    const char = segment[i];

    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }

    if (char === '{') {
      if (depth === 0) objectStart = i;
      depth += 1;
      continue;
    }

    if (char === '}') {
      depth -= 1;
      if (depth === 0 && objectStart !== -1) {
        objects.push(segment.slice(objectStart, i + 1));
        objectStart = -1;
      }
    }
  }

  return objects;
}

function extractStringField(chunk, key) {
  const patterns = [
    new RegExp(`${key}:\\s*'([^']*)'`),
    new RegExp(`${key}:\\s*"([^"]*)"`),
    new RegExp(`${key}:\\s*` + '`([\\s\\S]*?)`'),
  ];

  for (const pattern of patterns) {
    const match = chunk.match(pattern);
    if (match) return match[1];
  }

  return '';
}

function extractArrayField(chunk, key) {
  const match = chunk.match(new RegExp(`${key}:\\s*\\[([\\s\\S]*?)\\]`));
  if (!match) return [];
  return Array.from(match[1].matchAll(/['"]([^'"]+)['"]/g)).map((item) => item[1]);
}

function countExternalSourceObjects(chunk) {
  const match = chunk.match(/externalSources:\s*\[([\s\S]*?)\]\s*,/);
  if (!match) return 0;
  return Array.from(match[1].matchAll(/url:\s*['"][^'"]+['"]/g)).length;
}

function firstReadableParagraph(content) {
  const blocks = String(content || '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    blocks.find((block) => {
      if (/^(#|:::|---|>)/.test(block)) return false;
      if (/^[-*]\s+/.test(block)) return false;
      if (/^\|/.test(block)) return false;
      return true;
    }) || ''
  );
}

function extractExternalUrls(text) {
  const urls = Array.from(String(text || '').matchAll(/https?:\/\/[^\s)\]>"']+/g)).map((match) =>
    match[0].replace(/[.,;:!?]+$/, '')
  );

  return urls.filter((url) => {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      if (hostname.includes('aivis.biz')) return false;
      if (hostname.includes('medium.com')) return false;
      return true;
    } catch {
      return false;
    }
  });
}

function parseStaticBlogs() {
  const source = readFile('src/content/blogs.ts');
  const chunks = extractTopLevelObjects(
    source,
    'const STATIC_BLOG_ENTRIES: BlogEntry[] = [',
    'const normalizedGeneratedEntries'
  );

  return chunks
    .map((chunk) => ({
      slug: extractStringField(chunk, 'slug'),
      title: extractStringField(chunk, 'title'),
      path: extractStringField(chunk, 'path'),
      category: extractStringField(chunk, 'category'),
      publishedAt: extractStringField(chunk, 'publishedAt'),
      tags: extractArrayField(chunk, 'tags'),
      keywords: extractArrayField(chunk, 'keywords'),
      relatedPostSlugs: extractArrayField(chunk, 'relatedPostSlugs'),
      externalSourceCount: countExternalSourceObjects(chunk),
      sourceMediumUrl: extractStringField(chunk, 'sourceMediumUrl'),
      content: extractStringField(chunk, 'content'),
      sourceType: 'static',
    }))
    .filter((entry) => entry.slug);
}

function parseGeneratedBlogs() {
  const source = readFile('src/content/blogReady.generated.ts');
  const match = source.match(/export const BLOG_READY_GENERATED_ENTRIES = (\[[\s\S]*\]);/);
  if (!match) return [];

  const normalizedJson = match[1].replace(/,\s*([}\]])/g, '$1');
  const parsed = JSON.parse(normalizedJson);
  return parsed.map((entry) => ({ ...entry, sourceType: 'generated' }));
}

function scoreFallbackLinks(entry, allEntries) {
  const related = new Set((entry.relatedPostSlugs || []).filter(Boolean));
  const resolved = new Set();

  for (const slug of related) {
    if (allEntries.some((candidate) => candidate.slug === slug && candidate.slug !== entry.slug)) {
      resolved.add(slug);
    }
  }

  if (resolved.size >= 3) return resolved.size;

  const fallback = allEntries
    .filter((candidate) => candidate.slug !== entry.slug && !resolved.has(candidate.slug))
    .map((candidate) => {
      const sharedTags = (candidate.tags || []).filter((tag) =>
        (entry.tags || []).includes(tag)
      ).length;
      const sameCategory = candidate.category === entry.category ? 1 : 0;
      const sharedKeywords = (candidate.keywords || []).filter((keyword) =>
        (entry.keywords || []).includes(keyword)
      ).length;
      return {
        slug: candidate.slug,
        score: sharedTags * 5 + sameCategory * 4 + sharedKeywords * 2,
      };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.max(0, 3 - resolved.size));

  fallback.forEach((candidate) => resolved.add(candidate.slug));
  return resolved.size;
}

function auditBlogs(entries) {
  return entries.map((entry) => {
    const content = entry.content || '';
    const wordCount = countWords(content);
    const lead = firstReadableParagraph(content);
    const leadWords = countWords(lead);
    const externalSources = new Set(extractExternalUrls(content));
    const explicitExternalSourceCount = Number(
      entry.externalSourceCount || entry.externalSources?.length || 0
    );
    const authoredInternalLinks = (entry.relatedPostSlugs || []).length;
    const runtimeInternalLinks = scoreFallbackLinks(entry, entries);
    const externalSourceCount = Math.max(externalSources.size, explicitExternalSourceCount);

    return {
      slug: entry.slug,
      title: entry.title,
      sourceType: entry.sourceType,
      wordCount,
      leadWords,
      authoredInternalLinks,
      runtimeInternalLinks,
      externalSourceCount,
      passed:
        wordCount >= BLOG_MIN_WORDS &&
        leadWords >= LEAD_MIN_WORDS &&
        leadWords <= LEAD_MAX_WORDS &&
        runtimeInternalLinks >= 3 &&
        externalSourceCount >= MIN_EXTERNAL_SOURCES,
    };
  });
}

function extractApproximateVisibleText(tsxSource) {
  const chunks = new Set();

  for (const match of tsxSource.matchAll(/>([^<>{]{20,})</g)) {
    chunks.add(match[1]);
  }

  for (const match of tsxSource.matchAll(/t\([^,]+,\s*(['"`])([\s\S]*?)\1\)/g)) {
    chunks.add(match[2]);
  }

  const stringLiteralPattern = /(['"`])((?:\\.|(?!\1)[\s\S]){20,}?)\1/g;

  for (const match of tsxSource.matchAll(stringLiteralPattern)) {
    const value = match[2]
      .replace(/\\n/g, ' ')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .trim();

    if (!/^[A-Za-z]/.test(value)) continue;
    if (!/\s/.test(value)) continue;
    if (/https?:\/\//.test(value)) continue;
    if (
      /(^|\s)(bg-|text-|border-|px-|py-|mx-|my-|mt-|mb-|grid|flex|max-w|min-w|rounded|shadow|hover:|focus:|sm:|md:|lg:|xl:)/.test(
        value
      )
    ) {
      continue;
    }
    if (/[{}<>]/.test(value)) continue;
    if (/^[A-Za-z0-9_./:-]+$/.test(value)) continue;
    chunks.add(value);
  }

  return normalizeText(Array.from(chunks).join(' '));
}

function auditPages() {
  return KEY_PUBLIC_PAGES.map((page) => {
    const source = readFile(page.file);
    const readableText = extractApproximateVisibleText(source);
    const wordCount = countWords(readableText);
    return {
      label: page.label,
      file: page.file,
      wordCount,
      minWords: page.minWords,
      passed: wordCount >= page.minWords,
    };
  });
}

function auditDrift() {
  const jsPath = path.join(repoRoot, 'scripts', 'prepublish-qa.js');
  const cjsPath = path.join(repoRoot, 'scripts', 'prepublish-qa.cjs');

  const js = fs.existsSync(jsPath) ? fs.readFileSync(jsPath, 'utf8') : '';
  const cjs = fs.existsSync(cjsPath) ? fs.readFileSync(cjsPath, 'utf8') : '';

  return {
    jsExists: Boolean(js),
    cjsExists: Boolean(cjs),
    inSync: Boolean(js) && Boolean(cjs) && js === cjs,
  };
}

function printSection(title) {
  console.log(`\n${title}`);
  console.log('-'.repeat(title.length));
}

const blogEntries = [...parseStaticBlogs(), ...parseGeneratedBlogs()];
const blogAudit = auditBlogs(blogEntries);
const pageAudit = auditPages();
const driftAudit = auditDrift();

const failingBlogs = blogAudit.filter((entry) => !entry.passed);
const failingPages = pageAudit.filter((entry) => !entry.passed);

printSection('Blog Content Audit');
console.log(`Total blogs checked: ${blogAudit.length}`);
console.log(`Passing blogs: ${blogAudit.length - failingBlogs.length}`);
console.log(`Failing blogs: ${failingBlogs.length}`);

for (const entry of failingBlogs) {
  console.log(
    `- ${entry.slug} [${entry.sourceType}] :: words=${entry.wordCount}, lead=${entry.leadWords}, internal=${entry.runtimeInternalLinks}, external=${entry.externalSourceCount}`
  );
}

printSection('Key Public Page Audit');
console.log(`Pages checked: ${pageAudit.length}`);
console.log(`Passing pages: ${pageAudit.length - failingPages.length}`);
console.log(`Failing pages: ${failingPages.length}`);

for (const entry of failingPages) {
  console.log(`- ${entry.label} :: approxWords=${entry.wordCount} :: ${entry.file}`);
}

printSection('Drift Audit');
if (!driftAudit.jsExists || !driftAudit.cjsExists) {
  console.log('FAIL :: prepublish QA script variant missing');
} else if (!driftAudit.inSync) {
  console.log('FAIL :: scripts/prepublish-qa.js and scripts/prepublish-qa.cjs are out of sync');
} else {
  console.log('PASS :: prepublish QA script variants are in sync');
}

const hasFailures = failingBlogs.length > 0 || failingPages.length > 0 || !driftAudit.inSync;

console.log('\nThresholds');
console.log(
  `- Blogs: ${BLOG_MIN_WORDS}+ words, ${LEAD_MIN_WORDS}-${LEAD_MAX_WORDS} word lead, 3 internal links, ${MIN_EXTERNAL_SOURCES}+ external sources`
);
console.log(`- Key public pages: ${PAGE_MIN_WORDS}+ approximate visible words`);

if (hasFailures) {
  console.error('\nFAIL :: content standards gaps detected');
  process.exit(1);
}

console.log('\nPASS :: content standards satisfied');
