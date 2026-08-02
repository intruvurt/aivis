import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { currentDir } from '../utils/runtimePaths.js';

const __dirname = currentDir(import.meta.url);
const SERVER_ENTRY = path.resolve(__dirname, '..', 'server.ts');

describe('server route graph integrity', () => {
    it('registers /api/health exactly once', () => {
        const source = fs.readFileSync(SERVER_ENTRY, 'utf8');
        const singleQuoteHits = source.split("app.get('/api/health',").length - 1;
        const doubleQuoteHits = source.split('app.get("/api/health",').length - 1;
        expect(singleQuoteHits + doubleQuoteHits).toBe(1);
    });

    it('registers /.well-known/app-info exactly once and not inside robots handler', () => {
        const source = fs.readFileSync(SERVER_ENTRY, 'utf8');
        const appInfoMatches = source.match(/app\.get\(\s*['"]\/\.well-known\/app-info['"]/g) || [];
        expect(appInfoMatches).toHaveLength(1);

        const robotsStart = source.indexOf("app.get('/robots.txt'");
        expect(robotsStart).toBeGreaterThan(-1);

        const robotsEnd = source.indexOf('\n});', robotsStart);
        expect(robotsEnd).toBeGreaterThan(robotsStart);

        const robotsBlock = source.slice(robotsStart, robotsEnd + 4);
        expect(robotsBlock.includes('/.well-known/app-info')).toBe(false);
    });
});
