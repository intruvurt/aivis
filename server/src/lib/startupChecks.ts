import { createRequire } from 'module';
import path from 'node:path';
import { promises as fs } from 'fs';
import { createHash } from 'crypto';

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
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const mod = req(resolvedEntry) as Record<string, unknown> | Function;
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
