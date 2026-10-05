/**
 * ContentExtractor — L1 boundary.
 *
 * This is the ONLY place in the codebase that parses raw HTML into a ContentModel.
 * All downstream intelligence (agents, scoring, forecasting, entity graph) must
 * consume the ContentModel returned here. No other code may call cheerio.load()
 * on audit HTML — that creates a second semantic reality and breaks score consistency.
 *
 * Constraint enforcement:
 *   ✓ ContentExtractor.extractContent(html, url) → ContentModel
 *   ✓ All agents receive ContentModel via AgentContext
 *   ✗ Agents may not call fetch(), cheerio.load(), or re-extract from ContentModel.extraction.rawHtml
 */

import * as cheerio from 'cheerio';
import { createHash } from 'crypto';
import type {
    ContentModel, PageModel, ExtractionModel, StructureModel,
    SchemaGraph, LinkGraph, MediaGraph, SignalGraph, EntitySnapshot,
} from '@aivis/shared-types';

// ─── Text helpers ──────────────────────────────────────────────────────────────

const BOILERPLATE_SELECTORS = 'nav, header, footer, [role="navigation"], .cookie-banner, .cookie-notice, [class*="cookie"], [class*="nav"], [class*="footer"], [class*="header"], [id*="nav"], [id*="footer"], [id*="header"]';
const CTA_RE = /\b(get started|sign up|start free|buy now|subscribe|try for free|request demo|book a demo|contact us|learn more|see pricing)\b/gi;
const MARKETING_RE = /\b(world\.class|industry\.leading|cutting\.edge|state\.of\.the\.art|revolutionary|game\.changing|best\.in\.class|award\.winning)\b/gi;
const DEFINITION_RE = /^(what is|what are|definition of|[a-z ]{3,50} is (a |an |the )?[a-z])/i;
const TLDR_RE = /\b(tl;dr|summary|in short|key takeaway|bottom line)\b/i;
const STEP_RE = /^\s*(\d+[.)]\s+|step\s+\d+)/im;
const CODE_RE = /<code|<pre/i;
const COMPARISON_RE = /\b(vs\.?|versus|compared to|difference between|pros and cons|alternative)\b/i;

function cleanText(s: string): string {
    return s.replace(/\s+/g, ' ').trim();
}

function countWords(text: string): number {
    return text.split(/\s+/).filter(Boolean).length;
}

// ─── FAQ extraction ─────────────────────────────────────────────────────────

function extractFaqs($: cheerio.CheerioAPI): Array<{ question: string; answer: string }> {
    const faqs: Array<{ question: string; answer: string }> = [];

    // Explicit FAQ schema markup
    $('[itemtype*="FAQPage"] [itemtype*="Question"]').each((_, el) => {
        const q = cleanText($(el).find('[itemprop="name"]').first().text());
        const a = cleanText($(el).find('[itemprop="acceptedAnswer"]').first().text());
        if (q && a) faqs.push({ question: q, answer: a });
    });

    // <details><summary> pattern
    $('details').each((_, el) => {
        const q = cleanText($(el).find('summary').first().text());
        const a = cleanText($(el).children().not('summary').text());
        if (q && a && q.length < 200) faqs.push({ question: q, answer: a });
    });

    // H2/H3 followed by paragraph where heading ends in ?
    $('h2, h3').each((_, el) => {
        const text = cleanText($(el).text());
        if (text.endsWith('?') && text.length < 200) {
            const next = $(el).next('p, ul, ol, div');
            const answer = cleanText(next.text());
            if (answer.length > 20) faqs.push({ question: text, answer: answer.slice(0, 400) });
        }
    });

    // Deduplicate by question
    const seen = new Set<string>();
    return faqs.filter(({ question }) => {
        const k = question.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }).slice(0, 30);
}

// ─── JSON-LD extraction ───────────────────────────────────────────────────────

import parseJSON from '../../ingestion/parsers/jsonParser.js';

function extractJsonLd($: cheerio.CheerioAPI): Array<Record<string, unknown>> {
    const blocks: Array<Record<string, unknown>> = [];
    $('script[type="application/ld+json"]').each((_, el) => {
        try {
            const parsed = parseJSON($(el).html() ?? '', { maxSize: 256 * 1024, maxDepth: 1000 });
            if (Array.isArray(parsed)) blocks.push(...parsed);
            else if (parsed && typeof parsed === 'object') blocks.push(parsed as Record<string, unknown>);
        } catch { /* malformed JSON-LD */ }
    });
    return blocks;
}

