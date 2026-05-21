import { describe, expect, it } from 'vitest';
import { parseBoundedPagination } from '../lib/pagination.js';

describe('pagination contracts', () => {
    it('enforces audit history pagination bounds', () => {
        const parsed = parseBoundedPagination({ limit: '500', offset: '-5' }, {
            defaultLimit: 50,
            maxLimit: 100,
        });

        expect(parsed).toEqual({
            limit: 100,
            offset: 0,
        });
    });

    it('enforces cite-ledger pagination bounds', () => {
        const parsed = parseBoundedPagination({ limit: '0', offset: '7' }, {
            defaultLimit: 100,
            maxLimit: 200,
        });

        expect(parsed).toEqual({
            limit: 1,
            offset: 7,
        });
    });
});
