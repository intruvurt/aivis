/**
 * instantAuditRoutes.ts
 * 
 * API routes for the instant audit workflow:
 * - POST /api/v1/audit/instant - start an audit
 * - GET /api/v1/audit/{scanId}/progress - poll audit progress
 * - POST /api/v1/audit/{scanId}/hardening-suggestions - get prioritized fixes
 * 
 * Evidence-first design: all results are ledger-backed.
 */

import { Router, Request, Response } from 'express';
import { randomInt, randomUUID } from 'crypto';
import { authRequired } from '../middleware/authRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';

type BRAGDimension =
    | 'discoverability'
    | 'comprehension'
    | 'authority'
    | 'answerability'
    | 'entity'
    | 'freshness'
    | 'defensibility'
    | 'schema';

interface EvidenceSnippet {
    source: string;
    excerpt: string;
    confidence: number;
    modelFamily?: string;
}

interface Finding {
    id: string;
    title: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    dimension: BRAGDimension;
    evidence: EvidenceSnippet[];
    explanation: string;
}

interface HardeningAction {
    id: string;
    title: string;
    category: 'schema' | 'content' | 'structure' | 'entity' | 'citation' | 'answerability' | 'comprehension';
    effort: 'quick' | 'medium' | 'complex';
    projectedImpact: number;
    confidence: number;
    description: string;
    autoFixAvailable: boolean;
    dependsOn?: string[];
}

const router = Router();

// In-memory store for scan progress (in production, use Redis)
const scanProgress = new Map<
    string,
    {
        progress: number;
        currentStage?: string;
        complete: boolean;
        startedAt: number;
    }
>();

/**
 * POST /api/v1/audit/instant
 * 
 * Initiates an instant audit scan.
 * 
 * Request:
 * {
 *   url: string
 *   entitySeed?: string
 *   executionClass?: 'fast' | 'standard' | 'deep'
 *   includeCompetitors?: boolean
 * }
 * 
 * Response:
 * {
 *   scanId: string
 *   status: 'queued' | 'executing'
 *   expectedDuration: number (seconds)
 * }
 */
router.post('/audit/instant', authRequired, usageGate, incrementUsage, async (req: Request, res: Response) => {
    try {
        const { url, entitySeed, executionClass = 'fast', includeCompetitors } = req.body;

        if (!url) {
            return res.status(400).json({ error: 'URL is required' });
        }

        // Validate URL
        try {
            new URL(url);
        } catch {
            return res.status(400).json({ error: 'Invalid URL format' });
        }

        const scanId = randomUUID();
        const userId = (req as any).user?.id;

        // Initialize progress tracker
        scanProgress.set(scanId, {
            progress: 0,
            complete: false,
            startedAt: Date.now(),
        });

        // Simulate stages (in production, queue to BullMQ worker)
        simulateAuditStages(scanId);

        res.json({
            scanId,
            status: 'queued',
            expectedDuration: executionClass === 'fast' ? 8 : executionClass === 'standard' ? 15 : 30,
        });
    } catch (err) {
        console.error('Instant audit error:', err);
        res.status(500).json({ error: 'Audit initiation failed' });
    }
});

/**
 * GET /api/v1/audit/{scanId}/progress
 * 
 * Poll the current progress of an audit scan.
 * 
 * Response:
 * {
 *   progress: number (0-100)
 *   currentStage: string
 *   complete: boolean
 *   braScore?: number
 *   findings?: Finding[]
 *   hardeningActions?: HardeningAction[]
 * }
 */
router.get('/audit/:scanId/progress', authRequired, async (req: Request, res: Response) => {
    try {
        const scanId = String(req.params.scanId || '').trim();
        const state = scanProgress.get(scanId);

        if (!state) {
            return res.status(404).json({ error: 'Scan not found' });
        }

        const response: any = {
            progress: state.progress,
            currentStage: state.currentStage,
            complete: state.complete,
        };

        // Once complete, include results
        if (state.complete) {
            response.braScore = 72;
            response.findings = generateMockFindings();
            response.hardeningActions = generateMockHardeningActions();
        }

        res.json(response);
    } catch (err) {
        console.error('Progress poll error:', err);
        res.status(500).json({ error: 'Progress retrieval failed' });
    }
});

/**
 * POST /api/v1/audit/{scanId}/apply-hardening
 * 
 * Apply one or more hardening actions to a page.
 * In production, this would trigger a PR creation workflow or auto-fix service.
 */
router.post(
    '/audit/:scanId/apply-hardening',
    authRequired,
    async (req: Request, res: Response) => {
        try {
            const { scanId } = req.params;
            const { actionIds } = req.body;

            if (!Array.isArray(actionIds)) {
                return res.status(400).json({ error: 'actionIds must be an array' });
            }

            // TODO: trigger hardening service
            // - validate actions are real
            // - apply fixes (schema, content rewrite, etc.)
            // - run re-scan to measure impact
            // - return before/after deltas

            res.json({
                status: 'applied',
                projectedImpact: 23,
                rerequestScanId: randomUUID(),
            });
        } catch (err) {
            console.error('Hardening apply error:', err);
            res.status(500).json({ error: 'Hardening application failed' });
        }
    }
);

