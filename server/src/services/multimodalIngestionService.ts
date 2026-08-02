import { createHash } from 'crypto';
import type { AuditEvidenceEntry } from '@aivis/shared-types';
import { createAuditEvidenceEntry } from './citeLedgerService.js';
import { normalizeAndResolvePublicHttpUrl } from '../lib/urlSafety.js';
import { enqueueRawDocument } from '../infra/queues/rawDocumentQueue.js';
import { toRawDocumentEvent } from '../node-workers/ingestPipeline.js';
import { ocrImageFromBuffer } from './ocrService.js';

export type MultimodalInputKind = 'pdf' | 'image' | 'screenshot';

export type EvidenceCreditMeter = 'html_extraction' | 'image_ocr' | 'pdf_page' | 'video_minute';

export const EVIDENCE_CREDIT_MULTIPLIER: Readonly<Record<EvidenceCreditMeter, number>> = {
    html_extraction: 1,
    image_ocr: 1,
    pdf_page: 2,
    video_minute: 5,
};

export interface IngestMultimodalEvidenceInput {
    userId: string;
    auditId: string;
    targetUrl: string;
    kind: MultimodalInputKind;
    fileName: string;
    mimeType: string;
    fileBuffer: Buffer;
    brandTerm?: string;
    creditReservationKey?: string;
}

export interface IngestMultimodalEvidenceResult {
    queueJobId: string;
    evidenceEntryId: string;
    evidenceSourceType: AuditEvidenceEntry['source_type'];
    extractedTextLength: number;
    mention: {
        checked: boolean;
        brandTerm?: string;
        mentioned?: boolean;
        excerpt?: string;
    };
    evidenceCredits: {
        meter: EvidenceCreditMeter;
        units: number;
        multiplier: number;
        total: number;
    };
}

export interface EvidenceCreditEstimate {
    meter: EvidenceCreditMeter;
    units: number;
    multiplier: number;
    total: number;
    pdfPageCount?: number;
}

