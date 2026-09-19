# Scraping Selectors, Regex & Citation-Testing Tooling Reference
### Mapped to the confirmed `ProgressState.artifacts` shape (`AnalyzePage.tsx`)

Everything below is grounded either against your own already-confirmed code (the `artifacts` object) or against a live search done today — flagged inline where that matters, since two of these areas (search operators, AI bot UA tokens) genuinely change often enough that a training-data answer would be stale. I don't have live access to `aivis.biz`'s rendered DOM, so section A/B are correct-by-construction general patterns to verify against a real `curl`/DevTools capture, not a claim that they've been run against your live markup.

---

## A. HTML DOM extraction — CSS + XPath, mapped field-by-field

**Rule of thumb:** prefer attribute-based selectors (`[rel=]`, `[name=]`, `[property=]`) over positional "copy selector" paths from DevTools (`html > body > div:nth-child(3) > ...`). Positional paths break on any layout change; attribute selectors don't.

| `artifacts` field | CSS selector | XPath | Notes |
|---|---|---|---|
| `title` | `head > title` | `//head/title/text()` | Trim whitespace; some CMSs emit duplicate `<title>` tags — take the first in document order. |
| `metaDescription` | `meta[name="description"]` | `//meta[@name="description"]/@content` | Case-insensitive `name` match recommended (`meta[name="description" i]`) — some CMSs emit `Description`. |
| `canonical` | `link[rel="canonical"]` | `//link[@rel="canonical"]/@href` | Resolve relative hrefs against the fetched URL's origin before comparing — this is exactly the canonical-tag bug flagged earlier in this thread (`index.html` hardcoding `href="https://aivis.biz/"`). |
| `lang` | `html[lang]` | `//html/@lang` | Also check `meta[http-equiv="content-language"]` as a fallback; not all sites set `html[lang]`. |
| robots meta | `meta[name="robots"]` | `//meta[@name="robots"]/@content` | Separate from `robots.txt` — a page can have `index,follow` in `robots.txt` but `noindex` in this meta tag, which overrides for that page. |
| hreflang | `link[rel="alternate"][hreflang]` | `//link[@rel="alternate"][@hreflang]` | Collect all matches, not just first — sites can have many locale variants. |
| OG URL | `meta[property="og:url"]` | `//meta[@property="og:url"]/@content` | Useful cross-check against `canonical` — divergence between the two is itself a finding worth surfacing. |
| structured data blocks | `script[type="application/ld+json"]` | `//script[@type="application/ld+json"]/text()` | Text content is JSON — parse each block independently; a page can have multiple `<script>` blocks (as `index.html` does, with `data-static-schema="true"`). |
| all internal/external links | `a[href]` | `//a/@href` | **Don't regex-parse href values for validity** — construct a `URL` object (`new URL(href, pageUrl)`) and let it throw/normalize. Regex URL validation is a well-known unreliable pattern; use it only on plain-text files (below), never on already-parsed DOM attributes. |
| sitemap reference in HTML | `link[rel="sitemap"]` | `//link[@rel="sitemap"]/@href` | Rare in practice — `robots.txt`'s `Sitemap:` directive (section B) is the reliable source; this is a secondary check only. |

```js
// Structured data extraction, walking @graph — matches the confirmed
// structuredData.{itemCount, schemaTypes, hasOrganization, hasWebSite, hasWebPage, hasFAQPage} shape
function extractStructuredData(doc) {
  const blocks = [...doc.querySelectorAll('script[type="application/ld+json"]')];
  const items = [];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block.textContent);
      const graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      items.push(...graph);
    } catch {
      // malformed JSON-LD is itself a finding — log it, don't silently skip
    }
  }
  const schemaTypes = [...new Set(items.flatMap(i => [].concat(i['@type'] || [])))];
  return {
    itemCount: items.length,
    schemaTypes,
    hasOrganization: schemaTypes.includes('Organization'),
    hasWebSite: schemaTypes.includes('WebSite'),
    hasWebPage: schemaTypes.includes('WebPage'),
    hasFAQPage: schemaTypes.includes('FAQPage'),
  };
}
```

