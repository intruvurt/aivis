/**
 * brandAuditEngine.ts — Exact-match web presence, disambiguation, and model presence scoring.
 *
 * Core guarantee: "0 presence" only emits when the system has actually run the relevant
 * query set AND applied entity-match rules. False zeros are explicitly flagged.
 *
 * Three scored layers:
 *   web          — exact-match + site-restricted operator queries
 *   disambiguated_web — exclusion + relationship queries (off-site third-party)
 *   model        — AI/LLM model prompts (search-grounded when Perplexity available)
 */

// ── Core types ────────────────────────────────────────────────────────────────

export type PresenceLayer = 'web' | 'disambiguated_web' | 'model';

/**
 * Confidence of an individual result match.
 * exact           = domain AND brand match in the same result
 * high            = brand match in title/snippet (no domain hit)
 * partial         = entity appears but not in title/snippet (URL-only or alias)
 * ambiguous       = result returned but confidence of entity match is low
 * false_positive  = result appeared but entity NOT present (-1 pt)
 * false_negative  = entity IS present externally but result missed it (-2 pts)
 */
export type MatchConfidence =
  | 'exact'
  | 'high'
  | 'partial'
  | 'ambiguous'
  | 'false_positive'
  | 'false_negative';

export interface BrandEntity {
  canonicalName: string;
  aliases: string[];
  domains: string[];
  categories: string[];
  competitors?: string[];
  socialHandles?: string[];
  description?: string;
}

export interface QuerySpec {
  id: string;
  label: string;
  layer: PresenceLayer;
  query: string;
  intent: 'exact_match' | 'site_restricted' | 'exclusion' | 'relationship' | 'model_prompt';
  engine?: 'google' | 'bing' | 'openai' | 'perplexity' | 'gemini' | 'claude';
}

export interface SearchResult {
  title: string;
  url: string;
  snippet?: string;
  sourceEngine: string;
  position?: number;
  raw?: unknown;
}

export interface EvidenceItem {
  queryId: string;
  result: SearchResult;
  confidence: MatchConfidence;
  entityMatch: boolean;
  domainMatch: boolean;
  brandMatch: boolean;
  notes?: string;
}

/** Per-query trace for replay and debugging */
export interface DebugTrace {
  queryId: string;
  query: string;
  engine: string;
  layer: PresenceLayer;
  rawResultCount: number;
  matchedCount: number;
  topConfidence: MatchConfidence | null;
}

export interface AuditRun {
  id: string;
  entity: BrandEntity;
  createdAt: string;
  queries: QuerySpec[];
  results: EvidenceItem[];
  debugTrace: DebugTrace[];
}

// ── Score types ───────────────────────────────────────────────────────────────

export interface LayerScore {
  /** Raw point total from evidence items */
  points: number;
  /** Normalised 0–100 */
  score: number;
  /** How many queries were run for this layer */
  queries_run: number;
  /** How many produced at least one entity match */
  queries_matched: number;
}

export interface ScoreSummary {
  web: LayerScore;
  disambiguated_web: LayerScore;
  model: LayerScore;
  /** True when webPresence=0 but at least one entity match was observed (system fault, not brand absence) */
  falseZero: boolean;
  /** Model returned "I don't know" but exact brand pages exist in web layer */
  model_under_retrieval: boolean;
  /** Competitor names dominate results — entity is being displaced */
  entity_collision: boolean;
}

// ── Confidence point weights ──────────────────────────────────────────────────

export const CONFIDENCE_POINTS: Record<MatchConfidence, number> = {
  exact: 3,
  high: 2,
  partial: 1,
  ambiguous: 0,
  false_positive: -1,
  false_negative: -2,
};

// ── Search operator templates ─────────────────────────────────────────────────

