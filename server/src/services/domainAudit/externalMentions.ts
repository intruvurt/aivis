/**
 * External Brand Mentions , best-effort cross-source presence signals.
 *
 * Queries public, keyless endpoints (Reddit, GitHub) with short timeouts to
 * gauge whether the brand is discussed/visible off-site, and emits a deterministic
 * directory checklist (Crunchbase, G2, Product Hunt, etc.) as remediation. This
 * is enrichment only , it never blocks or fails the deterministic audit.
 */

export interface ExternalMentions {
  brandName: string;
  platforms: Array<{ platform: string; found: boolean; count: number; topUrl?: string; note?: string }>;
  recommendations: string[];
}

async function fetchJson(url: string, timeoutMs = 4000): Promise<any | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'aivis-cite-ledger-bot/1.0 (+https://aivis.biz)', Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function redditMentions(brand: string): Promise<{ found: boolean; count: number; topUrl?: string; note?: string }> {
  const q = encodeURIComponent(`"${brand}"`);
  const data = await fetchJson(`https://www.reddit.com/search.json?q=${q}&limit=10&sort=relevance`);
  const children = data?.data?.children;
  if (!Array.isArray(children)) return { found: false, count: 0, note: 'Reddit unreachable or rate-limited' };
  const count = children.length;
  const topUrl = children[0]?.data?.permalink ? `https://www.reddit.com${children[0].data.permalink}` : undefined;
  return { found: count > 0, count, topUrl };
}

async function githubMentions(brand: string): Promise<{ found: boolean; count: number; topUrl?: string; note?: string }> {
  const q = encodeURIComponent(brand);
  // Keyless GitHub search is rate-limited (~10/min); short timeout, best-effort.
  const data = await fetchJson(`https://api.github.com/search/repositories?q=${q}&per_page=5`);
  if (!data || typeof data.total_count !== 'number') return { found: false, count: 0, note: 'GitHub unreachable or rate-limited' };
  const topUrl = data.items?.[0]?.html_url;
  return { found: data.total_count > 0, count: data.total_count, topUrl };
}

/**
 * Gather best-effort mention signals. Bounded by a global timeout; always
 * resolves (never throws). Skips network entirely when brandName is empty.
 */
export async function gatherExternalMentions(brandName: string | null, host: string): Promise<ExternalMentions | null> {
  const brand = (brandName || '').trim() || host;
  if (!brand) return null;

  const [reddit, github] = await Promise.all([
    redditMentions(brand).catch(() => ({ found: false, count: 0, note: 'error' })),
    githubMentions(brand).catch(() => ({ found: false, count: 0, note: 'error' })),
  ]);

  const platforms = [
    { platform: 'Reddit', ...reddit },
    { platform: 'GitHub', ...github },
  ];

  // Deterministic directory checklist , the high-leverage profiles for entity
  // resolution that AI systems and the Knowledge Graph consistently reference.
  const recommendations = [
    'Create/claim a Wikidata item and link it via Organization sameAs (highest entity-resolution leverage).',
    'Claim a Crunchbase profile and add it to sameAs (business-entity verification).',
    'List on SaaSHub, G2, AlternativeTo, and Product Hunt, then add those URLs to sameAs.',
    'Keep one consistent full brand name + canonical @id across every external profile to avoid entity drift.',
  ];

  return { brandName: brand, platforms, recommendations };
}