---

## B. Plain-text file extraction — `robots.txt`, `sitemap.xml`, `llms.txt`

These are **not HTML DOM** — CSS/XPath don't apply. This is the single most common mistake in scraping code that claims to handle these three files with "the same selectors": they need line-based/regex or real XML parsing instead.

### `robots.txt` — must be block-aware, not a flat grep

A naive `/Disallow:\s*(.+)/g` global match will attribute every `Disallow` line in the file to every user-agent, which is wrong — `robots.txt` is structured in per-agent blocks, and a rule only applies to the block it's declared under (plus the wildcard `*` block as fallback).

```js
function parseRobotsTxt(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean);
  const blocks = {}; // { 'gptbot': { allow: [], disallow: [] }, '*': {...} }
  let currentAgents = [];

  for (const line of lines) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, directive, value] = m;
    const key = directive.toLowerCase();

    if (key === 'user-agent') {
      // A run of consecutive User-agent lines all share the following rules
      const ua = value.toLowerCase();
      if (!blocks[ua]) blocks[ua] = { allow: [], disallow: [] };
      currentAgents = currentAgents.length && lines[lines.indexOf(line) - 1]?.toLowerCase().startsWith('user-agent')
        ? [...currentAgents, ua]
        : [ua];
      continue;
    }
    if (key === 'allow' && currentAgents.length) {
      currentAgents.forEach(ua => blocks[ua].allow.push(value));
    }
    if (key === 'disallow' && currentAgents.length) {
      currentAgents.forEach(ua => blocks[ua].disallow.push(value));
    }
  }

  const sitemapUrls = [...text.matchAll(/^Sitemap:\s*(\S+)/gim)].map(m => m[1]);
  return { blocks, sitemapUrls };
}

// Resolve which of a target UA list are actually allowed on a given path,
// respecting most-specific-block-wins per the robots.txt spec.
function isAllowedFor(userAgentToken, path, parsed) {
  const specific = parsed.blocks[userAgentToken.toLowerCase()];
  const wildcard = parsed.blocks['*'];
  const rules = specific || wildcard;
  if (!rules) return true; // no matching block at all = allowed by default
  const longestMatch = (list) =>
    list.filter(rule => path.startsWith(rule)).sort((a, b) => b.length - a.length)[0];
  const disallowMatch = longestMatch(rules.disallow.filter(Boolean));
  const allowMatch = longestMatch(rules.allow);
  if (!disallowMatch) return true;
  return !!allowMatch && allowMatch.length >= disallowMatch.length;
}
```

### `sitemap.xml` — regex only as a fallback; prefer a real XML parser

`<loc>` extraction via regex works for simple flat sitemaps but breaks on CDATA sections, namespaced sitemap-index files, and nested `<sitemap>` references:

```js
// Fallback regex — fine for a quick candidateCount estimate, not authoritative
const locMatches = [...xmlText.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1]);

// Correct approach — real XML parsing, and check for a sitemap-index vs urlset root
const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
const isIndex = doc.documentElement.tagName === 'sitemapindex';
const locs = [...doc.getElementsByTagName('loc')].map(n => n.textContent.trim());
// if isIndex, each loc is itself a sitemap URL to fetch and recurse into —
// this recursion depth is exactly what selectedCount/selectedPaths should be sampling from
```

### `llms.txt` — Markdown section parsing

```js
function parseLlmsTxt(text) {
  const titleMatch = /^#\s+(.+)$/m.exec(text);
  const descMatch = /^>\s*(.+)$/m.exec(text); // llms.txt spec convention: blockquote right after title
  const sections = [...text.matchAll(/^##\s+(.+)$/gm)].map(m => m[1].trim());
  const lower = text.toLowerCase();
  return {
    title: titleMatch?.[1]?.trim(),
    description: descMatch?.[1]?.trim(),
    sectionCount: sections.length,
    sections,
    hasEntityInfo: /\b(organization|entity|about|company)\b/.test(lower),
    hasCanonicalPages: /\[.+\]\(https?:\/\//.test(text), // markdown links present
    hasQA: /\b(faq|q&a|questions)\b/.test(lower),
  };
}
```

