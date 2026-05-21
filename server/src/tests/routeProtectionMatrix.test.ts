import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROUTES_DIR = path.resolve(process.cwd(), 'src/routes');

const EXPLICIT_PUBLIC_ALLOWLIST = new Set([
    'auditTraceSessionRoutes.ts',
    'freeToolsRoutes.ts',
    'ogRoutes.ts',
    'reverseEngineerRoutes.ts',
    'sonarBenchmarkRoutes.ts',
    'openApiSpec.ts',
    'webhooks.ts',
    'webhookStagingRoutes.ts',
    'v1WebhookRoutes.ts',
    'badgeRoutes.ts',
    'workerProgressRoutes.ts',
    'internalCompilerRoutes.ts',
]);

const PROTECTION_MARKERS = [
    'authRequired',
    'tieredRateLimit',
    'ipRateLimit',
    'rateLimit(',
    'apiKeyRateLimiter',
    'usageGate',
    'checkAuthRateLimit',
    'isOtpRateLimited',
    'verifyUserToken',
    'validateApiKey',
];

describe('route protection matrix', () => {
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
        }

        expect(violations).toEqual([]);
    });
});
