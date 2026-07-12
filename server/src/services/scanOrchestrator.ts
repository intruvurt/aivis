/**
 * scanOrchestrator.ts
 *
 * Runs the live streaming scan pipeline, emitting ScanEvent objects at each
 * stage so callers can forward them over SSE or any other transport.
 *
 * Flow:
 *   SCAN_STARTED → HTML_FETCHED → DOM_PARSED → cite:add* →
 *   ENTITY_EXTRACTED* → INTERPRETATION → score:update* → SCAN_COMPLETED
 */

import crypto from 'node:crypto';
import { scrapeWebsite } from './scraper.js';
import { extractEvidenceFromScrape } from './evidenceExtractor.js';
import { scoreEvidence } from './scoringEngine.js';
import { buildGroundedAudit, sanitizeNarrative } from './audit/grounding/index.js';
import { scoreCitationModel, mapScoringResultToLedgerInput } from './citationModelScorer.js';
import { buildCausalityGraph } from './citationCausalityGraph.js';
import { buildPreviewResult } from './previewScanner.js';
import { filterCitations, hashHtmlSnapshot } from './citationFilter.js';
import {
    buildExaFindSimilarQueries,
    buildExaRoundupQueries,
    deepWebAuditWithExa,
    findSimilarWithExa,
    isExaConfigured,
    searchExaRaw,
} from './exaService.js';
import { writeVisibilityEvent } from './visibilityEventLedger.js';
import { persistCiteLedger } from './bragGate.js';
import { getPool } from './postgresql.js';
import type {
    ScanEvent,
    CiteEntry,
    CiteLedgerEntry,
    EntityRef,
    ScoringCategory,
} from '@aivis/shared-types';


type FixPatchType = 'content_addition' | 'schema_markup' | 'meta_update' | 'redirect' | 'canonical';

function buildStreamingContentPatch(params: {
    issueFingerprint: string;
    citeRefs: string[];
    targetUrl: string;
    rejectedCount: number;
}): string {
    const safeTargetUrl = params.targetUrl.replace(/\r?\n/g, ' ').trim();
    const refs = params.citeRefs.join(', ');
    return [
        'diff --git a/content/aivis-citation-evidence.md b/content/aivis-citation-evidence.md',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/content/aivis-citation-evidence.md',
        '@@ -0,0 +1,16 @@',
        '+# Citation Evidence Expansion',
        '+',
        `+Target URL: ${safeTargetUrl}`,
        `+Issue fingerprint: ${params.issueFingerprint}`,
        `+Citation references: ${refs}`,
        '+',
        '+## Required content addition',
        `+Add a source-backed section to the target page that expands the ${params.rejectedCount} filtered citation signals into crawlable, high-confidence claims.`,
        '+Each added claim must include the cited source URL, publication context, and the entity name exactly as it should appear in AI answers.',
        '+',
        '+## Acceptance check',
        '+Re-run the AiVIS scan and confirm the same cite references are no longer rejected by the citation filter.',
        '+',
    ].join('\n');
}

// Categories that contribute to each display layer (canonical avs-v3 dimensions)
const CRAWL_CATEGORIES: ScoringCategory[] = [
    'crawlability_bot_access',
    'renderability_page_speed',
    'indexability_link_graph',
];
const AUTHORITY_CATEGORIES: ScoringCategory[] = [
    'authority_eeat',
    'citation_signal_quality',
    'security_trust_signals',
];
const SEMANTIC_CATEGORIES: ScoringCategory[] = [
    'schema_structured_data',
    'entity_heading_signals',
    'meta_tags_open_graph',
    'content_depth',
];

function avgScore(cats: ScoringCategory[], categoryMap: Map<ScoringCategory, number>): number {
    const vals = cats.map((c) => categoryMap.get(c) ?? 50);
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

function countSemanticChunks(body: string | null | undefined): number {
    const text = String(body || '').trim();
    if (!text) return 0;

    const paragraphChunks = text
        .split(/\n\s*\n+/)
        .map((chunk) => chunk.trim())
        .filter((chunk) => chunk.split(/\s+/).filter(Boolean).length >= 20);

    if (paragraphChunks.length > 0) {
        return paragraphChunks.length;
    }

    const words = text.split(/\s+/).filter(Boolean);
    return Math.max(1, Math.ceil(words.length / 120));
}

function requireCiteRefsOrThrow(citeRefs: string[], eventType: 'score:update' | 'issue:add' | 'fix:add'): string[] {
    if (!Array.isArray(citeRefs) || citeRefs.length === 0) {
        throw new Error(`Contract violation: ${eventType} requires non-empty citeRefs`);
    }
    return citeRefs;
}

/** Derive a stable ID for a cite entry from its evidence key and source */
function citeId(evidenceKey: string, source: string): string {
    return crypto
        .createHash('sha1')
        .update(`${evidenceKey}:${source}`)
        .digest('hex')
        .slice(0, 16);
}

/** Evidence family → entity type label */
const FAMILY_ENTITY_MAP: Record<string, string> = {
    source: 'Source',
    signal: 'Signal',
    fact: 'Fact',
    relationship: 'Relationship',
};

// ── Schema type → business category mapping ──────────────────────────────────
const SCHEMA_TYPE_CATEGORY: Record<string, string> = {
    SoftwareApplication: 'SaaS / Software',
    WebApplication: 'SaaS / Software',
    MobileApplication: 'Mobile App',
    Organization: 'Organization',
    Corporation: 'Corporation',
    LocalBusiness: 'Local Business',
    Store: 'Retail / E-commerce',
    Product: 'Product',
    Service: 'Service Provider',
    ProfessionalService: 'Professional Service',
    FinancialService: 'Financial Service',
    EducationalOrganization: 'Education',
    NewsMediaOrganization: 'Media / News',
    Person: 'Personal Brand',
};

/**
 * Extracts real named business entities from scraper JSON-LD, OG tags, and
 * headings.  Returns a deduplicated list of EntityRef with actual names, not
 * SSFF family labels.
 */
function extractNamedEntities(scrapeData: import('./scraper.js').ScrapeResult['data']): EntityRef[] {
    const seen = new Set<string>();
    const results: EntityRef[] = [];

    const push = (name: string, type: string, confidence: number) => {
        const key = name.trim().toLowerCase();
        if (key.length < 2 || seen.has(key)) return;
        seen.add(key);
        results.push({ name: name.trim(), type, confidence });
    };

    // 1. JSON-LD structured entities, highest confidence
    const ldItems: unknown[] = Array.isArray(scrapeData.structuredData?.raw)
        ? scrapeData.structuredData!.raw
        : [];

    const flattenLd = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        const rec = node as Record<string, unknown>;
        const rawType = rec['@type'];
        const types: string[] = Array.isArray(rawType)
            ? (rawType as string[])
            : typeof rawType === 'string'
                ? [rawType]
                : [];
        const nameStr = typeof rec.name === 'string' ? rec.name.trim() : '';

        for (const t of types) {
            const category = SCHEMA_TYPE_CATEGORY[t];
            if (category && nameStr) {
                push(nameStr, category, 0.97);
            }
        }

        // Flatten @graph arrays
        if (Array.isArray(rec['@graph'])) {
            (rec['@graph'] as unknown[]).forEach(flattenLd);
        }
    };

    ldItems.forEach(flattenLd);

    // 2. OG site name, high confidence when set explicitly
    const ogSite = scrapeData.meta?.ogTitle || '';
    // ogTitle is usually page-level; prefer JSON-LD for site name

    // 3. Page title brand name, split off suffix separators (| ·, -)
    const titleRaw = (scrapeData.title || '').trim();
    if (titleRaw) {
        const parts = titleRaw.split(/[|·\-–,]/).map((p) => p.trim()).filter((p) => p.length > 1);
        const brandPart = parts[parts.length - 1] || parts[0] || titleRaw;
        if (brandPart && brandPart.length > 1 && brandPart.length < 80) {
            push(brandPart, 'Brand / Product', 0.75);
        }
    }

    // 4. H1 headings as entity anchors, medium confidence
    const h1s = scrapeData.headings?.h1 || [];
    for (const h of h1s.slice(0, 3)) {
        const clean = h.trim();
        if (clean.length > 3 && clean.length < 120) {
            push(clean, 'Content Entity', 0.6);
        }
    }

    return results;
}

