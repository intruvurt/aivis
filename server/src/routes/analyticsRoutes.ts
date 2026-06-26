/**
 * Analytics Query Routes
 * 
 * Server-side analytics queries + aggregation
 * Powers dashboard and reporting
 */

import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { getPool } from '../services/postgresql.js';
import {
    computeGoogleSchemaComplianceFromResult,
    extractCorrelationSignals,
} from '../services/schemaComplianceService.js';
import { normalizeAuditResult } from '../services/auditResultNormalization.js';
import { getMentionTrendHistory, getTrackedCitationUrls } from '../services/citationIntelligenceService.js';

const router = Router();

// Canonical AI answer engines (ordered for stable chart series).
const CITATION_ENGINES = ['chatgpt', 'perplexity', 'claude', 'google_ai'] as const;

function trendDirection(delta: number): 'up' | 'down' | 'flat' {
    if (delta > 0.5) return 'up';
    if (delta < -0.5) return 'down';
    return 'flat';
}

type CorrelationPoint = {
    pageKey: string;
    url: string;
    host: string;
    visibilityScore: number;
    complianceScore: number;
    createdAt: Date;
    reliabilityDrift: number;
    normalizedFromLegacy: boolean;
    controls: {
        contentLength: number;
        authority: number;
        crawlability: number;
    };
};

function toFiniteNumber(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return parsed;
}

function normalizeHost(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
        return '';
    }
}

function isAivisDomain(host: string): boolean {
    if (!host) return false;
    return host === 'aivis.biz' || host.endsWith('.aivis.biz');
}

function normalizePageKey(value: string): string {

    const raw = value.trim();

    if (!raw) return '';

    try {

        const parsed = new URL(raw);

        const path =
            parsed.pathname === '/'
                ? '/'
                : parsed.pathname.replace(/\/+$/, '');

        return `${parsed.hostname.toLowerCase()}${path}`;

    } catch {

        return raw.toLowerCase();

    }

}

function rank(values: number[]): number[] {
    const pairs = values.map((value, index) => ({ value, index }));
    pairs.sort((a, b) => a.value - b.value);
    const ranks = Array.from({ length: values.length }, () => 0);
    let i = 0;
    while (i < pairs.length) {
        let j = i;
        while (j + 1 < pairs.length && pairs[j + 1].value === pairs[i].value) j += 1;
        const avgRank = (i + j + 2) / 2;
        for (let k = i; k <= j; k += 1) ranks[pairs[k].index] = avgRank;
        i = j + 1;
    }
    return ranks;
}

function pearson(x: number[], y: number[]): number | null {
    if (x.length !== y.length || x.length < 3) return null;
    const n = x.length;
    const meanX = x.reduce((s, v) => s + v, 0) / n;
    const meanY = y.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (let i = 0; i < n; i += 1) {
        const dx = x[i] - meanX;
        const dy = y[i] - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
    }
    const den = Math.sqrt(denX * denY);
    if (!Number.isFinite(den) || den === 0) return null;
    const value = num / den;
    if (!Number.isFinite(value)) return null;
    return Number(value.toFixed(4));
}

function spearman(x: number[], y: number[]): number | null {
    if (x.length !== y.length || x.length < 3) return null;
    return pearson(rank(x), rank(y));
}

function transpose(matrix: number[][]): number[][] {
    if (!matrix.length) return [];
    return matrix[0].map((_, col) => matrix.map((row) => row[col]));
}

function multiply(a: number[][], b: number[][]): number[][] {
    const rows = a.length;
    const cols = b[0]?.length || 0;
    const inner = b.length;
    const out: number[][] = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
    for (let i = 0; i < rows; i += 1) {
        for (let j = 0; j < cols; j += 1) {
            let sum = 0;
            for (let k = 0; k < inner; k += 1) {
                sum += (a[i][k] || 0) * (b[k][j] || 0);
            }
            out[i][j] = sum;
        }
    }
    return out;
}

