import type { EvidencePage, EvidenceCluster } from "./types.js";
import { EVIDENCE_CLUSTER_META } from "./types.js";
import { citationReadinessPages } from "./citationReadiness.js";
import { authoritySignalsPages } from "./authoritySignals.js";
import { aiVisibilityEngineeringPages } from "./aiVisibilityEngineering.js";

export { EVIDENCE_CLUSTER_META };
export type { EvidencePage, EvidenceCluster };

/** All evidence cluster pages across all three pillars (15 total). */
export const ALL_EVIDENCE_PAGES: EvidencePage[] = [
  ...citationReadinessPages,
  ...authoritySignalsPages,
  ...aiVisibilityEngineeringPages,
];

const slugIndex = new Map<string, EvidencePage>();
const clusterIndex = new Map<EvidenceCluster, EvidencePage[]>();

for (const page of ALL_EVIDENCE_PAGES) {
  const key = `${page.cluster}/${page.slug}`;
  slugIndex.set(key, page);

  let list = clusterIndex.get(page.cluster);
  if (!list) {
    list = [];
    clusterIndex.set(page.cluster, list);
  }
  list.push(page);
}

/** Retrieve a single evidence page by cluster + slug. O(1). */
export function getEvidencePageBySlug(
  cluster: EvidenceCluster,
  slug: string,
): EvidencePage | undefined {
  return slugIndex.get(`${cluster}/${slug}`);
}

/** All pages belonging to one cluster, pillar first. */
export function getEvidencePagesByCluster(cluster: EvidenceCluster): EvidencePage[] {
  const pages = clusterIndex.get(cluster) ?? [];
  return [...pages].sort((a, b) => {
    if (a.pillar === "core" && b.pillar !== "core") return -1;
    if (a.pillar !== "core" && b.pillar === "core") return 1;
    return 0;
  });
}

/** All three pillar (core) pages, used for cross-pillar navigation. */
export function getPillarPages(): EvidencePage[] {
  return ALL_EVIDENCE_PAGES.filter((p) => p.pillar === "core");
}
