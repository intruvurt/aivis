export const EXTENSION_API_ROUTES = {
  session: '/api/extension/session',
  pageSnapshot: '/api/extension/page-snapshot',
  startAudit: '/api/extension/start-audit',
  watchUrl: '/api/extension/watch-url',
  watchlist: '/api/extension/watchlist',
} as const;

export interface ExtensionPageSignals {
  url: string;
  title?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  h1Count?: number;
  schemaCount?: number;
  linkCount?: number;
}