function invert(matrix: number[][]): number[][] | null {
    const n = matrix.length;
    if (!n || matrix.some((row) => row.length !== n)) return null;
    const aug = matrix.map((row, i) => [
        ...row.map((v) => Number(v)),
        ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
    ]);

    for (let col = 0; col < n; col += 1) {
        let pivot = col;
        for (let row = col + 1; row < n; row += 1) {
            if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) pivot = row;
        }
        if (Math.abs(aug[pivot][col]) < 1e-10) return null;
        if (pivot !== col) {
            const tmp = aug[col];
            aug[col] = aug[pivot];
            aug[pivot] = tmp;
        }
        const divisor = aug[col][col];
        for (let j = 0; j < 2 * n; j += 1) aug[col][j] /= divisor;
        for (let row = 0; row < n; row += 1) {
            if (row === col) continue;
            const factor = aug[row][col];
            for (let j = 0; j < 2 * n; j += 1) {
                aug[row][j] -= factor * aug[col][j];
            }
        }
    }
    return aug.map((row) => row.slice(n));
}

function demean(values: number[]): number[] {
    if (!values.length) return [];
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    return values.map((v) => v - mean);
}

function residualize(target: number[], controls: number[][]): number[] {
    if (target.length < 4 || controls.length !== target.length || !controls.length) {
        return demean(target);
    }

    const cols = controls[0]?.length || 0;
    if (!cols) return demean(target);

    const means = Array.from({ length: cols }, (_, col) =>
        controls.reduce((sum, row) => sum + (row[col] || 0), 0) / controls.length,
    );
    const stds = Array.from({ length: cols }, (_, col) => {
        const variance = controls.reduce((sum, row) => {
            const diff = (row[col] || 0) - means[col];
            return sum + diff * diff;
        }, 0) / controls.length;
        const std = Math.sqrt(variance);
        return std > 1e-6 ? std : 1;
    });

    const x = controls.map((row) => [
        1,
        ...row.map((value, idx) => ((value || 0) - means[idx]) / stds[idx]),
    ]);
    const y = target.map((value) => [value]);

    const xt = transpose(x);
    const xtx = multiply(xt, x);
    const xtxInv = invert(xtx);
    if (!xtxInv) return demean(target);

    const beta = multiply(multiply(xtxInv, xt), y);
    const predicted = multiply(x, beta).map((row) => row[0] || 0);
    return target.map((value, idx) => value - predicted[idx]);
}

function median(values: number[]): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2;
    return sorted[mid];
}

function buildDeltaAnalysis(points: CorrelationPoint[], fixThreshold: number) {
    const byPage = new Map<string, CorrelationPoint[]>();
    for (const point of points) {
        const key = point.pageKey || normalizePageKey(point.url);
        if (!key) continue;
        const arr = byPage.get(key) || [];
        arr.push(point);
        byPage.set(key, arr);
    }

    const deltas: number[] = [];
    let fixEvents = 0;

    for (const runs of byPage.values()) {
        runs.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        for (let i = 1; i < runs.length; i += 1) {
            const complianceLift = runs[i].complianceScore - runs[i - 1].complianceScore;
            if (complianceLift >= fixThreshold) {
                fixEvents += 1;
                deltas.push(runs[i].visibilityScore - runs[i - 1].visibilityScore);
            }
        }
    }

    return {
        fix_events: fixEvents,
        paired_runs: deltas.length,
        avg_visibility_delta_after_fix: deltas.length
            ? Number((deltas.reduce((s, v) => s + v, 0) / deltas.length).toFixed(3))
            : 0,
        median_visibility_delta_after_fix: deltas.length
            ? Number(median(deltas).toFixed(3))
            : 0,
        positive_delta_rate: deltas.length
            ? Number((deltas.filter((d) => d > 0).length / deltas.length).toFixed(4))
            : 0,
    };
}

