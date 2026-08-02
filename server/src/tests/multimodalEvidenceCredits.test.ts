import { describe, expect, it, vi } from 'vitest';

vi.mock('pdf-parse', () => ({
    default: vi.fn(async () => ({ text: 'pdf evidence text', numpages: 5 })),
}));
import {
    EVIDENCE_CREDIT_MULTIPLIER,
    estimateEvidenceCreditsForUpload,
} from '../services/multimodalIngestionService.js';

describe('multimodal evidence credit metering', () => {
    it('applies 1 credit for image OCR paths', async () => {
        const estimate = await estimateEvidenceCreditsForUpload({
            kind: 'image',
            fileBuffer: Buffer.from('fake-image-content'),
        });

        expect(estimate.meter).toBe('image_ocr');
        expect(estimate.units).toBe(1);
        expect(estimate.multiplier).toBe(EVIDENCE_CREDIT_MULTIPLIER.image_ocr);
        expect(estimate.total).toBe(1);
    });

    it('applies weighted PDF page credits based on parsed page count', async () => {
        const estimate = await estimateEvidenceCreditsForUpload({
            kind: 'pdf',
            fileBuffer: Buffer.from('%PDF-1.4 mock'),
        });

        expect(estimate.meter).toBe('pdf_page');
        expect(estimate.units).toBe(5);
        expect(estimate.multiplier).toBe(EVIDENCE_CREDIT_MULTIPLIER.pdf_page);
        expect(estimate.total).toBe(10);
    });

    it('declares future-proof video and html multipliers', () => {
        expect(EVIDENCE_CREDIT_MULTIPLIER.html_extraction).toBe(1);
        expect(EVIDENCE_CREDIT_MULTIPLIER.video_minute).toBe(5);
    });
});
