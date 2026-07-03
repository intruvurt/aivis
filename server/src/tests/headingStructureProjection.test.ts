import { describe, expect, it } from 'vitest';

import { deriveHeadingStructureScore } from '../services/headingStructureProjection.js';

describe('deriveHeadingStructureScore', () => {
    it('ignores unrelated answer-readiness evidence when computing heading score', () => {
        const score = deriveHeadingStructureScore([
            { key: 'question_headings', status: 'present', value: true },
            { key: 'chunk_quality', status: 'present', value: true },
            {
                key: 'heading_hierarchy',
                status: 'partial',
                value: { score: 35 },
            },
            { key: 'h1_heading', status: 'present', value: ['Title'] },
        ]);

        expect(score).toBe(67.5);
    });

    it('returns zero when no verifiable heading evidence exists', () => {
        const score = deriveHeadingStructureScore([
            { key: 'question_headings', status: 'present', value: true },
            { key: 'chunk_quality', status: 'present', value: true },
        ]);

        expect(score).toBe(0);
    });
});
