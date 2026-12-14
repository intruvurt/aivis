export type SurfaceVisibility = 'public' | 'private' | 'admin';

export interface SurfaceRouteMeta {
  path: string;
  visibility: SurfaceVisibility;
  canonicalPath?: string;
  isReportShare?: boolean;
  isBenchmark?: boolean;
  requiresWhyThisMatters?: boolean;
}

export const SURFACE_ROUTE_REGISTRY: SurfaceRouteMeta[] = [
  { path: '/', visibility: 'public', canonicalPath: '/' },
  { path: '/pricing', visibility: 'public', canonicalPath: '/pricing' },
  { path: '/guide', visibility: 'public', canonicalPath: '/guide' },
  { path: '/blog', visibility: 'public', canonicalPath: '/blog', requiresWhyThisMatters: true },
  {
    path: '/api-docs',
    visibility: 'public',
    canonicalPath: '/api-docs',
    requiresWhyThisMatters: true,
  },
  { path: '/integrations', visibility: 'public', canonicalPath: '/integrations' },
  { path: '/benchmarks', visibility: 'public', canonicalPath: '/benchmarks', isBenchmark: true },
  {
    path: '/report/:slug',
    visibility: 'public',
    canonicalPath: '/report/:slug',
    isReportShare: true,
  },
  {
    path: '/share/:slug',
    visibility: 'public',
    canonicalPath: '/share/:slug',
    isReportShare: true,
  },
  { path: '/app/analyze', visibility: 'private', canonicalPath: '/app/analyze' },
  { path: '/app/reports', visibility: 'private', canonicalPath: '/app/reports' },
  { path: '/app/diagnostics', visibility: 'private', canonicalPath: '/app/diagnostics' },
  { path: '/admin', visibility: 'admin', canonicalPath: '/admin' },
  { path: '/admin/runtime', visibility: 'admin', canonicalPath: '/admin/runtime' },
  { path: '/admin/scoring', visibility: 'admin', canonicalPath: '/admin/scoring' },
];

export const SURFACE_VISIBILITY_BY_PATH = new Map(
  SURFACE_ROUTE_REGISTRY.map((route) => [route.path, route.visibility] as const)
);
