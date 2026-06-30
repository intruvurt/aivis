export const BASE_URL = 'https://aivis.biz';

export function buildCanonicalUrl(path?: string): string {
    const normalizedPath = !path || path === '/' ? '/' : `/${path.replace(/^\/++|\/++$/g, '')}`;

    if (normalizedPath === '/') {
        return `${BASE_URL}/`;
    }

    if (/\.[a-z0-9]{2,5}$/i.test(normalizedPath)) {
        return `${BASE_URL}${normalizedPath}`;
    }

    return `${BASE_URL}${normalizedPath}/`;
}
