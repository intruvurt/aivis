import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
async function collectFiles(dirPath) {
    const entries = await readdir(dirPath, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const absolute = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git')
                continue;
            files.push(...(await collectFiles(absolute)));
            continue;
        }
        files.push(absolute);
    }
    return files;
}
async function findMatches(files, pattern) {
    const results = [];
    for (const file of files) {
        const content = await readFile(file, 'utf8').catch(() => '');
        if (!content)
            continue;
        const match = content.match(pattern);
        if (match?.[0]) {
            results.push({ file, match: match[0] });
        }
    }
    return results;
}
async function main() {
    const clientSrcDir = path.join(repoRoot, 'client', 'src');
    const clientIndexHtml = path.join(repoRoot, 'client', 'index.html');
    const jwtFile = path.join(repoRoot, 'server', 'src', 'lib', 'utils', 'jwt.ts');
    const postgresFile = path.join(repoRoot, 'server', 'src', 'services', 'postgresql.ts');
    const stripeLedgerFile = path.join(repoRoot, 'server', 'src', 'services', 'stripeWebhookLedger.ts');
    const paymentControllerFile = path.join(repoRoot, 'server', 'src', 'controllers', 'paymentController.ts');
    const clientFiles = await collectFiles(clientSrcDir);
    clientFiles.push(clientIndexHtml);
    const checks = [];
    const secretMatches = await findMatches(clientFiles, /(sk_(live|test)_[A-Za-z0-9]{12,}|(RECAPTCHA_SECRET|TURNSTILE_SECRET|VITE_[A-Z0-9_]*SECRET)\s*[:=]\s*['"][^'"]+['"])/);
    checks.push({
        name: 'No secrets in client bundle sources',
        ok: secretMatches.length === 0,
        details: secretMatches.length === 0
            ? 'No secret-like tokens or secret env names found in client sources.'
            : `Found ${secretMatches.length} potential secret exposures in client files.`,
    });
    const jwtSource = await readFile(jwtFile, 'utf8');
    const hasAccessJti = /typ:\s*'access'[\s\S]*jti/.test(jwtSource) && /jti\s*:\s*string/.test(jwtSource);
    const hasAccessTtl = /ACCESS_TOKEN_TTL\s*\|\|\s*'15m'/.test(jwtSource);
    const hasRefreshTtl = /REFRESH_TOKEN_TTL\s*\|\|\s*'30d'/.test(jwtSource);
    checks.push({
        name: 'JWT access token includes jti and hardened TTLs',
        ok: hasAccessJti && hasAccessTtl && hasRefreshTtl,
        details: `accessJti=${hasAccessJti} access15m=${hasAccessTtl} refresh30d=${hasRefreshTtl}`,
    });
    const postgresSource = await readFile(postgresFile, 'utf8');
    const hasImmutableFn = postgresSource.includes('block_citation_ledger_mutation');
    const hasCiteLedgerTriggers = postgresSource.includes('trg_block_cite_ledger_update') && postgresSource.includes('trg_block_cite_ledger_delete');
    checks.push({
        name: 'CITE LEDGER mutation guards exist',
        ok: hasImmutableFn && hasCiteLedgerTriggers,
        details: `mutationFn=${hasImmutableFn} citeLedgerTriggers=${hasCiteLedgerTriggers}`,
    });
    const stripeLedgerSource = await readFile(stripeLedgerFile, 'utf8');
    const paymentSource = await readFile(paymentControllerFile, 'utf8');
    const hasStripeIdempotencyInsert = /INSERT INTO stripe_events/.test(stripeLedgerSource) && /ON CONFLICT/.test(stripeLedgerSource);
    const hasWebhookSignatureValidation = /stripe\.webhooks\.constructEvent/.test(paymentSource);
    checks.push({
        name: 'Stripe webhook idempotency + signature validation',
        ok: hasStripeIdempotencyInsert && hasWebhookSignatureValidation,
        details: `idempotencyInsert=${hasStripeIdempotencyInsert} signatureValidation=${hasWebhookSignatureValidation}`,
    });
    const failed = checks.filter((check) => !check.ok);
    console.log('[contracts] AiVIS Cite Ledger platform contract audit');
    for (const check of checks) {
        console.log(`[contracts] ${check.ok ? 'PASS' : 'FAIL'} :: ${check.name} :: ${check.details}`);
    }
    if (failed.length > 0) {
        process.exitCode = 1;
        return;
    }
}
main().catch((error) => {
    console.error('[contracts] FAIL :: unhandled error', error instanceof Error ? error.message : error);
    process.exit(1);
});
//# sourceMappingURL=auditPlatformContracts.js.map