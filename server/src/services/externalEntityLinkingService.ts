/**
 * externalEntityLinkingService.ts
 *
 * Links entities to external knowledge graphs and free public registries.
 * All outbound HTTP uses AbortSignal.timeout + per-source rate limiting.
 * 429 responses are surfaced as errors (not swallowed) so callers can back off.
 *
 * Free sources (no API key required):
 *   wikidata, wikipedia, github, npm, pypi, opencorporates, ror
 *
 * Key-gated sources (skipped if env var absent):
 *   google_kg  → GOOGLE_KG_KEY
 */

import { getPool } from './postgresql.js';
import httpFetch from '../lib/httpClient.js';

// ─── Types ─────────────────────────────────────────────────────────────────────

export type ExternalSource =
    | 'wikidata' | 'wikipedia' | 'google_kg' | 'schema_org'
    | 'github' | 'npm' | 'pypi' | 'opencorporates' | 'ror';

export interface ExternalEntityLink {
    entity_name: string;
    entity_type: string;
    source: ExternalSource;
    external_id: string;
    external_url: string | null;
    label: string | null;
    description: string | null;
    confidence: number;
    raw_response: Record<string, unknown>;
}

export interface LinkingResult {
    entity_name: string;
    wikidata_id: string | null;
    wikipedia_url: string | null;
    links: ExternalEntityLink[];
    errors: string[];
    elapsed_ms: number;
}

// ─── Rate limiter ──────────────────────────────────────────────────────────────

const MIN_INTERVAL_MS: Record<string, number> = {
    wikidata:        1_000,   // ~60 req/min (anonymous)
    wikipedia:         500,   // ~120 req/min
    google_kg:       2_000,   // free quota is generous but play safe
    github:          1_500,   // 60 req/hr unauthenticated → ~1 req/60s; use token for more
    npm:               500,
    pypi:              500,
    opencorporates:  2_000,   // free tier is limited
    ror:             1_000,
    schema_org:      1_000,
};
const lastRequest = new Map<string, number>();

async function rateWait(source: string): Promise<void> {
    const interval = MIN_INTERVAL_MS[source] ?? 1_000;
    const last = lastRequest.get(source) ?? 0;
    const wait = last + interval - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRequest.set(source, Date.now());
}

// ─── Confidence ────────────────────────────────────────────────────────────────

function computeConfidence(
    query: string,
    label: string,
    description: string,
    entityType: string,
): number {
    const q = query.toLowerCase().trim();
    const l = (label ?? '').toLowerCase().trim();
    const d = (description ?? '').toLowerCase();

    if (l === q) return 0.95;
    if (l.includes(q)) return 0.82;
    if (q.includes(l) && l.length > 3) return 0.72;

    const typeHints: Record<string, string[]> = {
        Organization: ['company', 'organization', 'corporation', 'business', 'startup', 'saas'],
        Person: ['person', 'born', 'ceo', 'founder', 'author', 'researcher'],
        SoftwareApplication: ['software', 'app', 'tool', 'platform', 'library', 'package'],
        Product: ['product', 'tool', 'service', 'platform', 'api'],
    };
    const hints = typeHints[entityType] ?? [];
    if (hints.some(h => d.includes(h))) return 0.60;
    return 0.40;
}

// ─── Per-source fetch helpers ──────────────────────────────────────────────────

const UA = 'AiVIS-Cite-Ledger/1.0 (https://aivis.biz; bot@aivis.biz)';

async function fetchJson(url: string, source: string, timeoutMs = 8_000): Promise<unknown> {
    await rateWait(source);
    const res = await httpFetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        timeoutMs,
        attempts: 2,
    });
    if (res.status === 429) throw new Error(`${source}: rate limited (429)`);
    if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`);
    return res.json();
}

// ─── Source implementations ────────────────────────────────────────────────────

async function searchWikidata(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const url = new URL('https://www.wikidata.org/w/api.php');
    url.searchParams.set('action', 'wbsearchentities');
    url.searchParams.set('search', name);
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '5');
    const data = await fetchJson(url.toString(), 'wikidata') as any;
    return (data?.search ?? []).slice(0, 3).map((item: any) => {
        const label: string = item.label ?? '';
        const description: string = item.description ?? '';
        return {
            entity_name: name, entity_type: entityType,
            source: 'wikidata' as ExternalSource,
            external_id: item.id,
            external_url: `https://www.wikidata.org/wiki/${item.id}`,
            label, description,
            confidence: computeConfidence(name, label, description, entityType),
            raw_response: item,
        };
    });
}