---

## C. AI crawler user-agent reference (verified current as of today)

This changes often enough that I checked it live rather than relying on memory — worth re-verifying against each operator's published docs periodically, since these get added to over time.

| Token | Operator | Role | robots.txt compliance |
|---|---|---|---|
| `GPTBot` | OpenAI | Training | Honors robots.txt |
| `OAI-SearchBot` | OpenAI | Search/citation index — this is the one that actually matters for ChatGPT search citations, not `GPTBot` | Honors robots.txt |
| `ChatGPT-User` | OpenAI | Live user-triggered fetch | Partial — user-agent fetches are less consistently governed by robots.txt across vendors |
| `ClaudeBot` | Anthropic | Training | Honors robots.txt |
| `Claude-SearchBot` | Anthropic | Search quality/citation surfacing | Honors robots.txt |
| `Claude-User` | Anthropic | Live user-triggered fetch | Partial |
| `PerplexityBot` | Perplexity | Search/citation | Documented as compliant, but independently reported (Cloudflare, 2025) to fall back to an undeclared browser-like UA if blocked — don't treat a clean `robots.txt` block as a guaranteed block |
| `Google-Extended` | Google | Not a real crawler — a robots.txt-only signal gating Gemini/Vertex AI training use of your content. Blocking it does **not** affect normal Google Search indexing. | N/A (signal, not a fetcher) |
| `GoogleOther` | Google | Experimental/AI Overviews-related crawling | Honors robots.txt |
| `Applebot-Extended` | Apple | Signal gating Apple Intelligence training use | N/A (signal) |
| `meta-externalagent` | Meta | Training/retrieval | Partial |
| `Amazonbot` | Amazon | Alexa/AI services | Honors robots.txt |
| `Bytespider` | ByteDance | Training | Historically reported as aggressive/inconsistent compliance |
| `CCBot` | Common Crawl | Training corpus (many downstream models train on this corpus indirectly) | Honors robots.txt |

```js
const AI_BOT_TOKENS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot',
  'Google-Extended', 'GoogleOther',
  'Applebot-Extended',
  'meta-externalagent',
  'Amazonbot', 'Bytespider', 'CCBot',
];

// Populates the confirmed robots.aiBotsAllowed: string[] field
function computeAiBotsAllowed(parsedRobots) {
  return AI_BOT_TOKENS.filter(token => isAllowedFor(token, '/', parsedRobots));
}
```

---

## D. The tool stack you listed — current status and where each actually fits

**Playwright** — render layer only. Run this *before* section A's selectors for any client-side-rendered target (the exact gap already flagged in this thread re: Railway's `INSTALL_PLAYWRIGHT` default). Fetch raw HTML first for the fast/cheap path; fall back to Playwright rendering only when a completeness check (e.g., near-empty `<body>` text) indicates CSR.