/**
 * Extracts a structured business identity card from available scraper data.
 * Never invents or infers, only surfaces what is explicitly present.
 */
function extractBusinessIdentity(scrapeData: import('./scraper.js').ScrapeResult['data'], url: string): {
    name: string;
    description: string;
    category: string;
    logo: string | null;
    url: string;
    social_profiles: string[];
    tagline: string | null;
    founded_year: number | null;
    pricing_page: string | null;
    about_page: string | null;
    features: string[];
    schema_types: string[];
    is_spa: boolean;
    spa_framework: string[];
    js_dependency_score: number;
    hydration_delta: number;
} {
    const ldItems: unknown[] = Array.isArray(scrapeData.structuredData?.raw)
        ? scrapeData.structuredData!.raw
        : [];

    let name = '';
    let description = '';
    let category = '';
    let logo: string | null = null;
    let tagline: string | null = null;
    let founded_year: number | null = null;
    const social_profiles: string[] = [];
    const features: string[] = [];

    const flattenLd = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        const rec = node as Record<string, unknown>;
        const rawType = rec['@type'];
        const types: string[] = Array.isArray(rawType)
            ? (rawType as string[])
            : typeof rawType === 'string'
                ? [rawType]
                : [];

        for (const t of types) {
            if (SCHEMA_TYPE_CATEGORY[t] && !category) {
                category = SCHEMA_TYPE_CATEGORY[t];
            }
        }

        if (!name && typeof rec.name === 'string') name = rec.name.trim();
        if (!description && typeof rec.description === 'string') description = rec.description.trim();
        if (!tagline && typeof rec.slogan === 'string') tagline = rec.slogan.trim();

        if (!logo) {
            if (typeof rec.logo === 'string') logo = rec.logo;
            else if (rec.logo && typeof rec.logo === 'object') {
                const logoObj = rec.logo as Record<string, unknown>;
                if (typeof logoObj.url === 'string') logo = logoObj.url;
                else if (typeof logoObj.contentUrl === 'string') logo = logoObj.contentUrl;
            }
        }

        if (Array.isArray(rec.sameAs)) {
            for (const s of rec.sameAs) {
                if (typeof s === 'string' && !social_profiles.includes(s)) {
                    social_profiles.push(s);
                }
            }
        } else if (typeof rec.sameAs === 'string' && !social_profiles.includes(rec.sameAs)) {
            social_profiles.push(rec.sameAs);
        }

        if (typeof rec.foundingDate === 'string') {
            const yr = parseInt(rec.foundingDate, 10);
            if (yr > 1800 && yr <= new Date().getFullYear()) founded_year = yr;
        }

        if (Array.isArray(rec.featureList)) {
            for (const f of rec.featureList) {
                if (typeof f === 'string' && !features.includes(f)) features.push(f);
            }
        }

        if (Array.isArray(rec['@graph'])) {
            (rec['@graph'] as unknown[]).forEach(flattenLd);
        }
    };

    ldItems.forEach(flattenLd);

    // Fallbacks from meta/OG
    if (!name) name = scrapeData.meta?.ogTitle || scrapeData.title || '';
    if (!description) description = scrapeData.meta?.ogDescription || scrapeData.meta?.description || '';

    // Detect pricing and about pages from internal links
    const internalLinks = scrapeData.links?.internalAnchors || [];
    let pricing_page: string | null = null;
    let about_page: string | null = null;

    for (const link of internalLinks) {
        const href = (link.href || '').toLowerCase();
        const text = (link.text || '').toLowerCase();
        if (!pricing_page && (href.includes('/pricing') || href.includes('/plans') || text.includes('pricing') || text.includes('plans'))) {
            pricing_page = link.href;
        }
        if (!about_page && (href.includes('/about') || href.includes('/company') || text.includes('about us') || text.includes('about'))) {
            about_page = link.href;
        }
    }

    const jsDet = scrapeData.javascriptDetection;
    const spa_framework = Array.isArray(jsDet?.js_dependency_detection?.framework_signatures)
        ? jsDet.js_dependency_detection.framework_signatures
        : [];
    const js_dependency_score =
        typeof jsDet?.js_dependency_detection?.js_dependency_score === 'number'
            ? jsDet.js_dependency_detection.js_dependency_score
            : 0;
    const hydration_delta =
        typeof jsDet?.hydration_completion_detection?.hydration_delta === 'number'
            ? jsDet.hydration_completion_detection.hydration_delta
            : 0;
    const is_spa = js_dependency_score > 0.55 || spa_framework.length > 0;

    const schema_types = scrapeData.structuredData?.uniqueTypes || [];

    return {
        name: name.slice(0, 200),
        description: description.slice(0, 600),
        category: category || 'Website',
        logo,
        url,
        social_profiles: social_profiles.slice(0, 10),
        tagline,
        founded_year,
        pricing_page,
        about_page,
        features: features.slice(0, 10),
        schema_types,
        is_spa,
        spa_framework,
        js_dependency_score: Math.round(js_dependency_score * 100) / 100,
        hydration_delta: Math.round(hydration_delta * 100) / 100,
    };
}

