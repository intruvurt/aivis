import { createRequire } from 'module';
import path from 'node:path';
import { promises as fs } from 'fs';
import { createHash } from 'crypto';

export interface StartupCapabilityStatus {
    name: string;
    required: boolean;
    available: boolean;
    detail?: string;
    status?: 'ready' | 'degraded' | 'failed';
    provider?: string;
    reason?: string;
}

export interface StartupCapabilitySummary {
    healthy: boolean;
    degraded: boolean;
    requiredFailures: string[];
    capabilities: StartupCapabilityStatus[];
}

function hasValue(value: string | undefined): boolean {
    return Boolean(String(value || '').trim());
}

async function probeRedisAvailability(): Promise<{ available: boolean; detail: string }> {
    try {
        const { getRedis } = await import('../infra/redis.js');
        const redis = getRedis();
        if (!redis) {
            return { available: false, detail: 'REDIS_URL/REDIS_HOST missing or Redis client unavailable' };
        }
        const pong = await redis.ping();
        return {
            available: String(pong).toUpperCase() === 'PONG',
            detail: `ping=${String(pong)}`,
        };
    } catch (err: any) {
        return { available: false, detail: err?.message || String(err) };
    }
}

async function probeDatabaseAvailability(): Promise<{ available: boolean; detail: string }> {
    try {
        const { getPool } = await import('../services/postgresql.js');
        const pool = getPool();
        const result = await pool.query('SELECT 1 as ok');
        const ok = Number(result?.rows?.[0]?.ok || 0) === 1;
        return { available: ok, detail: ok ? 'query=ok' : 'query returned unexpected payload' };
    } catch (err: any) {
        return { available: false, detail: err?.message || String(err) };
    }
}

export async function evaluateStartupCapabilities(): Promise<StartupCapabilitySummary> {
    const db = await probeDatabaseAvailability();
    const redis = await probeRedisAvailability();
    const hasOpenRouter = hasValue(process.env.OPENROUTER_API_KEY) || hasValue(process.env.OPEN_ROUTER_API_KEY);

    const capabilities: StartupCapabilityStatus[] = [
        {
            name: 'database',
            required: true,
            available: db.available,
            detail: db.detail,
        },
        {
            name: 'redis',
            required: true,
            available: redis.available,
            detail: redis.detail,
        },
        {
            name: 'openrouter',
            required: false,
            available: hasValue(process.env.OPENROUTER_API_KEY) || hasValue(process.env.OPEN_ROUTER_API_KEY),
            detail: 'OPENROUTER_API_KEY/OPEN_ROUTER_API_KEY',
        },
        {
            name: 'embeddings',
            required: false,
            available: hasValue(process.env.OPENAI_API_KEY) || hasOpenRouter,
            status: hasValue(process.env.OPENAI_API_KEY) || hasOpenRouter ? 'ready' : 'degraded',
            provider: hasValue(process.env.OPENAI_API_KEY) ? 'openai' : hasOpenRouter ? 'openrouter' : 'fallback',
            reason: hasValue(process.env.OPENAI_API_KEY) || hasOpenRouter ? undefined : 'OPENAI_API_KEY and OPENROUTER_API_KEY missing',
            detail: hasValue(process.env.OPENAI_API_KEY) ? 'OPENAI_API_KEY' : hasOpenRouter ? 'OPENROUTER_API_KEY (openai/text-embedding-3-small)' : 'fallback embedding provider unavailable',
        },
        {
            name: 'perplexity',
            required: false,
            available: hasValue(process.env.PERPLEXITY_API_KEY) || hasOpenRouter,
            detail: hasValue(process.env.PERPLEXITY_API_KEY) ? 'PERPLEXITY_API_KEY' : 'perplexity/sonar via OPENROUTER_API_KEY',
        },
        {
            name: 'anthropic',
            required: false,
            available: hasValue(process.env.ANTHROPIC_API_KEY) || hasValue(process.env.CLAUDE_API_KEY) || hasOpenRouter,
            detail: hasValue(process.env.ANTHROPIC_API_KEY) || hasValue(process.env.CLAUDE_API_KEY) ? 'ANTHROPIC_API_KEY/CLAUDE_API_KEY' : 'anthropic/* via OPENROUTER_API_KEY',
        },
        {
            name: 'google_ai',
            required: false,
            available: hasValue(process.env.GOOGLE_API_KEY) || hasValue(process.env.GEMINI_API_KEY),
            detail: 'GOOGLE_API_KEY/GEMINI_API_KEY',
        },
    ];

    const browserRequired = String(process.env.REQUIRE_BROWSER_AUTOMATION ?? 'true').toLowerCase() !== 'false';
    const browserPath = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright';
    let browserAvailable = false;
    try {
        const { existsSync, readdirSync } = await import('node:fs');
        browserAvailable = existsSync(browserPath) && readdirSync(browserPath).length > 0;
    } catch {
        browserAvailable = false;
    }
    capabilities.push({
        name: 'browser_automation',
        required: browserRequired,
        available: browserAvailable,
        status: browserAvailable ? 'ready' : browserRequired ? 'failed' : 'degraded',
        provider: 'playwright-chromium',
        reason: browserAvailable ? undefined : `${browserPath} is missing or empty`,
        detail: browserPath,
    });

    for (const capability of capabilities) {
        capability.status ??= capability.available ? 'ready' : capability.required ? 'failed' : 'degraded';
    }

    const requiredFailures = capabilities
        .filter((cap) => cap.required && !cap.available)
        .map((cap) => cap.name);

    const degraded = capabilities.some((cap) => cap.status !== 'ready');
    const healthy = !degraded;

    const logPayload = {
        healthy,
        degraded,
        requiredFailures,
        capabilities,
    };

    if (degraded) {
        console.warn('[Startup][capability-matrix] required dependency degradation detected', logPayload);
    } else {
        console.log('[Startup][capability-matrix] required dependencies healthy', logPayload);
    }

    for (const capability of capabilities) {
        const level = capability.status === 'ready'
            ? 'READY'
            : capability.status === 'failed'
                ? 'FAILED'
                : 'DEGRADED';
        const suffix = capability.reason ? ` (${capability.reason})` : '';
        console.log(`[Startup][${level}] ${capability.name}${suffix}`);
    }

    return { healthy, degraded, requiredFailures, capabilities };
}

