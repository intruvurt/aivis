import type { Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    META,
    OG,
    TWITTER,
} from "../homepage/homepage.contract.js";

import {
    validateHomepageContract as validateHomepageContractPure,
} from "../homepage/homepage.validate.js";

function readMetaTag(html: string, attrName: string, attrValue: string): string | null {
    const regex = new RegExp(
        `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']*)["'][^>]*>`,
        "i"
    );
    const match = html.match(regex);
    return match ? match[1] : null;
}

function readLinkHref(html: string, relValue: string): string | null {
    const regex = new RegExp(
        `<link[^>]*rel=["']${relValue}["'][^>]*href=["']([^"']*)["'][^>]*>`,
        "i"
    );
    const match = html.match(regex);
    return match ? match[1] : null;
}

function normalizeUrl(url: string | null): string | null {
    return url ? url.replace(/\/$/, "") : null;
}

function validateHomepageStaticShell(): any[] {
    const errors: any[] = [];

    // IMPORTANT: resolve ONLY inside function (no module scope execution)
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const indexPath = path.resolve(currentDir, "../../index.html");

    if (!fs.existsSync(indexPath)) {
        errors.push({
            code: "INDEX_HTML_MISSING",
            message: `Homepage static shell not found at ${indexPath}`,
        });
        return errors;
    }

    const html = fs.readFileSync(indexPath, "utf8");

    const metaTitle = html.match(/<title>([^<]*)<\/title>/i)?.[1] || null;
    const metaDescription = readMetaTag(html, "name", "description");
    const canonicalHref = readLinkHref(html, "canonical");

    const ogTitle = readMetaTag(html, "property", "og:title");
    const ogDescription = readMetaTag(html, "property", "og:description");
    const ogUrl = readMetaTag(html, "property", "og:url");

    const twitterTitle = readMetaTag(html, "name", "twitter:title");
    const twitterDescription = readMetaTag(html, "name", "twitter:description");
    const twitterImage = readMetaTag(html, "name", "twitter:image");

    if (metaTitle && metaTitle !== META.title) {
        errors.push({ code: "INDEX_TITLE_DRIFT", message: "Title drift detected" });
    }

    if (metaDescription && metaDescription !== META.description) {
        errors.push({ code: "INDEX_DESCRIPTION_DRIFT", message: "Description drift detected" });
    }

    if (
        canonicalHref &&
        normalizeUrl(canonicalHref) !== normalizeUrl(META.canonical)
    ) {
        errors.push({ code: "INDEX_CANONICAL_DRIFT", message: "Canonical drift detected" });
    }

    if (ogTitle && ogTitle !== OG.title) {
        errors.push({ code: "INDEX_OG_TITLE_DRIFT", message: "OG title drift detected" });
    }

    if (ogDescription && ogDescription !== OG.description) {
        errors.push({ code: "INDEX_OG_DESCRIPTION_DRIFT", message: "OG description drift detected" });
    }

    if (ogUrl && normalizeUrl(ogUrl) !== normalizeUrl(OG.url)) {
        errors.push({ code: "INDEX_OG_URL_DRIFT", message: "OG URL drift detected" });
    }

    if (twitterTitle && twitterTitle !== TWITTER.title) {
        errors.push({ code: "INDEX_TWITTER_TITLE_DRIFT", message: "Twitter title drift detected" });
    }

    if (twitterDescription && twitterDescription !== TWITTER.description) {
        errors.push({ code: "INDEX_TWITTER_DESCRIPTION_DRIFT", message: "Twitter description drift detected" });
    }

    if (twitterImage && twitterImage !== TWITTER.image) {
        errors.push({ code: "INDEX_TWITTER_IMAGE_DRIFT", message: "Twitter image drift detected" });
    }

    return errors;
}

export function homepageEnforcementPlugin(): Plugin {
    return {
        name: "homepage-enforcement",
        buildStart() {
            const contractErrors = validateHomepageContractPure();
            const shellErrors = validateHomepageStaticShell();

            const errors = [...contractErrors, ...shellErrors];

            if (errors.length > 0) {
                const formatted = errors
                    .map((e: any) => `  ✗ ${e.code}: ${e.message}`)
                    .join("\n");

                throw new Error(
                    `\n[Homepage Enforcement Failed]\n${formatted}\n`
                );
            }
        },
    };
}