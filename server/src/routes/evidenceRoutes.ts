import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { getWorkspaceEntitlements } from '../services/entitlements.js';
import { getAvailablePurchasedEvidenceCredits } from '../services/scanPackCredits.js';
import { getPool } from '../services/postgresql.js';

const router = Router();
router.use(authRequired);
router.use(workspaceRequired);

type EvidenceEstimateType = 'image' | 'pdf' | 'video' | 'audio' | 'html';

type EvidencePolicy = {
    maxUploadBytes: number;
    maxPdfPages: number;
    maxVideoDurationSeconds: number;
    maxConcurrentJobs: number;
    maxRequestsPerHour: number;
};

const EVIDENCE_POLICY_BY_TIER: Record<string, EvidencePolicy> = {
    observer: { maxUploadBytes: 0, maxPdfPages: 0, maxVideoDurationSeconds: 0, maxConcurrentJobs: 0, maxRequestsPerHour: 0 },
    starter: { maxUploadBytes: 15 * 1024 * 1024, maxPdfPages: 100, maxVideoDurationSeconds: 600, maxConcurrentJobs: 2, maxRequestsPerHour: 20 },
    alignment: { maxUploadBytes: 30 * 1024 * 1024, maxPdfPages: 300, maxVideoDurationSeconds: 1800, maxConcurrentJobs: 10, maxRequestsPerHour: 100 },
    signal: { maxUploadBytes: 75 * 1024 * 1024, maxPdfPages: 1000, maxVideoDurationSeconds: 7200, maxConcurrentJobs: 25, maxRequestsPerHour: 500 },
    agency: { maxUploadBytes: 250 * 1024 * 1024, maxPdfPages: 5000, maxVideoDurationSeconds: 21600, maxConcurrentJobs: 100, maxRequestsPerHour: 2000 },
    scorefix: { maxUploadBytes: 50 * 1024 * 1024, maxPdfPages: 500, maxVideoDurationSeconds: 3600, maxConcurrentJobs: 10, maxRequestsPerHour: 250 },
};

function getPolicyForTier(tier: string): EvidencePolicy {
    return EVIDENCE_POLICY_BY_TIER[String(tier || 'observer').toLowerCase()] || EVIDENCE_POLICY_BY_TIER.observer;
}

function estimateCredits(input: { type: EvidenceEstimateType; pages?: number; durationSeconds?: number; images?: number }) {
    switch (input.type) {
        case 'pdf': {
            const pages = Math.max(1, Math.ceil(Number(input.pages || 1)));
            return { estimatedCredits: pages * 2, units: pages, meter: 'pdf_page' };
        }
        case 'video': {
            const minutes = Math.max(1, Math.ceil(Number(input.durationSeconds || 0) / 60));
            return { estimatedCredits: minutes * 5, units: minutes, meter: 'video_minute' };
        }
        case 'audio': {
            const minutes = Math.max(1, Math.ceil(Number(input.durationSeconds || 0) / 60));
            return { estimatedCredits: minutes * 3, units: minutes, meter: 'audio_transcript' };
        }
        case 'image': {
            const images = Math.max(1, Math.ceil(Number(input.images || 1)));
            return { estimatedCredits: images, units: images, meter: 'image_ocr' };
        }
        case 'html':
        default:
            return { estimatedCredits: 1, units: 1, meter: 'html_extraction' };
    }
}

async function resolveWorkspace(req: any) {
    const workspaceId = String(req.workspace?.id || '').trim();
    if (!workspaceId) {
        const error = new Error('WORKSPACE_ACCESS_DENIED');
        (error as any).code = 'WORKSPACE_ACCESS_DENIED';
        throw error;
    }
    return workspaceId;
}

