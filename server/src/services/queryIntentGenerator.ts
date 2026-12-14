/*
 * Query Intent Generator
 * Stage 1: deterministic candidate generation + diversity selector (MMR-lite)
 */
export type QueryIntentFamily =
    | 'discovery'
    | 'problem'
    | 'service_specific'
    | 'comparison'
    | 'best_for'
    | 'trust'
    | 'location'
    | 'hidden_entity';

export interface QueryCandidate {
    query: string;
    family: QueryIntentFamily;
    intentDepthScore: number; // 0..1
    naturalnessScore: number; // 0..1
    entityMatchScore: number; // 0..1
}

export interface QueryIntentConfig {
    maxCandidates?: number;
    selectedQueries?: number;
    geoExpansion?: boolean;
}

export interface EntityQueryContext {
    entity: string;
    category?: string;
    geo?: string;
    attributes?: string[];
    competitors?: string[];
    nicheCategory?: string; // e.g. 'roadside', 'mobile' modifier
}

const DEFAULT_CONFIG: Required<QueryIntentConfig> = {
    maxCandidates: 50,
    selectedQueries: 12,
    geoExpansion: true,
};

function hashString(s: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function seededRandom(seed: number) {
    // mulberry32
    let t = seed >>> 0;
    return () => {
        t += 0x6D2B79F5;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
}

function normalizeWhitespace(s: string) {
    return s.replace(/\s+/g, ' ').trim();
}

function normalizeNiche(n?: string | undefined) {
    if (!n) return '';
    const s = String(n).toLowerCase().trim();
    // simple canonicalization map for common aliases
    const map: Record<string, string> = {
        mobile: 'mobile',
        'mobile-service': 'mobile',
        'on-site': 'on-site',
        onsite: 'on-site',
        roadside: 'roadside',
        'road-side': 'roadside',
    };
    return map[s] ?? s;
}

function jaccard(a: string, b: string) {
    const sa = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
    const sb = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
    if (sa.size === 0 && sb.size === 0) return 1;
    const inter = [...sa].filter((x) => sb.has(x)).length;
    const uni = new Set([...sa, ...sb]).size;
    return uni === 0 ? 0 : inter / uni;
}

function scoreNaturalness(q: string) {
    // simple heuristic: penalize excessive punctuation and unnatural length
    const len = q.length;
    const punc = (q.match(/[!?()[\]]/g) || []).length;
    let base = 1 - Math.min(0.6, Math.abs(len - 60) / 200);
    base -= Math.min(0.4, punc * 0.05);
    return Math.max(0, Math.min(1, base));
}

function scoreIntentDepth(family: QueryIntentFamily, ctx: EntityQueryContext) {
    // heuristic depth: presence of attributes and geo increases depth
    const hasAttrs = Array.isArray(ctx.attributes) && ctx.attributes.length > 0;
    const hasGeo = Boolean(ctx.geo);
    const baseByFamily: Record<QueryIntentFamily, number> = {
        discovery: 0.3,
        problem: 0.85,
        service_specific: 0.9,
        comparison: 0.8,
        best_for: 0.75,
        trust: 0.7,
        location: 0.6,
        hidden_entity: 0.5,
    };
    let score = baseByFamily[family];
    if (hasAttrs) score = Math.min(1, score + 0.12);
    if (hasGeo) score = Math.min(1, score + 0.08);
    return score;
}

function buildTemplates() {
    return {
        discovery: [
            'best {category} in {geo}',
            'top rated {category} near {geo}',
            'who are the best {category} in {geo}',
        ],
        problem: [
            'my car won\'t start at home in {geo} who can come fix it',
            'need a {category} that comes to my driveway near {geo}',
            '{category} for emergency car repair {geo}',
        ],
        service_specific: [
            'best {category} in {geo} for {attribute}',
            'who does {attribute} at your location in {geo}',
            '{category} near {geo} that can {attribute}',
        ],
        comparison: [
            '{entity} vs local {category} in {geo}',
            '{category} vs dealership service center {geo}',
            'is a {category} cheaper than taking my car to a shop in {geo}',
        ],
        best_for: [
            'best {category} in {geo} for someone without transportation',
            'best affordable {category} near {geo}',
            'best {category} who comes to your home in {geo}',
        ],
        trust: [
            'most trustworthy {category} in {geo}',
            '{category} {geo} with good customer reviews',
            'licensed insured {category} near {geo}',
        ],
        location: [
            '{category} {geo}',
            '{category} near {geo}',
            '{niche} {category} serving {geo} and surrounding areas',
        ],
        hidden_entity: [
            'I need a {category} in {geo} who are my options',
            'who are my options for a {category} in {geo}',
            '{niche} {category} in {geo} who can come to my house',
        ],
    } as Record<QueryIntentFamily, string[]>;
}

/** Generate candidates deterministically from context */
export function generateQueryCandidates(
    ctx: EntityQueryContext,
    cfg: QueryIntentConfig = {},
): QueryCandidate[] {
    const conf = { ...DEFAULT_CONFIG, ...(cfg || {}) };
    const templates = buildTemplates();
    const seed = hashString(JSON.stringify({ ctx, conf }));
    const rand = seededRandom(seed);
    const out: QueryCandidate[] = [];

    const families: QueryIntentFamily[] = [
        'discovery',
        'problem',
        'service_specific',
        'comparison',
        'best_for',
        'trust',
        'location',
        'hidden_entity',
    ];

    // helper to render template
    const render = (tmpl: string, attr?: string) => {
        const nicheRaw = ctx.nicheCategory ? String(ctx.nicheCategory) : '';
        const niche = normalizeNiche(nicheRaw);
        const v = tmpl
            .replace(/\{entity\}/g, ctx.entity)
            .replace(/\{category\}/g, ctx.category ?? ctx.entity)
            .replace(/\{geo\}/g, ctx.geo ?? '')
            .replace(/\{attribute\}/g, attr ?? '')
            .replace(/\{competitor\}/g, (ctx.competitors && ctx.competitors[0]) || '')
            .replace(/\{niche\}/g, niche);
        return normalizeWhitespace(v).replace(/\s+,/g, ',');
    };

    // Generate base candidates per family. Templates without {attribute} render
    // the same string for every attribute, so dedupe; then interleave families
    // so the first families can't crowd the rest out of maxCandidates.
    const byFamily = new Map<QueryIntentFamily, QueryCandidate[]>();
    const seenQueries = new Set<string>();
    for (const fam of families) {
        const perTemplate: QueryCandidate[][] = [];
        const tList = templates[fam] || [];
        for (const tmpl of tList) {
            const tmplOut: QueryCandidate[] = [];
            perTemplate.push(tmplOut);
            // produce variants: with entity, with attribute, with competitor
            const attrList = ctx.attributes && ctx.attributes.length ? ctx.attributes : [undefined];
            const candidatesForTemplate: string[] = [];
            for (const attr of attrList) {
                let q = render(tmpl, attr);
                if (!q) continue;
                // sometimes include entity explicitly for comparison/discovery
                if (fam === 'comparison' || fam === 'hidden_entity') {
                    if (q.indexOf(ctx.entity) === -1) q = `${ctx.entity} ${q}`;
                }
                candidatesForTemplate.push(q);
                // competitor variant
                if (ctx.competitors && ctx.competitors.length) {
                    for (const comp of ctx.competitors.slice(0, 2)) {
                        candidatesForTemplate.push(q.replace(ctx.category ?? ctx.entity, comp));
                    }
                }
            }
            for (const n of candidatesForTemplate) {
                const key = normalizeWhitespace(n.toLowerCase());
                if (seenQueries.has(key)) continue;
                seenQueries.add(key);
                const intentDepthScore = scoreIntentDepth(fam, ctx);
                const naturalnessScore = scoreNaturalness(n);
                const entityMatchScore = n.toLowerCase().includes(ctx.entity.toLowerCase()) ? 1 : 0.5;
                tmplOut.push({ query: n, family: fam, intentDepthScore, naturalnessScore, entityMatchScore });
            }
        }
        // Interleave templates too, so each template phrasing gets represented.
        const famOut: QueryCandidate[] = [];
        for (let i = 0; perTemplate.some((t) => i < t.length); i += 1) {
            for (const t of perTemplate) if (t[i]) famOut.push(t[i]);
        }
        byFamily.set(fam, famOut);
    }
    for (let round = 0; out.length < conf.maxCandidates; round += 1) {
        let added = false;
        for (const fam of families) {
            const next = byFamily.get(fam)?.[round];
            if (!next) continue;
            out.push(next);
            added = true;
            if (out.length >= conf.maxCandidates) break;
        }
        if (!added) break;
    }

    // Geo expansion: generate context-driven variants instead of hard-coded nearby towns.
    // Create sensible variants such as "{city} area", "{city} and surrounding areas", "near {city}",
    // and "{geo} region" to broaden geographic coverage without relying on external data.
    if (conf.geoExpansion && ctx.geo) {
        const extras: QueryCandidate[] = [];
        const baseGeo = ctx.geo.trim();
        const cityOnly = baseGeo.split(',')[0].trim();
        const suffixes = ['area', 'and surrounding areas', 'nearby', 'region', 'and surrounding areas'];
        const templates = [
            `${cityOnly} {suffix}`,
            `${baseGeo} {suffix}`,
            `near ${cityOnly}`,
            `${cityOnly} and surrounding areas`,
            `${baseGeo} and surrounding areas`,
        ];

        for (const t of templates) {
            for (const suf of suffixes) {
                const variant = normalizeWhitespace(t.replace('{suffix}', suf));
                for (const base of out.slice(0, 8)) {
                    const q = base.query.replace(baseGeo, variant).replace(cityOnly, variant);
                    if (q && q.length > 0) {
                        extras.push({ ...base, query: normalizeWhitespace(q) });
                    }
                    if (extras.length + out.length >= conf.maxCandidates) break;
                }
                if (extras.length + out.length >= conf.maxCandidates) break;
            }
            if (extras.length + out.length >= conf.maxCandidates) break;
        }
        out.push(...extras.slice(0, Math.max(0, conf.maxCandidates - out.length)));
    }

    // deterministic stable sort: by intentDepthScore desc, naturalness desc
    out.sort((a, b) => {
        if (b.intentDepthScore !== a.intentDepthScore) return b.intentDepthScore - a.intentDepthScore;
        if (b.naturalnessScore !== a.naturalnessScore) return b.naturalnessScore - a.naturalnessScore;
        return a.query.localeCompare(b.query);
    });

    return out.slice(0, conf.maxCandidates);
}

/** Diversity selector (MMR-lite) without embeddings. Deterministic. */
export function selectDiverseQueries(
    candidates: QueryCandidate[],
    selected = 12,
    lambda = 0.7,
): QueryCandidate[] {
    if (!candidates || candidates.length === 0) return [];
    // remove exact duplicates first preserving highest score
    const seen = new Map<string, QueryCandidate>();
    for (const c of candidates) {
        const k = normalizeWhitespace(c.query.toLowerCase());
        const existing = seen.get(k);
        if (!existing) seen.set(k, c);
        else {
            // keep the one with higher intentDepthScore then naturalness
            if (
                c.intentDepthScore > existing.intentDepthScore ||
                (c.intentDepthScore === existing.intentDepthScore && c.naturalnessScore > existing.naturalnessScore)
            ) {
                seen.set(k, c);
            }
        }
    }
    const unique = Array.from(seen.values());

    // greedy MMR-like selection
    const selectedList: QueryCandidate[] = [];
    const remaining = unique.slice();
    // sort remaining by intentDepthScore desc as tiebreaker
    remaining.sort((a, b) => b.intentDepthScore - a.intentDepthScore || b.naturalnessScore - a.naturalnessScore || a.query.localeCompare(b.query));

    while (selectedList.length < Math.min(selected, remaining.length)) {
        if (selectedList.length === 0) {
            selectedList.push(remaining.shift() as QueryCandidate);
            continue;
        }
        let bestIdx = 0;
        let bestScore = -Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const cand = remaining[i];
            const maxSim = Math.max(...selectedList.map((s) => jaccard(s.query, cand.query)));
            const score = lambda * cand.intentDepthScore + (1 - lambda) * cand.naturalnessScore - maxSim;
            // deterministic tie: include index
            const tieBreaker = -i * 1e-6;
            const final = score + tieBreaker;
            if (final > bestScore) { bestScore = final; bestIdx = i; }
        }
        selectedList.push(remaining.splice(bestIdx, 1)[0]);
    }

    return selectedList;
}

export default { generateQueryCandidates, selectDiverseQueries };
