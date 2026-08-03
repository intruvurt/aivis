import { promises as fs } from 'fs';
import * as path from 'path';

type Result = { ok: boolean; message: string };

async function fileExists(p: string) {
    try {
        await fs.access(p);
        return true;
    } catch {
        return false;
    }
}

async function checkDockerfile(dockerfilePath: string): Promise<Result[]> {
    const results: Result[] = [];
    let content: string;
    try {
        content = await fs.readFile(dockerfilePath, 'utf8');
    } catch (e) {
        return [{ ok: false, message: `Cannot read ${dockerfilePath}: ${(e as Error).message}` }];
    }

    const lines = content.split(/\r?\n/).map(l => l.trim());

    // Find CMD or ENTRYPOINT
    const cmdLine = lines.find(l => l.startsWith('CMD') || l.startsWith('ENTRYPOINT')) || '';
    if (!cmdLine) {
        results.push({ ok: false, message: `No CMD or ENTRYPOINT found in ${dockerfilePath}` });
        return results;
    }

    // extract quoted parts
    const match = cmdLine.match(/\[([^\]]+)\]/);
    if (match) {
        const parts = match[1].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
        // If command references a repo path, check existence
        for (const p of parts) {
            if (p.endsWith('.js') || p.endsWith('.mjs') || p.includes('server/')) {
                const candidate = path.join(process.cwd(), p);
                const exists = await fileExists(candidate);
                results.push({ ok: exists, message: exists ? `Referenced entry ${p} exists` : `Referenced entry ${p} missing at ${candidate}` });
            }
        }
    } else {
        results.push({ ok: true, message: `Parsed CMD/ENTRYPOINT line: ${cmdLine}` });
    }

    // Check for EXPOSE or environment port vars
    const expose = lines.find(l => l.startsWith('EXPOSE')) || '';
    if (!expose) {
        results.push({ ok: false, message: `No EXPOSE directive found in ${dockerfilePath}` });
    } else {
        results.push({ ok: true, message: `Found ${expose}` });
    }

    return results;
}

async function checkHealthEndpoint(): Promise<Result> {
    // Look for /api/health in server sources
    const serverPath = path.join(process.cwd(), 'server');
    async function walk(dir: string): Promise<string[]> {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        const files: string[] = [];
        for (const e of entries) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) files.push(...await walk(full));
            else if (e.isFile() && /\.(ts|js|mjs)$/i.test(e.name)) files.push(full);
        }
        return files;
    }

    try {
        const files = await walk(serverPath);
        for (const f of files) {
            const c = await fs.readFile(f, 'utf8');
            if (c.includes('/api/health') || c.includes("'/api/health'") || c.includes('router.get("/api/health"')) {
                return { ok: true, message: `Found /api/health in ${path.relative(process.cwd(), f)}` };
            }
        }
        return { ok: false, message: 'No /api/health endpoint found in server sources' };
    } catch (e) {
        return { ok: false, message: `Error scanning server sources: ${(e as Error).message}` };
    }
}

async function checkEnv(required: string[]): Promise<Result[]> {
    const results: Result[] = [];
    const envPath = path.join(process.cwd(), 'server', '.env.example');
    let content = '';
    try {
        content = await fs.readFile(envPath, 'utf8');
    } catch (e) {
        return [{ ok: false, message: `Cannot read server/.env.example: ${(e as Error).message}` }];
    }

    for (const v of required) {
        const rx = new RegExp('^' + v.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '\\s*=', 'm');
        const found = rx.test(content);
        results.push({ ok: found, message: found ? `Env ${v} present in .env.example` : `Env ${v} MISSING in .env.example` });
    }
    return results;
}

async function main() {
    const failures: string[] = [];

    console.log('Checking Dockerfiles...');
    const dockerPaths = [path.join(process.cwd(), 'ops', 'docker', 'Dockerfile'), path.join(process.cwd(), 'python', 'Dockerfile')];
    for (const d of dockerPaths) {
        const res = await checkDockerfile(d);
        for (const r of res) {
            console.log(`${r.ok ? '[OK]' : '[FAIL]'} ${r.message}`);
            if (!r.ok) failures.push(r.message);
        }
    }

    console.log('\nChecking health endpoint...');
    const health = await checkHealthEndpoint();
    console.log(`${health.ok ? '[OK]' : '[FAIL]'} ${health.message}`);
    if (!health.ok) failures.push(health.message);

    console.log('\nChecking required production env variables...');
    const required = [
        'DATABASE_URL',
        'JWT_SECRET',
        'SESSION_SECRET',
        'FRONTEND_URL',
        'STRIPE_SECRET_KEY',
        'STRIPE_WEBHOOK_SECRET',
        'REDIS_URL',
    ];
    const envChecks = await checkEnv(required);
    for (const e of envChecks) {
        console.log(`${e.ok ? '[OK]' : '[FAIL]'} ${e.message}`);
        if (!e.ok) failures.push(e.message);
    }

    const aiProviderKeys = [
        'OPENROUTER_API_KEY',
        'OPEN_ROUTER_API_KEY',
        'OPENAI_API_KEY',
        'ANTHROPIC_API_KEY',
        'CLAUDE_API_KEY',
        'GOOGLE_API_KEY',
        'GEMINI_API_KEY',
        'OLLAMA_BASE_URL',
    ];
    const aiProviderConfigured = aiProviderKeys.some((key) => Boolean(process.env[key] && String(process.env[key]).trim()));
    if (!aiProviderConfigured) {
        const message =
            'AI provider key missing (OPENROUTER_API_KEY | OPENAI_API_KEY | ANTHROPIC_API_KEY | GOOGLE_API_KEY | GEMINI_API_KEY | OLLAMA_BASE_URL)';
        console.log(`[FAIL] ${message}`);
        failures.push(message);
    }

    if (failures.length) {
        console.error('\nProduction contract checks FAILED.');
        for (const f of failures) console.error('- ' + f);
        process.exit(1);
    }
    console.log('\nAll production contract checks passed.');
    process.exit(0);
}

main().catch(e => { console.error('Unhandled error', e); process.exit(2); });
