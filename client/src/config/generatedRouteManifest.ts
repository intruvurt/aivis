import { AUDIT_DIMENSIONS, AUDIT_USE_CASES } from '../data/sitemapExpansions.js';
import { ALL_KEYWORD_PAGES, CLUSTER_META } from '../data/keywordPages/index.js';
import { ALL_EVIDENCE_PAGES, EVIDENCE_CLUSTER_META } from '../data/evidenceClusters/index.js';

export const GENERATED_ROUTE_FLOOR = 100;

const keywordRoutes = ALL_KEYWORD_PAGES.map((page) => {
  const cluster = CLUSTER_META[page.cluster];
  return `${cluster.basePath}/${page.slug}`;
});

const evidenceRoutes = ALL_EVIDENCE_PAGES.map((page) => {
  const cluster = EVIDENCE_CLUSTER_META[page.cluster];
  return `${cluster.basePath}/${page.slug}`;
});

const auditForRoutes = AUDIT_DIMENSIONS.flatMap((dimension) =>
  AUDIT_USE_CASES.map((useCase) => `/${dimension.slug}-audit-for-${useCase.slug}`),
);

export const GENERATED_ROUTE_MANIFEST = Array.from(
  new Set([...keywordRoutes, ...evidenceRoutes, ...auditForRoutes]),
).sort();

export function assertGeneratedRouteManifestFloor(minimum: number = GENERATED_ROUTE_FLOOR): void {
  if (GENERATED_ROUTE_MANIFEST.length < minimum) {
    throw new Error(
      `[route-manifest] generated route count ${GENERATED_ROUTE_MANIFEST.length} is below required floor ${minimum}`,
    );
  }
}