import { describe, expect, it } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { readdirSync, readFileSync } from 'fs';
import { runAIPipeline } from './orchestrator.js';

const ENT_DIR = path.resolve(__dirname, '../../../../tests/benchmarks/aiVisibility/entities');
const EXPECTED = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../tests/benchmarks/aiVisibility/expected/evaluations.json'), 'utf8'));

function loadEntities() {
    return readdirSync(ENT_DIR).filter(f => f.endsWith('.json')).map(f => {
        const js = JSON.parse(readFileSync(path.join(ENT_DIR, f), 'utf8'));
        return js;
    });
}

describe('AI Visibility Benchmark Runner (src integration)', () => {
    const entities = loadEntities();

    for (const e of entities) {
        it(`bench: ${e.entity}`, async () => {
            const snapshot = {
                url: `https://${(e.entity || 'example').toLowerCase()}.com`,
                title: e.entity,
                html: `<html><head><title>${e.entity}</title></head><body></body></html>`,
                metadata: { category: e.category, keywords: e.knownAssociations }
            };

            const res = await runAIPipeline(snapshot as any);

            const presence = res.answerPresence && res.answerPresence[0];
            const assoc = res.associationResults && res.associationResults[0];

            const expected = EXPECTED[e.entity];
            expect(presence).toBeDefined();
            if (presence) {
                expect(presence.semanticMatch).toBeGreaterThanOrEqual(expected.minCategoryMatch);
            }

            expect(assoc).toBeDefined();
            if (assoc) {
                expect(['low', 'medium', 'high']).toContain(assoc.severity);
            }

            expect(res.misconceptionSignals).toBeDefined();
            if (expected.expectMisconception) {
                expect(res.misconceptionSignals).toContainEqual(expect.objectContaining({ problem: 'category_confusion' }));
            }
        });
    }
});
