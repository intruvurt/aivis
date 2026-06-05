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

export async function onRequest(context) {
  const { request, next, env } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') return next();

  if (!wantsMarkdown(request.headers.get('accept'))) return next();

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
    'Vary': 'Accept',
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
    'X-Markdown-Tokens': String(Math.max(1, Math.ceil(markdown.length / TOKEN_CHARS))),
    'X-Content-Type-Options': 'nosniff',
  });

  return new Response(request.method === 'HEAD' ? null : markdown, {
    status: 200,
    headers,
  });
}
