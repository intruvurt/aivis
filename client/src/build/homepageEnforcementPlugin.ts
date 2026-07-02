import type { Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    META,
    OG,
    TWITTER,
} from "../homepage/homepage.contract";

import { validateHomepageContract as validatePure } from "../homepage/homepage.validate";

/**
 * Reads index.html from project root safely (Node-only)
 */
function loadIndexHtml(): string {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));

    // climb from /src/build -> project root
    const indexPath = path.resolve(currentDir, "../../../index.html");

    if (!fs.existsSync(indexPath)) {
        throw new Error(`[Homepage Plugin] index.html not found at ${indexPath}`);
    }

    return fs.readFileSync(indexPath, "utf8");
}

/**
 * Extract meta tag safely
 */
function readMeta(html: string, attr: string, value: string): string | null {
    const regex = new RegExp(
        `<meta[^>]*${attr}=["']${value}["'][^>]*content=["']([^"']*)["'][^>]*>`,
        "i"
    );

    return html.match(regex)?.[1] ?? null;
}

/**
 * Extract link href safely
 */
function readLink(html: string, rel: string): string | null {
    const regex = new RegExp(
        `<link[^>]*rel=["']${rel}["'][^>]*href=["']([^"']*)["'][^>]*>`,
        "i"
    );

    return html.match(regex)?.[1] ?? null;
}

/**
 * Normalize URL (safe compare)
 */
function normalize(url: string | null): string | null {
    if (!url) return null;
    return url.replace(/\/$/, "");
}

/**
 * Full static shell validation (build-time only)
 */
function validateStaticShell(): string[] {
    const errors: string[] = [];

    const html = loadIndexHtml();

    const title = html.match(/<title>([^<]*)<\/title>/i)?.[1];
    const desc = readMeta(html, "name", "description");
    const canonical = readLink(html, "canonical");

    const ogTitle = readMeta(html, "property", "og:title");
    const ogDesc = readMeta(html, "property", "og:description");
    const ogUrl = readMeta(html, "property", "og:url");

    const twTitle = readMeta(html, "name", "twitter:title");
    const twDesc = readMeta(html, "name", "twitter:description");
    const twImg = readMeta(html, "name", "twitter:image");

    if (title && title !== META.title) {
        errors.push(`TITLE_DRIFT: ${title}`);
    }

    if (desc && desc !== META.description) {
        errors.push(`DESCRIPTION_DRIFT`);
    }

    if (normalize(canonical) !== normalize(META.canonical)) {
        errors.push(`CANONICAL_DRIFT`);
    }

    if (ogTitle && ogTitle !== OG.title) {
        errors.push(`OG_TITLE_DRIFT`);
    }

    if (ogDesc && ogDesc !== OG.description) {
        errors.push(`OG_DESCRIPTION_DRIFT`);
    }

    if (normalize(ogUrl) !== normalize(OG.url)) {
        errors.push(`OG_URL_DRIFT`);
    }

    if (twTitle && twTitle !== TWITTER.title) {
        errors.push(`TWITTER_TITLE_DRIFT`);
    }

    if (twDesc && twDesc !== TWITTER.description) {
        errors.push(`TWITTER_DESCRIPTION_DRIFT`);
    }

    if (twImg && twImg !== TWITTER.image) {
        errors.push(`TWITTER_IMAGE_DRIFT`);
    }

    return errors;
}

/**
 * MAIN VITE PLUGIN
 */
export function homepageEnforcementPlugin(): Plugin {
    return {
        name: "homepage-enforcement",

        buildStart() {
            // 1. contract validation (pure TS rules)
            const contractErrors = validatePure();

            // 2. static shell validation (index.html)
            const shellErrors = validateStaticShell();

            const allErrors = [...contractErrors, ...shellErrors];

            if (allErrors.length > 0) {
                const formatted = allErrors
                    .map((e) => `  ✗ ${typeof e === "string" ? e : e.code ?? e}`)
                    .join("\n");

                throw new Error(
                    `\n[Homepage Enforcement Failed]\n${formatted}\n`
                );
            }

            console.log(
                `[Homepage Enforcement] ✓ contract + static shell validated`
            );
        },
    };
}