function collapseWhitespace(text: string): string {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function truncate(text: string, maxLen = 12000): string {
    return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function buildIngestionDocId(auditId: string, targetUrl: string, kind: MultimodalInputKind, content: string): string {
    return createHash('sha256')
        .update(`${auditId}:${targetUrl}:${kind}:${content.slice(0, 512)}`)
        .digest('hex')
        .slice(0, 24);
}

function analyzeBrandMention(extractedText: string, brandTerm?: string): IngestMultimodalEvidenceResult['mention'] {
    const term = collapseWhitespace(brandTerm || '');
    if (!term) return { checked: false };

    const haystack = extractedText.toLowerCase();
    const needle = term.toLowerCase();
    const matchAt = haystack.indexOf(needle);
    if (matchAt === -1) {
        return {
            checked: true,
            brandTerm: term,
            mentioned: false,
        };
    }

    const from = Math.max(0, matchAt - 90);
    const to = Math.min(extractedText.length, matchAt + term.length + 90);
    return {
        checked: true,
        brandTerm: term,
        mentioned: true,
        excerpt: extractedText.slice(from, to),
    };
}

async function extractPdfText(fileBuffer: Buffer): Promise<string> {
    try {
        const pdfModule = await import('pdf-parse');
        const parser = (pdfModule as any)?.default || (pdfModule as any);
        const parsed = await parser(fileBuffer);
        const text = collapseWhitespace(String(parsed?.text || ''));
        return truncate(text, 16000);
    } catch (err: any) {
        console.warn('[multimodal] PDF parse failed:', err?.message || String(err));
        return '';
    }
}

async function extractPdfPayload(fileBuffer: Buffer): Promise<{ text: string; pages: number }> {
    try {
        const pdfModule = await import('pdf-parse');
        const parser = (pdfModule as any)?.default || (pdfModule as any);
        const parsed = await parser(fileBuffer);
        const text = truncate(collapseWhitespace(String(parsed?.text || '')), 16000);
        const pages = Math.max(1, Number(parsed?.numpages || 1));
        return { text, pages };
    } catch (err: any) {
        console.warn('[multimodal] PDF parse failed:', err?.message || String(err));
        return { text: '', pages: 1 };
    }
}

export async function estimateEvidenceCreditsForUpload(args: {
    kind: MultimodalInputKind;
    fileBuffer: Buffer;
}): Promise<EvidenceCreditEstimate> {
    if (args.kind === 'pdf') {
        const payload = await extractPdfPayload(args.fileBuffer);
        const units = Math.max(1, payload.pages);
        const multiplier = EVIDENCE_CREDIT_MULTIPLIER.pdf_page;
        return {
            meter: 'pdf_page',
            units,
            multiplier,
            total: units * multiplier,
            pdfPageCount: units,
        };
    }

    return {
        meter: 'image_ocr',
        units: 1,
        multiplier: EVIDENCE_CREDIT_MULTIPLIER.image_ocr,
        total: EVIDENCE_CREDIT_MULTIPLIER.image_ocr,
    };
}

async function extractImageText(fileBuffer: Buffer): Promise<string> {
    const ocr = await ocrImageFromBuffer(fileBuffer);
    if (!ocr) return '';
    return truncate(collapseWhitespace(ocr.ocrText), 12000);
}

export async function ingestMultimodalEvidence(input: IngestMultimodalEvidenceInput): Promise<IngestMultimodalEvidenceResult> {
    const normalized = await normalizeAndResolvePublicHttpUrl(input.targetUrl);
    if (!normalized.ok) {
        throw new Error(normalized.error || 'Invalid target URL');
    }

    const kind = input.kind;
    const creditEstimate = await estimateEvidenceCreditsForUpload({
        kind,
        fileBuffer: input.fileBuffer,
    });

    const extractedText =
        kind === 'pdf'
            ? await extractPdfText(input.fileBuffer)
            : await extractImageText(input.fileBuffer);

    if (!extractedText) {
        throw new Error('Unable to extract multimodal evidence text from the uploaded file');
    }

    const sourceType: AuditEvidenceEntry['source_type'] = kind === 'pdf' ? 'pdf' : 'ocr_text';
    const mention = analyzeBrandMention(extractedText, input.brandTerm);
    const docId = buildIngestionDocId(input.auditId, normalized.url, kind, extractedText);

    const rawEvent = toRawDocumentEvent({
        url: normalized.url,
        source: kind,
        text: extractedText,
        timestamp: Date.now(),
    });
    rawEvent.docId = docId;

    const queueJobId = await enqueueRawDocument(rawEvent);

    const evidence = await createAuditEvidenceEntry(null, {
        url: normalized.url,
        audit_id: input.auditId,
        source_type: sourceType,
        source_metadata: {
            source_type: kind === 'pdf' ? 'pdf' : 'web',
            multimodal_kind: kind,
            uploaded_by_user_id: input.userId,
            file_name: input.fileName,
            mime_type: input.mimeType,
            extraction_mode: kind === 'pdf' ? 'pdf_text_parse' : 'image_ocr',
            evidence_credit_reservation_key: input.creditReservationKey || null,
            evidence_credit_meter: creditEstimate.meter,
            evidence_credit_units: creditEstimate.units,
            evidence_credit_multiplier: creditEstimate.multiplier,
            evidence_credits_total: creditEstimate.total,
            mention_checked: mention.checked,
            mention_term: mention.brandTerm || null,
            mentioned: mention.mentioned === true,
            query_type: 'multimodal_evidence',
        },
        raw_evidence: extractedText,
        extracted_signal: mention.checked
            ? mention.mentioned
                ? 'multimodal mention confirmed in hidden content'
                : 'multimodal mention missing in hidden content'
            : 'multimodal evidence extracted from hidden content',
        confidence_score: mention.checked ? (mention.mentioned ? 0.86 : 0.74) : 0.8,
        confidence_basis: kind === 'pdf' ? 'Parsed from uploaded PDF text layer' : 'Extracted via OCR from uploaded image/screenshot',
        interpretation: mention.checked
            ? mention.mentioned
                ? 'Brand term is present in hidden content and can be linked to citation readiness evidence.'
                : 'Brand term is absent in hidden content, indicating a measurable answer-gap risk.'
            : 'Hidden content evidence was extracted and committed for downstream visibility scoring.',
        entity_refs: mention.checked && mention.brandTerm
            ? [{ name: mention.brandTerm, type: 'brand' }]
            : [],
        related_findings: ['multimodal_hidden_content_intake'],
        tags: [
            'multimodal',
            kind,
            kind === 'pdf' ? 'pdf_visibility' : 'screenshot_gap',
        ],
    });

    return {
        queueJobId,
        evidenceEntryId: evidence.id,
        evidenceSourceType: sourceType,
        extractedTextLength: extractedText.length,
        mention,
        evidenceCredits: {
            meter: creditEstimate.meter,
            units: creditEstimate.units,
            multiplier: creditEstimate.multiplier,
            total: creditEstimate.total,
        },
    };
}