/**
 * Discover audit-worthy navigation endpoints from internal anchors + sitemap.
 * This enables deeper multi-page monitoring and automation scheduling.
 */
function discoverNavigationUrls(scrapeData: import('./scraper.js').ScrapeResult['data'], baseUrl: string): {
    about: string | null;
    pricing: string | null;
    docs: string | null;
    api: string | null;
    blog: string | null;
    contact: string | null;
    features: string | null;
    login: string | null;
    signup: string | null;
    legal: string | null;
    all_discovered: string[];
    missing_priority_paths: string[];
    discovery_source: {
        internal_anchor_count: number;
        sitemap_url_count: number;
    };
} {
    const toAbsolute = (href: string): string | null => {
        const v = String(href || '').trim();
        if (!v) return null;
        try {
            return new URL(v, baseUrl).toString();
        } catch {
            return null;
        }
    };

    const anchors = scrapeData.links?.internalAnchors || [];
    const sitemapUrls = Array.isArray(scrapeData.sitemap?.sitemapUrls) ? scrapeData.sitemap!.sitemapUrls! : [];

    const candidates = new Set<string>();
    for (const a of anchors) {
        const abs = toAbsolute(a.href || '');
        if (abs) candidates.add(abs);
    }
    for (const sm of sitemapUrls) {
        const abs = toAbsolute(sm || '');
        if (abs) candidates.add(abs);
    }

    const all_discovered = Array.from(candidates);

    const pick = (patterns: RegExp[]): string | null => {
        for (const u of all_discovered) {
            const lower = u.toLowerCase();
            if (patterns.some((re) => re.test(lower))) return u;
        }
        return null;
    };

    const about = pick([/\/about(\/|$)/, /\/company(\/|$)/, /\/team(\/|$)/]);
    const pricing = pick([/\/pricing(\/|$)/, /\/plans(\/|$)/, /\/plan(\/|$)/]);
    const docs = pick([/\/docs(\/|$)/, /\/documentation(\/|$)/, /\/help(\/|$)/, /\/guides?(\/|$)/]);
    const api = pick([/\/api(\/|$)/, /\/developers?(\/|$)/, /\/reference(\/|$)/]);
    const blog = pick([/\/blog(\/|$)/, /\/news(\/|$)/, /\/insights?(\/|$)/]);
    const contact = pick([/\/contact(\/|$)/, /\/support(\/|$)/]);
    const features = pick([/\/features?(\/|$)/, /\/product(\/|$)/, /\/solutions?(\/|$)/]);
    const login = pick([/\/login(\/|$)/, /\/signin(\/|$)/, /\/sign-in(\/|$)/]);
    const signup = pick([/\/signup(\/|$)/, /\/register(\/|$)/, /\/start(\/|$)/, /\/trial(\/|$)/]);
    const legal = pick([/\/privacy(\/|$)/, /\/terms(\/|$)/, /\/legal(\/|$)/, /\/gdpr(\/|$)/]);

    const missing_priority_paths: string[] = [];
    if (!about) missing_priority_paths.push('about');
    if (!pricing) missing_priority_paths.push('pricing');
    if (!docs && !api) missing_priority_paths.push('docs_or_api');
    if (!contact) missing_priority_paths.push('contact');

    return {
        about,
        pricing,
        docs,
        api,
        blog,
        contact,
        features,
        login,
        signup,
        legal,
        all_discovered: all_discovered.slice(0, 200),
        missing_priority_paths,
        discovery_source: {
            internal_anchor_count: anchors.length,
            sitemap_url_count: sitemapUrls.length,
        },
    };
}

/**
 * Derives citation and visibility gaps inline from evidence + scraper data,
 * without requiring the full IntelligenceAnalysisResponse from the deep pipeline.
 * Returns a minimal gap list for the scan stream.
 */