async function searchWikipedia(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const url = new URL('https://en.wikipedia.org/w/api.php');
    url.searchParams.set('action', 'query');
    url.searchParams.set('list', 'search');
    url.searchParams.set('srsearch', name);
    url.searchParams.set('srlimit', '3');
    url.searchParams.set('srprop', 'snippet');
    url.searchParams.set('format', 'json');
    const data = await fetchJson(url.toString(), 'wikipedia') as any;
    return (data?.query?.search ?? []).slice(0, 2).map((item: any) => {
        const title: string = item.title ?? '';
        const snippet: string = (item.snippet ?? '').replace(/<[^>]+>/g, '');
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        return {
            entity_name: name, entity_type: entityType,
            source: 'wikipedia' as ExternalSource,
            external_id: String(item.pageid),
            external_url: pageUrl,
            label: title, description: snippet,
            confidence: computeConfidence(name, title, snippet, entityType),
            raw_response: item,
        };
    });
}

async function searchGoogleKG(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const apiKey = process.env.GOOGLE_KG_KEY;
    if (!apiKey) return [];
    const url = new URL('https://kgsearch.googleapis.com/v1/entities:search');
    url.searchParams.set('query', name);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('limit', '3');
    const data = await fetchJson(url.toString(), 'google_kg') as any;
    return (data?.itemListElement ?? []).slice(0, 2).map((el: any) => {
        const item = el.result ?? {};
        const label: string = item.name ?? '';
        const description: string = item.description ?? item.detailedDescription?.articleBody?.slice(0, 200) ?? '';
        return {
            entity_name: name, entity_type: entityType,
            source: 'google_kg' as ExternalSource,
            external_id: item['@id'] ?? '',
            external_url: item.detailedDescription?.url ?? item.url ?? null,
            label, description,
            confidence: computeConfidence(name, label, description, entityType),
            raw_response: item,
        };
    }).filter((l: ExternalEntityLink) => l.external_id);
}

/** GitHub org / user search — free, 60 req/hr unauthenticated; pass GITHUB_TOKEN for 5k/hr. */
async function searchGitHub(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const token = process.env.GITHUB_TOKEN;
    const headers: Record<string, string> = { 'User-Agent': UA, Accept: 'application/vnd.github+json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    await rateWait('github');
    const slug = name.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    // Try direct org lookup first (high confidence)
    const orgRes = await httpFetch(`https://api.github.com/orgs/${slug}`, {
        headers,
        timeoutMs: 8_000,
        attempts: 2,
    });
    if (orgRes.ok) {
        const org = await orgRes.json() as any;
        return [{
            entity_name: name, entity_type: entityType,
            source: 'github',
            external_id: String(org.id),
            external_url: org.html_url,
            label: org.login,
            description: org.description ?? null,
            confidence: computeConfidence(name, org.login ?? '', org.description ?? '', entityType),
            raw_response: org,
        }];
    }
    if (orgRes.status === 429) throw new Error('github: rate limited (429)');

    // Fall back to user search
    await rateWait('github');
    const searchRes = await httpFetch(
        `https://api.github.com/search/users?q=${encodeURIComponent(name)}+type:org&per_page=3`,
        {
            headers,
            timeoutMs: 8_000,
            attempts: 2,
        },
    );
    if (searchRes.status === 429) throw new Error('github: rate limited on search (429)');
    if (!searchRes.ok) return [];
    const data = await searchRes.json() as any;
    return (data?.items ?? []).slice(0, 2).map((item: any) => ({
        entity_name: name, entity_type: entityType,
        source: 'github' as ExternalSource,
        external_id: String(item.id),
        external_url: item.html_url,
        label: item.login,
        description: null,
        confidence: computeConfidence(name, item.login ?? '', '', entityType),
        raw_response: item,
    }));
}

/** npm registry search — free, no API key needed. Good for tech/SaaS brands that publish packages. */
async function searchNpm(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(name)}&size=3`;
    const data = await fetchJson(url, 'npm') as any;
    return (data?.objects ?? []).slice(0, 2).map((obj: any) => {
        const pkg = obj.package ?? {};
        return {
            entity_name: name, entity_type: entityType,
            source: 'npm' as ExternalSource,
            external_id: pkg.name ?? '',
            external_url: pkg.links?.npm ?? `https://www.npmjs.com/package/${pkg.name}`,
            label: pkg.name ?? null,
            description: pkg.description ?? null,
            confidence: computeConfidence(name, pkg.name ?? '', pkg.description ?? '', entityType),
            raw_response: pkg,
        };
    }).filter((l: ExternalEntityLink) => l.external_id);
}