function buildRollingCorrelation(points: CorrelationPoint[], rollingWindowDays: number) {
    if (!points.length) return [] as Array<Record<string, unknown>>;
    const sorted = [...points].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const uniqueDays = Array.from(
        new Set(sorted.map((point) => point.createdAt.toISOString().slice(0, 10))),
    );

    return uniqueDays.map((day) => {
        const dayEnd = new Date(`${day}T23:59:59.999Z`).getTime();
        const dayStart = dayEnd - (rollingWindowDays - 1) * 24 * 60 * 60 * 1000;
        const windowPoints = sorted.filter((point) => {
            const ts = point.createdAt.getTime();
            return ts >= dayStart && ts <= dayEnd;
        });

        const x = windowPoints.map((point) => point.complianceScore);
        const y = windowPoints.map((point) => point.visibilityScore);
        const controls = windowPoints.map((point) => [
            point.controls.contentLength,
            point.controls.authority,
            point.controls.crawlability,
        ]);

        const xResidual = residualize(x, controls);
        const yResidual = residualize(y, controls);

        return {
            date: day,
            sample_size: windowPoints.length,
            avg_reliability_drift: windowPoints.length
                ? Number((windowPoints.reduce((sum, point) => sum + point.reliabilityDrift, 0) / windowPoints.length).toFixed(4))
                : 0,
            pearson: pearson(x, y),
            spearman: spearman(x, y),
            controlled_pearson: pearson(xResidual, yResidual),
            controlled_spearman: spearman(xResidual, yResidual),
        };
    });
}

function summarizeCorrelation(points: CorrelationPoint[]) {
    const x = points.map((point) => point.complianceScore);
    const y = points.map((point) => point.visibilityScore);
    const controls = points.map((point) => [
        point.controls.contentLength,
        point.controls.authority,
        point.controls.crawlability,
    ]);
    const xResidual = residualize(x, controls);
    const yResidual = residualize(y, controls);

    return {
        pearson: pearson(x, y),
        spearman: spearman(x, y),
        controlled_pearson: pearson(xResidual, yResidual),
        controlled_spearman: spearman(xResidual, yResidual),
        avg_reliability_drift: points.length
            ? Number((points.reduce((sum, point) => sum + point.reliabilityDrift, 0) / points.length).toFixed(4))
            : 0,
        high_drift_rate: points.length
            ? Number((points.filter((point) => point.reliabilityDrift >= 0.35).length / points.length).toFixed(4))
            : 0,
        legacy_normalized_rate: points.length
            ? Number((points.filter((point) => point.normalizedFromLegacy).length / points.length).toFixed(4))
            : 0,
    };
}

function mapAuditRowToPoint(row: Record<string, unknown>): CorrelationPoint | null {
    const url = String(row.url ?? '');
    const createdRaw = String(row.created_at ?? '');
    const createdAt = new Date(createdRaw);

    if (!url || Number.isNaN(createdAt.getTime())) {
        return null;
    }

    let result: Record<string, unknown> = {};

    if (
        row.result !== null &&
        typeof row.result === 'object' &&
        !Array.isArray(row.result)
    ) {
        result = row.result as Record<string, unknown>;

    } else if (typeof row.result === 'string') {

        try {

            const parsed: unknown = JSON.parse(row.result);

            if (
                parsed !== null &&
                typeof parsed === 'object' &&
                !Array.isArray(parsed)
            ) {
                result = parsed as Record<string, unknown>;
            }

        } catch {
            result = {};
        }
    }

    const normalized = normalizeAuditResult(result);

    const rawVisibility = toFiniteNumber(
        row.visibility_score,
        Number.NaN
    );

    const visibilityScore = Number.isFinite(rawVisibility)
        ? rawVisibility
        : normalized.visibilityScore ?? Number.NaN;

    if (!Number.isFinite(visibilityScore)) {
        return null;
    }

    const compliance =
        computeGoogleSchemaComplianceFromResult(result);

    const signals =
        extractCorrelationSignals(result);

    return {
        pageKey: normalizePageKey(
            String(row.page_key ?? url)
        ),

        url,

        host: normalizeHost(url),

        visibilityScore,

        complianceScore: compliance.score,

        createdAt,

        reliabilityDrift:
            normalized.reliabilityDrift,

        normalizedFromLegacy:
            normalized.normalizedFromLegacy,

        controls: {
            contentLength:
                signals.contentLength,

            authority:
                signals.authority,

            crawlability:
                signals.crawlability,
        },
    };
}
const normalized = normalizeAuditResult(result);
const visibilityScore = Number.isFinite(toFiniteNumber(row.visibility_score, NaN))
    ? toFiniteNumber(row.visibility_score, NaN)
    : normalized.visibilityScore ?? NaN;
