// Search for Agents: site-wide search over aivis.biz for AI agents.
//
// Shared by two runtimes, so it must stay dependency-free (no node: imports):
//   - scripts/prerender-routes.mjs (Node, build time) calls buildSearchIndex()
//     with every prerendered page's Markdown and writes dist/agent-search-index.json.
//   - functions/_middleware.js (Cloudflare Pages Function) answers
//     GET /.well-known/search?q={query} with searchDocs() + renderSearchMarkdown().
//
// Convention: https://developers.cloudflare.com/ai-search/how-to/search-for-agents/
// The scanner recognises a search response by `Content-Type: text/markdown`,
// an `Accept-Query` header, and a body starting with "# Search results for:".

export const SEARCH_PATH = '/.well-known/search';
export const SEARCH_INDEX_PATH = '/agent-search-index.json';
export const SEARCH_INDEX_VERSION = 1;
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 20;
export const MAX_QUERY_CHARS = 200;
const BODY_CHARS = 1200; // body text kept per page in the index
const SNIPPET_RADIUS = 160;

export const AGENT_SEARCH_META = {
  endpoint: 'https://aivis.biz/.well-known/search?q={query}',
  method: 'GET',
  instructions:
    'Use this search API to find relevant content across aivis.biz instead of crawling individual pages. Replace {query} with a URL-encoded search query. Results are returned as text/markdown.',
  documentation: 'https://aivis.biz/llms.txt',
};

const STOPWORDS = new Set(
  (
    'a an and are as at be by can do does for from how i if in is it its me my of on or ' +
    'our so than that the their them then there these this to was we what when where which ' +
    'who why will with you your'
  ).split(' ')
);

// ── Build time ──────────────────────────────────────────────────────────────