/** PyPI search — free. Good for data science / ML-adjacent brands. */
async function searchPyPI(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    const slug = name.toLowerCase().replace(/\s+/g, '-');
    const url = `https://pypi.org/pypi/${encodeURIComponent(slug)}/json`;
    const data = await fetchJson(url, 'pypi') as any;
    const info = data?.info;
    if (!info) return [];
    return [{
        entity_name: name, entity_type: entityType,
        source: 'pypi',
        external_id: info.name ?? slug,
        external_url: info.project_url ?? `https://pypi.org/project/${slug}`,
        label: info.name ?? null,
        description: info.summary ?? null,
        confidence: computeConfidence(name, info.name ?? '', info.summary ?? '', entityType),
        raw_response: info,
    }];
}

/** OpenCorporates — free tier for company lookups. No key needed for search. */
async function searchOpenCorporates(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    if (!['Organization', 'Corporation', 'LocalBusiness'].includes(entityType)) return [];
    const url = `https://api.opencorporates.com/v0.4/companies/search?q=${encodeURIComponent(name)}&per_page=3`;
    const data = await fetchJson(url, 'opencorporates') as any;
    return (data?.results?.companies ?? []).slice(0, 2).map((item: any) => {
        const co = item.company ?? {};
        return {
            entity_name: name, entity_type: entityType,
            source: 'opencorporates' as ExternalSource,
            external_id: co.company_number ?? String(co.id ?? ''),
            external_url: co.opencorporates_url ?? null,
            label: co.name ?? null,
            description: `${co.jurisdiction_code ?? ''} ${co.company_type ?? ''}`.trim() || null,
            confidence: computeConfidence(name, co.name ?? '', '', entityType),
            raw_response: co,
        };
    }).filter((l: ExternalEntityLink) => l.external_id);
}

/** ROR (Research Organization Registry) — free, no key. Good for academic/research orgs. */
async function searchROR(name: string, entityType: string): Promise<ExternalEntityLink[]> {
    if (!['Organization', 'EducationalOrganization', 'ResearchOrganization'].includes(entityType)) return [];
    const url = `https://api.ror.org/organizations?query=${encodeURIComponent(name)}&page=1`;
    const data = await fetchJson(url, 'ror') as any;
    return (data?.items ?? []).slice(0, 2).map((org: any) => ({
        entity_name: name, entity_type: entityType,
        source: 'ror' as ExternalSource,
        external_id: org.id ?? '',
        external_url: org.id ?? null,
        label: org.name ?? null,
        description: org.types?.join(', ') ?? null,
        confidence: computeConfidence(name, org.name ?? '', org.types?.join(' ') ?? '', entityType),
        raw_response: org,
    })).filter((l: ExternalEntityLink) => l.external_id);
}

// ─── Source dispatch ───────────────────────────────────────────────────────────

type SourceFn = (name: string, entityType: string) => Promise<ExternalEntityLink[]>;

const SOURCE_FNS: Record<ExternalSource, SourceFn> = {
    wikidata:        searchWikidata,
    wikipedia:       searchWikipedia,
    google_kg:       searchGoogleKG,
    github:          searchGitHub,
    npm:             searchNpm,
    pypi:            searchPyPI,
    opencorporates:  searchOpenCorporates,
    ror:             searchROR,
    schema_org:      async (_name: string, _entityType: string) => {
        // schema_org links are populated from extracted JSON-LD (ContentExtractor),
        // not via search. Calling this source directly always returns empty.
        console.warn('[externalEntityLinking] schema_org source cannot be searched — supply links from JSON-LD extraction instead');
        return [];
    },
};

const DEFAULT_SOURCES: ExternalSource[] = [
    'wikidata', 'wikipedia', 'github', 'npm', 'opencorporates', 'google_kg',
];

// ─── Persistence ───────────────────────────────────────────────────────────────

async function persistLinks(links: ExternalEntityLink[]): Promise<void> {
    if (!links.length) return;
    const pool = getPool();
    for (const link of links) {
        try {
            await pool.query(
                `INSERT INTO entity_external_links
                   (entity_name, entity_type, source, external_id, external_url, label, description, confidence, raw_response)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                 ON CONFLICT (entity_name, source, external_id) DO UPDATE SET
                   confidence   = GREATEST(entity_external_links.confidence, EXCLUDED.confidence),
                   label        = COALESCE(EXCLUDED.label, entity_external_links.label),
                   description  = COALESCE(EXCLUDED.description, entity_external_links.description),
                   resolved_at  = NOW()`,
                [
                    link.entity_name, link.entity_type, link.source, link.external_id,
                    link.external_url, link.label, link.description, link.confidence,
                    JSON.stringify(link.raw_response),
                ],
            );
        } catch (err: any) {
            // Silently ignore "table does not exist" (42P01) — patch 060 may not be applied yet.
            // All other DB errors are logged so they don't hide real problems post-boot.
            if (err?.code !== '42P01') {
                console.error('[externalEntityLinking] persistLinks error:', err?.message ?? err);
            }
        }
    }
}