if (!Number.isFinite(visibilityScore)) return null;

const compliance = computeGoogleSchemaComplianceFromResult(result);
const signals = extractCorrelationSignals(result);

return {
    pageKey: normalizePageKey(String(row.page_key || url)),
    url,
    host: normalizeHost(url),
    visibilityScore,
    complianceScore: compliance.score,
    createdAt,
    reliabilityDrift: normalized.reliabilityDrift,
    normalizedFromLegacy: normalized.normalizedFromLegacy,
    controls: {
        contentLength: signals.contentLength,
        authority: signals.authority,
        crawlability: signals.crawlability,
    },
};
}

function getPostHogApiKey(): string {
    return process.env.POSTHOG_API_KEY || process.env.POSTHOG_KEY || '';
}

function getPostHogApiEndpoint(): string {
    return process.env.POSTHOG_API_ENDPOINT || 'https://app.posthog.com';
}

function requireAdminEmail(req: Request, res: Response) {

    const email =
        String((req as any).user?.email || '')
            .toLowerCase()
            .trim();


    const admins =
        process.env.ELEVATED_TIER_ALLOWLIST_EMAILS
            ?.split(',')
            .map(x => x.trim().toLowerCase())
            .filter(Boolean) ?? [];


    if (!admins.length) {

        return true;

    }


    if (!admins.includes(email)) {

        res.status(403).json({
            success: false,
            error: 'Admin access required'
        });

        return false;
    }


    return true;
}

function parseDays(input: unknown, fallback: number): number {
    const parsed = Number.parseInt(String(input ?? fallback), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(365, Math.max(1, parsed));
}

function getAuthHeader(): Record<string, string> {
    const key = getPostHogApiKey();
    return key ? { Authorization: `Bearer ${key}` } : {};
}

// PostHog instance
let posthogClient: any = null;

async function initPostHog() {
    try {
        const apiKey = getPostHogApiKey();

        if (!apiKey) {
            console.warn('[Analytics] Missing POSTHOG_API_KEY');
            return;
        }

        const moduleRef = await import('posthog-node');

        const PostHogCtor =
            (moduleRef as any).PostHog ??
            (moduleRef as any).default;

        if (!PostHogCtor) {
            throw new Error('PostHog constructor unavailable');
        }

        posthogClient = new PostHogCtor(apiKey, {
            apiHost: getPostHogApiEndpoint(),
        });

        console.log('[Analytics] PostHog initialized');
    } catch (error) {
        console.error(
            '[Analytics] PostHog init failed:',
            error
        );
    }
}

await initPostHog();

/**
 * GET /api/analytics/health
 * System heath check endpoint
 */
router.get('/health', async (req: Request, res: Response) => {
    try {
        return res.status(200).json({
            success: true,
            status: 'ok',
            timestamp: new Date().toISOString(),
        });
    } catch (err: any) {
        return res.status(500).json({
            success: false,
            error: 'Health check failed',
        });
    }
});

/**
 * GET /api/analytics/events/count
 * Count events over a time range
 */
router.get('/events/count', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { event, days = 7 } = req.query;

        if (!event) {
            return res.status(400).json({
                success: false,
                error: 'event parameter is required',
            });
        }

        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        const daysCount = parseDays(days, 7);
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - daysCount);

        const response = await fetch(
            `${getPostHogApiEndpoint()}/api/projects/${projectId}/events/?event=${event}&after=${startDate.toISOString()}&limit=1`,
            {
                headers: getAuthHeader(),
            }
        );

        const data = await response.json();

        return res.status(200).json({
            success: true,
            event,
            count: data.count || 0,
            timeRange: {
                days: daysCount,
                startDate: startDate.toISOString(),
                endDate: new Date().toISOString(),
            },
        });
    } catch (err: any) {
        console.error('[Analytics] Event count error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to count events',
        });
    }
});

