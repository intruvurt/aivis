import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Violation = { file: string; reason: string };

async function exists(p: string) {
    try {
        await fs.access(p);
        return true;
    } catch {
        return false;
    }
}

async function walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    async function rec(d: string) {
        let entries: string[] = [];
        try {
            entries = await fs.readdir(d);
        } catch {
            return;
        }
        for (const name of entries) {
            const p = path.join(d, name);
            try {
                const st = await fs.stat(p);
                if (st.isDirectory()) await rec(p);
                else if (/\.(ts|js|mts|mjs|tsx)$/.test(p)) out.push(p);
            } catch {
                // ignore
            }
        }
    }
    await rec(dir);
    return out;
}

function checkFileContent(filePath: string, content: string): Violation[] {
    const violations: Violation[] = [];

    // CommonJS patterns
    if (/\brequire\s*\(/.test(content)) {
        violations.push({ file: filePath, reason: 'CommonJS require() detected' });
    }
    if (/\bmodule\.exports\b/.test(content)) {
        violations.push({ file: filePath, reason: 'module.exports detected' });
    }
    if (/\bexports\.[A-Za-z0-9_$]+/.test(content)) {
        violations.push({ file: filePath, reason: 'exports.* detected' });
    }

    // __dirname usage must be accompanied by fileURLToPath(import.meta.url) or currentDir(import.meta.url)
    if (/\b__dirname\b/.test(content)) {
        const ok1 = /fileURLToPath\s*\(\s*import\.meta\.url\s*\)/.test(content);
        const ok2 = /currentDir\s*\(\s*import\.meta\.url\s*\)/.test(content);
        if (!ok1 && !ok2) {
            violations.push({ file: filePath, reason: 'Direct __dirname usage without import.meta.url reconstruction' });
        }
    }

    // currentDir import must include .js extension in runtime ESM files
    const importMatches = [...content.matchAll(/import\s+\{[^}]*\bcurrentDir\b[^}]*\}\s+from\s+['"]([^'"]+)['"]/g)];
    for (const m of importMatches) {
        const imp = m[1];
        if (!imp.endsWith('.js')) {
            violations.push({ file: filePath, reason: `Import of currentDir without .js extension: from '${imp}'` });
        }
    }

    return violations;
}

async function run(): Promise<void> {
    const repoRoot = path.resolve(__dirname, '..'); // server/ dir
    const targets: string[] = [];

    const serverSrc = path.join(repoRoot, 'src');
    if (await exists(serverSrc)) targets.push(serverSrc);

    const serverWorkers = path.join(repoRoot, 'workers');
    if (await exists(serverWorkers)) targets.push(serverWorkers);

    const topWorkers = path.resolve(repoRoot, '..', 'workers');
    if (await exists(topWorkers)) targets.push(topWorkers);

    if (targets.length === 0) {
        console.log('[check-esm-runtime] No target directories found — nothing to check.');
        process.exit(0);
    }

    const allViolations: Violation[] = [];

    for (const t of targets) {
        const files = await walk(t);
        for (const f of files) {
            const rel = path.relative(repoRoot, f);
            // Only check server/src/** and workers/** per policy
            if (!rel.startsWith('src') && !rel.startsWith('workers') && !f.includes(path.sep + 'workers' + path.sep)) continue;
            // ignore node_modules under workers to avoid scanning bundled type defs
            if (f.includes(path.sep + 'node_modules' + path.sep)) continue;
            const content = await fs.readFile(f, 'utf8');
            const vs = checkFileContent(f, content);
            allViolations.push(...vs);
        }
    }

    if (allViolations.length > 0) {
        console.error('\nESM Runtime Audit Failed\n');
        const byFile = new Map<string, string[]>();
        for (const v of allViolations) {
            const rel = path.relative(repoRoot, v.file);
            if (!byFile.has(rel)) byFile.set(rel, []);
            byFile.get(rel)!.push(v.reason);
        }

        for (const [file, reasons] of byFile) {
            console.error(file);
            for (const r of reasons) console.error(`- ${r}`);
            console.error('');
        }
        console.error('Fix before production build.');
        process.exit(2);
    }

    console.log('[check-esm-runtime] OK — no ESM runtime violations found.');
    process.exit(0);
}

run().catch((err) => {
    console.error('check-esm-runtime ERROR', err);
    process.exit(3);
});
