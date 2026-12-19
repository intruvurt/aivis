// Agent discovery: Search for Agents, auth.md, ARD ai-catalog.json, Poppy.
// Guards the public discovery files and the Pages middleware search endpoint.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const clientRoot = path.resolve(__dirname, '..', '..');

// Plain-JS modules shared with the Pages Function and the prerender script live
// outside src/, so load them by absolute URL (keeps them out of the tsc project).
const loadJs = (rel: string): Promise<any> =>
  import(/* @vite-ignore */ pathToFileURL(path.join(clientRoot, rel)).href);
const lib = await loadJs('scripts/lib/agent-search.mjs');
const { onRequest } = await loadJs('functions/_middleware.js');
const {
  buildSearchIndex,
  prepareIndex,
  searchDocs,
  renderSearchMarkdown,
  parseSearchParams,
  withAgentFrontMatter,
  AGENT_SEARCH_META,
  SEARCH_INDEX_PATH,
} = lib;
const pub = (p: string) => path.join(clientRoot, 'public', p);
const readJson = (p: string) => JSON.parse(fs.readFileSync(pub(p), 'utf8'));

const PAGES = [
  {
    path: '/',
    title: 'AiVIS | AI citation readiness audits',
    description: 'Audit how AI answer engines read and cite your site.',
    markdown: '# AiVIS\n\nAiVIS audits AI visibility.\n\n## Pricing\n\nPlans start free.',
  },
  {
    path: '/methodology/',
    title: 'Methodology',
    description: 'How AiVIS scores citation readiness.',
    markdown:
      '# Methodology\n\nCitation readiness is scored across ten families including schema and entity clarity.\n\n## BRAG evidence\n\nEvery finding links to evidence.',
  },
  {
    path: '/blog/llms-txt/',
    title: 'What is llms.txt?',
    description: 'A guide to the llms.txt file.',
    markdown:
      '# What is llms.txt?\n\nThe llms.txt file tells language models what your site is about.',
  },
];

function prepared() {
  return prepareIndex(buildSearchIndex(PAGES, '2026-12-16T00:00:00.000Z'));
}

describe('agent search library', () => {
  it('ranks title and heading matches first and folds plurals', () => {
    const { total, results } = searchDocs(prepared(), 'citations methodology');
    expect(total).toBeGreaterThan(0);
    expect(results[0].doc.p).toBe('/methodology/');
  });

  it('returns nothing for stopword-only or unmatched queries', () => {
    expect(searchDocs(prepared(), 'the of and').results).toEqual([]);
    expect(searchDocs(prepared(), 'zzzqqq').total).toBe(0);
  });

  it('caps results at the limit', () => {
    const { results } = searchDocs(prepared(), 'aivis llms citation', 1);
    expect(results).toHaveLength(1);
  });

  it('renders markdown that starts with the scanner heading', () => {
    const { total, results } = searchDocs(prepared(), 'llms.txt');
    const md = renderSearchMarkdown('llms.txt', results, { origin: 'https://aivis.biz', total });
    expect(md.startsWith('# Search results for: llms.txt\n')).toBe(true);
    expect(md).toContain('https://aivis.biz/blog/llms-txt/');
    const empty = renderSearchMarkdown('nothing here', [], {});
    expect(empty.startsWith('# Search results for: nothing here')).toBe(true);
  });

  it('validates query parameters', () => {
    const u = (s: string) => new URL(`https://aivis.biz/.well-known/search${s}`);
    expect(parseSearchParams(u('?q=schema'), '', null)).toEqual({ q: 'schema', limit: 10 });
    expect(parseSearchParams(u('?q=schema&limit=50'), '', null)).toEqual({
      q: 'schema',
      limit: 20,
    });
    expect(parseSearchParams(u(''), '', null).error).toBeTruthy();
    expect(parseSearchParams(u('?q=x&limit=-1'), '', null).error).toBeTruthy();
    expect(parseSearchParams(u('?q=' + 'a'.repeat(201)), '', null).error).toBeTruthy();
    expect(parseSearchParams(u(''), '{"q":"pricing"}', 'application/json')).toEqual({
      q: 'pricing',
      limit: 10,
    });
    expect(parseSearchParams(u(''), 'pricing plans', 'text/plain').q).toBe('pricing plans');
    expect(parseSearchParams(u(''), '{bad', 'application/json').error).toBeTruthy();
  });

  it('adds an agent: front-matter block, merging into existing front-matter', () => {
    const plain = withAgentFrontMatter('# Title\n');
    expect(plain.startsWith('---\nagent:\n')).toBe(true);
    expect(plain).toContain(`  endpoint: "${AGENT_SEARCH_META.endpoint}"`);
    expect(plain).toContain('  method: "GET"');
    expect(plain).toContain('# Title');
    const merged = withAgentFrontMatter('---\ntitle: x\n---\n# Body\n');
    expect(merged.match(/^---$/gm)).toHaveLength(2);
    expect(merged).toContain('title: x\nagent:\n');
    expect(withAgentFrontMatter(merged)).toBe(merged);
  });
});

