import { scrapeWebsite } from '../src/services/scraper.js';
import { extractEvidenceFromScrape } from '../src/services/evidenceExtractor.js';
import { deriveHeadingStructureScore } from '../src/services/headingStructureProjection.js';

const targetUrl = process.argv[2] || 'https://saashub.com/';

const gradeFromScore = (s: number): 'A' | 'B' | 'C' | 'D' | 'F' =>
    s >= 85 ? 'A' : s >= 70 ? 'B' : s >= 50 ? 'C' : s >= 30 ? 'D' : 'F';

async function run() {
    const scraped = await scrapeWebsite(targetUrl, { tier: 'observer', ignoreCache: true });
    const evidence = extractEvidenceFromScrape(scraped);
    const headingItems = evidence.filter((i) => i.evidence_key === 'h1_heading' || i.evidence_key === 'heading_hierarchy');
    const headingScore = deriveHeadingStructureScore(headingItems.map((i) => ({ key: i.evidence_key, status: i.status, value: i.value })));

    console.log(JSON.stringify({
        url: targetUrl,
        headingScore,
        headingGrade: gradeFromScore(Math.round(headingScore)),
        headingEvidence: headingItems.map((i) => ({
            key: i.evidence_key,
            status: i.status,
            value: i.value,
            notes: i.notes,
        })),
    }, null, 2));
}

run().catch((err) => {
    console.error('[check-heading-live] failed:', err?.message || err);
    process.exit(1);
});
