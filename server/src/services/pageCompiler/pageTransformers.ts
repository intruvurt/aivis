import type { CompiledPage, PageSpec } from './types.js';

function trimSlash(path: string): string {
  return path.replace(/\/+$/, '') || '/';
}

function sanitizeSlug(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96);
}

function slugFromLink(link: string): string {
  const clean = trimSlash(String(link || ''));
  const parts = clean.split('/').filter(Boolean);
  return sanitizeSlug(parts[parts.length - 1] || '');
}

export function normalizePageSpecs(specs: PageSpec[]): PageSpec[] {
  const used = new Set<string>();

  return specs.map((spec) => {
    const baseSlug = sanitizeSlug(spec.slug || spec.title);
    let finalSlug = baseSlug || 'generated-page';
    let suffix = 2;
    while (used.has(finalSlug)) {
      finalSlug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    used.add(finalSlug);

    return {
      ...spec,
      slug: finalSlug,
      internalLinks: [],
    };
  });
}

export function buildPageSpecInternalLinks(specs: PageSpec[]): PageSpec[] {
  const byEntity = new Map<string, PageSpec[]>();
  for (const spec of specs) {
    const list = byEntity.get(spec.entityKey) || [];
    list.push(spec);
    byEntity.set(spec.entityKey, list);
  }

  return specs.map((spec) => {
    const related = (byEntity.get(spec.entityKey) || [])
      .filter((candidate) => candidate.slug !== spec.slug)
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 3)
      .map((candidate) => `/diagnostic-pages/${candidate.slug}`);

    const links = Array.from(new Set([
      `/diagnostic-pages/${spec.slug}`,
      ...related,
      '/diagnostic-pages/citation-collapse-points',
      '/diagnostic-pages/prompt-query-routing',
    ])).filter((link) => !link.endsWith(`/${spec.slug}`));

    return {
      ...spec,
      internalLinks: links.slice(0, 4),
    };
  });
}

export function mergeCompiledPageInternalLinks(
  compiledPages: CompiledPage[],
  specById: Map<string, PageSpec>,
): CompiledPage[] {
  return compiledPages.map((page) => {
    const spec = specById.get(page.pageSpecId);
    const merged = Array.from(new Set([...(spec?.internalLinks || []), ...page.internalLinks]));
    return {
      ...page,
      internalLinks: merged.slice(0, 6),
    };
  });
}

export function derivePageGraphEdges(
  pages: Array<{ id: string; slug: string; internalLinks?: string[] }>,
): Array<{ fromPageBuildId: string; toPageBuildId: string; reason: string }> {
  const bySlug = new Map<string, string>();
  for (const page of pages) {
    bySlug.set(sanitizeSlug(page.slug), String(page.id));
  }

  const edges = new Map<string, { fromPageBuildId: string; toPageBuildId: string; reason: string }>();

  for (const page of pages) {
    const fromPageBuildId = String(page.id);
    const links = Array.isArray(page.internalLinks) ? page.internalLinks : [];
    for (const link of links) {
      const targetSlug = slugFromLink(link);
      if (!targetSlug) continue;
      const toPageBuildId = bySlug.get(targetSlug);
      if (!toPageBuildId || toPageBuildId === fromPageBuildId) continue;

      const key = `${fromPageBuildId}:${toPageBuildId}`;
      if (!edges.has(key)) {
        edges.set(key, {
          fromPageBuildId,
          toPageBuildId,
          reason: 'internal_link_reference',
        });
      }
    }
  }

  return Array.from(edges.values());
}
