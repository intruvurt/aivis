import { describe, expect, it } from 'vitest';
import { detectCmsProfile } from '../services/cmsDetectorService.js';
import type { ScrapeResult } from '../services/scraper.js';

function makeScrape(html: string, body = ''): ScrapeResult {
    return {
        url: 'https://example.com',
        data: {
            title: 'Example',
            body,
            html,
            structuredData: { uniqueTypes: ['Organization'], entities: [] } as any,
            headings: { h1: ['Example'], h2: ['FAQ'], h3: [] },
            robots: { fetched: true, allows: true },
            sitemap: { fetched: true, present: true },
            canonical: 'https://example.com',
            meta: { description: 'Example' },
        },
    } as ScrapeResult;
}

describe('cmsDetector', () => {
    it('detects WordPress', () => {
        const html = `
      <meta name="generator" content="WordPress 6.0" />
      <link href="/wp-content/themes/astra/style.css" rel="stylesheet" />
      <script src="/wp-content/plugins/wordpress-seo/js.js"></script>
      <script src="/wp-content/plugins/seo-by-rank-math/rank.js"></script>
      <a href="/wp-json/wp/v2/posts"></a>
    `;
        const result = detectCmsProfile(makeScrape(html, 'author bio experience expert FAQ'));
        expect(result.cms).toBe('wordpress');
        expect(result.adapter).toBe('wordpress');
        expect(result.plugins.some((plugin) => /yoast|wordpress seo/i.test(plugin))).toBe(true);
        expect(result.plugins.some((plugin) => /rank math/i.test(plugin))).toBe(true);
    });

    it('detects Shopify', () => {
        const html = `
      <script src="https://cdn.shopify.com/s/files/store.js"></script>
      <div class="shopify-section"></div>
    `;
        const result = detectCmsProfile(makeScrape(html));
        expect(result.cms).toBe('shopify');
    });

    it('detects Webflow', () => {
        const html = `<html data-wf-page="abc"><script src="webflow.js"></script></html>`;
        const result = detectCmsProfile(makeScrape(html));
        expect(result.cms).toBe('webflow');
    });

    it('detects Wix', () => {
        const html = `<script src="https://static.wixstatic.com/script.js"></script>`;
        const result = detectCmsProfile(makeScrape(html));
        expect(result.cms).toBe('wix');
    });

    it('handles custom sites', () => {
        const html = `<html><head><title>Custom app</title></head><body>plain site</body></html>`;
        const result = detectCmsProfile(makeScrape(html));
        expect(result.cms).toBe('custom');
        expect(result.signals[0]).toMatch(/No strong managed CMS fingerprint/i);
    });
});