/**
 * GET /api/analytics/visitors
 * Get unique visitor count and trends
 */
router.get('/visitors', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { days = 7 } = req.query;

        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        const daysCount = parseDays(days, 7);
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - daysCount);

        // Query for page view events to count unique visitors
        const response = await fetch(
            `${getPostHogApiEndpoint()}/api/projects/${projectId}/query/`,
            {
                method: 'POST',
                headers: {
                    ...getAuthHeader(),
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    query: {
                        kind: "HogQLQuery",
                        query: `
      SELECT count(DISTINCT distinct_id)
      FROM events
      WHERE event='$pageview'
      AND timestamp >= now() - interval ${daysCount} day
    `
                    }
                })
            }
        );

        const data = await response.json();

        return res.status(200).json({
            success: true,
            uniqueVisitors: data.count || 0,
            timeRange: {
                days: daysCount,
                startDate: startDate.toISOString(),
                endDate: new Date().toISOString(),
            },
        });
    } catch (err: any) {
        console.error('[Analytics] Visitors error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch visitor data',
        });
    }
});

/**
 * GET /api/analytics/engagement
 * Get engagement metrics
 */
router.get('/engagement', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { days = 7 } = req.query;

        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        const daysCount = parseDays(days, 7);
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - daysCount);

        // Track key engagement events
        const analyticsEventNames = [
            'scan_started',
            'scan_completed',
            'citation_viewed',
            'manual_citation_added',
        ];

        const eventCounts = await Promise.all(
            analyticsEventNames.map(async (eventName) => {
                const response = await fetch(
                    `${getPostHogApiEndpoint()}/api/projects/${projectId}/events/?event=${eventName}&after=${startDate.toISOString()}&limit=1`,
                    {
                        headers: getAuthHeader(),
                    }
                );
                const data = await response.json();
                return {
                    event: eventName,
                    count: data.count || 0,
                };
            })
        );

        return res.status(200).json({
            success: true,
            engagement: eventCounts,
            timeRange: {
                days: daysCount,
                startDate: startDate.toISOString(),
                endDate: new Date().toISOString(),
            },
        });
    } catch (err: any) {
        console.error('[Analytics] Engagement error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch engagement data',
        });
    }
});

/**
 * GET /api/analytics/retention
 * Get user retention metrics
 */
router.get('/retention', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { days = 30 } = req.query;

        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        // Fetch retention data from PostHog API
        const daysCount = parseDays(days, 30);
        const response = await fetch(
            `${getPostHogApiEndpoint()}/api/projects/${projectId}/insights/retention/`,
            {
                method: 'POST',
                headers: {
                    ...getAuthHeader(),
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    date_from: new Date(new Date().getTime() - daysCount * 24 * 60 * 60 * 1000).toISOString(),
                    target_event: 'scan_completed',
                    returning_event: 'scan_started',
                }),
            }
        );

        const data = await response.json();

        return res.status(200).json({
            success: true,
            retention: data.result || [],
            timeRange: {
                days: daysCount,
            },
        });
    } catch (err: any) {
        console.error('[Analytics] Retention error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch retention data',
        });
    }
});

/**
 * GET /api/analytics/product-metrics
 * Get core product metrics dashboard
 */
