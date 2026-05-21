import fs from 'node:fs';
import path from 'node:path';
import { CRITICAL_ENV_KEYS, OPTIONAL_OBSERVABILITY_ENV_KEYS } from '../src/config/envValidation.js';

const envExamplePath = path.resolve(process.cwd(), '.env.example');

function parseEnvKeys(content: string): string[] {
    return content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split('=')[0]?.trim())
        .filter((key): key is string => Boolean(key));
}

function unique(values: string[]): string[] {
    return [...new Set(values)];
}

function main(): void {
    if (!fs.existsSync(envExamplePath)) {
        throw new Error(`Missing env example file: ${envExamplePath}`);
    }

    const content = fs.readFileSync(envExamplePath, 'utf8');
    const keys = parseEnvKeys(content);
    const keySet = new Set(keys);

    const required = [...CRITICAL_ENV_KEYS, ...OPTIONAL_OBSERVABILITY_ENV_KEYS];
    const missingFromExample = required.filter((key) => !keySet.has(key));

    const duplicates = unique(
        keys.filter((key, index) => keys.indexOf(key) !== index)
    );

    if (duplicates.length > 0) {
        console.warn('[env:drift] Duplicate keys in .env.example', duplicates);
    }

    if (missingFromExample.length > 0) {
        console.error('[env:drift] Missing required keys in .env.example', missingFromExample);
        process.exitCode = 1;
        return;
    }

    console.log('[env:drift] PASS');
    console.log(`[env:drift] required keys checked: ${required.length}`);
}

main();
