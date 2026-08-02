import { describe, expect, it } from 'vitest';
import { buildEntityDiscoveryReport } from '../services/entityDiscoveryService.js';
import type { ScrapeResult } from '../services/scraper.js';

function makeScrape(partial: Partial<ScrapeResult['data']>, url = 'https://example.com'): ScrapeResult {
    return {
        url,
        data: {
            title: '',
            body: '',
            html: '<html></html>',
            ...partial,
        },
    } as ScrapeResult;
}

describe('entityDiscovery', () => {
    it('detects SaaS company', async () => {
        const scrape = makeScrape({
            title: 'AiVIS Cite Ledger | AI Visibility Monitoring Platform',
            body: 'AI visibility monitoring SaaS for SEO teams. Platform includes audit dashboard, citation tracking, and automation.',
            structuredData: {
                uniqueTypes: ['Organization', 'SoftwareApplication', 'Product'],
                entities: [{ type: 'Organization', name: 'AiVIS Cite Ledger' }],
            } as any,
            headings: { h1: ['AI Visibility Monitoring'], h2: ['For SEO teams'], h3: [] },
            meta: { description: 'Visibility monitoring SaaS for AI citations' },
            wordCount: 1600,
            canonical: 'https://aivis.biz/',
            robots: { fetched: true, allows: true },
            sitemap: { fetched: true, present: true },
        }, 'https://aivis.biz');

        const result = await buildEntityDiscoveryReport(scrape);
        expect(result.profile.detectedEntity.toLowerCase()).toContain('aivis');
        expect(result.profile.industry).toBe('Software');
        expect(result.aiUnderstandingScore.score).toBeGreaterThan(70);
    });

    it('detects local business', async () => {
        const scrape = makeScrape({
            title: 'Downtown Dental Clinic | Family Dentist in Austin',
            body: 'Local business dental clinic serving Austin families. Book same-day dentist appointments near me.',
            structuredData: {
                uniqueTypes: ['Organization', 'LocalBusiness'],
                entities: [{ type: 'Organization', name: 'Downtown Dental Clinic' }],
            } as any,
            headings: { h1: ['Austin Family Dentist'], h2: ['Emergency Appointments'], h3: [] },
            meta: { description: 'Local business dentist in Austin' },
            wordCount: 900,
        }, 'https://downtowndental.example');

        const result = await buildEntityDiscoveryReport(scrape);
        expect(result.profile.industry).toBe('Local Business');
        expect(result.profile.primaryNiche.length).toBeGreaterThan(0);
    });

    it('detects ecommerce', async () => {
        const scrape = makeScrape({
            title: 'Trailline Outfitters | Ecommerce Outdoor Store',
            body: 'Shop hiking packs, tents, and accessories. Ecommerce product catalog with merchant checkout.',
            structuredData: {
                uniqueTypes: ['Product', 'Organization'],
                entities: [{ type: 'Organization', name: 'Trailline Outfitters' }],
            } as any,
            headings: { h1: ['Outdoor Gear'], h2: ['Product catalog'], h3: [] },
            wordCount: 1100,
        }, 'https://trailline.example');

        const result = await buildEntityDiscoveryReport(scrape);
        expect(result.profile.industry).toBe('Ecommerce');
    });

    it('detects unknown entity', async () => {
        const scrape = makeScrape({
            title: '',
            body: '',
            structuredData: { uniqueTypes: [], entities: [] } as any,
            headings: { h1: [], h2: [], h3: [] },
            wordCount: 0,
        }, 'https://unknown.example');

        const result = await buildEntityDiscoveryReport(scrape);
        expect(result.profile.entityType).toBe('unknown');
        expect(result.profile.entityConfidence).toBeLessThan(80);
    });

    it('confidence decreases with conflicting signals', async () => {
        const coherent = makeScrape({
            title: 'Acme SEO Platform',
            body: 'SEO analytics platform with citation tracking and ranking insights.',
            structuredData: { uniqueTypes: ['Organization', 'SoftwareApplication'], entities: [{ type: 'Organization', name: 'Acme' }] } as any,
            headings: { h1: ['SEO Platform'], h2: ['Citation analytics'], h3: [] },
            wordCount: 1200,
        }, 'https://acme.example');

        const conflicting = makeScrape({
            title: 'Acme AI marketing platform',
            body: 'Crypto security scanner and penetration testing service for wallets. Marketing automation software and SEO analytics.',
            structuredData: { uniqueTypes: ['SoftwareApplication', 'Article', 'Product'], entities: [{ type: 'Organization', name: 'Acme' }] } as any,
            headings: { h1: ['Marketing automation'], h2: ['Security scanner'], h3: [] },
            wordCount: 1200,
        }, 'https://acme.example');

        const coherentResult = await buildEntityDiscoveryReport(coherent);
        const conflictingResult = await buildEntityDiscoveryReport(conflicting);

        expect(conflictingResult.confusion.ambiguous).toBe(true);
        expect(conflictingResult.profile.entityConfidence).toBeLessThanOrEqual(coherentResult.profile.entityConfidence);
    });
});