describe('Pages middleware: /.well-known/search', () => {
  const index = buildSearchIndex(PAGES);
  const env = {
    ASSETS: {
      fetch: async (req: Request) => {
        const p = new URL(req.url).pathname;
        if (p === SEARCH_INDEX_PATH) return new Response(JSON.stringify(index), { status: 200 });
        if (p === '/methodology/index.md') return new Response('# Methodology\n\nBody.\n');
        return new Response('not found', { status: 404 });
      },
    },
  };
  const call = (url: string, init: RequestInit = {}) =>
    onRequest({
      request: new Request(url, init),
      env,
      next: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }),
    });

  it('serves markdown results with Accept-Query', async () => {
    const res: Response = await call('https://aivis.biz/.well-known/search?q=methodology');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/markdown/);
    expect(res.headers.get('accept-query')).toBeTruthy();
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.text();
    expect(body.startsWith('# Search results for: methodology')).toBe(true);
    expect(body).toContain('https://aivis.biz/methodology/');
  });

  it('answers a missing query with a 400 markdown error, not HTML', async () => {
    const res: Response = await call('https://aivis.biz/.well-known/search');
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toMatch(/^text\/markdown/);
  });

  it('rejects POST with 405', async () => {
    const res: Response = await call('https://aivis.biz/.well-known/search?q=x', {
      method: 'POST',
      body: 'x',
    });
    expect(res.status).toBe(405);
  });

  it('adds agent front-matter to Markdown for Agents responses', async () => {
    const res: Response = await call('https://aivis.biz/methodology/', {
      headers: { accept: 'text/markdown' },
    });
    const body = await res.text();
    expect(body.startsWith('---\nagent:\n')).toBe(true);
    expect(body).toContain('# Methodology');
  });
});

describe('public agent discovery files', () => {
  it('advertises the search endpoint in HTML heads', () => {
    for (const file of [
      'index.html',
      'scripts/templates/methodology-static.html',
      'scripts/templates/pricing-static.html',
    ]) {
      const html = fs.readFileSync(path.join(clientRoot, file), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      for (const name of ['endpoint', 'instructions', 'method', 'documentation']) {
        expect(head, `${file} agent:${name}`).toContain(`name="agent:${name}"`);
      }
      expect(head).toContain('content="https://aivis.biz/.well-known/search?q={query}"');
    }
  });

  it('auth.md is markdown with an auth.md H1 and claims no agent self-registration', () => {
    const md = fs.readFileSync(pub('auth.md'), 'utf8');
    expect(md.split('\n')[0]).toMatch(/^# .*auth\.md/i);
    expect(md).not.toContain('auth.aivis.biz');
    expect(md).toMatch(/does not support agent self-registration/);
  });

  it('_redirects does not send /auth.md to the SPA shell', () => {
    const rules = fs
      .readFileSync(pub('_redirects'), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split(/\s+/)[0]);
    const matches = (pattern: string, p: string) =>
      new RegExp(
        '^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'
      ).test(p);
    for (const p of ['/auth.md', '/.well-known/ai-catalog.json', '/.well-known/poppy.json']) {
      expect(
        rules.filter((r) => matches(r, p)),
        p
      ).toEqual([]);
    }
    expect(rules.some((r) => matches(r, '/auth'))).toBe(true);
  });

  it('PRM names the api.aivis.biz issuer, and no static AS metadata contradicts it', () => {
    const prm = readJson('.well-known/oauth-protected-resource');
    expect(prm.resource).toBe('https://aivis.biz');
    expect(prm.authorization_servers).toEqual(['https://api.aivis.biz']);
    expect(prm.bearer_methods_supported).toContain('header');
    expect(prm.scopes_supported.length).toBeGreaterThan(0);
    expect(fs.existsSync(pub('.well-known/oauth-authorization-server'))).toBe(false);
  });

  it('ai-catalog.json follows the ARD / ai-catalog shape', () => {
    const cat = readJson('.well-known/ai-catalog.json');
    expect(typeof cat.specVersion).toBe('string');
    expect(cat.host.displayName).toBeTruthy();
    expect(cat.host.identifier).toBeTruthy();
    expect(cat.entries.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const e of cat.entries) {
      expect(e.identifier).toMatch(/^urn:air:aivis\.biz:[a-z0-9-]+:[a-z0-9-]+$/);
      expect(ids.has(e.identifier)).toBe(false);
      ids.add(e.identifier);
      expect(e.displayName).toBeTruthy();
      expect(e.type).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/);
      expect(('url' in e ? 1 : 0) + ('data' in e ? 1 : 0)).toBe(1);
      expect(e.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(e.representativeQueries.length).toBeLessThanOrEqual(5);
    }
  });

  it('poppy.json is a website-only declaration for aivis.biz', () => {
    const poppy = readJson('.well-known/poppy.json');
    expect(poppy.protocol_version).toBe('0.1');
    expect(poppy.organization).toMatchObject({ name: 'AiVIS', domain: 'aivis.biz' });
    expect(poppy.web).toEqual({});
    // No agent/apis without a real Poppy issuer behind them.
    expect(poppy.agent).toBeUndefined();
    expect(poppy.apis).toBeUndefined();
  });

  it('_headers serves the new files with the right content types', () => {
    // Normalize CRLF so the check also passes on Windows checkouts (core.autocrlf).
    const headers = fs.readFileSync(pub('_headers'), 'utf8').replace(/\r\n/g, '\n');
    expect(headers).toMatch(/\/auth\.md\n\s+Content-Type: text\/markdown/);
    expect(headers).toMatch(/\/\.well-known\/ai-catalog\.json\n\s+Content-Type: application\/json/);
    expect(headers).toMatch(/\/\.well-known\/poppy\.json\n\s+Content-Type: application\/json/);
    expect(headers).toMatch(/\/\.well-known\/\*\n\s+Access-Control-Allow-Origin: \*/);
  });
});
