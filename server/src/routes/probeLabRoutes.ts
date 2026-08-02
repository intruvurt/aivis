import { Router, type Request, type Response } from 'express';
import { createCipheriv, createHash, randomBytes } from 'crypto';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { tieredRateLimit } from '../middleware/tieredRateLimiter.js';
import { getPool } from '../services/postgresql.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type {
    AuditExecutionMode,
    ProbeRouter,
    ProbeRunMetadata,
    ProbeType,
    ProbeRunRecord,
} from '@aivis/shared-types/probeLab';
import { detectPromptEntities } from '../services/probeLab/entityDetector.js';
import { buildLeakageFlagsWithNormalization } from '../services/probeLab/leakageDetector.js';
import {
    executeProbe,
    toProbeResultRecord,
    type ProbeModelSelection,
} from '../services/probeLab/probeExecutor.js';
import {
    normalizePromptForProbeLab,
    normalizePromptForProbeLabDetailed,
    PROBE_NORMALIZATION_VERSION,
} from '../services/probeLab/promptNormalizer.js';

const router = Router();

const PROBE_TYPES: readonly ProbeType[] = [
    'BLIND_DISCOVERY',
    'ASSISTED_EVALUATION',
    'USER_SCENARIO',
] as const;

const EXECUTION_MODE: AuditExecutionMode = 'LLM_PROBE_LAB';

router.use(authRequired, workspaceRequired);
router.use(tieredRateLimit('api_default'));

function parseProbeType(value: unknown): ProbeType {
    const raw = String(value || '').toUpperCase();
    if ((PROBE_TYPES as readonly string[]).includes(raw)) return raw as ProbeType;
    return 'BLIND_DISCOVERY';
}

function parseModelSelections(value: unknown): ProbeModelSelection[] {
    if (!Array.isArray(value)) return [];
    const out: ProbeModelSelection[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const provider = String((item as any).provider || '').trim();
        const model = String((item as any).model || '').trim();
        const temperatureRaw = (item as any).temperature;
        const routerRaw = String((item as any).router || '').trim().toLowerCase();
        const router: ProbeRouter | undefined =
            routerRaw === 'openrouter' || routerRaw === 'direct'
                ? (routerRaw as ProbeRouter)
                : undefined;
        const temperature = typeof temperatureRaw === 'number' ? temperatureRaw : undefined;
        if (!provider || !model) continue;
        out.push({ provider, model, temperature, router });
    }
    return out;
}

function encryptionKey(): Buffer | null {
    const raw = String(process.env.PROBE_PROMPT_ENCRYPTION_KEY || '').trim();
    if (!raw) return null;
    return createHash('sha256').update(raw).digest();
}

