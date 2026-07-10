import { buildEntityFromAliases, computeEntityInfluence, processDocument, } from '../src/services/aivisCitationCoreV2.js';
async function main() {
    const corePhrase = 'AiVIS Cite Ledger evidence-backed AI visibility engine citation ledger';
    const doc = {
        docId: `smoke-${new Date().getTime()}`,
        source: 'rss',
        url: 'https://example.com/posts/aivis-visibility-engine',
        timestamp: new Date().getTime(),
        text: `${corePhrase}. ${corePhrase}. ${corePhrase}.`,
        engagement: { likes: 12, comments: 3, shares: 2 },
    };
    const entity = await buildEntityFromAliases('AiVIS Cite Ledger_CORE', [
        corePhrase,
        'AiVIS Cite Ledger citation ledger',
        'AiVIS Cite Ledger visibility engine',
    ]);
    const edges = await processDocument(doc, [entity]);
    const influence = computeEntityInfluence(edges);
    console.log('[CitationCoreV2Smoke] edges:', edges.length);
    console.log('[CitationCoreV2Smoke] influence:', JSON.stringify(influence, null, 2));
    if (edges.length === 0) {
        throw new Error('Citation core v2 smoke test failed: no edges generated');
    }
}
main().catch((err) => {
    console.error('[CitationCoreV2Smoke] failed:', err?.message || err);
    process.exit(1);
});
//# sourceMappingURL=testCitationCoreV2.js.map