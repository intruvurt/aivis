import fs from 'node:fs';
import path from 'node:path';
const ROUTES_DIR = path.resolve(process.cwd(), 'src/routes');
const OUTPUT_DIR = path.resolve(process.cwd(), 'tools/output');
const OUTPUT_JSON = path.join(OUTPUT_DIR, 'route-coverage-matrix.json');
const OUTPUT_CSV = path.join(OUTPUT_DIR, 'route-coverage-matrix.csv');
function listRouteFiles(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory())
            files.push(...listRouteFiles(full));
        else if (entry.isFile() && full.endsWith('.ts'))
            files.push(full);
    }
    return files;
}
function extractRoutes(file) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    const rows = [];
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const m = line.match(/router\.(get|post|put|patch|delete)\s*\((.*)$/);
        if (!m)
            continue;
        const method = m[1].toUpperCase();
        let chunk = m[2] || '';
        let j = i;
        let guard = 0;
        while (!chunk.includes(');') && j + 1 < lines.length && guard < 25) {
            j += 1;
            guard += 1;
            chunk += ` ${lines[j]}`;
        }
        const pathMatch = chunk.match(/['"`]([^'"`]+)['"`]/);
        const routePath = pathMatch?.[1] || '(dynamic)';
        const middlewares = [
            ...new Set((chunk.match(/\b(authRequired|workspaceRequired|enforceFeature|apiLimiter|authLimiter|heavyActionLimiter|validate[A-Za-z0-9_]+)\b/g) || [])
                .map((token) => token.trim())),
        ];
        const hasAuth = /\bauthRequired\b/.test(chunk);
        const hasWorkspaceGate = /\bworkspaceRequired\b/.test(chunk);
        const hasRateLimit = /\b(apiLimiter|authLimiter|heavyActionLimiter|rateLimit)\b/.test(chunk);
        const hasValidation = /\b(validate|zod|schema|check)\b/i.test(chunk);
        rows.push({
            file: path.relative(process.cwd(), file),
            line: i + 1,
            method,
            routePath,
            middlewares,
            hasAuth,
            hasWorkspaceGate,
            hasRateLimit,
            hasValidation,
        });
    }
    return rows;
}
function toCsv(rows) {
    const header = [
        'file',
        'line',
        'method',
        'routePath',
        'middlewares',
        'hasAuth',
        'hasWorkspaceGate',
        'hasRateLimit',
        'hasValidation',
    ];
    const csvRows = rows.map((r) => [
        r.file,
        String(r.line),
        r.method,
        r.routePath,
        r.middlewares.join('|'),
        String(r.hasAuth),
        String(r.hasWorkspaceGate),
        String(r.hasRateLimit),
        String(r.hasValidation),
    ]);
    return [header, ...csvRows]
        .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        .join('\n');
}
function main() {
    const files = listRouteFiles(ROUTES_DIR);
    const rows = files.flatMap(extractRoutes);
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.writeFileSync(OUTPUT_JSON, JSON.stringify({ generatedAt: new Date().toISOString(), count: rows.length, rows }, null, 2));
    fs.writeFileSync(OUTPUT_CSV, toCsv(rows));
    console.log(`Route coverage matrix generated: ${rows.length} routes`);
    console.log(`- ${path.relative(process.cwd(), OUTPUT_JSON)}`);
    console.log(`- ${path.relative(process.cwd(), OUTPUT_CSV)}`);
}
main();
//# sourceMappingURL=generateRouteCoverageMatrix.js.map