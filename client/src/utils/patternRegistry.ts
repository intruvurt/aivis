import { siteHostOf } from './siteScope.js';

/**
 * Pattern Registry, built from the user's own audit rows.
 *
 * Two layers (owner decision, 18 Dec):
 *   - site: patterns observed on audits of the picked site only. This is the
 *     layer recommendations for that site should come from.
 *   - global: patterns across all of the user's sites. These are cross-site
 *     observations, not findings verified for any one site, and every pattern
 *     keeps the sites it was seen on (provenance).
 *
 * Grouping, ranking and the "recurring" rule are unchanged from before; this
 * only changes which audits feed a layer and records where each came from.
 */

export interface PatternAuditRow {
  id?: string;
  url?: string;
  site_id?: string | null;
  visibility_score?: number;
  seo_diagnostics?: Record<string, { status?: 'pass' | 'warn' | 'fail' }>;
  recommendations?: Array<{
    title?: string;
    description?: string;
    implementation?: string;
    category?: string;
  }>;
}

export type PatternCategory = 'schema' | 'content' | 'entity' | 'mandatory_seo';
export type RegistryScope = 'site' | 'global';

export interface RegistryPattern {
  id: string;
  label: string;
  category: PatternCategory;
  observedCount: number;
  impactScore: number;
  status: 'recurring' | 'emerging';
  /** Hosts of the audits this pattern was seen on, most observations first. */
  sourceSites: string[];
}

export function normalizePatternCategory(raw?: string): PatternCategory {
  const v = (raw || '').toLowerCase();
  if (v.includes('schema') || v.includes('json-ld')) return 'schema';
  if (v.includes('entity') || v.includes('brand')) return 'entity';
  if (v.includes('seo') || v.includes('wcag') || v.includes('robots') || v.includes('canonical'))
    return 'mandatory_seo';
  return 'content';
}

interface Acc extends Omit<RegistryPattern, 'status' | 'sourceSites'> {
  sources: Map<string, number>;
}

export function buildPatternRegistry(audits: PatternAuditRow[]): RegistryPattern[] {
  const map = new Map<string, Acc>();

  const observe = (
    id: string,
    label: string,
    category: PatternCategory,
    weight: number,
    host: string
  ) => {
    let entry = map.get(id);
    if (!entry) {
      entry = { id, label, category, observedCount: 0, impactScore: 0, sources: new Map() };
      map.set(id, entry);
    }
    entry.observedCount += 1;
    entry.impactScore += weight;
    const key = host || 'unknown site';
    entry.sources.set(key, (entry.sources.get(key) || 0) + 1);
  };

  audits.forEach((audit) => {
    const host = siteHostOf(audit.url);
    const recs = Array.isArray(audit.recommendations) ? audit.recommendations : [];
    recs.forEach((rec, idx) => {
      const label = (rec.title || rec.description || `Pattern ${idx + 1}`).trim();
      if (!label) return;
      const weight =
        typeof audit.visibility_score === 'number'
          ? Math.max(1, Math.round((100 - audit.visibility_score) / 10))
          : 1;
      observe(
        label.toLowerCase(),
        label,
        normalizePatternCategory(rec.category || rec.implementation || rec.title),
        weight,
        host
      );
    });

    const seo = audit.seo_diagnostics;
    if (seo && typeof seo === 'object') {
      Object.entries(seo).forEach(([check, value]) => {
        if (value?.status !== 'fail') return;
        const label = `Mandatory SEO: ${check.replace(/_/g, ' ')}`;
        observe(label.toLowerCase(), label, 'mandatory_seo', 2, host);
      });
    }
  });

  return [...map.values()]
    .map(({ sources, ...item }) => ({
      ...item,
      status: item.observedCount >= 3 ? ('recurring' as const) : ('emerging' as const),
      sourceSites: [...sources.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h),
    }))
    .sort((a, b) => b.impactScore - a.impactScore);
}

/** Short provenance text for a row, e.g. "example.com" or "example.com +2 sites". */
export function formatSourceSites(sites: string[]): string {
  if (sites.length === 0) return 'unknown site';
  if (sites.length === 1) return sites[0];
  const rest = sites.length - 1;
  return `${sites[0]} +${rest} site${rest === 1 ? '' : 's'}`;
}