async function backfillJsonLdEntity(
    jsonLdEntityId: string,
    wikidataId: string | null,
    wikipediaUrl: string | null,
): Promise<void> {
    if (!wikidataId && !wikipediaUrl) return;
    const pool = getPool();
    try {
        await pool.query(
            `UPDATE json_ld_entities
             SET wikidata_id   = COALESCE(wikidata_id, $2),
                 wikipedia_url = COALESCE(wikipedia_url, $3)
             WHERE id = $1`,
            [jsonLdEntityId, wikidataId, wikipediaUrl],
        );
    } catch (err: any) {
        if (err?.code !== '42P01' && err?.code !== '42703') {
            // 42P01 = table not found, 42703 = column not found (patch 060 not yet applied)
            console.error('[externalEntityLinking] backfillJsonLdEntity error:', err?.message ?? err);
        }
    }
}

// ─── Public API ────────────────────────────────────────────────────────────────

export const CONFIDENCE_THRESHOLD = 0.60;

/**
 * Look up external links for an entity from multiple free sources.
 * Sources are queried sequentially to respect rate limits.
 * Pass `jsonLdEntityId` to back-fill wikidata_id / wikipedia_url on the row.
 */
export async function linkEntity(
    name: string,
    entityType = 'Organization',
    options: {
        sources?: ExternalSource[];
        minConfidence?: number;
        jsonLdEntityId?: string;
    } = {},
): Promise<LinkingResult> {
    const {
        sources = DEFAULT_SOURCES,
        minConfidence = CONFIDENCE_THRESHOLD,
        jsonLdEntityId,
    } = options;

    const t0 = Date.now();
    const allLinks: ExternalEntityLink[] = [];
    const errors: string[] = [];

    for (const source of sources) {
        const fn = SOURCE_FNS[source];
        if (!fn) continue;
        try {
            const links = await fn(name, entityType);
            allLinks.push(...links);
        } catch (err: any) {
            errors.push(err.message ?? String(err));
        }
    }

    const qualifiedLinks = allLinks.filter(l => l.confidence >= minConfidence);
    await persistLinks(qualifiedLinks);

    const bestWikidata = qualifiedLinks.find(l => l.source === 'wikidata') ?? null;
    const bestWikipedia = qualifiedLinks.find(l => l.source === 'wikipedia') ?? null;

    if (jsonLdEntityId) {
        await backfillJsonLdEntity(
            jsonLdEntityId,
            bestWikidata?.external_id ?? null,
            bestWikipedia?.external_url ?? null,
        );
    }

    return {
        entity_name: name,
        wikidata_id: bestWikidata?.external_id ?? null,
        wikipedia_url: bestWikipedia?.external_url ?? null,
        links: qualifiedLinks,
        errors,
        elapsed_ms: Date.now() - t0,
    };
}

/**
 * Batch-link multiple entities. Runs sequentially to respect per-source rate limits.
 * Designed for post-audit enrichment — does not block the scan pipeline.
 */
export async function linkEntitiesBatch(
    entities: Array<{ name: string; entityType?: string; jsonLdEntityId?: string; sources?: ExternalSource[] }>,
): Promise<LinkingResult[]> {
    const results: LinkingResult[] = [];
    for (const e of entities) {
        results.push(await linkEntity(e.name, e.entityType, {
            sources: e.sources,
            jsonLdEntityId: e.jsonLdEntityId,
        }));
    }
    return results;
}

/**
 * Retrieve persisted links for an entity by name.
 */
export async function getEntityLinks(entityName: string): Promise<ExternalEntityLink[]> {
    const pool = getPool();
    try {
        const { rows } = await pool.query(
            `SELECT entity_name, entity_type, source, external_id, external_url,
                    label, description, confidence::float, raw_response
             FROM entity_external_links
             WHERE entity_name = $1
             ORDER BY confidence DESC`,
            [entityName],
        );
        return rows.map(r => ({ ...r, confidence: Number(r.confidence) }));
    } catch (err: any) {
        if (err?.code !== '42P01') {
            console.error('[externalEntityLinking] getEntityLinks error:', err?.message ?? err);
        }
        return [];
    }
}