function deriveInlineGaps(
    scrapeData: import('./scraper.js').ScrapeResult['data'],
    scoring: ReturnType<typeof import('./scoringEngine.js').scoreEvidence>,
    identity: ReturnType<typeof extractBusinessIdentity>,
    navigationUrls: ReturnType<typeof discoverNavigationUrls>,
    url: string,
): Array<{
    gap_type: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    description: string;
    estimated_uplift: number;
    fix_hint: string;
}> {
    const gaps: Array<{
        gap_type: string;
        severity: 'critical' | 'high' | 'medium' | 'low';
        description: string;
        estimated_uplift: number;
        fix_hint: string;
    }> = [];

    const catMap = new Map<string, number>();
    for (const cat of scoring.categories) catMap.set(cat.category, cat.score_0_100);

    // ── Schema / entity definition gaps ──────────────────────────────────────
    const hasOrgSchema = identity.schema_types.some((t) =>
        /Organization|LocalBusiness|Corporation|SoftwareApplication|WebApplication/i.test(t)
    );
    if (!hasOrgSchema) {
        gaps.push({
            gap_type: 'schema_gap',
            severity: 'critical',
            description: `No Organization or SoftwareApplication schema detected. AI answer engines cannot attribute "${identity.name || url}" to a verified entity without machine-readable identity markup.`,
            estimated_uplift: 22,
            fix_hint: 'Add JSON-LD @type:Organization (or SoftwareApplication) with name, description, url, logo, and sameAs social profiles.',
        });
    }

    // ── FAQ schema gap ────────────────────────────────────────────────────────
    if (!(scrapeData.structuredData?.hasFAQ)) {
        gaps.push({
            gap_type: 'schema_gap',
            severity: 'high',
            description: 'No FAQPage schema detected. FAQ structured data is the primary vector through which AI engines extract answer-format content from pages.',
            estimated_uplift: 14,
            fix_hint: 'Add a FAQPage JSON-LD block with 5-8 question/answer pairs covering what your product does, who it is for, and how it differs from alternatives.',
        });
    }

    // ── Content density gap ───────────────────────────────────────────────────
    const wordCount = scrapeData.wordCount ?? 0;
    if (wordCount < 500) {
        const sev: 'critical' | 'high' | 'medium' | 'low' = wordCount < 150 ? 'critical' : wordCount < 300 ? 'high' : 'medium';
        gaps.push({
            gap_type: 'content_density_gap',
            severity: sev,
            description: `Page contains only ${wordCount} words. AI engines require a minimum of ~500 substantive words to extract quotable blocks. Content this sparse is typically skipped.`,
            estimated_uplift: Math.round((500 - wordCount) / 12),
            fix_hint: 'Expand the page with a clear product description, feature breakdown, use-case sections, and an FAQ. Every section should directly answer a question a user might type into an AI.',
        });
    }

    // ── No llms.txt (non-Google ecosystem optimization only) ────────────────
    if (!(scrapeData.llmsTxt?.present)) {
        gaps.push({
            gap_type: 'citation_absence',
            severity: 'low',
            description: 'No /llms.txt file found. This has no special ranking impact in Google Search generative features, but can still help some non-Google agentic/RAG ingestion workflows.',
            estimated_uplift: 3,
            fix_hint: 'Treat /llms.txt as optional. Prioritize crawlability, entity clarity, and high-value structured content first; add llms.txt only if you target tool-driven agent ingestion.',
        });
    }

    // ── SPA / JS-rendered content gap ─────────────────────────────────────────
    if (identity.is_spa && identity.hydration_delta > 0.4) {
        gaps.push({
            gap_type: 'citation_absence',
            severity: 'high',
            description: `Page appears to be a JavaScript-rendered SPA (framework: ${identity.spa_framework.join(', ') || 'unknown'}, hydration delta: ${(identity.hydration_delta * 100).toFixed(0)}%). AI crawlers that do not execute JavaScript will see an empty shell and cannot extract content.`,
            estimated_uplift: 18,
            fix_hint: 'Enable server-side rendering (SSR) or static site generation (SSG). Ensure critical entity content (name, description, FAQ) is present in the initial HTML response before JavaScript executes.',
        });
    }

    // ── Missing sameAs / social profiles ──────────────────────────────────────
    if (identity.social_profiles.length === 0) {
        gaps.push({
            gap_type: 'authority_gap',
            severity: 'medium',
            description: 'No sameAs links found in structured data. AI engines use sameAs to cross-reference your entity across platforms (LinkedIn, Crunchbase, Wikipedia, GitHub, etc.), without them your entity cannot be grounded.',
            estimated_uplift: 10,
            fix_hint: 'Add sameAs to your Organization JSON-LD pointing to your LinkedIn company page, Crunchbase profile, Twitter/X page, GitHub org, and any Wikipedia or Wikidata entry.',
        });
    }

    // ── AI crawler blocked ────────────────────────────────────────────────────
    const crawlerAccess = scrapeData.aiCrawlerAccess || {};
    const blockedCrawlers = Object.entries(crawlerAccess)
        .filter(([, allowed]) => allowed === false)
        .map(([agent]) => agent);
    if (blockedCrawlers.length > 0) {
        gaps.push({
            gap_type: 'citation_absence',
            severity: 'critical',
            description: `${blockedCrawlers.length} AI crawlers are blocked by robots.txt: ${blockedCrawlers.slice(0, 4).join(', ')}. These crawlers cannot index the page, making citation impossible.`,
            estimated_uplift: 25,
            fix_hint: `Remove the Disallow: / rules for ${blockedCrawlers.slice(0, 4).join(', ')} from robots.txt. If content protection is needed, gate by API key or login, not by crawler block.`,
        });
    }

    // ── Low semantic score gap ─────────────────────────────────────────────────
    const semanticScore = avgScore(SEMANTIC_CATEGORIES, catMap as Map<ScoringCategory, number>);
    if (semanticScore < 45) {
        gaps.push({
            gap_type: 'content_density_gap',
            severity: semanticScore < 30 ? 'critical' : 'high',
            description: `Semantic layer score is ${semanticScore}/100. Content lacks the structural depth (clear headings, defined sections, question-format blocks) that AI models use to extract and verify facts.`,
            estimated_uplift: Math.round((60 - semanticScore) * 0.4),
            fix_hint: 'Add question-format H2/H3 headings, explicit feature comparisons, numbered process steps, and a definitions block for key terms your audience uses.',
        });
    }

    // ── Site architecture discoverability gap ─────────────────────────────────
    if (navigationUrls.missing_priority_paths.length >= 2) {
        gaps.push({
            gap_type: 'query_coverage_gap',
            severity: 'medium',
            description: `Navigation discovery is incomplete for high-intent pages: ${navigationUrls.missing_priority_paths.join(', ')}. Without clearly crawlable about/pricing/docs/contact endpoints, answer engines have less evidence to resolve entity, offering, and trust signals.`,
            estimated_uplift: 12,
            fix_hint: 'Expose dedicated crawlable URLs for about, pricing, docs/api, and contact pages via primary navigation and include them in sitemap.xml.',
        });
    }

    return gaps.sort((a, b) => {
        const o = { critical: 0, high: 1, medium: 2, low: 3 };
        return o[a.severity] - o[b.severity];
    });
}

