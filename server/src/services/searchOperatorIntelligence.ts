export interface OperatorSiteFilters {
  includeOnlySite?: string;
  excludeSites?: string[];
  ownDomain?: string;
  includeOwnDomain?: boolean;
}

export interface BrandMentionOperatorQueryOptions {
  brand: string;
  domain?: string;
  exactPhrase?: string;
  additionalTerms?: string[];
  includeHandles?: boolean;
  includeUnlinkedMentions?: boolean;
  includeContentTypeSlices?: boolean;
  requiredIndustryTerms?: string[];
  disambiguationExcludeTerms?: string[];
  aroundTerms?: string[];
  aroundDistance?: number;
  afterDate?: string;
  siteFilters?: OperatorSiteFilters;
}

export interface CompetitorOperatorQueryOptions {
  brand: string;
  category: string;
  ownDomain?: string;
  competitorDomains?: string[];
  competitorNames?: string[];
  afterDate?: string;
}

function normalizeSite(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*/, '')
    .replace(/[^a-z0-9._-]/g, '');
}

function sanitizePhrase(value: string): string {
  return String(value || '')
    .replace(/["']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function appendSiteFilters(base: string, filters?: OperatorSiteFilters): string {
  if (!filters) return base;
  const parts: string[] = [base];

  const includeOnly = filters.includeOnlySite ? normalizeSite(filters.includeOnlySite) : '';
  if (includeOnly) {
    parts.push(`site:${includeOnly}`);
  } else if (filters.ownDomain && !filters.includeOwnDomain) {
    const own = normalizeSite(filters.ownDomain);
    if (own) parts.push(`-site:${own}`);
  }

  const excludes = Array.isArray(filters.excludeSites) ? filters.excludeSites : [];
  for (const site of excludes.slice(0, 8)) {
    const safe = normalizeSite(site);
    if (safe) parts.push(`-site:${safe}`);
  }

  return parts.join(' ');
}

function normalizeDate(date: string | undefined): string {
  if (!date) return '';
  const trimmed = String(date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '';
  return trimmed;
}

export function buildBrandMentionOperatorQueries(opts: BrandMentionOperatorQueryOptions): string[] {
  const brand = sanitizePhrase(opts.brand);
  if (!brand) return [];

  const exactPhrase = sanitizePhrase(opts.exactPhrase || brand) || brand;
  const additionalTerms = (opts.additionalTerms || [])
    .map(sanitizePhrase)
    .filter(Boolean)
    .slice(0, 6);

  const requiredIndustryTerms = (opts.requiredIndustryTerms || [])
    .map(sanitizePhrase)
    .filter(Boolean)
    .slice(0, 4);

  const disambiguationExcludeTerms = (opts.disambiguationExcludeTerms || [])
    .map(sanitizePhrase)
    .filter(Boolean)
    .slice(0, 6);

  const aroundTerms = (opts.aroundTerms || [])
    .map(sanitizePhrase)
    .filter(Boolean)
    .slice(0, 3);

  const aroundDistance = Number.isFinite(opts.aroundDistance) ? Math.max(1, Math.min(12, Number(opts.aroundDistance))) : 5;
  const after = normalizeDate(opts.afterDate);

  const baseExact = `"${exactPhrase}"`;
  const variants: string[] = [
    baseExact,
    ...additionalTerms.map((term) => `"${term}"`),
  ];

  const exactMatchQuery = variants.length > 1 ? variants.join(' OR ') : variants[0];

  const queries: string[] = [];
  queries.push(exactMatchQuery);

  if (opts.includeUnlinkedMentions !== false) {
    const own = normalizeSite(opts.domain || opts.siteFilters?.ownDomain || '');
    queries.push(`${baseExact}${own ? ` -link:${own} -site:${own}` : ''}`.trim());
  }

  if (opts.includeHandles !== false) {
    const compact = brand.replace(/\s+/g, '');
    queries.push(`"@${compact}" OR "#${compact}" OR "${brand} review"`);
  }

  if (opts.includeContentTypeSlices !== false) {
    queries.push(`${baseExact} filetype:pdf`);
    queries.push(`${baseExact} inurl:blog`);
    queries.push(`${baseExact} intitle:review`);
  }

  if (requiredIndustryTerms.length > 0) {
    const must = requiredIndustryTerms.length === 1
      ? `"${requiredIndustryTerms[0]}"`
      : `(${requiredIndustryTerms.map((term) => `"${term}"`).join(' OR ')})`;
    queries.push(`${baseExact} ${must}`);
  }

  if (aroundTerms.length > 0) {
    const prox = aroundTerms.length === 1
      ? `"${aroundTerms[0]}"`
      : `(${aroundTerms.map((term) => `"${term}"`).join(' OR ')})`;
    queries.push(`${baseExact} AROUND(${aroundDistance}) ${prox}`);
  }

  if (disambiguationExcludeTerms.length > 0) {
    const disambiguated = `${baseExact} ${disambiguationExcludeTerms.map((term) => `-${term}`).join(' ')}`;
    queries.push(disambiguated.trim());
  }

  if (after) {
    queries.push(`${baseExact} after:${after}`);
  }

  return Array.from(new Set(queries.map((q) => appendSiteFilters(q, opts.siteFilters).trim()).filter(Boolean)));
}

export function buildCompetitorMonitoringOperatorQueries(opts: CompetitorOperatorQueryOptions): string[] {
  const brand = sanitizePhrase(opts.brand);
  const category = sanitizePhrase(opts.category);
  if (!brand || !category) return [];

  const competitorNames = (opts.competitorNames || []).map(sanitizePhrase).filter(Boolean).slice(0, 2);
  const competitorDomains = (opts.competitorDomains || []).map(normalizeSite).filter(Boolean).slice(0, 4);
  const ownDomain = normalizeSite(opts.ownDomain || '');
  const after = normalizeDate(opts.afterDate);

  const queries: string[] = [
    `"${brand}" OR "${category}" site:reddit.com`,
    `intitle:"best ${category} tools" OR intitle:"top ${category} software" 2026`,
    `"best ${category}"${ownDomain ? ` -site:${ownDomain}` : ''}`.trim(),
    `inurl:resources "${category}"`,
    `intitle:"resources" "${category}"${ownDomain ? ` -site:${ownDomain}` : ''}`.trim(),
    `"according to" "${category}" site:medium.com OR site:substack.com`,
  ];

  if (competitorNames.length >= 2) {
    queries.push(`"${competitorNames[0]}" vs "${competitorNames[1]}"`);
  }

  if (competitorNames[0]) {
    queries.push(`"${competitorNames[0]}" inurl:resources -"${brand}"`);
    queries.push(`"${competitorNames[0]}" intitle:"tools" OR intitle:"software" -"${brand}"`);
    queries.push(`"${competitorNames[0]}" "according to" OR "cited" OR "source"`);
    if (after) queries.push(`"${competitorNames[0]}" after:${after}`);
    queries.push(`"${competitorNames[0]}" site:techcrunch.com OR site:forbes.com`);
  }

  for (const domain of competitorDomains) {
    queries.push(`link:${domain}${ownDomain ? ` -site:${ownDomain}` : ''}`.trim());
  }

  return Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));
}

export function buildCitationReadinessOperatorQueries(category: string, ownDomain?: string): string[] {
  const topic = sanitizePhrase(category);
  if (!topic) return [];
  const domain = normalizeSite(ownDomain || '');

  const queries = [
    `intitle:"best ${topic} tools" OR intitle:"top ${topic} software" 2026`,
    `inurl:resources "${topic}"`,
    `intitle:"resources" "${topic}"${domain ? ` -site:${domain}` : ''}`.trim(),
    `"according to" "${topic}" site:medium.com OR site:substack.com`,
    `"${topic}" filetype:pdf`,
    `"${topic}" inurl:press OR inurl:news`,
  ];

  return Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));
}
