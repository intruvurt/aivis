#!/usr/bin/env tsx
/* Scoring authority guard
 * Fails when scoring calculation identifiers are present outside
 * the canonical scorer and approved adapters.
 */
import fs from 'fs';
import path from 'path';

// Determine repository root: support running from repo root or from `server/` via
// `npm --prefix server run ...` which sets `process.cwd()` to the server folder.
const cwdBasename = path.basename(process.cwd());
const repoRoot = cwdBasename === 'server' ? path.resolve(process.cwd(), '..') : process.cwd();
const ROOT = path.join(repoRoot, 'server', 'src');
const ALLOWED = new Set([
    path.posix.join('server', 'src', 'services', 'scoringEngine.ts'),
    path.posix.join('server', 'src', 'utils', 'scoringEngine.ts'),
    path.posix.join('server', 'src', 'lib', 'utils', 'scoringRecommendations.ts'),
    path.posix.join('server', 'src', 'lib', 'utils', 'forensicRiskEngine.ts'),
]);

// Match function declarations/exports or const assignments for scoring functions
const NAMES = ['calculateScore', 'calculateScores', 'computeScore', 'computeScores', 'scoreDimension', 'visibilityScore'];
const PATTERNS = NAMES.flatMap((n) => [
    new RegExp(`export\\s+function\\s+${n}\\s*\\(`),
    new RegExp(`function\\s+${n}\\s*\\(`),
    new RegExp(`export\\s+const\\s+${n}\\s*=`),
    new RegExp(`const\\s+${n}\\s*=`),
    new RegExp(`let\\s+${n}\\s*=`),
]);

function walk(dir: string): string[] {
    const files: string[] = [];
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) files.push(...walk(full));
        else if (stat.isFile() && full.endsWith('.ts')) files.push(full);
    }
    return files;
}

const files = walk(ROOT);

const violations: Array<{ file: string; line: number; match: string }> = [];

for (const file of files) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
    // Allow the canonical service, the approved facade, and test files
    if (ALLOWED.has(rel) || rel.includes('/__tests__/') || rel.includes('/tests/')) continue;

    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const rx of PATTERNS) {
            if (rx.test(line)) {
                violations.push({ file: rel, line: i + 1, match: rx.source });
            }
        }
    }
}

if (violations.length > 0) {
    console.error('\nSCORING AUTHORITY VIOLATION\n');
    for (const v of violations) {
        console.error(`Found scoring calculation: ${v.file}:${v.line} -> ${v.match}`);
    }
    console.error('\nExpected: server/src/services/scoringEngine.ts and approved adapters only.');
    process.exitCode = 2;
} else {
    console.log('Scoring authority check passed — no duplicate calculators found.');
}
