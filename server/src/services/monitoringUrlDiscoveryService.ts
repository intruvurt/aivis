type AnchorRef = {
  href?: string;
  context?: string;
  text?: string;
};

type ScrapeLikeData = {
  links?: { internalAnchors?: AnchorRef[] };
  sitemap?: { sitemapUrls?: string[] };
};

const HIGH_INTENT_PATH_RE = /\/about(\/|$)|\/company(\/|$)|\/team(\/|$)|\/pricing(\/|$)|\/plans(\/|$)|\/docs(\/|$)|\/documentation(\/|$)|\/guides?(\/|$)|\/help(\/|$)|\/api(\/|$)|\/developers?(\/|$)|\/reference(\/|$)|\/contact(\/|$)|\/support(\/|$)|\/features?(\/|$)|\/product(\/|$)|\/solutions?(\/|$)|\/privacy(\/|$)|\/terms(\/|$)|\/legal(\/|$)/;

function normalizeSameHostAbsoluteUrl(raw: string, baseUrl: string, host: string): string | null {
  try {
    const resolved = new URL(raw, baseUrl);
    if (resolved.hostname.toLowerCase() !== host) return null;
    return resolved.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function discoverHighIntentMonitoringUrlsFromCandidates(
  candidateUrls: string[],
  baseUrl: string,
): string[] {
  let host = '';
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return [];
  }

  const discovered = new Set<string>();
  for (const candidate of candidateUrls) {
    const normalized = normalizeSameHostAbsoluteUrl(String(candidate || '').trim(), baseUrl, host);
    if (!normalized) continue;
    if (!HIGH_INTENT_PATH_RE.test(normalized.toLowerCase())) continue;
    discovered.add(normalized);
  }

  return Array.from(discovered).slice(0, 25);
}

export function discoverHighIntentMonitoringUrlsFromScrape(
  scrapeData: ScrapeLikeData | null | undefined,
  baseUrl: string,
): string[] {
  if (!scrapeData) return [];

  const candidates: string[] = [];
  for (const anchor of scrapeData.links?.internalAnchors || []) {
    const href = String(anchor?.href || '').trim();
    if (href) candidates.push(href);
  }

  for (const sitemapUrl of scrapeData.sitemap?.sitemapUrls || []) {
    const v = String(sitemapUrl || '').trim();
    if (v) candidates.push(v);
  }

  return discoverHighIntentMonitoringUrlsFromCandidates(candidates, baseUrl);
}
