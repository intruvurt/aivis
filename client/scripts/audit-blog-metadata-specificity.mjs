import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(clientRoot, '..');

const GENERATED_PATH = path.join(clientRoot, 'src', 'content', 'blogReady.generated.ts');
const STATIC_PATH = path.join(clientRoot, 'src', 'content', 'blogs.ts');
const REPORT_PATH = path.join(repoRoot, 'reports', 'blog-metadata-rewrite-priority.md');

const GENERIC_EXACT = new Set([
  'build software',
  'build software.',
  'learn more',
  'learn more.',
  'read more',
  'read more.',
  'discover more',
  'discover more.',
  'explore more',
  'explore more.',
]);

const GENERIC_PATTERNS = [
  /^build software\.?$/i,
  /^learn more\.?$/i,
  /^read more\.?$/i,
  /^discover more\.?$/i,
  /^explore more\.?$/i,
  /^this article/i,
  /^this guide/i,
  /^thoughts on /i,
  /^notes on /i,
  /^everything you need to know/i,
];

const HIGH_SIGNAL_TERMS = [
  'ai',
  'answer',
  'answers',
  'brand',
  'citation',
  'citations',
  'competitor',
  'crawl',
  'entity',
  'evidence',
  'faq',
  'geo',
  'github',
  'index',
  'indexing',
  'json-ld',
  'ledger',
  'llm',
  'mcp',
  'retrieval',
  'schema',
  'search',
  'seo',
  'visibility',
  'webmcp',
];

