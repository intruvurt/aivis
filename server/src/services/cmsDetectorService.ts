import type { ScrapeResult } from './scraper.js';

export type PlatformKind = 'wordpress' | 'shopify' | 'webflow' | 'wix' | 'squarespace' | 'custom';

type WordPressReadiness = {
    technical: {
        robotsTxt: boolean;
        xmlSitemap: boolean;
        canonicalUrls: boolean;
        indexingControls: 'present' | 'noindex' | 'missing';
        coreWebVitals: 'good' | 'moderate' | 'poor' | 'unknown';
        javascriptRendering: 'ssr_or_static' | 'csr_heavy' | 'unknown';
        restExposure: boolean;
    };
    seoPlugins: {
        yoast: {
            detected: boolean;
            checks: {
                schemaOutput: boolean;
                titleTemplates: boolean;
                metaDescriptions: boolean;
                breadcrumbs: boolean;
            };
        };
        rankMath: {
            detected: boolean;
            checks: {
                jsonLdQuality: boolean;
                faqSchema: boolean;
                articleSchema: boolean;
            };
        };
    };
    aiDiscoverySignals: {
        authorCredibility: {
            hasAuthorPages: boolean;
            hasBioSignals: boolean;
            expertiseSignals: boolean;
        };
        articleStructure: {
            headings: boolean;
            faqBlocks: boolean;
            tables: boolean;
            definitions: boolean;
            summarySections: boolean;
        };
        pluginGeneratedSchema: string[];
    };
};

export type CmsDetectionResult = {
    cms: PlatformKind;
    confidence: number;
    theme: string | null;
    plugins: string[];
    risk: 'low' | 'medium' | 'high';
    signals: string[];
    wordpressReadiness?: WordPressReadiness;
    adapter: string;
    seoSignals: string[];
    aiReadinessSignals: string[];
    findings: string[];
};

export type DetectionResult = {
    matched: boolean;
    confidence: number;
    signals: string[];
    theme?: string | null;
    plugins?: string[];
};

export interface CMSAuditAdapter {
    name: PlatformKind;
    detect(html: string, scrape: ScrapeResult): DetectionResult;
    analyzeSEO(scrape: ScrapeResult, detection: DetectionResult): string[];
    analyzeAIReadiness(scrape: ScrapeResult, detection: DetectionResult): string[];
    analyzeRisks(scrape: ScrapeResult, detection: DetectionResult): string[];
}

type Candidate = {
    cms: PlatformKind;
    confidence: number;
    signals: string[];
};

function clampScore(value: number): number {
    return Math.max(0, Math.min(100, Math.round(value)));
}

function lower(input: unknown): string {
    return String(input || '').toLowerCase();
}

function findAll(input: string, regex: RegExp): string[] {
    const results: string[] = [];
    let match: RegExpExecArray | null = null;
    const globalRegex = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
    while ((match = globalRegex.exec(input)) !== null) {
        const value = String(match[1] || '').trim();
        if (value) results.push(value);
    }
    return results;
}