router.get('/product-metrics', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { days = 30 } = req.query;

        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        const daysCount = parseDays(days, 30);
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - daysCount);

        // Fetch multiple metrics in parallel
        const [scansRes, citationsRes, usersRes] = await Promise.all([
            fetch(
                `${getPostHogApiEndpoint()}/api/projects/${projectId}/events/?event=scan_completed&after=${startDate.toISOString()}&limit=1`,
                {
                    headers: getAuthHeader(),
                }
            ),
            fetch(
                `${getPostHogApiEndpoint()}/api/projects/${projectId}/events/?event=citation_viewed&after=${startDate.toISOString()}&limit=1`,
                {
                    headers: getAuthHeader(),
                }
            ),
            fetch(
                `${getPostHogApiEndpoint()}/api/projects/${projectId}/events/?event=$pageview&after=${startDate.toISOString()}&distinct=true&limit=1`,
                {
                    headers: getAuthHeader(),
                }
            ),
        ]);

        const [scans, citations, users] = await Promise.all([
            scansRes.json(),
            citationsRes.json(),
            usersRes.json(),
        ]);

        return res.status(200).json({
            success: true,
            metrics: {
                scansCompleted: scans.count || 0,
                citationsViewed: citations.count || 0,
                uniqueUsers: users.count || 0,
            },
            timeRange: {
                days: daysCount,
                startDate: startDate.toISOString(),
                endDate: new Date().toISOString(),
            },
        });
    } catch (err: any) {
        console.error('[Analytics] Product metrics error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch product metrics',
        });
    }
});

/**
 * POST /api/analytics/query
 * Custom analytics query endpoint
 */
router.post('/query', authRequired, async (req: Request, res: Response) => {
    if (!requireAdminEmail(req, res)) return;
    try {
        const { query } = req.body;

        if (typeof query !== 'string' || query.length > 5000) {
            return res.status(400).json({
                success: false,
                error: 'Invalid query'
            });
        }
        if (!posthogClient) {
            return res.status(503).json({
                success: false,
                error: 'Analytics service unavailable',
            });
        }

        const projectId = process.env.POSTHOG_PROJECT_ID;
        if (!projectId) {
            return res.status(500).json({
                success: false,
                error: 'PostHog project ID not configured',
            });
        }

        // Custom HogQL query
        const response = await fetch(
            `${getPostHogApiEndpoint()}/api/projects/${projectId}/query/`,
            {
                method: 'POST',
                headers: {
                    ...getAuthHeader(),
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    query: query,
                }),
            }
        );

        const data = await response.json();

        if (!response.ok) {
            return res.status(response.status).json({
                success: false,
                error: data.detail || 'Query execution failed',
            });
        }

        return res.status(200).json({
            success: true,
            results: data.results || [],
            query,
        });
    } catch (err: any) {
        console.error('[Analytics] Custom query error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Query execution failed',
        });
    }
});

/**
 * GET /api/analytics/schema-correlation
 * Rolling cohort correlations for schema compliance vs visibility score.
 */
router.get('/schema-correlation', authRequired, async (req: Request, res: Response) => {
    try {
        const userId = String((req as any)?.user?.id || '').trim();
        if (!userId) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }

        const days = parseDays(req.query.days, 180);
        const rollingWindowDays = Math.min(90, Math.max(7, Number.parseInt(String(req.query.rollingWindowDays || 28), 10) || 28));
        const fixThreshold = Math.min(30, Math.max(1, Number.parseInt(String(req.query.fixThreshold || 6), 10) || 6));

        const pool = getPool();
        const queryResult = await pool.query(
            `SELECT id,
                    url,
                    COALESCE(normalized_url, url) AS page_key,
                    visibility_score,
                    result,
                    created_at
               FROM audits
              WHERE user_id = $1
                AND status = 'completed'
                AND created_at >= NOW() - ($2::int * INTERVAL '1 day')
                AND visibility_score IS NOT NULL
              ORDER BY created_at ASC`,
            [userId, days],
        );

        const allPoints = queryResult.rows
            .map((row: Record<string, unknown>) => mapAuditRowToPoint(row))
            .filter((row): row is CorrelationPoint => Boolean(row));

        const aivisCohort = allPoints.filter((point) => isAivisDomain(point.host));
        const externalCohort = allPoints.filter((point) => point.host && !isAivisDomain(point.host));

        const toSummary = (points: CorrelationPoint[]) => ({
            sample_size: points.length,
            page_count: new Set(points.map((point) => point.pageKey)).size,
            correlations: summarizeCorrelation(points),
            delta_analysis: buildDeltaAnalysis(points, fixThreshold),
            rolling: buildRollingCorrelation(points, rollingWindowDays),
        });

        return res.status(200).json({
            success: true,
            cohort_order: ['aivis.biz', 'external_baseline'],
            methodology: {
                correlations: ['pearson', 'spearman'],
                controlled_correlations: ['content_length', 'authority', 'crawlability'],
                delta_definition: `Schema fix event = compliance increase >= ${fixThreshold} points between consecutive runs for the same page`,
            },
            window: {
                days,
                rolling_window_days: rollingWindowDays,
                fix_threshold: fixThreshold,
            },
            cohorts: {
                aivis_biz: toSummary(aivisCohort),
                external_baseline: toSummary(externalCohort),
            },
        });
    } catch (err: any) {
        console.error('[Analytics] schema-correlation error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to compute schema correlation analytics',
        });
    }
});

