import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Regression guard for public-route prerender quality.
 *
 * Prevents a public route from silently falling back to the generic prerender
 * boilerplate (which repeats the meta description as a TLDR and injects
 * "Primary purpose:" / "Canonical reference:" sections) instead of receiving
 * route-specific, substantive output.
 *
 * The duplicate detector is intentionally conservative: it strips navigation,
 * footer, JSON-LD, and accessibility labels, then fails only on repeated
 * substantive body sentences.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Test lives at client/src/seo/, so dist is two levels up at client/dist.
const DIST_ROOT = path.resolve(__dirname, '..', '..', 'dist');

if (!fs.existsSync(DIST_ROOT)) {
    throw new Error(
        'Missing prerendered output. Run `npm run build:prerender` before prerender-quality tests.'
    );
}

const REQUIRED_ROUTES = [
    '/about',
    '/blog',
    '/determinism',
    '/tools/schema-validator',
    '/tools/content-extractability',
];

/** Read the prerendered HTML for a route, or throw if it does not exist. */
function readPrerenderedRoute(route: string): string {
    const htmlPath = path.join(DIST_ROOT, route, 'index.html');
    if (!fs.existsSync(htmlPath)) {
        throw new Error(`No prerendered HTML at ${htmlPath}. Run the client build first.`);
    }
    return fs.readFileSync(htmlPath, 'utf8');
}

function countTag(html: string, tag: string): number {
    return (html.match(new RegExp(`<${tag}[^>]*>`, 'gi')) || []).length;
}

/**
 * Detect repeated substantive body sentences.
 *
 * Strips scripts, styles, JSON-LD, navigation, footer, and accessibility-only
 * labels, then looks for sentences longer than 40 chars that appear more than
 * once. Returns the repeated sentences (empty array = clean).
 */
function findDuplicateSubstantiveSentences(html: string): string[] {
    const stripped = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
        .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const sentences = stripped
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 40);

    const seen = new Map<string, number>();
    const dupes: string[] = [];
    for (const s of sentences) {
        const key = s.slice(0, 80);
        const count = seen.get(key) ?? 0;
        if (count >= 1) dupes.push(s);
        seen.set(key, count + 1);
    }
    return dupes;
}

describe('public route prerender quality', () => {
    for (const route of REQUIRED_ROUTES) {
        it(`${route} has route-specific prerender output`, () => {
            const html = readPrerenderedRoute(route);

            // Exactly one H1
            expect(countTag(html, 'h1')).toBe(1);

            // Route-specific canonical URL
            expect(html).toContain(`https://aivis.biz${route}/`);

            // Must NOT fall back to generic prerender boilerplate
            expect(html).not.toContain('Primary purpose:');
            expect(html).not.toContain('Canonical reference:');

            // No repeated substantive body sentences
            expect(findDuplicateSubstantiveSentences(html)).toEqual([]);
        });
    }
});
