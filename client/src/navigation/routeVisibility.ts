export type RouteVisibility = 'public' | 'authenticated' | 'admin' | 'internal';

type InternalRouteRule =
    | { mode: 'exact'; path: string }
    | { mode: 'prefix'; path: string };

const INTERNAL_ROUTE_RULES: InternalRouteRule[] = [
    { mode: 'exact', path: '/drift-agent' },
    { mode: 'exact', path: '/app/drift-agent' },
    { mode: 'prefix', path: '/internal/' },
    { mode: 'prefix', path: '/app/internal/' },
];

function normalizePath(pathname: string): string {
    const clean = String(pathname || '/').trim();
    if (!clean) return '/';
    if (clean === '/') return '/';
    return clean.replace(/\/+$/, '');
}

export function isInternalRoute(pathname: string): boolean {
    const normalized = normalizePath(pathname);
    return INTERNAL_ROUTE_RULES.some((rule) => {
        if (rule.mode === 'exact') {
            return normalized === normalizePath(rule.path);
        }
        return normalized.startsWith(normalizePath(rule.path));
    });
}

export function resolveRouteVisibility(pathname: string): RouteVisibility {
    if (isInternalRoute(pathname)) return 'internal';
    if (pathname.startsWith('/app/admin')) return 'admin';
    if (pathname.startsWith('/app/')) return 'authenticated';
    return 'public';
}