/** Friendly interpretation messages keyed by SSFF family */
const FAMILY_MESSAGES: Record<string, string> = {
    source: 'Verifying source authority and provenance anchors',
    signal: 'Extracting semantic signal density and keyword coverage',
    fact: 'Mapping factual claims against verifiable evidence',
    relationship: 'Resolving entity relationships and citation graph edges',
};

type StrictSynthesisEnvelope = {
    schema: 'aivis.strict-evidence-envelope.v1';
    sourcePolicy: 'firecrawl+exa_only';
    firecrawl: {
        methodUsed: boolean;
        url: string;
        title: string;
        canonical: string;
        metaDescription: string;
        h1: string[];
        h2: string[];
        jsonLdCount: number;
        robotsFetched: boolean;
        llmsTxtPresent: boolean;
        sitemapPresent: boolean;
        wordCount: number;
        citeIds: string[];
    };
    exa: {
        configured: boolean;
        findSimilarQueries: string[];
        roundupQueries: string[];
        findSimilarSourceUrls: string[];
        roundupSourceUrls: string[];
        citeIds: string[];
    };
};

export async function runScan(
    url: string,
    emit: (event: ScanEvent) => void,
    options?: { scanId?: string },
): Promise<void> {
    const startMs = new Date().getTime();
    const runtimeScanId = String(options?.scanId || '').trim();

    const rawEmit = emit;
    emit = (event: ScanEvent) => {
        rawEmit(event);
        if (event.type === 'PIPELINE_STAGE') {
            rawEmit({
                type: 'scan:progress',
                step: String(event.stage),
                percent: Math.round(Math.max(0, Math.min(1, Number(event.progress || 0))) * 100),
                stage: event.stage,
                timestamp: Number(event.timestamp || new Date().getTime()),
            });
        }
    };

    const emitIssueAdd = (issue: {
        id: string;
        fingerprint: string;
        citeRefs: string[];
        severity: 'critical' | 'high' | 'medium' | 'low';
        category: string;
    }) => {
        emit({
            type: 'issue:add',
            issue: {
                ...issue,
                citeRefs: requireCiteRefsOrThrow(issue.citeRefs, 'issue:add'),
            },
        });
    };

    const emitFixAdd = (fix: {
        id: string;
        fixArtifactId: string;
        issueFingerprint: string;
        citeRefs: string[];
        patchType: FixPatchType;
        patchContent: string;
        targetUrl: string;
        prUrl?: string;
    }) => {
        emit({
            type: 'fix:add',
            fix: {
                ...fix,
                citeRefs: requireCiteRefsOrThrow(fix.citeRefs, 'fix:add'),
            },
        });
    };

    const emitScoreUpdate = (
        layer: 'crawl' | 'semantic' | 'authority' | 'interpretation',
        value: number,
        citeRefs: string[],
    ) => {
        const enforcedRefs = requireCiteRefsOrThrow(citeRefs, 'score:update');
        emit({
            type: 'score:update',
            layer,
            value,
            citeRefs: enforcedRefs,
            refs: {
                crawl: enforcedRefs,
                semantic: enforcedRefs,
                authority: enforcedRefs,
                interpretation: enforcedRefs,
            },
        });
    };

    emit({ type: 'SCAN_STARTED', url, ts: startMs });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'ingesting',
        progress: 0.05,
        payload: { url },
        timestamp: new Date().getTime(),
    });

    // ── Stage 1: Fetch HTML ───────────────────────────────────────────────────
    let scrapeResult: Awaited<ReturnType<typeof scrapeWebsite>>;
    try {
        scrapeResult = await scrapeWebsite(url);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not fetch page';
        emit({ type: 'ERROR', stage: 'HTML_FETCH', message: msg });
        return;
    }

    const htmlBytes = scrapeResult.data.html?.length ?? 0;
    emit({ type: 'HTML_FETCHED', bytes: htmlBytes });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'ingesting',
        progress: 1,
        payload: { bytes: htmlBytes },
        timestamp: new Date().getTime(),
    });

    // Approximate DOM node count from the raw HTML length (one tag ≈ 80 bytes)
    const estimatedNodes = Math.max(10, Math.round(htmlBytes / 80));
    emit({ type: 'DOM_PARSED', nodes: estimatedNodes });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'chunking',
        progress: 0.3,
        payload: { estimated_nodes: estimatedNodes },
        timestamp: new Date().getTime(),
    });

    // ── Stage 2: Extract evidence / cites ────────────────────────────────────
    let evidence: ReturnType<typeof extractEvidenceFromScrape>;
    try {
        evidence = extractEvidenceFromScrape(scrapeResult);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Evidence extraction failed';
        emit({ type: 'ERROR', stage: 'CITE_EXTRACT', message: msg });
        return;
    }

    const semanticChunkCount = countSemanticChunks(scrapeResult.data.body);
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'chunking',
        progress: 1,
        payload: {
            chunks: semanticChunkCount,
            evidence_items: evidence.length,
            rendered_word_count: scrapeResult.data.wordCount ?? 0,
        },
        timestamp: new Date().getTime(),
    });

    // ── Stage 2b: Citation filter ─────────────────────────────────────────────
    // Hash the raw HTML once, this is the immutable upstream anchor for all
    // cites produced from this page render.
    const htmlHash = hashHtmlSnapshot(scrapeResult.data.html ?? '');

    // Run every evidence item through the deterministic reliability scorer.
    // Only items with reliability_score >= 0.98 are granted a Citation Handle
    // and emitted to the stream, this is the single-writer commit gate.
    const filterResults = filterCitations(evidence, { htmlHash });
    const accepted = filterResults.filter((r) => r.accepted);
    const rejectedCount = filterResults.length - accepted.length;
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'embedding',
        progress: 1,
        payload: {
            candidate_chunks: filterResults.length,
            accepted_chunks: accepted.length,
            rejected_chunks: rejectedCount,
        },
        timestamp: new Date().getTime(),
    });

    if (rejectedCount > 0) {
        // Emit a single diagnostic event so operators can see the rejection rate
        // without exposing individual rejected items to the client stream.
        emit({
            type: 'INTERPRETATION',
            message: `Citation filter: ${accepted.length} accepted, ${rejectedCount} rejected (reliability < 0.98)`,
            cite_ids: [],
        });

    }

    // Emit each accepted cite (cap at 30 to keep the stream lightweight)
    const cappedCites = accepted.slice(0, 30);
    for (const { cite } of cappedCites) {
        emit({ type: 'cite:add', cite });
    }

    const firecrawlCiteIds = scrapeResult.scrapeMethod === 'firecrawl'
        ? cappedCites.map(({ cite }) => cite.id).filter(Boolean)
        : [];
    const exaCiteIds: string[] = [];
    let exaFindSimilarQueries: string[] = [];
    let exaRoundupQueries: string[] = [];
    let exaFindSimilarSourceUrls: string[] = [];
    let exaRoundupSourceUrls: string[] = [];

    // ── Stage 2c: Deterministic external evidence discovery (Exa) ───────────
    // This stage is deterministic by construction: query plans are generated via
    // helper templates, then executed as-is without model-authored query drift.
    if (isExaConfigured()) {
        try {
            const headingHints = [
                ...(scrapeResult.data.headings?.h1 || []).slice(0, 1),
                ...(scrapeResult.data.headings?.h2 || []).slice(0, 3),
            ];

            const findSimilarPlan = buildExaFindSimilarQueries({
                targetUrl: url,
                brandName: scrapeResult.data.title,
                topicHints: headingHints,
                maxQueries: 4,
            });
            const roundupPlan = buildExaRoundupQueries({
                targetUrl: url,
                brandName: scrapeResult.data.title,
                topicHints: headingHints,
                maxQueries: 5,
            });

            exaFindSimilarQueries = findSimilarPlan.queries;
            exaRoundupQueries = roundupPlan.queries;

            const fallbackQuery = exaFindSimilarQueries[0] || `sites similar to ${new URL(url).hostname.replace(/^www\./i, '')}`;

            const [similarRows, roundupRows] = await Promise.all([
                findSimilarWithExa({
                    targetUrl: url,
                    numResults: 8,
                    type: 'deep',
                    includeText: true,
                    fallbackQuery,
                }),
                Promise.all(
                    exaRoundupQueries.slice(0, 3).map((query) =>
                        searchExaRaw(query, {
                            numResults: 6,
                            type: 'deep',
                            includeText: false,
                        }),
                    ),
                ),
            ]);

            exaFindSimilarSourceUrls = Array.from(
                new Set(similarRows.map((row) => String(row.href || '').trim()).filter(Boolean)),
            ).slice(0, 12);
            exaRoundupSourceUrls = Array.from(
                new Set(roundupRows.flat().map((row) => String(row.href || '').trim()).filter(Boolean)),
            ).slice(0, 20);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[scanOrchestrator] Exa deterministic query stage failed (non-fatal):', msg);
        }
    }

    // ── Stage 2c: Exa deep-web citation enrichment ──────────────────────────
    // Emits additional cite:add entries sourced from Exa and persists the same
    // evidence lineage in visibility_events for replay/audit use.
    if (isExaConfigured() && runtimeScanId) {
        const queryContext = [
            `site:${url}`,
            ...exaFindSimilarQueries.slice(0, 2),
            ...exaRoundupQueries.slice(0, 2),
        ]
            .join(' ')
            .trim();

        if (queryContext) {
            try {
                const { items, citeEvents } = await deepWebAuditWithExa({
                    queryContext,
                    scanId: runtimeScanId,
                    claimIdPrefix: 'scan-exa',
                    parentHash: htmlHash,
                    numResults: 10,
                    type: 'deep',
                });

                const orderedEvents = [...citeEvents].sort(
                    (a, b) => Number(a.payload.ledgerSequence) - Number(b.payload.ledgerSequence),
                );
                const exaLedger: CiteLedgerEntry[] = [];
                let previousHash = '0'.repeat(64);

                for (const evt of orderedEvents) {
                    const contentHash = crypto
                        .createHash('sha256')
                        .update(
                            JSON.stringify({
                                brag_id: `EXA-${evt.payload.claimId}`,
                                source: 'exa:deep',
                                title: evt.payload.sourceUrl,
                                severity: 'info',
                                evidence_key: evt.payload.citeId,
                            }),
                            'utf8',
                        )
                        .digest('hex');
                    const chainHash = crypto
                        .createHash('sha256')
                        .update(previousHash + contentHash, 'utf8')
                        .digest('hex');

                    exaLedger.push({
                        sequence: Number(evt.payload.ledgerSequence),
                        brag_id: `EXA-${evt.payload.claimId}`,
                        content_hash: contentHash,
                        previous_hash: previousHash,
                        chain_hash: chainHash,
                        timestamp: evt.payload.timestamp,
                    });

                    previousHash = chainHash;
                }

                for (let i = 0; i < citeEvents.length; i += 1) {
                    const evt = citeEvents[i];
                    const source = items[i];

                    const exaCite: CiteEntry = {
                        id: evt.payload.citeId,
                        raw_evidence: source?.highlights?.join(' | ') || source?.title || source?.sourceUrl || '',
                        extracted_signal: source?.keyClaims?.[0] || source?.title || source?.sourceUrl || '',
                        evidence_key: `exa:${evt.payload.claimId}`,
                        timestamp: Date.parse(evt.payload.timestamp) || new Date().getTime(),
                        reliability_score: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        citation_handle: evt.payload.citeHash,
                        source_html_hash: evt.payload.evidenceHash,
                        source_type: 'semantic',
                        confidence_score: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        confidence: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        source: source?.sourceUrl || evt.payload.sourceUrl,
                    };

                    emit({ type: 'cite:add', cite: exaCite });
                    exaCiteIds.push(evt.payload.citeId);

                    void writeVisibilityEvent({
                        scan_id: runtimeScanId,
                        entity: url,
                        prompt: queryContext,
                        model_used: 'exa:deep',
                        cited_sources: [evt.payload.sourceUrl],
                        missing_sources: [],
                        position_rank: evt.payload.ledgerSequence,
                        entity_present: true,
                        raw_answer: JSON.stringify({
                            citeHash: evt.payload.citeHash,
                            parentHash: evt.payload.parentHash,
                            evidenceHash: evt.payload.evidenceHash,
                            claimId: evt.payload.claimId,
                            highlights: source?.highlights || [],
                            keyClaims: source?.keyClaims || [],
                            citationPotential: source?.citationPotential ?? null,
                        }),
                    });
                }

                if (exaLedger.length > 0) {
                    await persistCiteLedger(getPool(), runtimeScanId, exaLedger);
                }
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                console.warn('[scanOrchestrator] Exa enrichment failed (non-fatal):', msg);
            }
        }
    }

    const strictEvidenceEnvelope: StrictSynthesisEnvelope = {
        schema: 'aivis.strict-evidence-envelope.v1',
        sourcePolicy: 'firecrawl+exa_only',
        firecrawl: {
            methodUsed: scrapeResult.scrapeMethod === 'firecrawl',
            url,
            title: String(scrapeResult.data.title || ''),
            canonical: String(scrapeResult.data.canonical || ''),
            metaDescription: String(scrapeResult.data.meta?.description || ''),
            h1: (scrapeResult.data.headings?.h1 || []).slice(0, 8),
            h2: (scrapeResult.data.headings?.h2 || []).slice(0, 12),
            jsonLdCount: Number(scrapeResult.data.structuredData?.jsonLdCount || 0),
            robotsFetched: Boolean(scrapeResult.data.robots?.fetched),
            llmsTxtPresent: Boolean(scrapeResult.data.llmsTxt?.present),
            sitemapPresent: Boolean(scrapeResult.data.sitemap?.present),
            wordCount: Number(scrapeResult.data.wordCount || 0),
            citeIds: firecrawlCiteIds,
        },
        exa: {
            configured: isExaConfigured(),
            findSimilarQueries: exaFindSimilarQueries,
            roundupQueries: exaRoundupQueries,
            findSimilarSourceUrls: exaFindSimilarSourceUrls,
            roundupSourceUrls: exaRoundupSourceUrls,
            citeIds: exaCiteIds,
        },
    };

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'claim_writing',
        progress: 1,
        payload: {
            strict_evidence_envelope: strictEvidenceEnvelope,
            source_policy: strictEvidenceEnvelope.sourcePolicy,
            firecrawl_cite_count: strictEvidenceEnvelope.firecrawl.citeIds.length,
            exa_cite_count: strictEvidenceEnvelope.exa.citeIds.length,
            exa_find_similar_sources: strictEvidenceEnvelope.exa.findSimilarSourceUrls.length,
            exa_roundup_sources: strictEvidenceEnvelope.exa.roundupSourceUrls.length,
        },
        timestamp: new Date().getTime(),
    });

    if (rejectedCount > 0 && cappedCites.length > 0) {
        const citeRefs = cappedCites.map(({ cite }) => cite.id).slice(0, 3);
        emitIssueAdd({
            id: `citation-filter:${htmlHash.slice(0, 12)}`,
            fingerprint: `citation-filter:${htmlHash}`,
            citeRefs,
            severity: 'medium',
            category: 'citation_filter_rejection',
        });

        const issueFingerprint = `citation-filter:${htmlHash}`;
        emitFixAdd({
            id: `citation-filter-fix:${htmlHash.slice(0, 12)}`,
            fixArtifactId: crypto.randomUUID(),
            issueFingerprint,
            citeRefs,
            patchType: 'content_addition',
            patchContent: buildStreamingContentPatch({
                issueFingerprint,
                citeRefs,
                targetUrl: url,
                rejectedCount,
            }),
            targetUrl: url,
        });
    }

    // ── Stage 3: Entity extraction ────────────────────────────────────────────
    // Extract real named entities from JSON-LD, OG tags, and headings first.
    // Fall back to SSFF family labels for any families not represented above.
    const entities: EntityRef[] = [];

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'entity_resolving',
        progress: 0,
        payload: { resolved_entities: 0 },
        timestamp: new Date().getTime(),
    });

    // Named entity extraction from structured data
    const namedEntities = extractNamedEntities(scrapeResult.data);
    for (const entity of namedEntities) {
        entities.push(entity);
        emit({ type: 'ENTITY_EXTRACTED', entity });
        emit({
            type: 'PIPELINE_STAGE',
            stage: 'entity_resolving',
            progress: entities.length / Math.max(namedEntities.length, 1),
            payload: { resolved_entities: entities.length },
            timestamp: new Date().getTime(),
        });
    }

    // If no named entities were found, emit SSFF family-based entities as fallback
    if (entities.length === 0) {
        const seenFamilies = new Set<string>();
        for (const item of evidence) {
            if (seenFamilies.has(item.family)) continue;
            seenFamilies.add(item.family);
            const entity: EntityRef = {
                name: item.source || url,
                type: FAMILY_ENTITY_MAP[item.family] ?? item.family,
                confidence: item.confidence,
            };
            entities.push(entity);
            emit({ type: 'ENTITY_EXTRACTED', entity });
        }
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'entity_resolving',
        progress: 1,
        payload: { resolved_entities: entities.length },
        timestamp: new Date().getTime(),
    });

    // ── Stage 4: Interpretation pass ─────────────────────────────────────────
    const interpretedFamilies = new Set<string>();
    const totalFamilies = new Set(evidence.map((item) => item.family)).size;
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'edge_building',
        progress: 0,
        payload: { interpreted_families: 0, cite_ids: 0 },
        timestamp: new Date().getTime(),
    });
    for (const item of evidence) {
        if (interpretedFamilies.has(item.family)) continue;
        interpretedFamilies.add(item.family);

        const msg = FAMILY_MESSAGES[item.family] ?? `Analysing ${item.family} signals`;
        const cite_ids = evidence
            .filter((e) => e.family === item.family)
            .slice(0, 3)
            .map((e) => citeId(e.evidence_key, e.source));

        emit({ type: 'INTERPRETATION', message: msg, cite_ids });
        emit({
            type: 'PIPELINE_STAGE',
            stage: 'edge_building',
            progress: interpretedFamilies.size / Math.max(1, totalFamilies),
            payload: {
                interpreted_families: interpretedFamilies.size,
                cite_ids: cite_ids.length,
            },
            timestamp: new Date().getTime(),
        });
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'edge_building',
        progress: 1,
        payload: {
            interpreted_families: interpretedFamilies.size,
        },
        timestamp: new Date().getTime(),
    });

    // ── Stage 5: Score ────────────────────────────────────────────────────────
    let scoring: ReturnType<typeof scoreEvidence>;
    try {
        scoring = scoreEvidence(evidence);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Scoring failed';
        emit({ type: 'ERROR', stage: 'SCORE', message: msg });
        return;
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'scoring',
        progress: 0.7,
        payload: { categories: scoring.categories.length },
        timestamp: new Date().getTime(),
    });

    // Build a category → score lookup
    const catMap = new Map<ScoringCategory, number>();
    for (const cat of scoring.categories) {
        catMap.set(cat.category, cat.score_0_100);
    }

    const scoreRefs = cappedCites.map(({ cite }) => cite.id);
    if (scoreRefs.length === 0) {
        throw new Error('Contract violation: score:update requires immutable citation references');
    }
    const layerScores = {
        crawl: avgScore(CRAWL_CATEGORIES, catMap),
        semantic: avgScore(SEMANTIC_CATEGORIES, catMap),
        authority: avgScore(AUTHORITY_CATEGORIES, catMap),
        interpretation: Math.round((avgScore(SEMANTIC_CATEGORIES, catMap) + avgScore(AUTHORITY_CATEGORIES, catMap)) / 2),
    };
    emitScoreUpdate('crawl', layerScores.crawl, scoreRefs);
    emitScoreUpdate('semantic', layerScores.semantic, scoreRefs);
    emitScoreUpdate('authority', layerScores.authority, scoreRefs);
    emitScoreUpdate('interpretation', layerScores.interpretation, scoreRefs);
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'scoring',
        progress: 1,
        payload: { overall_score: scoring.overall_score },
        timestamp: new Date().getTime(),
    });

    // ── Stage 5b: Citation model rank ─────────────────────────────────────────
    // Probabilistic citation-readiness scorer derived from 7-dim scoring result.
    const citationModel = scoreCitationModel(mapScoringResultToLedgerInput(scoring));

    // ── Stage 5c: Citation causality graph ────────────────────────────────────
    // Directed causal graph: CAUSE → RETRIEVAL → TRUST → OUTCOME (per-model).
    const causalityGraph = buildCausalityGraph(scoring, citationModel);

    // ── Stage 6: Finalise ─────────────────────────────────────────────────────
    const preview = buildPreviewResult(url, evidence, scoring);

    // ── Stage 6b: Grounding layer ─────────────────────────────────────────────
    // Deterministic, target-specific findings built from the real evidence for
    // THIS url. Replaces the thin/templated preview narrative with value-bearing
    // statements and guards against AiVIS self-contamination on foreign targets.
    const grounded = buildGroundedAudit(url, evidence, [
        preview.status_line,
        preview.recommendation,
        ...preview.findings,
    ]);
    // User-facing findings/recommendation prefer the grounded, value-bearing
    // statements; fall back to the (sanitized) preview text if grounding is empty.
    const userFindings = grounded.findings.length
        ? grounded.findings.slice(0, 5).map((f) => f.statement)
        : preview.findings.map((f) => sanitizeNarrative(url, f));
    const userRecommendation = grounded.findings.length
        ? grounded.findings[0].statement
        : sanitizeNarrative(url, preview.recommendation);

    // ── Business identity extraction ─────────────────────────────────────────
    const businessIdentity = extractBusinessIdentity(scrapeResult.data, url);

    // ── Navigation URL discovery ──────────────────────────────────────────────
    const navigationUrls = discoverNavigationUrls(scrapeResult.data, url);

    // ── Inline gap derivation ─────────────────────────────────────────────────
    const inlineGaps = deriveInlineGaps(scrapeResult.data, scoring, businessIdentity, navigationUrls, url);

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'complete',
        progress: 1,
        payload: {
            score: scoring.overall_score,
            cites: evidence.length,
            entities: entities.length,
        },
        timestamp: new Date().getTime(),
    });

    const criticalGapCount = inlineGaps.filter((g) => g.severity === 'critical').length;

    emit({
        type: 'SCAN_COMPLETED',
        summary: {
            url,
            score: scoring.overall_score,
            layer_scores: layerScores,
            cite_count: evidence.length,
            entity_count: entities.length,
            processing_ms: new Date().getTime() - startMs,
            status_line: preview.status_line,
            findings: userFindings,
            recommendation: userRecommendation,
            hard_blockers: preview.hard_blockers,
            scanned_at: preview.scanned_at,
            grounded_summary: grounded.summary,
            grounded_findings: grounded.findings,
            grounding_validation: grounded.validation,
            citation_model_rank: citationModel,
            causality_graph: causalityGraph,
            business_identity: businessIdentity,
            navigation_urls: navigationUrls,
            gaps: inlineGaps,
            gap_count: inlineGaps.length,
            critical_gap_count: criticalGapCount,
            entity_names: entities.map((e) => e.name),
        },
    });
}