router.post('/estimate', async (req, res) => {
    try {
        const userId = String(req.user?.id || '').trim();
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const workspaceId = await resolveWorkspace(req);
        const entitlements = await getWorkspaceEntitlements(workspaceId);
        const purchased = await getAvailablePurchasedEvidenceCredits(userId);

        const type = String(req.body?.type || '').trim().toLowerCase() as EvidenceEstimateType;
        if (!['image', 'pdf', 'video', 'audio', 'html'].includes(type)) {
            return res.status(400).json({ error: 'type must be one of: image, pdf, video, audio, html' });
        }

        const policy = getPolicyForTier(entitlements.planKey);
        const estimate = estimateCredits({
            type,
            pages: req.body?.pages,
            durationSeconds: req.body?.durationSeconds,
            images: req.body?.images,
        });

        let blockedReason: string | null = null;
        if (type === 'pdf' && estimate.units > policy.maxPdfPages) {
            blockedReason = `PDF exceeds page cap for ${entitlements.planKey} tier`;
        }
        if (type === 'video' && Number(req.body?.durationSeconds || 0) > policy.maxVideoDurationSeconds) {
            blockedReason = `Video duration exceeds cap for ${entitlements.planKey} tier`;
        }
        if (Number(req.body?.uploadBytes || 0) > policy.maxUploadBytes) {
            blockedReason = `Upload size exceeds cap for ${entitlements.planKey} tier`;
        }

        const availableCredits = entitlements.remainingEvidenceCredits + purchased;
        const canProcess = !blockedReason && availableCredits >= estimate.estimatedCredits;

        return res.json({
            estimatedCredits: estimate.estimatedCredits,
            availableCredits,
            canProcess,
            meter: estimate.meter,
            includedCreditsRemaining: entitlements.remainingEvidenceCredits,
            purchasedCreditsRemaining: purchased,
            policy: {
                maxUploadBytes: policy.maxUploadBytes,
                maxPdfPages: policy.maxPdfPages,
                maxVideoDurationSeconds: policy.maxVideoDurationSeconds,
                maxConcurrentJobs: policy.maxConcurrentJobs,
                maxRequestsPerHour: policy.maxRequestsPerHour,
            },
            blockedReason,
        });
    } catch (err: any) {
        if (String(err?.code || err?.message || '') === 'WORKSPACE_ACCESS_DENIED') {
            return res.status(403).json({ error: 'Workspace access denied', code: 'WORKSPACE_ACCESS_DENIED' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to estimate evidence cost' });
    }
});

router.get('/usage', async (req, res) => {
    try {
        const userId = String(req.user?.id || '').trim();
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });
        const workspaceId = await resolveWorkspace(req);
        const entitlements = await getWorkspaceEntitlements(workspaceId);
        const purchased = await getAvailablePurchasedEvidenceCredits(userId);

        const usageRows = await getPool().query(
            `SELECT source_type, SUM(quantity)::int AS units, SUM(final_cost)::int AS credits
         FROM evidence_credit_ledger
        WHERE workspace_id = $1
          AND billing_period = $2
          AND event_type = 'COMMIT'
        GROUP BY source_type`,
            [workspaceId, `${entitlements.periodStart}__${entitlements.periodEnd}`],
        );

        const map = new Map<string, { units: number; credits: number }>();
        for (const row of usageRows.rows) {
            map.set(String(row.source_type || ''), {
                units: Number(row.units || 0),
                credits: Number(row.credits || 0),
            });
        }

        const images = map.get('IMAGE_OCR')?.units || 0;
        const pdfPages = map.get('PDF_PAGE')?.units || 0;
        const videoMinutes = map.get('VIDEO_MINUTE')?.units || 0;
        const creditsConsumed = [...map.values()].reduce((sum, row) => sum + row.credits, 0);

        const largestConsumers = [
            { label: 'Documentation PDFs', credits: map.get('PDF_PAGE')?.credits || 0 },
            { label: 'Product screenshots', credits: map.get('IMAGE_OCR')?.credits || 0 },
            { label: 'Demo videos', credits: map.get('VIDEO_MINUTE')?.credits || 0 },
        ].filter((entry) => entry.credits > 0).sort((a, b) => b.credits - a.credits);

        return res.json({
            thisMonth: {
                imagesAnalyzed: images,
                pdfPages,
                videoMinutes,
                creditsConsumed,
                largestConsumers,
            },
            balances: {
                included: {
                    used: entitlements.usedEvidenceCredits,
                    limit: entitlements.evidenceCreditLimit,
                    remaining: entitlements.remainingEvidenceCredits,
                },
                purchased: {
                    remaining: purchased,
                },
            },
        });
    } catch (err: any) {
        if (String(err?.code || err?.message || '') === 'WORKSPACE_ACCESS_DENIED') {
            return res.status(403).json({ error: 'Workspace access denied', code: 'WORKSPACE_ACCESS_DENIED' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to load evidence usage analytics' });
    }
});

router.get('/receipt/:reservationKey', async (req, res) => {
    try {
        const workspaceId = await resolveWorkspace(req);
        const reservationKey = String(req.params.reservationKey || '').trim();
        if (!reservationKey) return res.status(400).json({ error: 'reservationKey is required' });

        const rowResult = await getPool().query(
            `SELECT ecl.*, cl.evidence_hash, cl.raw_evidence, cl.extracted_signal, a.url AS audit_url
         FROM evidence_credit_ledger ecl
    LEFT JOIN citation_ledger cl ON cl.id::text = ecl.evidence_entry_id::text
    LEFT JOIN scan_runs sr ON sr.audit_id = ecl.audit_id OR sr.id::text = ecl.audit_id::text
    LEFT JOIN audits a ON a.id = ecl.audit_id OR a.id = sr.audit_id
        WHERE ecl.workspace_id = $1
          AND ecl.reservation_key = $2
          AND ecl.event_type = 'COMMIT'
        ORDER BY ecl.created_at DESC
        LIMIT 1`,
            [workspaceId, reservationKey],
        );
        const row = rowResult.rows[0];
        if (!row) return res.status(404).json({ error: 'Evidence usage receipt not found' });

        const metadata = typeof row.extracted_signal === 'string'
            ? (() => { try { return JSON.parse(row.extracted_signal); } catch { return {}; } })()
            : (row.extracted_signal || {});

        return res.json({
            workspaceId,
            extraction: metadata?.source_metadata?.file_name || metadata?.signal || row.source_type,
            pagesProcessed: Number(row.quantity || 0),
            creditsConsumed: Number(row.final_cost || 0),
            evidenceHash: row.evidence_hash || null,
            generated: row.created_at,
            scoreImpact: {
                points: null,
                note: 'Direct score delta attribution is not yet materialized; use audit provenance and evidence hashes for traceability.',
            },
            auditId: row.audit_id,
            auditUrl: row.audit_url || null,
            sourceType: row.source_type,
        });
    } catch (err: any) {
        if (String(err?.code || err?.message || '') === 'WORKSPACE_ACCESS_DENIED') {
            return res.status(403).json({ error: 'Workspace access denied', code: 'WORKSPACE_ACCESS_DENIED' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to load evidence usage receipt' });
    }
});

export default router;
