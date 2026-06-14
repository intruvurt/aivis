// server/src/services/duckDuckGoSearch.ts
// DDG removed. Stub retained for backward-compatibility with any stale imports.

import type { WebSearchPresenceResult } from '@shared/types.js';

/** @deprecated DDG removed. Returns empty result. Use webSearch.ts instead. */
export async function checkDDGPresence(
  _query: string,
  _brandName: string,
  _targetUrl: string,
  _competitorUrls: string[] = []
): Promise<WebSearchPresenceResult> {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'ddg_instant',
  };
}
