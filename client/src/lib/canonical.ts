export const BASE_URL = 'https://aivis.biz';

const REMOVE_PARAMS = ['section', 'tag', 'search', 'utm_source', 'utm_medium', 'utm_campaign'];

export function normalizeCanonicalUrl(input?: string): string {
  const base = BASE_URL;
  // Use URL(input, base) so both relative paths and full URLs parse correctly
  const url = input ? new URL(input, base) : new URL('/', base);

  // enforce apex host + https
  url.hostname = 'aivis.biz';
  url.protocol = 'https:';

  // remove known tracking/state params
  for (const p of REMOVE_PARAMS) url.searchParams.delete(p);

  // remove any remaining blank params
  for (const key of Array.from(url.searchParams.keys())) {
    if (!url.searchParams.get(key)) url.searchParams.delete(key);
  }

  // normalize pathname: collapse multiple slashes and preserve the served
  // trailing-slash form for non-root routes so canonical targets do not 308
  // redirect when Cloudflare serves /route/ from /route/index.html.
  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  if (!url.pathname) url.pathname = '/';
  // Files (last segment has an extension, e.g. the white paper PDF) must not
  // get a trailing slash: "/file.pdf/" is a 404.
  const lastSegment = url.pathname.split('/').pop() || '';
  const looksLikeFile = /\.[a-z0-9]{2,5}$/i.test(lastSegment);
  if (url.pathname !== '/' && !url.pathname.endsWith('/') && !looksLikeFile) {
    url.pathname += '/';
  }

  // strip hash/fragments for canonical
  url.hash = '';

  return url.toString();
}

export function buildCanonicalUrl(path?: string): string {
  // Keep a stable shim for callers that pass either full URLs or paths
  if (!path) return normalizeCanonicalUrl('/');
  // If path looks like a full URL (starts with http), normalize it directly
  if (/^https?:\/\//i.test(path)) return normalizeCanonicalUrl(path);
  // Ensure leading slash
  const p = path === '/' ? '/' : `/${String(path).replace(/^\/+/, '').replace(/\/+$/, '')}`;
  return normalizeCanonicalUrl(p);
}
