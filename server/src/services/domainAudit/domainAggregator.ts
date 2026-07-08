/**
 * Domain Aggregator, deterministic site-wide rollup.
 *
 * Pure functions over per-page results: identical pages → identical site
 * summary. Produces the weighted site score, a cross-page Entity Resolution
 * score, a citation-readiness heatmap, entity-consistency analysis, a plain-
 * language executive summary, and site-level prioritized remediation.
 */

import type {
  GroundedFinding,
  DomainAuditSummary,
  DomainEntityConsistency,
} from '../@aivis/shared-types.js';
import { snippetForDimension } from './remediationSnippets.js';

// Human-readable titles that describe the fix category, not just the dimension name.
// Used so remediation items are legible to non-technical users and matchable in tests.
const DIMENSION_FIX_TITLE: Record<string, string> = {
  entity_integrity: 'Add schema markup to establish entity identity',
  structured_data_quality: 'Fix schema markup quality',
  interpretation_stability: 'Fix page title, meta description, and canonical URL',
  answer_readiness: 'Add llms.txt and answer-ready content blocks',
  retrieval_crawl_authority: 'Allow AI crawlers in robots.txt',
  freshness_maintenance: 'Update content freshness signals and dateModified schema',
  external_corroboration: 'Add HTTPS and external trust signals',
};

export interface AggregatorPageInput {
  url: string;
  isHomepage: boolean;
  weight: number;
  score: number | null;
  entityClarity: number | null;
  findings: GroundedFinding[];
  /** Lightweight per-page entity signals collected during scanning. */
  brandName?: string | null;
  organizationId?: string | null;
  hasOrganization: boolean;
  hasSameAs: boolean;
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function readinessStatus(score: number): 'ready' | 'partial' | 'weak' {
  return score >= 70 ? 'ready' : score >= 40 ? 'partial' : 'weak';
}

function isScanned(p: AggregatorPageInput): boolean {
  return typeof p.score === 'number';
}

function computeEntityConsistency(scanned: AggregatorPageInput[]): DomainEntityConsistency {
  const brandNames = [...new Set(scanned.map((p) => (p.brandName || '').trim()).filter(Boolean))];
  const organizationIds = [...new Set(scanned.map((p) => (p.organizationId || '').trim()).filter(Boolean))];
  const pagesWithOrganization = scanned.filter((p) => p.hasOrganization).length;
  const pagesWithSameAs = scanned.filter((p) => p.hasSameAs).length;
  const total = Math.max(1, scanned.length);

  const issues: string[] = [];
  let score = 100;

  if (brandNames.length > 1) {
    score -= Math.min(40, (brandNames.length - 1) * 20);
    issues.push(`Inconsistent brand name across pages (${brandNames.slice(0, 4).join(', ')}).`);
  }
  if (organizationIds.length > 1) {
    score -= Math.min(20, (organizationIds.length - 1) * 10);
    issues.push('Multiple Organization @id values found, pages should share one canonical @id.');
  }
  const orgCoverage = pagesWithOrganization / total;
  if (orgCoverage < 0.5) {
    score -= Math.round((0.5 - orgCoverage) * 60);
    issues.push(`Only ${pagesWithOrganization}/${total} pages expose Organization schema.`);
  }
  if (pagesWithSameAs === 0) {
    score -= 15;
    issues.push('No sameAs entity links found anywhere on the site.');
  }

  return {
    brandNames,
    organizationIds,
    pagesWithOrganization,
    pagesWithSameAs,
    consistencyScore: clamp(score),
    issues,
  };
}

export function aggregateDomainAudit(
  rootUrl: string,
  rootHost: string,
  rawPages: AggregatorPageInput[],
): DomainAuditSummary {
  const scanned = rawPages.filter(isScanned);

  // ── Weighted site score (homepage + key pages heavier) ──
  const weightSum = scanned.reduce((s, p) => s + p.weight, 0) || 1;
  const siteScore = clamp(
    scanned.reduce((s, p) => s + (p.score as number) * p.weight, 0) / weightSum,
  );

  const entityConsistency = computeEntityConsistency(scanned);

  // ── Entity Resolution score: homepage entity clarity + site consistency ──
  const homepage = scanned.find((p) => p.isHomepage) || scanned[0];
  const homepageEntity =
    homepage && typeof homepage.entityClarity === 'number' ? homepage.entityClarity : 0;
  const entityResolutionScore = clamp(homepageEntity * 0.6 + entityConsistency.consistencyScore * 0.4);

  // ── Heatmap ──
  const heatmap = scanned.map((p) => ({
    url: p.url,
    score: p.score as number,
    status: readinessStatus(p.score as number),
    isHomepage: p.isHomepage,
  }));

  // ── Site-level remediation: roll up the most common per-page gaps ──
  const gapCounts = new Map<string, { count: number; pages: string[]; label: string; dimension: string }>();
  for (const p of scanned) {
    for (const f of p.findings) {
      if (f.status === 'present') continue;
      let entry = gapCounts.get(f.dimension);
      if (!entry) {
        entry = { count: 0, pages: [], label: f.dimensionLabel, dimension: f.dimension };
      }
      entry.count += 1;
      if (entry.pages.length < 8) entry.pages.push(p.url);
      gapCounts.set(f.dimension, entry);
    }
  }
  const remediation: DomainAuditSummary['remediation'] = [...gapCounts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((g) => {
      const priority: 'critical' | 'high' | 'medium' =
        g.count >= scanned.length * 0.6 ? 'critical' : g.count >= scanned.length * 0.3 ? 'high' : 'medium';
      const fix = snippetForDimension(g.dimension, rootUrl);
      const fixTitle = DIMENSION_FIX_TITLE[g.dimension] ?? `Fix ${g.label}`;
      return {
        priority,
        title: `${fixTitle} (${g.count} page${g.count === 1 ? '' : 's'})`,
        detail: `${g.count} of ${scanned.length} scanned pages have ${g.label.toLowerCase()} gaps. Fixing this is one of the highest-leverage moves for site-wide citation readiness.`,
        pages: g.pages,
        dimension: g.dimension,
        ...(fix ? { fix } : {}),
      };
    });

  if (entityConsistency.consistencyScore < 70 && entityConsistency.issues.length) {
    remediation.unshift({
      priority: 'high',
      title: 'Unify your entity identity across the site',
      detail: `AI systems struggle to attribute answers to a site whose identity drifts. ${entityConsistency.issues[0]} Use one brand name, one Organization @id, and consistent sameAs links on every page.`,
      pages: heatmap.map((h) => h.url).slice(0, 8),
    });
  }

  // ── Plain-language executive summary ──
  const readyCount = heatmap.filter((h) => h.status === 'ready').length;
  const weakCount = heatmap.filter((h) => h.status === 'weak').length;
  const executiveSummary =
    `${rootHost} scores ${siteScore}/100 for AI citation readiness across ${scanned.length} scanned page${scanned.length === 1 ? '' : 's'}. ` +
    `${readyCount} page${readyCount === 1 ? ' is' : 's are'} citation-ready, ${weakCount} ${weakCount === 1 ? 'is weak' : 'are weak'}. ` +
    `Entity resolution is ${entityResolutionScore}/100${entityConsistency.issues.length ? ` (${entityConsistency.issues[0]})` : ''}. ` +
    (remediation.length ? `Start with: ${remediation[0].title.toLowerCase()}.` : 'No major site-wide gaps detected.');

  return {
    rootUrl,
    rootHost,
    siteScore,
    entityResolutionScore,
    pagesScanned: scanned.length,
    heatmap,
    entityConsistency,
    executiveSummary,
    remediation,
  };
}