/**
 * GET /api/analytics/citation-trends
 *
 * Per-engine citation trend tracking. Without `url`, returns the user's tracked
 * URLs (for the picker). With `url`, returns the chronological per-engine
 * mention-count series + per-engine deltas and the overall mention-rate trend.
 *
 * Reads citation_mention_trends.platform_breakdown (engine → mention count per
 * snapshot). This is observability over already-recorded citation tests, it is
 * not part of, and never alters, the deterministic CITE LEDGER score.
 */
router.get('/citation-trends', authRequired, async (req: Request, res: Response) => {
    try {
        const userId = String((req as any)?.user?.id || '').trim();
        if (!userId) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }

        const url = String(req.query.url || '').trim();
        const limit = Math.min(120, Math.max(2, Number.parseInt(String(req.query.limit || 30), 10) || 30));

        // No URL → return the picker list of tracked URLs.
        if (!url) {
            const urls = await getTrackedCitationUrls(userId);
            return res.status(200).json({ success: true, urls });
        }

        const history = await getMentionTrendHistory(userId, url, limit);
        if (history.length === 0) {
            return res.status(200).json({
                success: true,
                url,
                engines: CITATION_ENGINES,
                series: [],
                per_engine: [],
                overall: null,
            });
        }

        // Chronological per-engine series (history is already oldest → newest).
        const series = history.map((snap) => {
            const breakdown = (snap.platform_breakdown && typeof snap.platform_breakdown === 'object')
                ? snap.platform_breakdown as Record<string, number>
                : {};
            const platforms: Record<string, number> = {};
            for (const engine of CITATION_ENGINES) {
                platforms[engine] = Number(breakdown[engine] || 0);
            }
            return {
                sampled_at: snap.sampled_at,
                mention_rate: Number(snap.mention_rate) || 0,
                total_queries: Number(snap.total_queries) || 0,
                mentioned_count: Number(snap.mentioned_count) || 0,
                platforms,
            };
        });

        const first = series[0];
        const latest = series[series.length - 1];

        const perEngine = CITATION_ENGINES.map((engine) => {
            const firstVal = first.platforms[engine] ?? 0;
            const latestVal = latest.platforms[engine] ?? 0;
            const delta = latestVal - firstVal;
            return {
                engine,
                latest: latestVal,
                first: firstVal,
                delta,
                direction: trendDirection(delta),
            };
        });

        const overallDelta = latest.mention_rate - first.mention_rate;

        return res.status(200).json({
            success: true,
            url,
            engines: CITATION_ENGINES,
            series,
            per_engine: perEngine,
            overall: {
                latest_mention_rate: latest.mention_rate,
                first_mention_rate: first.mention_rate,
                delta: Number(overallDelta.toFixed(2)),
                direction: trendDirection(overallDelta),
                snapshots: series.length,
            },
        });
    } catch (err: any) {
        console.error('[Analytics] citation-trends error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to compute citation trends',
        });
    }
});