export const SEARCH_TEMPLATES = {
  exact: (name: string) => `"${name}"`,
  site: (name: string, domain: string) => `"${name}" site:${domain}`,
  siteIndex: (domain: string) => `site:${domain}`,
  exclude: (name: string, excludeTerms: string[]) =>
    `"${name}" ${excludeTerms.map((t) => `-${t}`).join(' ')}`,
  offSite: (name: string, domain: string) => `"${name}" -site:${domain}`,
  relationship: (name: string) =>
    `"${name}" AND (citation OR mention OR interview OR review OR directory)`,
  brandOrDomain: (name: string, domain: string) => `"${name}" OR "${domain}"`,
};

// ── Query builder ─────────────────────────────────────────────────────────────

export function buildAuditQueries(entity: BrandEntity): QuerySpec[] {
  const q = (
    id: string,
    label: string,
    query: string,
    intent: QuerySpec['intent'],
    layer: PresenceLayer,
    engine?: QuerySpec['engine'],
  ): QuerySpec => ({ id, label, query, intent, layer, engine });

  const name = entity.canonicalName;
  const aliases = entity.aliases ?? [];
  const domain = entity.domains[0] ?? '';
  const competitors = entity.competitors ?? [];

  // Layer 1: web — exact-match + site-restricted
  const webQueries: QuerySpec[] = [
    q('web-exact-brand', `"${name}" exact`, SEARCH_TEMPLATES.exact(name), 'exact_match', 'web', 'google'),
    q('web-site-qualified', `"${name}" site:${domain}`, SEARCH_TEMPLATES.site(name, domain), 'site_restricted', 'web', 'google'),
    q('web-site-index', `site:${domain}`, SEARCH_TEMPLATES.siteIndex(domain), 'site_restricted', 'web', 'google'),
    q('web-brand-or-domain', `"${name}" OR "${domain}"`, SEARCH_TEMPLATES.brandOrDomain(name, domain), 'exact_match', 'web', 'google'),
  ];

  // Include aliases as additional exact-match probes
  const aliasQueries: QuerySpec[] = aliases.slice(0, 3).flatMap((alias, i) => [
    q(`web-alias-${i}`, `alias "${alias}"`, SEARCH_TEMPLATES.exact(alias), 'exact_match', 'web', 'google'),
  ]);

  // Layer 2: disambiguated_web — off-site exclusion + relationship
  const disambigQueries: QuerySpec[] = [
    q('disambig-offsite', `"${name}" off-site mentions`, SEARCH_TEMPLATES.offSite(name, domain), 'exclusion', 'disambiguated_web', 'google'),
    q('disambig-relationship', `"${name}" citations/mentions`, SEARCH_TEMPLATES.relationship(name), 'relationship', 'disambiguated_web', 'google'),
  ];

  // Competitor exclusion query (remove competitor pollution from results)
  if (competitors.length > 0) {
    disambigQueries.push(
      q(
        'disambig-excl-competitors',
        `"${name}" excluding competitors`,
        SEARCH_TEMPLATES.exclude(name, competitors.slice(0, 4)),
        'exclusion',
        'disambiguated_web',
        'google',
      ),
    );
  }

  // Layer 3: model — LLM presence prompts
  const modelQueries: QuerySpec[] = [
    q('model-recognition', 'model recognition', `What is ${name}?`, 'model_prompt', 'model', 'perplexity'),
    q('model-citation', 'model citation sources', `Which sources mention ${name}?`, 'model_prompt', 'model', 'perplexity'),
    q('model-disambiguation', 'model disambiguation', `Is ${name} a real brand or a generic term?`, 'model_prompt', 'model', 'perplexity'),
  ];

  return [...webQueries, ...aliasQueries, ...disambigQueries, ...modelQueries];
}

// ── Result classifier ─────────────────────────────────────────────────────────

/**
 * Classify a single search result against a brand entity.
 * Returns the confidence level and match flags.
 */
