import fs from 'node:fs';
import path from 'node:path';
import { currentDir } from '../utils/runtimePaths.js';

const __dirname = currentDir(import.meta.url);
import { describe, expect, it } from 'vitest';

// Resolve paths relative to the server package directory so tests run
// correctly when the workspace root CWD is the monorepo root.
const ROUTES_DIR = path.resolve(__dirname, '..', 'routes');
const SERVER_ENTRY = path.resolve(__dirname, '..', 'server.ts');

const EXPLICIT_PUBLIC_ALLOWLIST_REASON: Record<string, string> = {
    'auditTraceSessionRoutes.ts': 'public immutable trace artifacts are intentionally shareable',
    'freeToolsRoutes.ts': 'public utility tools used before signup',
    'ogRoutes.ts': 'open graph metadata endpoint for crawlers',
    'reverseEngineerRoutes.ts': 'public diagnostics utility for non-auth onboarding',
    'sonarBenchmarkRoutes.ts': 'public benchmark datasets and aggregates',
    'openApiSpec.ts': 'public API discovery document',
    'webhooks.ts': 'provider webhooks use signature auth, not user auth',
    'webhookStagingRoutes.ts': 'staging webhook receiver validated by service key/signature',
    'v1WebhookRoutes.ts': 'legacy provider webhook receiver with signature checks',
    'badgeRoutes.ts': 'public embeddable badge surface',
    'statusRoutes.ts': 'public /status page snapshot; cached 30s, no hosts, keys or raw errors in payload',
    'workerProgressRoutes.ts': 'mounted behind authRequired+requireAdminKey at server route registration',
    'internalCompilerRoutes.ts': 'internal service key checks outside user auth boundary',
    'a2aOAuthRoutes.ts': 'A2A OAuth uses RFC 9728 JWT-bearer verification with trusted-issuer allowlist, not user session auth',
    'publicScanRoutes.ts': 'anonymous first-audit flow protected by per-IP quota enforcement and scan-scoped short-lived tokens',
    'publicMetricsRoutes.ts': 'anonymous read-only public metrics surface',
    'statusRoutes.ts': 'public read-only status snapshot, cached so probes cannot be amplified, no hostnames, model ids or errors',
    'quickSnapshotRoutes.ts': 'anonymous quick snapshot flow is intentionally public with request-scoped usage handling',
};

const EXPLICIT_PUBLIC_ALLOWLIST = new Set(Object.keys(EXPLICIT_PUBLIC_ALLOWLIST_REASON));

const PROTECTION_MARKERS = [
    'authRequired',
    'protect',
    'tieredRateLimit',
    'ipRateLimit',
    'rateLimit(',
    'apiKeyRateLimiter',
    'usageGate',
    'checkAuthRateLimit',
    'isOtpRateLimited',
    'verifyUserToken',
    'validateApiKey',
    'requireAdminKey',
    'buildX402Middleware',
];

describe('route protection matrix', () => {
    it('enforces global /api protection middleware at server entrypoint', () => {
        const serverContent = fs.readFileSync(SERVER_ENTRY, 'utf8');
        const globalApiProtectionMounts =
            serverContent.match(/app\.use\(["']\/api["'],\s*enforceApiProtection\);/g) || [];

        expect(globalApiProtectionMounts).toHaveLength(1);
    });

    it('requires protection markers or explicit public allowlist per route module', () => {
        const files = fs
            .readdirSync(ROUTES_DIR)
            .filter((name) => name.endsWith('.ts'));

        const violations: string[] = [];
        for (const file of files) {
            const content = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
            const hasMarker = PROTECTION_MARKERS.some((marker) => content.includes(marker));
            const allowlisted = EXPLICIT_PUBLIC_ALLOWLIST.has(file);

            if (!hasMarker && !allowlisted) {
                violations.push(file);
            }

            if (allowlisted && !EXPLICIT_PUBLIC_ALLOWLIST_REASON[file]) {
                violations.push(`${file}:missing-allowlist-reason`);
            }
        }

        expect(violations).toEqual([]);
    });
});