/**
 * GET /api/analytics/score-trends
 *
 * Historical visibility score trend for a URL, drawn from the score_trends
 * table (populated by persistScoreTrends after each audit). Returns per-category
 * breakdowns and a decay forecast if enough data points exist.
 */
router.get('/score-trends', authRequired, async (req: Request, res: Response) => {
    try {
        const userId = String((req as any)?.user?.id || '').trim();
        if (!userId) return res.status(401).json({ success: false, error: 'Unauthorized' });

        const url = String(req.query.url || '').trim();
        const limit = Math.min(180, Math.max(2, Number.parseInt(String(req.query.limit || 90), 10) || 90));

        if (!url) {
            // Return list of URLs the user has trend data for
            const { rows } = await getPool().query<{ url: string; snapshots: string }>(
                `SELECT a.url, COUNT(st.id)::text AS snapshots
                 FROM score_trends st
                 JOIN audits a ON a.entity_id = st.entity_id
                 WHERE a.user_id = $1
                 GROUP BY a.url
                 HAVING COUNT(st.id) >= 2
                 ORDER BY MAX(st.date) DESC
                 LIMIT 50`,
                [userId],
            );
            return res.status(200).json({ success: true, urls: rows });
        }

        // Normalise URL to match what's stored in audits
        const normalised = url.replace(/\/+$/, '').toLowerCase();

        const { rows: series } = await getPool().query<{
            date: string;
            score_0_100: string;
            category_scores: Record<string, number> | null;
            trend_basis: string;
        }>(
            `SELECT st.date, st.score_0_100, st.category_scores, st.trend_basis
             FROM score_trends st
             JOIN audits a ON a.entity_id = st.entity_id
             WHERE a.user_id = $1
               AND (LOWER(a.url) = $2 OR LOWER(a.normalized_url) = $2)
             ORDER BY st.date ASC
             LIMIT $3`,
            [userId, normalised, limit],
        );

        if (series.length === 0) {
            return res.status(200).json({ success: true, url, series: [], forecast: null, summary: null });
        }

        const mapped = series.map((r) => ({
            date: r.date,
            score: Number(r.score_0_100),
            category_scores: r.category_scores ?? {},
            trend_basis: r.trend_basis,
        }));

        const first = mapped[0];
        const latest = mapped[mapped.length - 1];
        const delta = latest.score - first.score;
        const daysSpan = Math.max(1,
            (new Date(latest.date).getTime() - new Date(first.date).getTime()) / 86_400_000);
        const decayRatePerDay = -delta / daysSpan; // positive = declining

        // Simple 30-day linear forecast
        const forecast30d = Math.max(0, Math.min(100, Math.round(latest.score - decayRatePerDay * 30)));

        const categoryKeys: string[] = [
            ...new Set(
                mapped.flatMap((r) =>
                    Object.keys(
                        (r.category_scores ?? {}) as Record<string, number>
                    )
                )
            ),
        ];

        const categoryTrends: Record<
            string,
            { first: number; latest: number; delta: number }
        > = {};

        for (const k of categoryKeys) {
            const firstVal = first.category_scores[k] ?? 0;
            const latestVal = latest.category_scores[k] ?? 0;

            categoryTrends[k] = {
                first: firstVal,
                latest: latestVal,
                delta: latestVal - firstVal,
            };
        }

        return res.status(200).json({
            success: true,
            url,
            series: mapped,
            summary: {
                first_score: first.score,
                latest_score: latest.score,
                delta: Number(delta.toFixed(1)),
                direction: delta >= 0 ? 'up' : 'down',
                days_span: Math.round(daysSpan),
                decay_rate_per_day: Number(decayRatePerDay.toFixed(3)),
                snapshots: mapped.length,
            },
            forecast: {
                score_in_30d: forecast30d,
                confidence: Math.min(0.95, 0.4 + mapped.length * 0.05),
            },
            category_trends: categoryTrends,
        });
    } catch (err: any) {
        console.error('[Analytics] score-trends error:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Failed to fetch score trends' });
    }
});

export default router;