function normalizeText(value) {
  return String(value || '')
    .replace(/\r/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(value) {
  return normalizeText(value).split(' ').filter(Boolean).length;
}

function countHighSignalTerms(value) {
  const lower = normalizeText(value).toLowerCase();
  return HIGH_SIGNAL_TERMS.filter((term) => lower.includes(term)).length;
}

function isGeneric(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (!normalized) return true;
  if (GENERIC_EXACT.has(normalized)) return true;
  return GENERIC_PATTERNS.some((pattern) => pattern.test(normalized));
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

function parseStaticEntries() {
  const source = fs.readFileSync(STATIC_PATH, 'utf8');
  const chunks = extractTopLevelObjects(
    source,
    'const STATIC_BLOG_ENTRIES: BlogEntry[] = [',
    'const normalizedGeneratedEntries'
  );

  return chunks.map((chunk) => ({
    slug: extractStringField(chunk, 'slug'),
    title: extractStringField(chunk, 'title'),
    description: extractStringField(chunk, 'description'),
    excerpt: extractStringField(chunk, 'excerpt'),
    publishedAt: extractStringField(chunk, 'publishedAt'),
    sourceType: 'static',
  }));
}

function parseGeneratedEntries() {
  const source = fs.readFileSync(GENERATED_PATH, 'utf8');
  const match = source.match(/export const BLOG_READY_GENERATED_ENTRIES = (\[[\s\S]*\]);/);
  if (!match) return [];

  return JSON.parse(match[1]).map((entry) => ({
    slug: String(entry.slug || ''),
    title: String(entry.title || ''),
    description: String(entry.description || ''),
    excerpt: String(entry.excerpt || ''),
    publishedAt: String(entry.publishedAt || ''),
    sourceType: 'generated',
  }));
}

function scoreEntry(entry) {
  const issues = [];
  let score = 0;

  const title = normalizeText(entry.title);
  const description = normalizeText(entry.description);
  const excerpt = normalizeText(entry.excerpt);

  const titleWords = countWords(title);
  const descriptionWords = countWords(description);
  const excerptWords = countWords(excerpt);

  const titleSignal = countHighSignalTerms(title);
  const descriptionSignal = countHighSignalTerms(description);
  const excerptSignal = countHighSignalTerms(excerpt);

  if (!title || titleWords < 5 || title.length < 38) {
    issues.push('title too short or too vague');
    score += 4;
  }
  if (isGeneric(title)) {
    issues.push('title matches generic phrasing');
    score += 5;
  }
  if (titleSignal === 0 && titleWords <= 8) {
    issues.push('title lacks topic-specific terms');
    score += 3;
  }

  if (!description || descriptionWords < 10 || description.length < 90) {
    issues.push('description too short');
    score += 4;
  }
  if (isGeneric(description)) {
    issues.push('description matches generic phrasing');
    score += 5;
  }
  if (descriptionSignal === 0 && descriptionWords < 16) {
    issues.push('description lacks topic-specific terms');
    score += 3;
  }

  if (!excerpt || excerptWords < 10 || excerpt.length < 90) {
    issues.push('excerpt too short');
    score += 4;
  }
  if (isGeneric(excerpt)) {
    issues.push('excerpt matches generic phrasing');
    score += 5;
  }
  if (excerptSignal === 0 && excerptWords < 16) {
    issues.push('excerpt lacks topic-specific terms');
    score += 3;
  }

  if (description && excerpt && description.toLowerCase() === excerpt.toLowerCase()) {
    issues.push('description and excerpt are identical');
    score += 2;
  }
  if (titleSignal + descriptionSignal + excerptSignal === 0) {
    issues.push('metadata lacks AI visibility vocabulary');
    score += 5;
  }

  return {
    ...entry,
    titleWords,
    descriptionWords,
    excerptWords,
    score,
    issues,
    priority: score >= 14 ? 'critical' : score >= 9 ? 'high' : score >= 5 ? 'medium' : 'low',
  };
}

function buildReport(flaggedEntries) {
  const lines = [];
  lines.push('# Blog Metadata Rewrite Priority');
  lines.push('');
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(
    'This report auto-flags blog entries whose title, description, or excerpt are too generic to help crawl prioritization or retrieval clarity.'
  );
  lines.push('');
  lines.push('Priority rules:');
  lines.push('- `critical`: multiple generic fields or near-empty metadata');
  lines.push('- `high`: weak specificity across at least two metadata fields');
  lines.push('- `medium`: one weak field or low-signal phrasing');
  lines.push('');
  lines.push(`Flagged entries: ${flaggedEntries.length}`);
  lines.push('');

  for (const entry of flaggedEntries) {
    lines.push(`## ${entry.priority.toUpperCase()} · ${entry.title || entry.slug}`);
    lines.push('');
    lines.push(`- Slug: ${entry.slug}`);
    lines.push(`- Source: ${entry.sourceType}`);
    lines.push(`- Published: ${entry.publishedAt || 'unknown'}`);
    lines.push(`- Score: ${entry.score}`);
    lines.push(`- Issues: ${entry.issues.join('; ')}`);
    lines.push(`- Title: ${entry.title || '(missing)'}`);
    lines.push(`- Description: ${entry.description || '(missing)'}`);
    lines.push(`- Excerpt: ${entry.excerpt || '(missing)'}`);
    lines.push('');
  }

  return lines.join('\n');
}

const entries = [...parseStaticEntries(), ...parseGeneratedEntries()].filter((entry) => entry.slug);
const flaggedEntries = entries
  .map(scoreEntry)
  .filter((entry) => entry.score >= 5)
  .sort((left, right) => right.score - left.score || left.slug.localeCompare(right.slug));

fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
const report = buildReport(flaggedEntries);
fs.writeFileSync(REPORT_PATH, report, 'utf8');

console.log(`Checked ${entries.length} blog entries.`);
console.log(`Flagged ${flaggedEntries.length} entries.`);
console.log(`Report written to ${REPORT_PATH}`);

if (flaggedEntries.length > 0) {
  console.log('Top rewrite priorities:');
  flaggedEntries.slice(0, 10).forEach((entry) => {
    console.log(`- [${entry.priority}] ${entry.slug} :: ${entry.issues.join('; ')}`);
  });
}