export function classifyResult(
  result: SearchResult,
  entity: BrandEntity,
): Omit<EvidenceItem, 'queryId'> {
  const url = (result.url ?? '').toLowerCase();
  const title = (result.title ?? '').toLowerCase();
  const snippet = (result.snippet ?? '').toLowerCase();
  const combined = `${title} ${snippet}`;

  const canonicalLower = entity.canonicalName.toLowerCase();
  const allAliases = [canonicalLower, ...(entity.aliases ?? []).map((a) => a.toLowerCase())];

  // Domain match: result URL is on one of the entity's domains
  const domainMatch = entity.domains.some((d) => url.includes(d.toLowerCase().replace(/^https?:\/\//, '')));

  // Brand match: brand name or alias appears in title or snippet
  const brandMatch = allAliases.some((v) => combined.includes(v));

  const entityMatch = domainMatch || brandMatch;

  let confidence: MatchConfidence;
  if (domainMatch && brandMatch) {
    confidence = 'exact';
  } else if (brandMatch) {
    confidence = 'high';
  } else if (domainMatch) {
    confidence = 'partial'; // URL hit but brand not named explicitly
  } else if (entityMatch) {
    confidence = 'partial';
  } else {
    confidence = 'false_positive'; // result returned but entity not present
  }

  return { result, confidence, entityMatch, domainMatch, brandMatch };
}

// ── Scorer ────────────────────────────────────────────────────────────────────

function layerScore(items: EvidenceItem[], layer: PresenceLayer, querySpecs: QuerySpec[]): LayerScore {
  const layerItems = items.filter((it) => {
    const spec = querySpecs.find((q) => q.id === it.queryId);
    return spec?.layer === layer;
  });
  const layerQueryIds = new Set(querySpecs.filter((q) => q.layer === layer).map((q) => q.id));

  let points = 0;
  const matchedQueryIds = new Set<string>();

  for (const item of layerItems) {
    if (item.entityMatch) {
      points += CONFIDENCE_POINTS[item.confidence] ?? 0;
      matchedQueryIds.add(item.queryId);
    }
  }

  // Normalise: max possible = 3 pts × queries_run
  const queries_run = layerQueryIds.size;
  const maxPoints = queries_run * CONFIDENCE_POINTS.exact;
  const score = maxPoints > 0 ? Math.max(0, Math.min(100, Math.round((points / maxPoints) * 100))) : 0;

  return {
    points,
    score,
    queries_run,
    queries_matched: matchedQueryIds.size,
  };
}

export function scoreEvidence(items: EvidenceItem[], querySpecs: QuerySpec[]): ScoreSummary {
  const web = layerScore(items, 'web', querySpecs);
  const disambiguated_web = layerScore(items, 'disambiguated_web', querySpecs);
  const model = layerScore(items, 'model', querySpecs);

  // falseZero: web score is 0 but at least one entity match exists in web layer
  const webItems = items.filter((it) => querySpecs.find((q) => q.id === it.queryId)?.layer === 'web');
  const falseZero = web.score === 0 && webItems.some((it) => it.entityMatch);

  // model_under_retrieval: model layer missed entity but web layer found it
  const modelItems = items.filter((it) => querySpecs.find((q) => q.id === it.queryId)?.layer === 'model');
  const modelFoundEntity = modelItems.some((it) => it.entityMatch);
  const webFoundEntity = webItems.some((it) => it.entityMatch);
  const model_under_retrieval = webFoundEntity && !modelFoundEntity && modelItems.length > 0;

  // entity_collision: competitor results dominate the web layer (>60% non-entity results)
  const webEntityMisses = webItems.filter((it) => !it.entityMatch).length;
  const entity_collision = webItems.length > 3 && (webEntityMisses / webItems.length) > 0.6;

  return { web, disambiguated_web, model, falseZero, model_under_retrieval, entity_collision };
}

// ── Presence layer mapper (from existing QueryEvidence presence_layer) ────────

/**
 * Map the internal presence_layer tag to the spec's PresenceLayer.
 * web_own → web, thirdparty → disambiguated_web, model → model
 */
export function mapPresenceLayer(
  layer: 'web_own' | 'thirdparty' | 'web' | 'model' | undefined,
): PresenceLayer {
  if (layer === 'web_own' || layer === 'web') return 'web';
  if (layer === 'thirdparty') return 'disambiguated_web';
  if (layer === 'model') return 'model';
  return 'web';
}