function detectWordPress(html: string): Candidate {
    const signals: string[] = [];
    let score = 0;

    if (/\/wp-content\//i.test(html)) {
        score += 32;
        signals.push('/wp-content/ path detected');
    }
    if (/\/wp-includes\//i.test(html)) {
        score += 18;
        signals.push('/wp-includes/ path detected');
    }
    if (/wp-json|api\.w\.org/i.test(html)) {
        score += 16;
        signals.push('WordPress REST API marker detected');
    }
    if (/meta[^>]+name=["']generator["'][^>]*wordpress/i.test(html)) {
        score += 18;
        signals.push('generator meta tag references WordPress');
    }
    if (/class=["'][^"']*wp-[^"']*["']/i.test(html)) {
        score += 10;
        signals.push('wp-* CSS classes detected');
    }

    return {
        cms: 'wordpress',
        confidence: clampScore(score),
        signals,
    };
}

function detectShopify(html: string): Candidate {
    const signals: string[] = [];
    let score = 0;
    if (/cdn\.shopify\.com/i.test(html)) {
        score += 36;
        signals.push('cdn.shopify.com asset detected');
    }
    if (/Shopify\.theme|shopify-section/i.test(html)) {
        score += 28;
        signals.push('Shopify theme marker detected');
    }
    if (/\/products\/|\/collections\//i.test(html) && /shopify/i.test(html)) {
        score += 18;
        signals.push('Shopify catalog routing pattern detected');
    }
    return { cms: 'shopify', confidence: clampScore(score), signals };
}

function detectWebflow(html: string): Candidate {
    const signals: string[] = [];
    let score = 0;
    if (/webflow\.js|webflow\.css/i.test(html)) {
        score += 45;
        signals.push('Webflow core assets detected');
    }
    if (/data-wf-page|data-wf-site/i.test(html)) {
        score += 35;
        signals.push('Webflow data attributes detected');
    }
    return { cms: 'webflow', confidence: clampScore(score), signals };
}

function detectWix(html: string): Candidate {
    const signals: string[] = [];
    let score = 0;
    if (/wixstatic\.com|_wixCss|wix-code/i.test(html)) {
        score += 55;
        signals.push('Wix runtime/assets detected');
    }
    return { cms: 'wix', confidence: clampScore(score), signals };
}

function detectSquarespace(html: string): Candidate {
    const signals: string[] = [];
    let score = 0;
    if (/static\.squarespace\.com|squarespace-cdn/i.test(html)) {
        score += 55;
        signals.push('Squarespace CDN assets detected');
    }
    return { cms: 'squarespace', confidence: clampScore(score), signals };
}

function buildFindings(args: {
    cms: PlatformKind;
    confidence: number;
    readiness?: WordPressReadiness;
}): string[] {
    if (args.cms !== 'wordpress' || !args.readiness) return [];
    const findings: string[] = [];
    if (!args.readiness.technical.xmlSitemap) findings.push('Missing XML sitemap limits crawler path discovery.');
    if (!args.readiness.technical.canonicalUrls) findings.push('Canonical URL signal is missing or weak.');
    if (args.readiness.technical.indexingControls === 'noindex') findings.push('Noindex controls can suppress retrieval visibility.');
    if (args.readiness.technical.javascriptRendering === 'csr_heavy') findings.push('CSR-heavy rendering may reduce deterministic extraction quality.');
    if (args.readiness.technical.coreWebVitals === 'poor') findings.push('Poor web vitals can impact crawl reliability and content completeness.');
    return findings;
}

function extractWordPressTheme(html: string): string | null {
    const matches = findAll(html, /\/wp-content\/themes\/([a-z0-9_-]+)/i);
    return matches.length ? matches[0] : null;
}

function extractWordPressPlugins(html: string): string[] {
    const pluginSlugs = findAll(html, /\/wp-content\/plugins\/([a-z0-9_-]+)/i);
    const deduped = Array.from(new Set(pluginSlugs.map((slug) => slug.toLowerCase())));
    const readable = deduped.map((slug) => {
        const words = slug.split('-').map((token) => token.charAt(0).toUpperCase() + token.slice(1));
        return words.join(' ');
    });
    return readable.slice(0, 12);
}

function inferRisk(confidence: number, readiness?: WordPressReadiness): 'low' | 'medium' | 'high' {
    if (!readiness) {
        if (confidence >= 75) return 'medium';
        return 'low';
    }
    let riskPoints = 0;
    if (!readiness.technical.robotsTxt) riskPoints += 2;
    if (!readiness.technical.xmlSitemap) riskPoints += 2;
    if (!readiness.technical.canonicalUrls) riskPoints += 2;
    if (readiness.technical.indexingControls === 'noindex') riskPoints += 3;
    if (readiness.technical.coreWebVitals === 'poor') riskPoints += 2;
    if (readiness.technical.javascriptRendering === 'csr_heavy') riskPoints += 2;
    if (riskPoints >= 8) return 'high';
    if (riskPoints >= 4) return 'medium';
    return 'low';
}

function buildWordPressReadiness(scrape: ScrapeResult, plugins: string[]): WordPressReadiness {
    const data = scrape.data || {};
    const html = String(data.html || '');
    const body = String(data.body || '');
    const schemaTypes = Array.isArray(data.structuredData?.uniqueTypes)
        ? data.structuredData.uniqueTypes.map((type) => String(type))
        : [];
    const schemaLower = schemaTypes.map((type) => type.toLowerCase());
    const headings = [
        ...(Array.isArray(data.headings?.h1) ? data.headings.h1 : []),
        ...(Array.isArray(data.headings?.h2) ? data.headings.h2 : []),
    ].join(' ');

    const metaRobotsNoIndex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html);
    const lcp = Number(data.lcpMs || 0);
    const pageLoad = Number(data.pageLoadMs || 0);
    const cwv: 'good' | 'moderate' | 'poor' | 'unknown' =
        lcp <= 0
            ? 'unknown'
            : lcp <= 2500 && pageLoad > 0 && pageLoad <= 3000
                ? 'good'
                : lcp <= 4000
                    ? 'moderate'
                    : 'poor';

    const jsClassification = lower(data.javascriptDetection?.classification || '');
    const javascriptRendering: 'ssr_or_static' | 'csr_heavy' | 'unknown' =
        jsClassification.includes('csr') || jsClassification.includes('spa')
            ? 'csr_heavy'
            : jsClassification.length
                ? 'ssr_or_static'
                : 'unknown';

    const yoastDetected = plugins.some((plugin) => /yoast|wordpress seo/i.test(plugin));
    const rankMathDetected = plugins.some((plugin) => /rank math/i.test(plugin));

    const hasFaqSchema = schemaLower.some((type) => type.includes('faq'));
    const hasArticleSchema = schemaLower.some((type) => type.includes('article'));

    return {
        technical: {
            robotsTxt: Boolean(data.robots?.fetched),
            xmlSitemap: Boolean(data.sitemap?.present),
            canonicalUrls: Boolean(String(data.canonical || '').trim()),
            indexingControls: metaRobotsNoIndex
                ? 'noindex'
                : /<meta[^>]+name=["']robots["']/i.test(html)
                    ? 'present'
                    : 'missing',
            coreWebVitals: cwv,
            javascriptRendering,
            restExposure: /wp-json|api\.w\.org/i.test(html),
        },
        seoPlugins: {
            yoast: {
                detected: yoastDetected,
                checks: {
                    schemaOutput: schemaTypes.length > 0,
                    titleTemplates: /<title[^>]*>/.test(html),
                    metaDescriptions: Boolean(String(data.meta?.description || '').trim()),
                    breadcrumbs: /breadcrumbs?|breadcrumblist/i.test(html) || schemaLower.some((type) => type.includes('breadcrumb')),
                },
            },
            rankMath: {
                detected: rankMathDetected,
                checks: {
                    jsonLdQuality: schemaTypes.length >= 2,
                    faqSchema: hasFaqSchema,
                    articleSchema: hasArticleSchema,
                },
            },
        },
        aiDiscoverySignals: {
            authorCredibility: {
                hasAuthorPages: /\/author\//i.test(html),
                hasBioSignals: /\b(author|about the author|bio)\b/i.test(body),
                expertiseSignals: /\b(experience|years|certified|expert|specialist)\b/i.test(body),
            },
            articleStructure: {
                headings: Boolean(Array.isArray(data.headings?.h2) && data.headings.h2.length > 0),
                faqBlocks: hasFaqSchema || /\bfaq\b/i.test(headings),
                tables: /<table\b/i.test(html),
                definitions: /\bwhat is\b|\bdefinition\b|\bmeans\b/i.test(body),
                summarySections: /\b(summary|in summary|key takeaways?|tl;dr)\b/i.test(body),
            },
            pluginGeneratedSchema: schemaTypes.filter((type) =>
                /(article|organization|person|product|review|faq)/i.test(type),
            ),
        },
    };
}

export function detectCmsProfile(scrape: ScrapeResult): CmsDetectionResult {
    const html = String(scrape.data?.html || '');

    const wordpressAdapter: CMSAuditAdapter = {
        name: 'wordpress',
        detect(inputHtml: string): DetectionResult {
            const candidate = detectWordPress(inputHtml);
            return {
                matched: candidate.confidence >= 45,
                confidence: candidate.confidence,
                signals: candidate.signals,
                theme: extractWordPressTheme(inputHtml),
                plugins: extractWordPressPlugins(inputHtml),
            };
        },
        analyzeSEO(_scrape, detection): string[] {
            const plugins = detection.plugins || [];
            const signals: string[] = [];
            if (plugins.some((plugin) => /yoast|wordpress seo/i.test(plugin))) signals.push('Yoast SEO plugin detected');
            if (plugins.some((plugin) => /rank math/i.test(plugin))) signals.push('Rank Math plugin detected');
            if (detection.theme) signals.push(`Theme footprint: ${detection.theme}`);
            return signals;
        },
        analyzeAIReadiness(_scrape, detection): string[] {
            const plugins = detection.plugins || [];
            const readiness = buildWordPressReadiness(scrape, plugins);
            const out: string[] = [];
            if (readiness.technical.xmlSitemap) out.push('XML sitemap discovered');
            if (readiness.technical.robotsTxt) out.push('robots.txt reachable');
            if (readiness.aiDiscoverySignals.articleStructure.faqBlocks) out.push('FAQ-style extractable sections detected');
            if (readiness.aiDiscoverySignals.authorCredibility.hasBioSignals) out.push('Author credibility cues detected');
            return out;
        },
        analyzeRisks(_scrape, detection): string[] {
            const readiness = buildWordPressReadiness(scrape, detection.plugins || []);
            return buildFindings({ cms: 'wordpress', confidence: detection.confidence, readiness });
        },
    };

    const genericAdapterFactory = (name: PlatformKind, detector: (html: string) => Candidate): CMSAuditAdapter => ({
        name,
        detect(inputHtml: string): DetectionResult {
            const candidate = detector(inputHtml);
            return {
                matched: candidate.confidence >= 45,
                confidence: candidate.confidence,
                signals: candidate.signals,
            };
        },
        analyzeSEO(): string[] {
            return [];
        },
        analyzeAIReadiness(): string[] {
            return [];
        },
        analyzeRisks(): string[] {
            return [];
        },
    });

    const customAdapter: CMSAuditAdapter = {
        name: 'custom',
        detect(): DetectionResult {
            return {
                matched: true,
                confidence: 35,
                signals: ['No strong managed CMS fingerprint detected'],
            };
        },
        analyzeSEO(): string[] {
            return [];
        },
        analyzeAIReadiness(): string[] {
            return ['Custom stack requires direct signal instrumentation checks'];
        },
        analyzeRisks(): string[] {
            return [];
        },
    };

    const adapters: CMSAuditAdapter[] = [
        wordpressAdapter,
        genericAdapterFactory('shopify', detectShopify),
        genericAdapterFactory('webflow', detectWebflow),
        genericAdapterFactory('wix', detectWix),
        genericAdapterFactory('squarespace', detectSquarespace),
    ];

    const detections = adapters
        .map((adapter) => ({ adapter, detection: adapter.detect(html, scrape) }))
        .sort((a, b) => b.detection.confidence - a.detection.confidence);

    const winner = detections[0];
    const selected = winner?.detection?.matched ? winner : { adapter: customAdapter, detection: customAdapter.detect(html, scrape) };

    const cms = selected.adapter.name;
    const confidence = selected.detection.confidence;
    const plugins = selected.detection.plugins || [];
    const wordpressReadiness = cms === 'wordpress' ? buildWordPressReadiness(scrape, plugins) : undefined;
    const seoSignals = selected.adapter.analyzeSEO(scrape, selected.detection);
    const aiReadinessSignals = selected.adapter.analyzeAIReadiness(scrape, selected.detection);
    const findings = selected.adapter.analyzeRisks(scrape, selected.detection);

    return {
        cms,
        confidence,
        theme: selected.detection.theme || null,
        plugins,
        risk: inferRisk(confidence, wordpressReadiness),
        signals: selected.detection.signals,
        wordpressReadiness,
        adapter: selected.adapter.name,
        seoSignals,
        aiReadinessSignals,
        findings,
    };
}