export async function verifySharedTypesExports(requiredExports?: string[]) {
    const req = createRequire(import.meta.url);
    const defaults = [
        'PRIVATE_EXPOSURE_SCAN_PACKAGING',
        'TOOL_CREDIT_COSTS',
        'TIER_LIMITS',
        'PRICING',
    ];
    const need = Array.isArray(requiredExports) && requiredExports.length ? requiredExports : defaults;

    let pkgJsonPath: string | null = null;
    let resolvedEntry: string;
    try {
        // resolve package entry (may point into dist/)
        resolvedEntry = req.resolve('@aivis/shared-types');
    } catch (e: any) {
        throw new Error(`[shared-types] cannot resolve package: ${e?.message || e}`);
    }

    try {
        pkgJsonPath = req.resolve('@aivis/shared-types/package.json');
    } catch (_) {
        pkgJsonPath = null;
    }

    let pkg: Record<string, unknown> | null = null;
    if (pkgJsonPath) {
        try {
            pkg = req(pkgJsonPath) as Record<string, unknown>;
        } catch { }
    }

    let runtimeExports: string[] = [];
    try {
        // attempt to require the runtime entry and list its own keys
        // Use require to read the CommonJS-compatible export surface when possible
        const mod = req(resolvedEntry) as Record<string, unknown> | ((...args: unknown[]) => unknown);
        if (mod && typeof mod === 'object') {
            runtimeExports = Object.keys(mod as Record<string, unknown>);
        } else if (mod && typeof mod === 'function') {
            runtimeExports = ['default'];
        }
    } catch (err: any) {
        throw new Error(`[shared-types] failed to load runtime entry (${resolvedEntry}): ${err?.message || err}`);
    }

    const missing = need.filter((k) => !runtimeExports.includes(k));
    const details: string[] = [];
    if (pkg) details.push(`version=${String(pkg.version || pkg['version'] || 'unknown')}`);

    // attempt to compute dist/index.js sha256 when possible
    try {
        const distIndexCandidate = path.resolve(path.dirname(resolvedEntry), 'dist', 'index.js');
        const filePath = (await fs.stat(distIndexCandidate).then(() => distIndexCandidate).catch(() => null)) ||
            (await fs.stat(resolvedEntry).then(() => resolvedEntry).catch(() => null));
        if (filePath) {
            const buf = await fs.readFile(filePath);
            const hash = createHash('sha256').update(buf).digest('hex');
            details.push(`dist_sha256=${hash}`);
        }
    } catch {
        // ignore hash failures
    }

    if (missing.length > 0) {
        const avail = runtimeExports.slice(0, 200).join(', ');
        const msg = `BOOT FAILURE: Missing shared export(s): ${missing.join(', ')}; available=[${avail}] ${details.length ? '(' + details.join(' ') + ')' : ''}`;
        throw new Error(msg);
    }

    console.log('[Startup] shared-types exports verified', { available: runtimeExports.length, ...(details.length ? { details } : {}) });
    return {
        ok: true,
        available: runtimeExports,
        details,
    } as const;
}

export async function verifyRequiredEnvVars() {
    // Defer to existing envValidation for strict checks; here we produce a friendly summary
    const { validateRuntimeEnvironment } = await import('../config/envValidation.js');
    try {
        const result = validateRuntimeEnvironment({ failFast: true });
        return { ok: true, result };
    } catch (err: any) {
        throw new Error(`BOOT FAILURE: Invalid runtime env: ${err?.message || err}`);
    }
}
