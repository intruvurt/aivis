export const BASE_URL = 'https://aivis.biz';

const REMOVE_PARAMS = [
    'section',
    'tag',
    'search',
    'utm_source',
    'utm_medium',
    'utm_campaign',
];

export function normalizeCanonicalUrl(input?: string): string {
    const base = BASE_URL;
    // Ensure we have an absolute URL to parse
    const maybe = input && !input.startsWith('http') ? `${base}${input}` : input || base;
    const url = new URL(maybe, base);

    // enforce apex host + https
    url.hostname = 'aivis.biz';
    url.protocol = 'https:';

    // remove known tracking/state params
    for (const p of REMOVE_PARAMS) url.searchParams.delete(p);

    // remove any remaining blank params
    for (const key of Array.from(url.searchParams.keys())) {
        if (!url.searchParams.get(key)) url.searchParams.delete(key);
    }

    // normalize pathname: collapse multiple slashes, trim trailing slash
    url.pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/g, '');
    if (!url.pathname) url.pathname = '/';

    // For canonical form prefer no trailing slash for non-root
    if (url.pathname !== '/' && url.pathname.endsWith('/')) {
        url.pathname = url.pathname.replace(/\/+$/g, '');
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
