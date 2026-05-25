import { describe, expect, it } from 'vitest';
import { buildAiErrorResponse } from '../utils/aiErrorResponse.js';

describe('buildAiErrorResponse', () => {
    it('classifies canceled or aborted provider errors as AI_PROVIDER_TIMEOUT', () => {
        const canceled = buildAiErrorResponse('request canceled by user', 'fallback');
        expect(canceled.status).toBe(504);
        expect(canceled.body.code).toBe('AI_PROVIDER_TIMEOUT');

        const aborted = buildAiErrorResponse('The request was aborted by the client', 'fallback');
        expect(aborted.status).toBe(504);
        expect(aborted.body.code).toBe('AI_PROVIDER_TIMEOUT');
    });
});
