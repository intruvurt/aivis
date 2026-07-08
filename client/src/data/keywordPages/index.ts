import type { KeywordPage, KeywordCluster } from "./types.js";
import { CLUSTER_META } from "./types.js";
import { platformPages } from "./platforms.js";
import { problemPages } from "./problems.js";
import { problemExtendedPages } from "./problemsExtended.js";
import { signalPages } from "./signals.js";
import { industryPages } from "./industries.js";
import { comparePages } from "./compare.js";
import { problemRawPages } from "./problemsRaw.js";

/** Every keyword page across all clusters (145 total). */
export const ALL_KEYWORD_PAGES: KeywordPage[] = [
  ...platformPages,
  ...problemPages,
  ...problemExtendedPages,
  ...problemRawPages,
  ...signalPages,
  ...industryPages,
  ...comparePages,
];

const slugIndex = new Map<string, KeywordPage>();
const clusterIndex = new Map<KeywordCluster, KeywordPage[]>();
const duplicateRouteKeys = new Set<string>();

for (const page of ALL_KEYWORD_PAGES) {
  const key = `${page.cluster}/${page.slug}`;
  if (slugIndex.has(key)) {
    duplicateRouteKeys.add(key);
    continue;
  }
  slugIndex.set(key, page);

  let list = clusterIndex.get(page.cluster);
  if (!list) {
    list = [];
    clusterIndex.set(page.cluster, list);
  }
  list.push(page);
}

if (duplicateRouteKeys.size > 0) {
  throw new Error(
    `[keyword-pages] duplicate cluster/slug entries detected: ${Array.from(duplicateRouteKeys)
      .slice(0, 12)
      .join(', ')}`,
  );
}

/** Retrieve a single page by cluster + slug.  O(1). */
export function getPageBySlug(
  cluster: KeywordCluster,
  slug: string,
): KeywordPage | undefined {
  return slugIndex.get(`${cluster}/${slug}`);
}

/** All pages belonging to one cluster. */
export function getPagesByCluster(cluster: KeywordCluster): KeywordPage[] {
  return clusterIndex.get(cluster) ?? [];
}

/** Flat list of every slug string (no cluster prefix). */
export function getAllSlugs(): string[] {
  return ALL_KEYWORD_PAGES.map((p) => p.slug);
}

/**
 * Build deterministic related links for stronger internal crawl graph coverage.
 */
export function getRecommendedInternalLinks(page: KeywordPage, limit: number = 6): KeywordPage['internalLinks'] {
  const clusterPages = getPagesByCluster(page.cluster).filter((candidate) => candidate.slug !== page.slug);
  const authored = Array.isArray(page.internalLinks) ? page.internalLinks : [];
  const used = new Set(authored.map((link) => link.to));
  const enriched = [...authored];

  for (const candidate of clusterPages) {
    if (enriched.length >= limit) break;
    const meta = CLUSTER_META[candidate.cluster];
    const to = `${meta.basePath}/${candidate.slug}`;
    if (used.has(to)) continue;

    const relatesByKeyword =
      candidate.primaryKeyword.includes(page.primaryKeyword) ||
      candidate.secondaryKeyword.includes(page.secondaryKeyword) ||
      page.primaryKeyword.includes(candidate.primaryKeyword);

    if (!relatesByKeyword && enriched.length >= Math.max(3, Math.floor(limit / 2))) continue;

    enriched.push({ label: candidate.title, to });
    used.add(to);
  }

  const clusterHub = CLUSTER_META[page.cluster].basePath;
  if (!used.has(clusterHub) && enriched.length < limit) {
    enriched.push({ label: `${CLUSTER_META[page.cluster].label} Hub`, to: clusterHub });
  }

  return enriched.slice(0, limit);
}

/** Re-export helpers the template needs. */
export { CLUSTER_META };
export type { KeywordPage, KeywordCluster };
