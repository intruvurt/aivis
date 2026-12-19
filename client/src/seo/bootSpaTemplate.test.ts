// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// The helper is a plain ESM build script outside tsconfig's include, so load it by URL.
const LIB_PATH = path.resolve(__dirname, '..', '..', 'scripts', 'lib', 'boot-spa-template.mjs');
const { bootSpaOverTemplate, extractAppAssetTags, scopeCss } = (await import(
  /* @vite-ignore */ pathToFileURL(LIB_PATH).href
)) as {
  bootSpaOverTemplate: (template: string, base: string) => string;
  extractAppAssetTags: (base: string) => string[];
  scopeCss: (css: string) => string;
};

const BASE = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/react-vendor-x.js">
<link rel="stylesheet" crossorigin href="/assets/index-y.css">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>
</head><body><div id="root"></div></body></html>`;

const TEMPLATE = `<!doctype html><html><head><title>Pricing</title>
<style>
:root { --bg: #fff; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); }
nav a, h1 { color: #111; }
@media (max-width: 600px) { table { display: block; } }
@keyframes spin { from { opacity: 0; } to { opacity: 1; } }
</style>
</head><body><nav><a href="/">Home</a></nav><main><h1>Pricing</h1></main></body></html>`;

describe('extractAppAssetTags', () => {
  it('returns only the built app script, preloads and stylesheet', () => {
    const tags = extractAppAssetTags(BASE);
    expect(tags).toHaveLength(3);
    expect(tags[0]).toContain('/assets/index-abc.js');
    expect(tags.join('')).not.toContain('googletagmanager');
  });

  it('fails loudly when dist/index.html has no app script', () => {
    expect(() => extractAppAssetTags('<html><head></head></html>')).toThrow(/no app module script/);
    expect(() => extractAppAssetTags('')).toThrow(/non-empty/);
  });
});

describe('scopeCss', () => {
  it('scopes plain, root, body and media rules and leaves keyframes alone', () => {
    const css = scopeCss(':root{--a:1} body{margin:0} nav a, h1{color:red} @media (x){table{display:block}} @keyframes k{from{opacity:0}}');
    expect(css).toContain('.prerender-static {--a:1}');
    expect(css).toContain('.prerender-static {margin:0}');
    expect(css).toContain('.prerender-static nav a, .prerender-static h1 {color:red}');
    expect(css).toContain('.prerender-static table {display:block}');
    expect(css).toContain('@keyframes k{from{opacity:0}}');
    expect(css).not.toMatch(/(^|\})\s*body\s*\{/);
  });
});

describe('bootSpaOverTemplate', () => {
  it('adds the app tags, wraps the body in #root and keeps crawler content', () => {
    const html = bootSpaOverTemplate(TEMPLATE, BASE);
    expect(html).toContain('<script type="module" crossorigin src="/assets/index-abc.js"></script>');
    expect(html).toMatch(/<div id="root"><div class="prerender-static">\s*<nav>[\s\S]*<h1>Pricing<\/h1>[\s\S]*<\/div><\/div>/);
    expect(html).not.toMatch(/\n\s*body \{/);
    expect(html.indexOf('/assets/index-abc.js')).toBeLessThan(html.indexOf('</head>'));
  });

  it('is idempotent', () => {
    const once = bootSpaOverTemplate(TEMPLATE, BASE);
    const twice = bootSpaOverTemplate(once, BASE);
    expect(twice.match(/id="root"/g)).toHaveLength(1);
    expect(twice.match(/index-abc\.js/g)).toHaveLength(1);
  });

  it('rejects input that is not an HTML document', () => {
    expect(() => bootSpaOverTemplate('<p>no head</p>', BASE)).toThrow(/<\/head>/);
  });

  it('works on the real pricing and methodology templates', () => {
    for (const name of ['pricing-static.html', 'methodology-static.html']) {
      const tpl = fs.readFileSync(path.resolve(__dirname, '..', '..', 'scripts', 'templates', name), 'utf8');
      const html = bootSpaOverTemplate(tpl, BASE);
      expect(html).toContain('<div id="root"><div class="prerender-static">');
      expect(html).toContain('/assets/index-abc.js');
      // No unscoped global rules that would restyle the app after it mounts.
      const styles = (html.match(/<style>([\s\S]*?)<\/style>/g) || []).join('\n');
      expect(styles).not.toMatch(/^\s*(?:\*|:root|(?:body|html|nav|table|th|td|h1|h2|a)\b)[^{]*\{/m);
    }
  });
});
