import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '..', 'src', 'migrations');
function sha256(input) {
    return createHash('sha256').update(input, 'utf8').digest('hex');
}
function parseMigrationFileName(name) {
    if (/\.retired\.sql$/i.test(name))
        return null;
    const match = name.match(/^(\d+)_.*\.sql$/i);
    if (!match)
        return null;
    return Number(match[1]);
}
async function collectMigrationRecords() {
    const entries = await readdir(migrationsDir, { withFileTypes: true });
    const records = [];
    const seenVersions = new Set();
    for (const entry of entries) {
        if (!entry.isFile())
            continue;
        const version = parseMigrationFileName(entry.name);
        if (version === null)
            continue;
        if (seenVersions.has(version)) {
            throw new Error(`Duplicate migration version detected: ${version}`);
        }
        seenVersions.add(version);
        const absolutePath = path.join(migrationsDir, entry.name);
        const sql = await readFile(absolutePath, 'utf8');
        records.push({
            version,
            fileName: entry.name,
            checksumSha256: sha256(sql),
        });
    }
    records.sort((a, b) => a.version - b.version);
    return records;
}
function runGit(args) {
    return execFileSync('git', args, {
        cwd: path.resolve(__dirname, '..'),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}
async function main() {
    const records = await collectMigrationRecords();
    const repoRelativeMigrationsDir = 'server/src/migrations';
    const baseRef = process.env.CANONICAL_MIGRATION_BASE_SHA || process.env.GITHUB_BASE_SHA || 'HEAD~1';
    const headRef = process.env.CANONICAL_MIGRATION_HEAD_SHA || process.env.GITHUB_HEAD_SHA || 'HEAD';
    const baseFiles = runGit(['ls-tree', '-r', '--name-only', baseRef, '--', repoRelativeMigrationsDir])
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => /server\/src\/migrations\/\d+_.*\.sql$/i.test(line))
        .filter((line) => !/\.retired\.sql$/i.test(line));
    const baseByVersion = new Map();
    for (const file of baseFiles) {
        const name = path.basename(file);
        const version = parseMigrationFileName(name);
        if (version === null)
            continue;
        if (baseByVersion.has(version)) {
            throw new Error(`Base ref contains duplicate migration version ${version}.`);
        }
        baseByVersion.set(version, file);
    }
    const maxBaseVersion = Math.max(0, ...baseByVersion.keys());
    const changedFiles = runGit(['diff', '--name-only', baseRef, headRef, '--', `${repoRelativeMigrationsDir}/*.sql`])
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => /server\/src\/migrations\/\d+_.*\.sql$/i.test(line))
        .filter((line) => !/\.retired\.sql$/i.test(line));
    const checksumDrift = changedFiles.filter((file) => {
        const name = path.basename(file);
        const version = parseMigrationFileName(name);
        return version !== null && baseByVersion.has(version);
    });
    if (checksumDrift.length > 0) {
        throw new Error(`Checksum drift detected in existing migration(s): ${checksumDrift.join(', ')}. Existing canonical migrations are immutable.`);
    }
    const outOfOrder = records.filter((record) => !baseByVersion.has(record.version) && record.version <= maxBaseVersion);
    if (outOfOrder.length > 0) {
        const details = outOfOrder.map((record) => `${record.fileName} (v${record.version})`).join(', ');
        throw new Error(`Out-of-order migration file(s) detected below base max version ${maxBaseVersion}: ${details}`);
    }
    const newMigrations = records.filter((record) => !baseByVersion.has(record.version));
    console.log(`[db:migrate:canonical:policy] PASS base_ref=${baseRef} base_locked=${baseByVersion.size} new=${newMigrations.length} max_base_version=${maxBaseVersion}`);
}
main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[db:migrate:canonical:policy] FAIL: ${message}`);
    process.exit(1);
});
//# sourceMappingURL=validateCanonicalMigrationPolicy.js.map