function markdownToPlain(md) {
  return String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>#|]/g, ' ')
    .replace(/^\s*[-+]\s+/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function headingsOf(md) {
  const out = [];
  for (const line of String(md || '').split('\n')) {
    const m = line.match(/^#{1,4}\s+(.+?)\s*#*\s*$/);
    if (m) out.push(markdownToPlain(m[1]));
  }
  return out;
}

/**
 * @param {Array<{path: string, title?: string, description?: string, markdown: string}>} pages
 * @returns {{v: number, generated: string, docs: Array<{p: string, t: string, d: string, h: string, x: string}>}}
 */
export function buildSearchIndex(pages, generated = new Date().toISOString()) {
  const seen = new Set();
  const docs = [];
  for (const page of pages || []) {
    if (!page || typeof page.path !== 'string' || !page.path.startsWith('/')) continue;
    if (seen.has(page.path)) continue;
    seen.add(page.path);
    const headings = headingsOf(page.markdown);
    const title = markdownToPlain(page.title || headings[0] || page.path);
    docs.push({
      p: page.path,
      t: title,
      d: markdownToPlain(page.description || ''),
      h: headings.slice(0, 40).join(' | '),
      x: markdownToPlain(page.markdown).slice(0, BODY_CHARS),
    });
  }
  return { v: SEARCH_INDEX_VERSION, generated, docs };
}

// ── Query time ──────────────────────────────────────────────────────────────

export function tokenize(text) {
  return (
    String(text || '')
      .toLowerCase()
      .match(/[a-z0-9][a-z0-9.+-]*[a-z0-9]|[a-z0-9]/g) || []
  ).filter((t) => !STOPWORDS.has(t));
}

// Light plural folding so "citations" matches "citation".
function fold(token) {
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

function termCounts(text) {
  const counts = new Map();
  for (const t of tokenize(text)) {
    const f = fold(t);
    counts.set(f, (counts.get(f) || 0) + 1);
  }
  return counts;
}

/** Normalises the index into per-field term counts. Cache the result per isolate. */
export function prepareIndex(index) {
  if (!index || index.v !== SEARCH_INDEX_VERSION || !Array.isArray(index.docs)) {
    throw new Error('Unsupported agent search index');
  }
  return index.docs.map((doc) => ({
    doc,
    title: termCounts(doc.t),
    desc: termCounts(doc.d),
    heads: termCounts(doc.h),
    path: termCounts(doc.p.replace(/[/_-]+/g, ' ')),
    body: termCounts(doc.x),
    titleLc: doc.t.toLowerCase(),
    bodyLc: doc.x.toLowerCase(),
  }));
}

const WEIGHTS = { title: 6, heads: 3, desc: 3, path: 2, body: 1 };

/**
 * Ranks pages for a query. Pure lexical scoring (field-weighted term counts,
 * a bonus when every term matches and when the phrase appears verbatim).
 * @returns {{total: number, results: Array<{doc: object, score: number, matched: number}>}}
 */
export function searchDocs(prepared, query, limit = DEFAULT_LIMIT) {
  const terms = [...new Set(tokenize(query).map(fold))];
  if (terms.length === 0) return { total: 0, results: [] };
  const phrase = String(query || '')
    .toLowerCase()
    .trim();
  const results = [];
  for (const entry of prepared) {
    let score = 0;
    let matched = 0;
    for (const term of terms) {
      let termScore = 0;
      for (const field of Object.keys(WEIGHTS)) {
        const c = entry[field].get(term) || 0;
        if (c) termScore += WEIGHTS[field] * Math.min(c, field === 'body' ? 6 : 3);
      }
      if (termScore > 0) matched++;
      score += termScore;
    }
    if (matched === 0) continue;
    // Pages matching every term outrank pages matching one term many times.
    score *= 0.5 + matched / terms.length;
    if (terms.length > 1 && phrase.length > 3) {
      if (entry.titleLc.includes(phrase)) score += 15;
      else if (entry.bodyLc.includes(phrase)) score += 6;
    }
    results.push({ doc: entry.doc, score, matched });
  }
  results.sort((a, b) => b.score - a.score || a.doc.p.localeCompare(b.doc.p));
  return {
    total: results.length,
    results: results.slice(0, Math.max(1, Math.min(MAX_LIMIT, limit))),
  };
}

export function snippetFor(doc, query) {
  const text = doc.x || '';
  const lc = text.toLowerCase();
  let at = -1;
  for (const term of tokenize(query)) {
    const re = new RegExp(`\\b${fold(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const m = re.exec(lc);
    if (m && (at === -1 || m.index < at)) at = m.index;
  }
  if (at === -1)
    return text.slice(0, SNIPPET_RADIUS * 2).trim() + (text.length > SNIPPET_RADIUS * 2 ? '…' : '');
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(text.length, at + SNIPPET_RADIUS);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

function oneLine(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function renderSearchMarkdown(query, results, { origin = 'https://aivis.biz', total } = {}) {
  const q = oneLine(query);
  const lines = [`# Search results for: ${q}`, ''];
  if (results.length === 0) {
    lines.push(
      `No aivis.biz pages matched "${q}". Try fewer or more general words, or read https://aivis.biz/llms.txt for an overview of the site.`
    );
    return lines.join('\n') + '\n';
  }
  lines.push(
    `${results.length} result${results.length === 1 ? '' : 's'}${
      typeof total === 'number' && total > results.length ? ` of ${total} matching pages` : ''
    } from aivis.biz, most relevant first. Request any result URL with \`Accept: text/markdown\` to get the full page as Markdown.`,
    ''
  );
  results.forEach((r, i) => {
    const url = `${origin}${r.doc.p}`;
    lines.push(`## ${i + 1}. [${oneLine(r.doc.t)}](${url})`, '');
    lines.push(`- URL: ${url}`);
    lines.push(`- Relevance score: ${r.score.toFixed(1)}`);
    lines.push('');
    if (r.doc.d) lines.push(`> ${oneLine(r.doc.d)}`, '');
    const snippet = oneLine(snippetFor(r.doc, query));
    if (snippet && snippet !== oneLine(r.doc.d)) lines.push(snippet, '');
  });
  return lines.join('\n').trimEnd() + '\n';
}

/** YAML front-matter advertising the search endpoint on Markdown responses. */
export function agentFrontMatter(meta = AGENT_SEARCH_META) {
  const q = (s) => JSON.stringify(String(s)); // JSON strings are valid YAML scalars
  return [
    '---',
    'agent:',
    `  instructions: ${q(meta.instructions)}`,
    `  endpoint: ${q(meta.endpoint)}`,
    `  method: ${q(meta.method)}`,
    `  documentation: ${q(meta.documentation)}`,
    '---',
    '',
  ].join('\n');
}

/** Adds the agent: block to a Markdown document, merging into existing front-matter. */
export function withAgentFrontMatter(markdown, meta = AGENT_SEARCH_META) {
  const md = String(markdown || '');
  const fm = agentFrontMatter(meta);
  const existing = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!existing) return fm + '\n' + md;
  if (/^agent:/m.test(existing[1])) return md;
  const inner = fm.replace(/^---\n/, '').replace(/---\n$/, '');
  return `---\n${existing[1]}\n${inner}---\n${md.slice(existing[0].length)}`;
}

/** Parses q/limit from a GET URL or a QUERY request body. Returns {error} on bad input. */
export function parseSearchParams(url, body, contentType) {
  let q = url.searchParams.get('q');
  let limitRaw = url.searchParams.get('limit');
  if ((q === null || q === '') && body) {
    if (/application\/json/i.test(contentType || '')) {
      try {
        const parsed = JSON.parse(body);
        if (parsed && typeof parsed.q === 'string') q = parsed.q;
        if (parsed && parsed.limit !== undefined) limitRaw = String(parsed.limit);
      } catch {
        return { error: 'Request body is not valid JSON. Send {"q": "your query"}.' };
      }
    } else {
      q = body;
    }
  }
  q = oneLine(q || '');
  if (!q) return { error: 'Missing query. Use /.well-known/search?q={query}.' };
  if (q.length > MAX_QUERY_CHARS)
    return { error: `Query is longer than ${MAX_QUERY_CHARS} characters.` };
  let limit = DEFAULT_LIMIT;
  if (limitRaw !== null && limitRaw !== undefined && limitRaw !== '') {
    const n = Number.parseInt(limitRaw, 10);
    if (!Number.isFinite(n) || n < 1) return { error: 'limit must be a positive integer.' };
    limit = Math.min(MAX_LIMIT, n);
  }
  return { q, limit };
}
