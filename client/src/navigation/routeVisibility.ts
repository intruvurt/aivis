export type RouteVisibility = 'public' | 'authenticated' | 'admin' | 'internal' | 'disabled';

type InternalRouteRule = { mode: 'exact'; path: string } | { mode: 'prefix'; path: string };

type DisabledRouteRule = { mode: 'exact'; path: string } | { mode: 'prefix'; path: string };

const INTERNAL_ROUTE_RULES: InternalRouteRule[] = [
  { mode: 'prefix', path: '/internal/' },
  { mode: 'prefix', path: '/app/internal/' },
];

const DISABLED_ROUTE_RULES: DisabledRouteRule[] = [
  { mode: 'exact', path: '/drift-agent' },
  { mode: 'exact', path: '/app/drift-agent' },
  // Crawl execution is held until launch sign-off (the page's run button is
  // disabled), so keep it out of navigation instead of showing a dead tool.
  { mode: 'exact', path: '/app/ai-site-crawl' },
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

export function isDisabledRoute(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  return DISABLED_ROUTE_RULES.some((rule) => {
    if (rule.mode === 'exact') {
      return normalized === normalizePath(rule.path);
    }
    return normalized.startsWith(normalizePath(rule.path));
  });
}

export function resolveRouteVisibility(pathname: string): RouteVisibility {
  if (isDisabledRoute(pathname)) return 'disabled';
  if (isInternalRoute(pathname)) return 'internal';
  if (pathname.startsWith('/app/admin')) return 'admin';
  if (pathname.startsWith('/app/')) return 'authenticated';
  return 'public';
}

export function isRouteNavigable(pathname: string): boolean {
  const visibility = resolveRouteVisibility(pathname);
  return visibility !== 'internal' && visibility !== 'disabled';
}