function encryptOriginalPrompt(prompt: string): string | undefined {
    const key = encryptionKey();
    if (!key) return undefined;

    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(prompt, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return `v1:${iv.toString('base64url')}:${ciphertext.toString('base64url')}:${tag.toString('base64url')}`;
}

function requireProbeLabTier(req: Request, res: Response): boolean {
    const tier = String(req.user?.tier || 'observer').toLowerCase();
    const ok = meetsMinimumTier(tier as any, 'alignment');
    if (ok) return true;
    res.status(403).json({
        success: false,
        code: 'FEATURE_LOCKED',
        error: 'LLM Probe Lab requires Alignment tier or higher.',
    });
    return false;
}

router.post('/run', async (req: Request, res: Response) => {
    if (!requireProbeLabTier(req, res)) return;

    const userId = String(req.user?.id || '').trim();
    const workspaceId = String(req.workspace?.id || '').trim() || null;
    const organizationId = String(req.organization?.id || '').trim() || null;

    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
        return res.status(400).json({
            success: false,
            error: 'prompt is required',
            code: 'INVALID_INPUT',
        });
    }

    const probeType = parseProbeType(req.body?.probeType);
    const modelSelections = parseModelSelections(req.body?.models);
    const brandHints = Array.isArray(req.body?.brandHints)
        ? req.body.brandHints.map((value: unknown) => String(value || '').trim()).filter(Boolean)
        : [];

    const detection = detectPromptEntities(prompt, brandHints);
    const normalization = normalizePromptForProbeLabDetailed(prompt, detection);
    const normalizedPrompt = normalizePromptForProbeLab(prompt, detection);
    const leakageFlags = buildLeakageFlagsWithNormalization(detection, normalization);
    const originalPromptEncrypted = encryptOriginalPrompt(prompt);

    try {
        const probe = await executeProbe({
            probeType,
            normalizedPrompt,
            requestedModels: modelSelections,
        });

        const metadata: ProbeRunMetadata = {
            mode: EXECUTION_MODE,
            probeType,
            originalPromptEncrypted,
            normalizedPrompt,
            normalizationVersion: PROBE_NORMALIZATION_VERSION,
            benchmarkEligible: false,
            leakageFlags,
            modelSnapshot: probe.modelSnapshot,
        };

        const pool = getPool();
        const runInsert = await pool.query<{
            id: string;
            created_at: string;
            why_this_model_was_selected: string;
        }>(
            `INSERT INTO probe_lab_runs (
                user_id,
                workspace_id,
                organization_id,
                mode,
                probe_type,
                original_prompt_encrypted,
                normalized_prompt,
                normalization_version,
                model_provider,
                model_name,
                model_snapshot,
                leakage_flags,
                why_this_model_was_selected,
                benchmark_eligible
            ) VALUES (
                $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14
            ) RETURNING id, created_at::text, why_this_model_was_selected`,
            [
                userId,
                workspaceId,
                organizationId,
                EXECUTION_MODE,
                probeType,
                originalPromptEncrypted || null,
                normalizedPrompt,
                PROBE_NORMALIZATION_VERSION,
                probe.modelSnapshot.resolution.resolvedProvider,
                probe.modelSnapshot.resolution.resolvedModel,
                JSON.stringify(probe.modelSnapshot),
                JSON.stringify(leakageFlags),
                probe.whyThisModelWasSelected,
                false,
            ],
        );

        const run = runInsert.rows[0];

        const resultInsert = await pool.query<{
            id: string;
            created_at: string;
        }>(
            `INSERT INTO probe_lab_results (
                probe_run_id,
                response_text,
                mentions,
                citations,
                rank_position,
                visibility_signals,
                benchmark_eligible
            ) VALUES (
                $1,$2,$3::jsonb,$4::jsonb,$5,$6::jsonb,$7
            ) RETURNING id, created_at::text`,
            [
                run.id,
                probe.responseText,
                JSON.stringify(probe.mentions),
                JSON.stringify(probe.citations),
                probe.rankPosition,
                JSON.stringify(probe.visibilitySignals),
                false,
            ],
        );

        const result = toProbeResultRecord({
            id: resultInsert.rows[0].id,
            probeRunId: run.id,
            responseText: probe.responseText,
            mentions: probe.mentions,
            citations: probe.citations,
            rankPosition: probe.rankPosition,
            visibilitySignals: probe.visibilitySignals,
            createdAt: resultInsert.rows[0].created_at,
        });

        const runRecord: ProbeRunRecord = {
            id: run.id,
            organizationId,
            workspaceId,
            userId,
            createdAt: run.created_at,
            metadata,
            whyThisModelWasSelected: run.why_this_model_was_selected,
        };

        return res.status(201).json({
            success: true,
            run: runRecord,
            result,
            executionPlane: 'EXPERIMENTAL_INSIGHTS',
        });
    } catch (error: any) {
        return res.status(500).json({
            success: false,
            error: String(error?.message || error || 'Probe execution failed'),
            code: 'PROBE_EXECUTION_FAILED',
        });
    }
});