**Cloudflare Browser Rendering** — a real, current Cloudflare Workers product: managed headless Chrome, invoked via a Workers Binding, no server/container to run yourself. Useful as a second rendering path independent of your own Playwright infra (redundancy if `queue-worker`'s Playwright install is ever the bottleneck flagged earlier), or for edge-adjacent quick renders:
```js
export default {
  async fetch(request, env) {
    const browser = await env.MYBROWSER.launch();
    const page = await browser.newPage();
    await page.goto(targetUrl);
    const html = await page.content();
    await browser.close();
    return new Response(html);
  },
};
```

**Geekflare** — confirmed today as a real, current API platform (not just a review blog, which is the more common association): offers a Meta Scraping API (title/description/OG/schema.org extraction — directly overlaps section A), a Lighthouse API (Core Web Vitals, SEO, accessibility, PWA audit categories — directly overlaps the `Renderability & Page Speed` scoring family already confirmed in your `index.html` JSON-LD), a Redirect Checker API, broken-link checking, screenshot capture, and DNS/security scanning. Worth evaluating as a managed fallback for the `security` and `pageChecks` artifact fields rather than building/maintaining that surface entirely in-house — but confirm current pricing/rate limits against your actual audit volume before treating it as a dependency.

**You.com Search API** — a real product: a search API built for LLM/RAG consumption (returns structured, citation-ready results rather than raw SERP HTML). Useful as a **cheap pre-check** — "does this domain currently surface at all for queries related to its own brand/category" — before spending the OpenRouter budget on a full multi-model probe. Not a substitute for the actual model-citation test (checking whether ChatGPT/Claude/Perplexity/Google AI *cite* the page in a generated answer) — that requires the real model calls this thread's Phase 3 investigation is about, since search-index presence and generative-citation behavior are measurably different things.

**SERP API** (a licensed provider — SerpApi, Serper, or similar; don't scrape Google's SERP HTML directly) — this is what should back the `probeResults[].webResults` structure already visible in `mapExistenceToEngineReport` from the `AnswerPresencePage.tsx` file reviewed earlier. Direct scraping of Google/Bing SERP HTML without a licensed API violates both engines' terms of service and gets rate-limited/CAPTCHA'd quickly at any real volume — the licensed-API approach isn't just safer, it's the only approach that scales reliably.

**Google Search Console — user-facing OAuth** — this is a real, distinct category from scraping: it requires the *site owner's own authenticated consent*, not a crawl. Current API is Search Console API v1 (successor to the older Webmasters API). Relevant scopes and endpoints:
```
Scope:    https://www.googleapis.com/auth/webmasters.readonly
Endpoints:
  searchanalytics.query   — clicks/impressions/CTR/position by query & page
  sitemaps.list           — submitted sitemaps and their processing status
  urlInspection.index.inspect — live indexing status for a specific URL
```
OAuth flow is standard authorization-code: redirect the user to Google's consent screen, exchange the code server-side for access+refresh tokens, store the refresh token scoped to that user's workspace (never client-side), and re-authenticate the `searchanalytics.query` calls per property. This is the one data source in this list that gives you *ground truth* Google Search behavior for a domain the user actually owns — genuinely different in kind from every scraping/API approach above, which only observes public-facing signals.

**Deterministic search operators — verified current, not assumed:**

Still reliable in 2026: `site:`, `filetype:`/`ext:`, `intitle:`/`allintitle:`, `inurl:`/`allinurl:`, `intext:`/`allintext:`, `"exact phrase"`, `-exclusion`, `OR`/`|`, `after:`/`before:` (date range).

Confirmed dead — don't build logic around these: `cache:` (removed early 2024), `related:` (removed mid-2023), `link:` (gone since 2017), `+` (gone earlier still), `~` synonym operator, `info:`.

Useful combined queries for citation-readiness checks specifically:
```
"exact brand phrase" -site:yourdomain.com          → third-party mentions feeding retrieval/training corpora
site:yourdomain.com filetype:pdf                    → indexed PDF assets AI crawlers may cite separately from HTML
intitle:"yourdomain" -site:yourdomain.com           → who else is talking about you, unprompted
site:yourdomain.com after:2026-01-01                → freshness signal on newly indexed pages
```
Run these through a licensed SERP API, not raw automated Google queries — same ToS reasoning as above, and it's the only way to run this reliably at any real volume without getting blocked mid-audit.

---

## E. Before wiring any of this in

None of section A/B has been run against `aivis.biz`'s actual live markup — verify with one real `curl -s https://aivis.biz/ | grep -A2 'application/ld+json'` and one real `curl -s https://aivis.biz/robots.txt` before trusting these against production. If any of these fields already exist in the codebase in a different shape than assumed here, that's exactly the kind of drift the reconciliation ledger from the earlier directive is meant to catch — worth checking whether an extraction module already exists (search for `robots.txt`, `application/ld+json`, or `llms.txt` string literals in the server source) before writing a new one that duplicates it.