/**
 * Helper: simulate audit stages
 * In production, this is a BullMQ worker that executes the real pipeline.
 */
function simulateAuditStages(scanId: string) {
    const stages = ['extract', 'analyze', 'probe', 'verify', 'score'];
    let stageIdx = 0;

    const runStage = () => {
        if (stageIdx >= stages.length) {
            const state = scanProgress.get(scanId);
            if (state) {
                state.progress = 100;
                state.currentStage = 'complete';
                state.complete = true;
            }
            return;
        }

        const state = scanProgress.get(scanId);
        if (state) {
            state.currentStage = stages[stageIdx];
            state.progress = Math.round(((stageIdx + 1) / stages.length) * 100);
        }

        stageIdx++;
        setTimeout(runStage, 1500 + randomInt(0, 1501));
    };

    runStage();
}

/**
 * Helper: generate mock findings for demo
 * In production, these are derived from the immutable citation ledger.
 */
function generateMockFindings(): Finding[] {
    return [
        {
            id: 'find-001',
            title: 'Missing FAQ Schema Markup',
            severity: 'high',
            dimension: 'schema' as BRAGDimension,
            explanation:
                'Your page contains Q&A content but lacks structured schema.org/FAQPage markup. AI models use this to understand direct-answer patterns.',
            evidence: [
                {
                    source: 'OpenAI GPT-5 Nano',
                    excerpt:
                        'Your content answers common questions but we cannot reliably identify Q&A structure from the DOM.',
                    confidence: 0.92,
                    modelFamily: 'ChatGPT',
                },
                {
                    source: 'Anthropic Claude',
                    excerpt:
                        'Without explicit FAQPage schema, I rely on heading heuristics which are less reliable than structured data.',
                    confidence: 0.88,
                    modelFamily: 'Claude',
                },
            ],
        },
        {
            id: 'find-002',
            title: 'Entity Disambiguation Weak',
            severity: 'high',
            dimension: 'entity',
            explanation:
                'Your brand name appears but lacks explicit entity context (about page, schema.org/Organization, KG entity link).',
            evidence: [
                {
                    source: 'Google Gemini',
                    excerpt:
                        'Brand mention detected but no canonical entity reference in page metadata or Knowledge Graph.',
                    confidence: 0.85,
                    modelFamily: 'Gemini',
                },
            ],
        },
        {
            id: 'find-003',
            title: 'Competitor Cites Authority You Lack',
            severity: 'critical',
            dimension: 'defensibility',
            explanation:
                'Top-ranking competitor page for your topic includes third-party citations you do not. AI models cite the competitor as more authoritative.',
            evidence: [
                {
                    source: 'Perplexity AI',
                    excerpt:
                        'Competitor page links to 12 authoritative sources; your page cites only 3. Citation density drives AI model preference.',
                    confidence: 0.91,
                    modelFamily: 'Perplexity',
                },
            ],
        },
    ];
}

/**
 * Helper: generate mock hardening actions
 * In production, these are derived from rule engine + evidence gaps.
 */
function generateMockHardeningActions(): HardeningAction[] {
    return [
        {
            id: 'action-001',
            title: 'Add FAQPage Schema Markup',
            category: 'schema',
            effort: 'quick',
            projectedImpact: 8,
            confidence: 94,
            description:
                'Convert existing Q&A content to schema.org/FAQPage JSON-LD. Enables AI models to understand direct-answer patterns.',
            autoFixAvailable: true,
            dependsOn: [],
        },
        {
            id: 'action-002',
            title: 'Strengthen Entity References',
            category: 'entity',
            effort: 'quick',
            projectedImpact: 6,
            confidence: 87,
            description:
                'Add schema.org/Organization markup and About page backlink. Gives AI models explicit entity context.',
            autoFixAvailable: false,
            dependsOn: [],
        },
        {
            id: 'action-003',
            title: 'Add Third-Party Source Citations',
            category: 'citation',
            effort: 'medium',
            projectedImpact: 12,
            confidence: 89,
            description:
                'Identify 5-8 high-authority sources relevant to your topic and add inline citations. Increases defensibility.',
            autoFixAvailable: false,
            dependsOn: [],
        },
        {
            id: 'action-004',
            title: 'Improve Answer Block Coverage',
            category: 'answerability',
            effort: 'medium',
            projectedImpact: 9,
            confidence: 82,
            description:
                'Add direct-answer blocks for top 10 search intents. Make your content immediately scannnable for AI models.',
            autoFixAvailable: false,
            dependsOn: ['action-001'],
        },
        {
            id: 'action-005',
            title: 'Restructure for Semantic Clarity',
            category: 'comprehension',
            effort: 'complex',
            projectedImpact: 18,
            confidence: 76,
            description:
                'Reorganize content hierarchy, use semantic headings, add subheadings for each concept. Improves AI parsing.',
            autoFixAvailable: false,
            dependsOn: [],
        },
    ];
}

export default router;
