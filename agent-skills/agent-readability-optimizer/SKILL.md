---
name: agent-readability-optimizer
description: >
  Implements the full agent-readability stack for any website: llms.txt,
  markdown content negotiation (Accept: text/markdown), x-markdown-tokens
  headers, robots.txt AI governance, and Cloudflare Markdown for Agents
  configuration. Generates production-ready implementation code for Next.js,
  React, Cloudflare Workers, and static sites. Use this skill whenever the
  user asks about llms.txt, agent-ready pages, markdown negotiation, making
  their site readable by AI agents or crawlers, isitagentready.com validation,
  or implementing Cloudflare Markdown for Agents. Trigger on "agent ready",
  "llms.txt", "AI crawler", "markdown negotiation", "Accept: text/markdown",
  "x-markdown-tokens", "agent-friendly", or when an AEO audit flags missing
  technical agent signals. Also trigger when the user mentions wanting their
  site to pass isitagentready.com checks.
---

# Agent Readability Optimizer

Implements the complete agent-readability infrastructure stack.

## The three-layer agent stack

```
Layer 1: Discovery     , llms.txt, robots.txt AI directives
Layer 2: Negotiation   , Accept: text/markdown content negotiation
Layer 3: Governance    , x-robots-tag, rate limits, attribution
```

All three layers are needed for a complete AiVIS Cite Ledger Technical Trust score.

## Layer 1: llms.txt

Place at `https://yourdomain.com/llms.txt`. This is the agent equivalent of
robots.txt, it tells AI crawlers what your site is, what's available, and
how to navigate it.

### Template

```
# [Brand Name]

> [One sentence canonical description, entity string]

[Two to three sentences about the product/site, what it does, who it serves.]

## Documentation
- [Page name]: https://yourdomain.com/[slug]/, [one sentence description]
- [Page name]: https://yourdomain.com/[slug]/, [one sentence description]

## API
- [Endpoint name]: https://yourdomain.com/api/[endpoint], [what it returns]

## Optional
- [Trust pages]: https://yourdomain.com/privacy, /terms, /methodology
```

### For AiVIS Cite Ledger specifically

```
# AiVIS Cite Ledger, evidence driven, AI visibility and citation-readiness intelligence system, for any website owner who is ranked but not cited or not ranked at all. .

> AiVIS Cite Ledger is a CITE LEDGER-based AI visibility platform that scores how web
> content is interpreted, trusted, and cited by AI answer engines.

AiVIS Cite Ledger audits pages across ten scoring families (avs-v3) and returns a 0–100 composite
score with BRAG evidence-linked findings. Used by founders, marketers, and
agencies to improve citation readiness across ChatGPT, Perplexity, Gemini,
and Google AI Overviews.

## Core pages
- Home: https://aivis.biz/, Platform overview and free audit entry point
- Methodology: https://aivis.biz/methodology/, Full CITE LEDGER scoring framework
- Pricing: https://aivis.biz/pricing/, Observer (free), Starter, Alignment tiers
- FAQ: https://aivis.biz/faq/, Common questions about AI visibility scoring
- Guide: https://aivis.biz/guide/, How to run audits and interpret results

## Optional
- Privacy: https://aivis.biz/privacy
- Terms: https://aivis.biz/terms
- About: https://aivis.biz/about-aivis
```

## Layer 2: Markdown content negotiation

### Next.js / React implementation

**middleware.js** (root of project):

```js
import { NextResponse } from "next/server";

export function middleware(request) {
  const accept = request.headers.get("accept") || "";
  if (!accept.includes("text/markdown")) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.searchParams.set("_md", "1");
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon|api|.*\\.(?:png|jpg|svg|ico|webp|css|js)).*)",
  ],
};
```

**lib/markdownResponse.js**:

```js
import TurndownService from "turndown";

const td = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});

td.remove(["nav", "footer", "script", "style", "noscript"]);

export function markdownResponse(content, status = 200) {
  const markdown =
    typeof content === "string" && content.startsWith("<")
      ? td.turndown(content)
      : content;

  const tokenCount = Math.round(markdown.length / 4);

  return new Response(markdown, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "x-markdown-tokens": String(tokenCount),
      Vary: "Accept",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
```

### Cloudflare Worker implementation

```js
export default {
  async fetch(request, env) {
    const accept = request.headers.get("Accept") || "";
    if (!accept.includes("text/markdown")) return fetch(request);

    const htmlRes = await fetch(request, { headers: { Accept: "text/html" } });
    const html = await htmlRes.text();
    const markdown = htmlToMarkdown(html);
    const tokenCount = Math.round(markdown.length / 4);

    return new Response(markdown, {
      status: htmlRes.status,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "x-markdown-tokens": String(tokenCount),
        Vary: "Accept",
        "Cache-Control": "public, max-age=3600",
      },
    });
  },
};
```

## Layer 3: robots.txt AI governance

```
User-agent: *
Allow: /

# AI crawlers, explicit permissions
User-agent: GPTBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Claude-Web
Allow: /

User-agent: GoogleOther
Allow: /

# Block AI training data scrapers (optional, your choice)
User-agent: CCBot
Disallow: /

Sitemap: https://yourdomain.com/sitemap.xml
```

## Validation

### isitagentready.com check

```bash
curl -X POST https://isitagentready.com/api/scan \
  -H "Content-Type: application/json" \
  -d '{"url": "https://yourdomain.com"}'
```

Target: `checks.contentAccessibility.markdownNegotiation.status === "pass"`

### Manual header verification

```bash
curl -H "Accept: text/markdown" https://yourdomain.com/ -v 2>&1 \
  | grep -E "content-type|x-markdown-tokens|vary"

# Expected:
# < content-type: text/markdown; charset=utf-8
# < x-markdown-tokens: [number]
# < vary: Accept
```

### llms.txt verification

```bash
curl https://yourdomain.com/llms.txt
# Should return plain text, not HTML
```

## Static .md file recommendation

For high-value pages, publish a manually curated static markdown version:

- Place `methodology.md` in `/public/` → served at `/methodology.md`
- Agents that hard-fetch `.md` extensions find clean content
- Full control over what the markdown version contains
- No conversion artifacts from HTML-to-markdown pipeline

## Common failure modes

| Symptom                                       | Cause                                   | Fix                                               |
| --------------------------------------------- | --------------------------------------- | ------------------------------------------------- |
| CDN returns HTML for markdown requests        | Missing `Vary: Accept` header           | Add Vary header to all markdown responses         |
| Markdown conversion strips important content  | Nav/footer not excluded from conversion | Add `td.remove()` for chrome elements             |
| Token count missing                           | No `x-markdown-tokens` header           | Calculate `markdown.length / 4` and add header    |
| llms.txt returns 404                          | File not in public root                 | Place at `/public/llms.txt` in Next.js            |
| Robots.txt blocks AI crawlers unintentionally | Legacy `Disallow: /` rule               | Add explicit `Allow: /` per bot after global rule |
