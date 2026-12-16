// Markdown for Agents — Cloudflare Pages Function (content negotiation).
//
// aivis.biz is a static Cloudflare Pages site, so it cannot branch on the
// `Accept` request header on its own. This middleware runs on every request and,
// when an agent asks for `Accept: text/markdown`, returns the prebuilt Markdown
// rendering of the requested route (written next to each index.html as index.md
// by scripts/prerender-routes.mjs) with `Content-Type: text/markdown`. Browsers
// and anything that doesn't request markdown get the normal HTML response
// unchanged.
//
// Ref: https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/

const TOKEN_CHARS = 4; // rough chars-per-token estimate for X-Markdown-Tokens

function wantsMarkdown(accept) {
  if (!accept) return false;
  // Honor an explicit text/markdown in the Accept header. We intentionally do
  // not require it to be the single highest-q value — agents commonly send
  // `text/markdown, text/html;q=0.9` and still expect markdown.
  return /(^|,)\s*text\/markdown\b/i.test(accept);
}

// Map a request path to its prebuilt markdown asset path.
//   "/"            -> "/index.md"
//   "/pricing"     -> "/pricing/index.md"
//   "/pricing/"    -> "/pricing/index.md"
function markdownAssetPath(pathname) {
  const clean = pathname.replace(/\/+$/, '');
  return clean === '' ? '/index.md' : `${clean}/index.md`;
}

// ── Per-report link previews ────────────────────────────────────────────────
// Shared audit pages (/audits/:ref, /reports/public/:ref, /entity/:e/audit/:ref)
// are SPA routes, so link-preview crawlers (Reddit, X, LinkedIn, Slack, Discord,
// iMessage…) only ever saw the homepage's generic title. For crawler requests we
// look the report up on the API and rewrite the title/description meta tags so
// the preview reads "appscout.co scored 33/100…". Humans get the page unchanged.
const API_ORIGIN = 'https://api.aivis.biz';
const PREVIEW_BOT_RE =
  /bot\b|crawl|spider|slurp|facebookexternalhit|facebot|embedly|preview|slack|discord|whatsapp|telegram|skype|linkedin|reddit|pinterest|tumblr|mastodon|bluesky|vkshare|quora|outbrain|nuzzel|bitly|iframely|google-?inspectiontool|applebot/i;

function reportRefFromPath(pathname) {
  const m =
    pathname.match(/^\/audits\/([^/]+)\/?$/) ||
    pathname.match(/^\/reports\/public\/([^/]+)\/?$/) ||
    pathname.match(/^\/entity\/[^/]+\/audit\/([^/]+)\/?$/);
  if (!m) return null;
  const ref = decodeURIComponent(m[1]);
  return /^[A-Za-z0-9._~-]{1,600}$/.test(ref) ? ref : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function fetchReportSummary(ref) {
  const path = UUID_RE.test(ref)
    ? `/api/public/audits/id/${encodeURIComponent(ref)}`
    : `/api/public/audits/${encodeURIComponent(ref)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${API_ORIGIN}${path}`, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = await res.json();
    const score = Math.round(Number(body?.visibility_score));
    if (!Number.isFinite(score)) return null;
    let host = String(body?.url || '');
    try {
      host = new URL(/^https?:\/\//i.test(host) ? host : `https://${host}`).hostname.replace(
        /^www\./,
        ''
      );
    } catch {
      /* keep raw */
    }
    if (!host) return null;
    return { host, score: Math.max(0, Math.min(100, score)) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function previewText({ host, score }) {
  const band =
    score >= 80 ? 'strong' : score >= 65 ? 'good' : score >= 50 ? 'moderate' : 'needs work';
  return {
    title: `${host} scored ${score}/100 for AI citation readiness | AiVIS`,
    description: `AiVIS audited ${host}: ${score}/100 (${band}). See which on-page signals AI answer engines use to pick sources, and what ${host} is missing.`,
  };
}

class SetAttr {
  constructor(attr, value) {
    this.attr = attr;
    this.value = value;
  }
  element(el) {
    el.setAttribute(this.attr, this.value);
  }
}

class SetText {
  constructor(value) {
    this.value = value;
  }
  element(el) {
    el.setInnerContent(this.value);
  }
}

async function withReportPreview(request, next) {
  const url = new URL(request.url);
  const ref = reportRefFromPath(url.pathname);
  const response = await next();
  if (!ref) return response;
  if (!PREVIEW_BOT_RE.test(request.headers.get('user-agent') || '')) return response;
  if (!String(response.headers.get('content-type') || '').includes('text/html')) return response;

  const summary = await fetchReportSummary(ref);
  if (!summary) return response;
  const { title, description } = previewText(summary);
  const canonical = `${url.origin}${url.pathname}`;

  return new HTMLRewriter()
    .on('title', new SetText(title))
    .on('meta[name="description"]', new SetAttr('content', description))
    .on('meta[property="og:title"]', new SetAttr('content', title))
    .on('meta[property="og:description"]', new SetAttr('content', description))
    .on('meta[property="og:url"]', new SetAttr('content', canonical))
    .on('meta[property="og:type"]', new SetAttr('content', 'article'))
    .on('meta[name="twitter:title"]', new SetAttr('content', title))
    .on('meta[name="twitter:description"]', new SetAttr('content', description))
    .on('link[rel="canonical"]', new SetAttr('href', canonical))
    .transform(response);
}

export async function onRequest(context) {
  const { request, next, env } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') return next();

  if (!wantsMarkdown(request.headers.get('accept'))) return withReportPreview(request, next);

  const url = new URL(request.url);
  const { pathname } = url;

  // Well-known resources (agent directories, JWKS, etc.) are served verbatim.
  if (pathname.startsWith('/.well-known/')) return next();

  // Only page routes are negotiable. Anything with a real file extension
  // (assets, .txt, .xml, .json, .md itself) is served as-is.
  if (/\.[a-z0-9]+$/i.test(pathname) && !/\.html?$/i.test(pathname)) {
    return next();
  }

  const assetUrl = new URL(markdownAssetPath(pathname.replace(/\.html?$/i, '')), url.origin);

  let assetRes;
  try {
    // env.ASSETS serves static files directly without re-entering this
    // middleware, so there is no risk of a request loop.
    assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
  } catch {
    return next();
  }

  // No markdown variant for this route -> serve the normal HTML response.
  if (!assetRes || !assetRes.ok) return next();

  const markdown = await assetRes.text();

  const headers = new Headers({
    'Content-Type': 'text/markdown; charset=utf-8',
    Vary: 'Accept',
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
    'X-Markdown-Tokens': String(Math.max(1, Math.ceil(markdown.length / TOKEN_CHARS))),
    'X-Content-Type-Options': 'nosniff',
  });

  return new Response(request.method === 'HEAD' ? null : markdown, {
    status: 200,
    headers,
  });
}
