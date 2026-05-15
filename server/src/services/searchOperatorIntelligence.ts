export interface OperatorSiteFilters {
  includeOnlySite?: string;
  excludeSites?: string[];
  ownDomain?: string;
  includeOwnDomain?: boolean;
}

export type CiteQueryPillar =
  | 'brand_mentions'
  | 'competitor_intelligence'
  | 'citation_readiness'
  | 'disambiguation';

export interface CiteReadyQueryBlock {
  id: string;
  pillar: CiteQueryPillar;
  goal: string;
  intent: string;
  query: string;
  expectedOutcome: string;
  priority: 'high' | 'medium' | 'low';
  tags: string[];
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

function uniqueBlocks(blocks: CiteReadyQueryBlock[]): CiteReadyQueryBlock[] {
  const seen = new Set<string>();
  const out: CiteReadyQueryBlock[] = [];
  for (const block of blocks) {
    const key = `${block.pillar}|${block.query.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(block);
  }
  return out;
}

function block(
  id: string,
  pillar: CiteQueryPillar,
  goal: string,
  intent: string,
  query: string,
  expectedOutcome: string,
  priority: 'high' | 'medium' | 'low',
  tags: string[],
): CiteReadyQueryBlock {
  return { id, pillar, goal, intent, query, expectedOutcome, priority, tags };
}

export function buildBrandMentionQueryBlocks(opts: BrandMentionOperatorQueryOptions): CiteReadyQueryBlock[] {
  const brand = sanitizePhrase(opts.brand);
  if (!brand) return [];

  const exactPhrase = sanitizePhrase(opts.exactPhrase || brand) || brand;
  const additionalTerms = (opts.additionalTerms || []).map(sanitizePhrase).filter(Boolean).slice(0, 6);
  const requiredIndustryTerms = (opts.requiredIndustryTerms || []).map(sanitizePhrase).filter(Boolean).slice(0, 4);
  const disambiguationExcludeTerms = (opts.disambiguationExcludeTerms || []).map(sanitizePhrase).filter(Boolean).slice(0, 6);
  const aroundTerms = (opts.aroundTerms || []).map(sanitizePhrase).filter(Boolean).slice(0, 3);
  const aroundDistance = Number.isFinite(opts.aroundDistance) ? Math.max(1, Math.min(12, Number(opts.aroundDistance))) : 5;
  const after = normalizeDate(opts.afterDate);
  const own = normalizeSite(opts.domain || opts.siteFilters?.ownDomain || '');

  const baseExact = `"${exactPhrase}"`;
  const exactVariants = [baseExact, ...additionalTerms.map((term) => `"${term}"`)];
  const exactMatchQuery = exactVariants.length > 1 ? `(${exactVariants.join(' OR ')})` : exactVariants[0];

  const blocks: CiteReadyQueryBlock[] = [
    block(
      'brand_exact_variants',
      'brand_mentions',
      'Find direct brand mentions with normalized variants',
      'exact_match_variants',
      appendSiteFilters(exactMatchQuery, opts.siteFilters),
      'Captures core spelling variants and canonical mentions used in retrieval contexts.',
      'high',
      ['exact', 'variant', 'mentions'],
    ),
    block(
      'brand_third_party_only',
      'brand_mentions',
      'Isolate external brand perception',
      'third_party_mentions',
      appendSiteFilters(baseExact, {
        ...opts.siteFilters,
        ownDomain: opts.siteFilters?.ownDomain || own,
        includeOwnDomain: false,
      }),
      'Removes owned pages to prioritize external narratives and references.',
      'high',
      ['third-party', 'perception', 'offsite'],
    ),
  ];

  if (opts.includeUnlinkedMentions !== false) {
    blocks.push(
      block(
        'brand_unlinked_mentions',
        'brand_mentions',
        'Detect unlinked citations and latent attribution gaps',
        'unlinked_citation_discovery',
        appendSiteFilters(`${baseExact}${own ? ` -link:${own} -site:${own}` : ''}`.trim(), opts.siteFilters),
        'Finds mention contexts without backlinks; ideal for citation reinforcement and link reclamation.',
        'high',
        ['unlinked', 'citation-gap', 'link-reclamation'],
      ),
    );
  }

  if (opts.includeHandles !== false) {
    const compact = brand.replace(/\s+/g, '');
    blocks.push(
      block(
        'brand_social_handles',
        'brand_mentions',
        'Capture social and conversational references',
        'social_handle_mentions',
        appendSiteFilters(`"@${compact}" OR "#${compact}" OR "${brand} review"`, opts.siteFilters),
        'Surfaces sentiment-heavy social narratives and informal naming patterns.',
        'medium',
        ['social', 'sentiment', 'handles'],
      ),
    );
  }

  if (opts.includeContentTypeSlices !== false) {
    blocks.push(
      block('brand_pdf_mentions', 'brand_mentions', 'Find citation-grade docs', 'content_slice_pdf', appendSiteFilters(`${baseExact} filetype:pdf`, opts.siteFilters), 'Surfaces reports/whitepapers where brands are cited with high authority.', 'medium', ['pdf', 'authority']),
      block('brand_blog_mentions', 'brand_mentions', 'Find narrative blog coverage', 'content_slice_blog', appendSiteFilters(`${baseExact} inurl:blog`, opts.siteFilters), 'Captures long-form commentary where positioning language tends to propagate.', 'low', ['blog', 'narrative']),
      block('brand_review_mentions', 'brand_mentions', 'Find evaluative review contexts', 'content_slice_review', appendSiteFilters(`${baseExact} intitle:review`, opts.siteFilters), 'Identifies pages that influence comparative buyer and AI ranking language.', 'medium', ['review', 'evaluation']),
    );
  }

  if (requiredIndustryTerms.length > 0) {
    const must = requiredIndustryTerms.length === 1
      ? `"${requiredIndustryTerms[0]}"`
      : `(${requiredIndustryTerms.map((term) => `"${term}"`).join(' OR ')})`;
    blocks.push(
      block(
        'brand_context_injection',
        'disambiguation',
        'Anchor mentions to your commercial context',
        'context_injection',
        appendSiteFilters(`${baseExact} ${must}`, opts.siteFilters),
        'Improves entity resolution when brand terms are ambiguous or overloaded.',
        'high',
        ['disambiguation', 'context', 'entity-resolution'],
      ),
    );
  }

  if (aroundTerms.length > 0) {
    const prox = aroundTerms.length === 1
      ? `"${aroundTerms[0]}"`
      : `(${aroundTerms.map((term) => `"${term}"`).join(' OR ')})`;
    blocks.push(
      block(
        'brand_proximity_match',
        'disambiguation',
        'Constrain co-occurrence proximity',
        'proximity_matching',
        appendSiteFilters(`${baseExact} AROUND(${aroundDistance}) ${prox}`, opts.siteFilters),
        'Finds contexts where brand and niche terms appear close enough to indicate true relevance.',
        'medium',
        ['proximity', 'around', 'co-occurrence'],
      ),
    );
  }

  if (disambiguationExcludeTerms.length > 0) {
    blocks.push(
      block(
        'brand_explicit_exclusions',
        'disambiguation',
        'Remove known false-positive verticals',
        'explicit_exclusion',
        appendSiteFilters(`${baseExact} ${disambiguationExcludeTerms.map((term) => `-${term}`).join(' ')}`.trim(), opts.siteFilters),
        'Suppresses irrelevant entities that share lexical overlap with the brand token.',
        'high',
        ['disambiguation', 'negative-keywords', 'precision'],
      ),
    );
  }

  if (after) {
    blocks.push(
      block(
        'brand_recency_filter',
        'brand_mentions',
        'Focus on fresh narrative movement',
        'recent_mentions',
        appendSiteFilters(`${baseExact} after:${after}`, opts.siteFilters),
        'Tracks current mention momentum and identifies sudden shifts in sentiment or framing.',
        'medium',
        ['recency', 'trend'],
      ),
    );
  }

  return uniqueBlocks(blocks);
}

export function buildCompetitorQueryBlocks(opts: CompetitorOperatorQueryOptions): CiteReadyQueryBlock[] {
  const brand = sanitizePhrase(opts.brand);
  const category = sanitizePhrase(opts.category);
  if (!brand || !category) return [];

  const competitorNames = (opts.competitorNames || []).map(sanitizePhrase).filter(Boolean).slice(0, 2);
  const competitorDomains = (opts.competitorDomains || []).map(normalizeSite).filter(Boolean).slice(0, 4);
  const ownDomain = normalizeSite(opts.ownDomain || '');
  const after = normalizeDate(opts.afterDate);

  const blocks: CiteReadyQueryBlock[] = [
    block('comp_reddit_conversations', 'competitor_intelligence', 'Capture decision-language in public debates', 'conversation_comparison', `("${brand}" OR "${category}") site:reddit.com`, 'Reveals objection handling, alternatives language, and narrative framing in user communities.', 'high', ['reddit', 'comparison', 'conversation']),
    block('comp_category_listicles', 'competitor_intelligence', 'Find neutral category battlegrounds', 'category_discovery_gap', `"best ${category}"${ownDomain ? ` -site:${ownDomain}` : ''}`.trim(), 'Surfaces ranking pages where both your brand and competitors fight for inclusion.', 'high', ['listicle', 'neutral', 'ranking']),
    block('comp_roundup_targets', 'citation_readiness', 'Find roundup inclusion opportunities', 'roundup_discovery', `intitle:"best ${category} tools" OR intitle:"top ${category} software" 2026`, 'Pinpoints high-probability targets where citation inclusion materially affects AI mentions.', 'high', ['roundup', 'citation-readiness']),
    block('comp_resource_pages', 'citation_readiness', 'Locate evergreen citation hubs', 'resource_hub_discovery', `inurl:resources "${category}"`, 'Finds resource pages frequently used as source aggregators for retrieval systems.', 'medium', ['resources', 'hubs']),
    block('comp_attribution_patterns', 'citation_readiness', 'Map attribution-language usage', 'attribution_pattern_mapping', `"according to" "${category}" site:medium.com OR site:substack.com`, 'Detects phrasing patterns that frequently precede citation behavior in generated answers.', 'medium', ['according-to', 'citation-language']),
  ];

  if (competitorNames.length >= 2) {
    blocks.push(
      block('comp_vs_queries', 'competitor_intelligence', 'Track explicit competitor matchups', 'direct_vs_monitoring', `"${competitorNames[0]}" vs "${competitorNames[1]}"`, 'Shows how market comparisons are framed and where your positioning may be absent.', 'high', ['vs', 'comparison']),
    );
  }

  if (competitorNames[0]) {
    blocks.push(
      block('comp_link_gap_resources', 'competitor_intelligence', 'Find competitor mentions where you are absent', 'link_gap_resources', `"${competitorNames[0]}" inurl:resources -"${brand}"`, 'Identifies immediate outreach targets for inclusion and citation parity.', 'high', ['link-gap', 'resources']),
      block('comp_link_gap_tools', 'competitor_intelligence', 'Detect software/tool pages excluding your brand', 'link_gap_tools', `"${competitorNames[0]}" intitle:"tools" OR intitle:"software" -"${brand}"`, 'Highlights list pages where competitor visibility outruns yours.', 'high', ['link-gap', 'tools']),
      block('comp_attribution_to_competitor', 'competitor_intelligence', 'Map who cites competitors', 'competitor_attribution_mapping', `"${competitorNames[0]}" ("according to" OR "cited" OR "source")`, 'Reveals which channels reinforce competitor authority in machine-readable context.', 'medium', ['competitor-citations', 'attribution']),
      block('comp_press_pickups', 'competitor_intelligence', 'Track competitor media amplification', 'competitor_press_tracking', `"${competitorNames[0]}" site:techcrunch.com OR site:forbes.com`, 'Measures narrative velocity from high-authority publications.', 'medium', ['press', 'momentum']),
    );
    if (after) {
      blocks.push(
        block('comp_recent_momentum', 'competitor_intelligence', 'Measure recency-driven competitor movement', 'competitor_recency', `"${competitorNames[0]}" after:${after}`, 'Tracks fresh momentum spikes and newly indexed narratives.', 'medium', ['recency', 'momentum']),
      );
    }
  }

  for (const domain of competitorDomains) {
    blocks.push(
      block('comp_domain_link_gap', 'citation_readiness', 'Find pages linking to competitor domains but not yours', 'domain_link_gap', `link:${domain}${ownDomain ? ` -site:${ownDomain}` : ''}`.trim(), 'Quantifies direct citation gap against specific competitor domains.', 'high', ['link-gap', 'domain']),
    );
  }

  return uniqueBlocks(blocks);
}

export function buildCitationReadinessQueryBlocks(category: string, ownDomain?: string): CiteReadyQueryBlock[] {
  const topic = sanitizePhrase(category);
  if (!topic) return [];
  const domain = normalizeSite(ownDomain || '');

  return uniqueBlocks([
    block('cite_listicles', 'citation_readiness', 'Find high-probability list inclusion targets', 'listicles_roundups', `intitle:"best ${topic} tools" OR intitle:"top ${topic} software" 2026`, 'Surfaces pages that heavily influence both SEO visibility and LLM retrieval candidates.', 'high', ['listicles', 'roundups']),
    block('cite_resources', 'citation_readiness', 'Find persistent resource directories', 'resource_pages', `inurl:resources "${topic}"`, 'Finds citation hubs that remain indexed and reused over long windows.', 'high', ['resources', 'evergreen']),
    block('cite_resource_title', 'citation_readiness', 'Find topical resource pages excluding owned domain', 'resource_pages_offsite', `intitle:"resources" "${topic}"${domain ? ` -site:${domain}` : ''}`.trim(), 'Separates external resource coverage from owned documentation.', 'medium', ['resources', 'offsite']),
    block('cite_attribution_language', 'citation_readiness', 'Identify attribution language in your niche', 'attribution_patterns', `"according to" "${topic}" site:medium.com OR site:substack.com`, 'Captures narrative formats that strongly correlate with citation-style grounding.', 'medium', ['according-to', 'attribution']),
    block('cite_academic_pdf', 'citation_readiness', 'Find formal documents and reports', 'research_pdf_discovery', `"${topic}" filetype:pdf`, 'Identifies high-trust references often weighted heavily in authority modeling.', 'medium', ['pdf', 'research']),
    block('cite_press_pickups', 'citation_readiness', 'Find press/news index entries by topic', 'press_pickup_detection', `"${topic}" inurl:press OR inurl:news`, 'Tracks media surfaces where category narratives propagate quickly.', 'low', ['press', 'news']),
  ]);
}

export function buildDisambiguationQueryBlocks(
  brand: string,
  includeTerms: string[],
  excludeTerms: string[],
): CiteReadyQueryBlock[] {
  const safeBrand = sanitizePhrase(brand);
  if (!safeBrand) return [];
  const include = includeTerms.map(sanitizePhrase).filter(Boolean).slice(0, 4);
  const exclude = excludeTerms.map(sanitizePhrase).filter(Boolean).slice(0, 6);
  if (include.length === 0 && exclude.length === 0) return [];

  const includeExpr = include.length === 0
    ? ''
    : include.length === 1
      ? `"${include[0]}"`
      : `(${include.map((term) => `"${term}"`).join(' OR ')})`;
  const excludeExpr = exclude.map((term) => `-${term}`).join(' ');

  return uniqueBlocks([
    block(
      'disamb_context_lock',
      'disambiguation',
      'Constrain brand to correct semantic context',
      'context_locking',
      `"${safeBrand}" ${includeExpr} ${excludeExpr}`.replace(/\s+/g, ' ').trim(),
      'Improves entity precision when a brand shares names with unrelated concepts.',
      'high',
      ['disambiguation', 'context-lock'],
    ),
  ]);
}

export function buildBrandMentionOperatorQueries(opts: BrandMentionOperatorQueryOptions): string[] {
  return buildBrandMentionQueryBlocks(opts).map((item) => item.query);
}

export function buildCompetitorMonitoringOperatorQueries(opts: CompetitorOperatorQueryOptions): string[] {
  return buildCompetitorQueryBlocks(opts).map((item) => item.query);
}

export function buildCitationReadinessOperatorQueries(category: string, ownDomain?: string): string[] {
  return buildCitationReadinessQueryBlocks(category, ownDomain).map((item) => item.query);
}