function collectSchemaTypes(jsonLd: Array<Record<string, unknown>>): string[] {
    const types = new Set<string>();
    for (const block of jsonLd) {
        const t = block['@type'];
        if (typeof t === 'string') types.add(t);
        if (Array.isArray(t)) t.forEach(v => typeof v === 'string' && types.add(v));
        if (block['@graph'] && Array.isArray(block['@graph'])) {
            for (const node of block['@graph'] as Record<string, unknown>[]) {
                const nt = node['@type'];
                if (typeof nt === 'string') types.add(nt);
            }
        }
    }
    return [...types];
}

// ─── Boilerplate ratio ─────────────────────────────────────────────────────────

function computeBoilerplateRatio($: cheerio.CheerioAPI, totalWords: number): number {
    if (totalWords === 0) return 0;
    const bpText = $(BOILERPLATE_SELECTORS).text();
    const bpWords = countWords(bpText);
    return Math.min(1, bpWords / Math.max(totalWords, 1));
}

// ─── Entity extraction ────────────────────────────────────────────────────────

function extractEntities(
    jsonLd: Array<Record<string, unknown>>,
    h1s: string[],
    ogName: string,
    title: string | null,
    bodyText: string,
): EntitySnapshot[] {
    const seen = new Map<string, EntitySnapshot>();

    function upsert(name: string, type: EntitySnapshot['type'], source: EntitySnapshot['source'], extras?: Partial<EntitySnapshot>) {
        const key = name.toLowerCase().trim();
        if (!key || key.length < 2) return;
        const existing = seen.get(key);
        if (existing) {
            existing.mentions++;
            existing.confidence = Math.min(1, existing.confidence + 0.1);
            if (extras?.sameAs) existing.sameAs = [...new Set([...(existing.sameAs ?? []), ...extras.sameAs])];
            if (!existing.canonicalId && extras?.canonicalId) existing.canonicalId = extras.canonicalId;
        } else {
            seen.set(key, {
                name: name.trim(),
                type,
                mentions: 1,
                confidence: source === 'json-ld' ? 0.90 : source === 'title' || source === 'heading' ? 0.80 : 0.60,
                source,
                ...extras,
            });
        }
    }

    // JSON-LD entities (highest confidence)
    for (const block of jsonLd) {
        const name = block['name'] as string | undefined;
        const rawType = block['@type'] as string | string[] | undefined;
        const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
        const sameAs = (Array.isArray(block['sameAs']) ? block['sameAs'] : block['sameAs'] ? [block['sameAs']] : []) as string[];

        const entityType: EntitySnapshot['type'] =
            types.some(t => /organization|company|corp/i.test(t)) ? 'Organization' :
                types.some(t => /person|author/i.test(t)) ? 'Person' :
                    types.some(t => /software|webapp|app/i.test(t)) ? 'SoftwareApplication' :
                        types.some(t => /product/i.test(t)) ? 'Product' :
                            types.some(t => /place|local/i.test(t)) ? 'Place' : 'Unknown';

        if (name) upsert(name, entityType, 'json-ld', { sameAs: sameAs.length ? sameAs : undefined });

        // Nested author/publisher
        const author = block['author'] as Record<string, unknown> | undefined;
        if (author?.['name'] && typeof author['name'] === 'string') upsert(author['name'], 'Person', 'json-ld');
    }

    // OG site_name
    if (ogName) upsert(ogName, 'Organization', 'og');

    // Page title (first segment before separator)
    if (title) {
        const seg = title.split(/[|\-–]/)[0].trim();
        if (seg.length > 2 && seg.length < 60) upsert(seg, 'Unknown', 'title');
    }

    // H1s
    for (const h1 of h1s.slice(0, 2)) {
        const seg = h1.split(/[|\-–]/)[0].trim();
        if (seg.length > 2 && seg.length < 80) upsert(seg, 'Unknown', 'heading');
    }

    // Capitalized entity patterns in body (limited scan, first 1500 chars)
    const bodySlice = bodyText.slice(0, 1500);
    const capPattern = /\b([A-Z][a-zA-Z0-9]{2,}(?:\s[A-Z][a-zA-Z0-9]{2,}){0,3})\b/g;
    const skipWords = new Set(['The', 'This', 'That', 'These', 'When', 'Where', 'What', 'How', 'Why', 'Who', 'Which']);
    let m: RegExpExecArray | null;
    while ((m = capPattern.exec(bodySlice)) !== null) {
        const token = m[1].trim();
        if (!skipWords.has(token) && token.length > 3 && token.length < 50) {
            upsert(token, 'Unknown', 'body');
        }
    }

    return [...seen.values()]
        .sort((a, b) => b.confidence - a.confidence || b.mentions - a.mentions)
        .slice(0, 20);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function extractContent(
    html: string,
    url: string,
    opts?: { statusCode?: number; responseTimeMs?: number; contentType?: string; fetchedAt?: string },
): ContentModel {
    const $ = cheerio.load(html);

    // ── Page ───────────────────────────────────────────────────────────────
    const rawTitle = $('title').first().text();
    const metaDesc = $('meta[name="description"]').attr('content') ?? null;
    const canonical = $('link[rel="canonical"]').attr('href') ?? null;
    const lang = $('html').attr('lang') ?? null;
    let domain = '';
    try { domain = new URL(url).hostname; } catch { domain = url; }

    const page: PageModel = {
        url, domain,
        title: cleanText(rawTitle) || null,
        metaDescription: metaDesc ? cleanText(metaDesc) : null,
        canonical: canonical ?? null,
        lang,
        statusCode: opts?.statusCode,
        contentType: opts?.contentType,
        responseTimeMs: opts?.responseTimeMs,
    };

    // ── Extraction ─────────────────────────────────────────────────────────
    // Remove script/style/noscript before body text extraction
    $('script, style, noscript, [aria-hidden="true"]').remove();
    const bodyText = cleanText($('body').text());
    const wordCount = countWords(bodyText);

    const extraction: ExtractionModel = {
        rawHtml: html,
        bodyText,
        bodyExcerpt: bodyText.slice(0, 2000),
        wordCount,
        readingTimeMinutes: Math.ceil(wordCount / 200),
    };

    // ── Structure ──────────────────────────────────────────────────────────
    const h1s = $('h1').map((_, el) => cleanText($(el).text())).get().filter(Boolean).slice(0, 5);
    const h2s = $('h2').map((_, el) => cleanText($(el).text())).get().filter(Boolean).slice(0, 20);
    const h3s = $('h3').map((_, el) => cleanText($(el).text())).get().filter(Boolean).slice(0, 30);
    const faqs = extractFaqs($);

    const boilerplateRatio = computeBoilerplateRatio($, wordCount);
    const ctaMatches = (bodyText.match(CTA_RE) ?? []).length;
    const marketingMatches = (bodyText.match(MARKETING_RE) ?? []).length;
    const marketingRatio = Math.min(1, (ctaMatches + marketingMatches) / Math.max(wordCount / 100, 1));
    const signalRatio = Math.max(0, 1 - boilerplateRatio - marketingRatio);

    const structure: StructureModel = {
        h1s, h2s, h3s, faqs,
        boilerplateRatio: Math.round(boilerplateRatio * 100) / 100,
        marketingRatio: Math.round(marketingRatio * 100) / 100,
        signalRatio: Math.round(signalRatio * 100) / 100,
        hasDefinitionBlock: DEFINITION_RE.test(bodyText.slice(0, 600)),
        hasTldr: TLDR_RE.test(bodyText),
        hasComparison: COMPARISON_RE.test(bodyText),
        hasStepList: STEP_RE.test(bodyText),
        hasCodeBlock: CODE_RE.test(html),
    };

    // ── Schema ─────────────────────────────────────────────────────────────
    const jsonLd = extractJsonLd($);
    const schemaTypes = collectSchemaTypes(jsonLd);
    const og: Record<string, string> = {};
    $('meta[property^="og:"]').each((_, el) => {
        const k = $(el).attr('property') ?? '';
        const v = $(el).attr('content') ?? '';
        if (k && v) og[k.replace('og:', '')] = v;
    });
    const tc: Record<string, string> = {};
    $('meta[name^="twitter:"]').each((_, el) => {
        const k = $(el).attr('name') ?? '';
        const v = $(el).attr('content') ?? '';
        if (k && v) tc[k.replace('twitter:', '')] = v;
    });

    const schema: SchemaGraph = { jsonLd, types: schemaTypes, openGraph: og, twitterCard: tc, microdata: [] };

    // ── Links ──────────────────────────────────────────────────────────────
    const internal: LinkGraph['internal'] = [];
    const external: LinkGraph['external'] = [];
    const citedSources: string[] = [];

    $('a[href]').each((_, el) => {
        const href = $(el).attr('href') ?? '';
        const text = cleanText($(el).text());
        const rel = ($(el).attr('rel') ?? '').split(/\s+/).filter(Boolean);
        try {
            const absUrl = new URL(href, url);
            if (absUrl.hostname === domain) {
                internal.push({ href: absUrl.toString(), text, rel });
            } else {
                const linkDomain = absUrl.hostname;
                external.push({ href: absUrl.toString(), text, domain: linkDomain, rel });
                if (rel.includes('cite') || /\[[\d,]+\]/.test(text) || linkDomain.endsWith('.gov') || linkDomain.endsWith('.edu')) {
                    citedSources.push(absUrl.toString());
                }
            }
        } catch { /* relative or malformed href */ }
    });

    // brokenCount requires live HTTP probing — not done here. Always 0; do not rely on this value.
    const links: LinkGraph = { internal, external, citedSources, brokenCount: 0 };

    // ── Media ──────────────────────────────────────────────────────────────
    const images: MediaGraph['images'] = [];
    $('img').each((_, el) => {
        const src = $(el).attr('src') ?? '';
        const alt = $(el).attr('alt') ?? null;
        if (src) images.push({ src, alt, width: Number($(el).attr('width')) || undefined, height: Number($(el).attr('height')) || undefined });
    });

    const videos: MediaGraph['videos'] = [];
    $('video, iframe[src*="youtube"], iframe[src*="vimeo"]').each((_, el) => {
        videos.push({ src: $(el).attr('src') ?? '', title: $(el).attr('title') ?? null });
    });

    const media: MediaGraph = {
        images,
        imagesWithoutAlt: images.filter(i => !i.alt || i.alt.trim() === '').length,
        videos,
    };

    // ── Signals + Entities ─────────────────────────────────────────────────
    // ogSiteName and schemaOrgName are derived from already-parsed OG + JSON-LD.
    // Full entity resolution lives in entityResolutionService.ts.
    const ogSiteName = og['site_name'] ?? '';
    const schemaOrgName = (() => {
        for (const block of jsonLd) {
            const name = block['name'] as string | undefined;
            if (name && typeof name === 'string') return name;
        }
        return '';
    })();
    const primaryEntity = ogSiteName || schemaOrgName || cleanText(h1s[0] ?? '') || (domain.replace(/^www\./, '').split('.')[0] ?? '');

    const signals: SignalGraph = {
        primaryEntity,
        aliases: [ogSiteName, schemaOrgName].filter(Boolean).filter(s => s !== primaryEntity),
        businessCategory: 'unknown',  // enriched by callers or the entity pipeline
        productTopics: [],
        detectedIntents: [],
        entityConfidence: primaryEntity.length > 2 ? 0.7 : 0.3,
        ambiguityScore: 0.2,
        competitors: [],
    };

    // ── Entities ───────────────────────────────────────────────────────────
    const entities = extractEntities(jsonLd, h1s, ogSiteName, page.title, bodyText);

    // ── L1 identity fields ─────────────────────────────────────────────────
    const fetchedAt = opts?.fetchedAt ?? new Date().toISOString();
    const extractedAt = new Date().toISOString();
    const contentHash = createHash('sha256').update(html).digest('hex').slice(0, 32);
    const id = createHash('sha256').update(`${url}:${fetchedAt}`).digest('hex').slice(0, 16);

    return {
        id,
        source: {
            url,
            fetchedAt,
            statusCode: opts?.statusCode ?? 200,
            contentHash,
            responseTimeMs: opts?.responseTimeMs,
            contentType: opts?.contentType,
        },
        page,
        extraction,
        structure,
        schema,
        links,
        media,
        signals,
        entities,
        extractedAt,
    };
}
