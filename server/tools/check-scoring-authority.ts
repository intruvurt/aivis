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

// Detect unauthorized score creation patterns while allowing approved score
// delegations and formatting helpers. We flag three classes of risky patterns:
// 1) in-place accumulation like `+= score` or `total += schemaScore`
// 2) local score factory functions like `function computeSomethingScore(...)`
// 3) ad-hoc rounding of numeric signals in scoring contexts: `Math.round(...)`
//
// Allowed helpers (do not flag): `scoreEvidence`, `computeScoresLegacy`, `formatScore`
const ALLOWLIST_IDENTIFIERS = ['scoreEvidence', 'computeScoresLegacy', 'formatScore', 'scoreAudit', 'legacyComputeScores', 'computeScores'];

const PATTERNS = [
    /\+=\s*[A-Za-z0-9_]*score\b/,                         // accumulation into score-like vars
    /\bfunction\s+(?:[a-zA-Z0-9_]*Score|score[A-Z0-9_][a-zA-Z0-9_]*)\s*\(/, // local compute*Score funcs
    /\b(?:Math|Number)\.round\s*\(/,                      // rounding used in scoring contexts
    /\breturn\s+\{[^}]*score[^}]*\}/,                    // returning raw score objects inline
];

function isAllowedIdentifier(line: string): boolean {
    for (const id of ALLOWLIST_IDENTIFIERS) {
        if (line.includes(id)) return true;
    }
    return false;
}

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
        // Skip lines that include allowlisted helpers to reduce noise
        if (isAllowedIdentifier(line)) continue;
        for (const rx of PATTERNS) {
            if (rx.test(line)) {
                violations.push({ file: rel, line: i + 1, match: rx.source });
            }
        }
    }
}

// Ratchet baseline: the guard landed with hundreds of pre-existing hits
// (any Math.round counts), so existing ones are frozen in a baseline and only
// NEW hits fail. Keys are file + pattern + trimmed line text, counted, so the
// baseline survives unrelated line-number shifts. Fixing a hit lowers the
// count; regenerate with `--update-baseline` to lock in the improvement.
const BASELINE_PATH = path.join(repoRoot, 'server', 'tools', 'scoring-authority-baseline.json');
const keyOf = (v: { file: string; line: number; match: string }) => {
    const text = fs.readFileSync(path.join(repoRoot, v.file), 'utf8').split(/\r?\n/)[v.line - 1]?.trim() ?? '';
    return `${v.file}|${v.match}|${text}`;
};
const counts = new Map<string, number>();
for (const v of violations) counts.set(keyOf(v), (counts.get(keyOf(v)) ?? 0) + 1);

if (process.argv.includes('--update-baseline')) {
    const sorted = Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(sorted, null, 2) + '\n');
    console.log(`Scoring authority baseline written: ${violations.length} existing hit(s) in ${counts.size} key(s).`);
    process.exit(0);
}

const baseline: Record<string, number> = fs.existsSync(BASELINE_PATH)
    ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    : {};
const remaining = new Map(Object.entries(baseline));
const newViolations = violations.filter((v) => {
    const k = keyOf(v);
    const left = remaining.get(k) ?? 0;
    if (left > 0) {
        remaining.set(k, left - 1);
        return false;
    }
    return true;
});
const baselined = violations.length - newViolations.length;

if (newViolations.length > 0) {
    console.error('\nSCORING AUTHORITY VIOLATION\n');
    for (const v of newViolations) {
        console.error(`Found scoring calculation: ${v.file}:${v.line} -> ${v.match}`);
    }
    console.error('\nExpected: server/src/services/scoringEngine.ts and approved adapters only.');
    console.error(`(${baselined} pre-existing hit(s) are baselined in server/tools/scoring-authority-baseline.json.)`);
    process.exitCode = 2;
} else {
    console.log(`Scoring authority check passed — no new scoring calculators (${baselined} baselined pre-existing hit(s)).`);
}