router.get('/runs/:id', async (req: Request, res: Response) => {
    if (!requireProbeLabTier(req, res)) return;

    const runId = String(req.params.id || '').trim();
    const userId = String(req.user?.id || '').trim();
    if (!runId) {
        return res.status(400).json({ success: false, error: 'run id is required' });
    }

    const pool = getPool();
    const runResult = await pool.query<{
        id: string;
        user_id: string;
        workspace_id: string | null;
        organization_id: string | null;
        mode: AuditExecutionMode;
        probe_type: ProbeType;
        original_prompt_encrypted: string | null;
        normalized_prompt: string;
        normalization_version: string;
        model_snapshot: Record<string, unknown>;
        leakage_flags: Record<string, unknown>;
        benchmark_eligible: boolean;
        why_this_model_was_selected: string;
        created_at: string;
    }>(
        `SELECT
            id,
            user_id,
            workspace_id,
            organization_id,
            mode,
            probe_type,
            original_prompt_encrypted,
            normalized_prompt,
            normalization_version,
            model_snapshot,
            leakage_flags,
            benchmark_eligible,
            why_this_model_was_selected,
            created_at::text
        FROM probe_lab_runs
        WHERE id = $1
            AND user_id = $2
        LIMIT 1`,
        [runId, userId],
    );

    if (!runResult.rows[0]) {
        return res.status(404).json({ success: false, error: 'Run not found' });
    }

    const row = runResult.rows[0];
    const metadata: ProbeRunMetadata = {
        mode: row.mode,
        probeType: row.probe_type,
        originalPromptEncrypted: row.original_prompt_encrypted || undefined,
        normalizedPrompt: row.normalized_prompt,
        normalizationVersion: row.normalization_version,
        benchmarkEligible: false,
        leakageFlags: row.leakage_flags as any,
        modelSnapshot: row.model_snapshot as any,
    };

    const countResult = await pool.query<{ total: string }>(
        'SELECT COUNT(*)::text AS total FROM probe_lab_results WHERE probe_run_id = $1',
        [runId],
    );

    const run: ProbeRunRecord = {
        id: row.id,
        organizationId: row.organization_id,
        workspaceId: row.workspace_id,
        userId: row.user_id,
        createdAt: row.created_at,
        metadata,
        whyThisModelWasSelected: row.why_this_model_was_selected,
    };

    return res.status(200).json({
        success: true,
        run,
        resultCount: Number(countResult.rows[0]?.total || 0),
    });
});

router.get('/results/:id', async (req: Request, res: Response) => {
    if (!requireProbeLabTier(req, res)) return;

    const resultId = String(req.params.id || '').trim();
    const userId = String(req.user?.id || '').trim();
    if (!resultId) {
        return res.status(400).json({ success: false, error: 'result id is required' });
    }

    const pool = getPool();
    const result = await pool.query<{
        id: string;
        probe_run_id: string;
        response_text: string;
        mentions: string[];
        citations: string[];
        rank_position: number | null;
        visibility_signals: Record<string, unknown>;
        benchmark_eligible: boolean;
        created_at: string;
    }>(
        `SELECT
            pr.id,
            pr.probe_run_id,
            pr.response_text,
            pr.mentions,
            pr.citations,
            pr.rank_position,
            pr.visibility_signals,
            pr.benchmark_eligible,
            pr.created_at::text
        FROM probe_lab_results pr
        JOIN probe_lab_runs r ON r.id = pr.probe_run_id
        WHERE pr.id = $1
            AND r.user_id = $2
        LIMIT 1`,
        [resultId, userId],
    );

    const row = result.rows[0];
    if (!row) {
        return res.status(404).json({ success: false, error: 'Result not found' });
    }

    return res.status(200).json({
        success: true,
        result: toProbeResultRecord({
            id: row.id,
            probeRunId: row.probe_run_id,
            responseText: row.response_text,
            mentions: Array.isArray(row.mentions) ? row.mentions : [],
            citations: Array.isArray(row.citations) ? row.citations : [],
            rankPosition: row.rank_position,
            visibilitySignals: row.visibility_signals || {},
            createdAt: row.created_at,
        }),
    });
});

export default router;
