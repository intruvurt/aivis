import 'dotenv/config';

type TargetInfo = {
    host: string;
    port: string;
    database: string;
    user: string;
    hasPassword: boolean;
};

function readArgValue(name: string): string | null {
    const arg = process.argv.find((entry) => entry.startsWith(`${name}=`));
    if (!arg) return null;
    const [, value] = arg.split('=');
    return typeof value === 'string' ? value : null;
}

function hasFlag(flag: string): boolean {
    return process.argv.includes(flag);
}

function isLocalHost(host: string): boolean {
    const normalized = host.trim().toLowerCase();
    return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function parseTarget(databaseUrl: string): TargetInfo {
    const parsed = new URL(databaseUrl);
    return {
        host: parsed.hostname || '(missing)',
        port: parsed.port || '(default)',
        database: parsed.pathname ? parsed.pathname.replace(/^\//, '') || '(missing)' : '(missing)',
        user: parsed.username ? decodeURIComponent(parsed.username) : '(missing)',
        hasPassword: Boolean(parsed.password),
    };
}

function printTarget(target: TargetInfo): void {
    console.log('[db:invariant-drift:guard] Database target:');
    console.log(`[db:invariant-drift:guard] host=${target.host}`);
    console.log(`[db:invariant-drift:guard] port=${target.port}`);
    console.log(`[db:invariant-drift:guard] database=${target.database}`);
    console.log(`[db:invariant-drift:guard] user=${target.user}`);
    console.log(`[db:invariant-drift:guard] password=${target.hasPassword ? '********' : '(empty)'}`);
}

async function main(): Promise<void> {
    const context = readArgValue('--context') || 'general';
    const showTarget = hasFlag('--show-db-target');
    const disallowLocalhost = hasFlag('--disallow-localhost') || String(process.env.AIVIS_DB_GUARD_DISALLOW_LOCALHOST || '').toLowerCase() === 'true';
    const expectedUser = process.env.AIVIS_EXPECTED_DB_USER || 'aivis_user';
    const expectedDatabase = process.env.AIVIS_EXPECTED_DB_NAME || 'aivis';

    const databaseUrl = String(process.env.DATABASE_URL || '').trim();
    if (!databaseUrl) {
        console.error('[db:invariant-drift:guard] FAIL: DATABASE_URL is missing for this execution context');
        process.exit(2);
        return;
    }

    let target: TargetInfo;
    try {
        target = parseTarget(databaseUrl);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[db:invariant-drift:guard] FAIL: DATABASE_URL is invalid (${message})`);
        process.exit(2);
        return;
    }

    if (showTarget) {
        printTarget(target);
    }

    if (disallowLocalhost && isLocalHost(target.host)) {
        console.error('[db:invariant-drift:guard] FAIL: localhost targets are blocked for production verification context');
        process.exit(2);
        return;
    }

    if (target.user !== expectedUser) {
        console.error(
            `[db:invariant-drift:guard] FAIL: DB user mismatch (actual=${target.user}, expected=${expectedUser})`,
        );
        process.exit(2);
        return;
    }

    if (target.database !== expectedDatabase) {
        console.error(
            `[db:invariant-drift:guard] FAIL: DB database mismatch (actual=${target.database}, expected=${expectedDatabase})`,
        );
        process.exit(2);
        return;
    }

    console.log(`[db:invariant-drift:guard] PASS: target validated for context=${context}`);
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[db:invariant-drift:guard] FAIL: ${message}`);
    process.exit(1);
});
