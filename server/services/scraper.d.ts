export type JsonLd = unknown;
export type ScrapedData = {
    url: string;
    title: string;
    description: string;
    canonical: string;
    robots: string;
    language: string;
    viewport: string;
    word_count: number;
    headings: {
        h1: string[];
        h2: string[];
        h3: string[];
        counts: {
            h1: number;
            h2: number;
            h3: number;
        };
    };
    meta_tags: Record<string, string>;
    open_graph: {
        title: string;
        description: string;
        image: string;
        url: string;
        type: string;
        site_name: string;
    };
    twitter_card: {
        card: string;
        title: string;
        description: string;
        image: string;
    };
    structured_data: {
        json_ld_count: number;
        has_faq_schema: boolean;
        has_organization_schema: boolean;
        schema_types: string[];
        schemas: JsonLd[];
    };
    faq_count: number;
    image_count: number;
    link_count: number;
    has_proper_h1: boolean;
    response_time_ms: number;
    content_length: number;
    status_code: number;
};
export type ScrapeResult = {
    success: true;
    data: ScrapedData;
} | {
    success: false;
    error: string;
    details?: string;
    code?: string;
};
/**
 * Scrapes a website and extracts SEO/AI-visibility relevant data
 * Server-side only - uses axios and cheerio
 *
 * @param inputUrl - URL to scrape (with or without protocol)
 * @returns ScrapeResult with success/failure and data/error
 */
export declare function scrapeWebsite(inputUrl: string): Promise<ScrapeResult>;
//# sourceMappingURL=scraper.d.ts.map