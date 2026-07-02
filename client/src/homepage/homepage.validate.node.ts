import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    BRAND,
    META,
    OG,
    TWITTER,
} from './homepage.contract';
import {
    validateHomepageContract as validateHomepageContractPure,
    ValidationError
} from './homepage.validate';

function readMetaTag(html: string, attrName: string, attrValue: string): string | null {
    const regex = new RegExp(
        `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']*)["'][^>]*>`,
        'i'
    );

    const match = html.match(regex);
    return match ? match[1] : null;
}

function readLinkHref(html: string, relValue: string): string | null {
    const regex = new RegExp(
        `<link[^>]*rel=["']${relValue}["'][^>]*href=["']([^"']*)["'][^>]*>`,
        'i'
    );

    const match = html.match(regex);
    return match ? match[1] : null;
}

function normalizeUrl(url: string | null): string | null {
    if (!url) return null;
    return url.replace(/\/$/, '');
}

function validateHomepageStaticShell(): ValidationError[] {
    const errors: ValidationError[] = [];

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const INDEX_HTML_PATH = path.resolve(currentDir, '..', '..', 'index.html');

    if (!fs.existsSync(INDEX_HTML_PATH)) {
        errors.push({
            code: 'INDEX_HTML_MISSING',
            message: `Homepage static shell not found at ${INDEX_HTML_PATH}`
        });
        return errors;
    }

    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

    const metaTitle = html.match(/<title>([^<]*)<\/title>/i)?.[1] || null;
    const metaDescription = readMetaTag(html, 'name', 'description');
    const canonicalHref = readLinkHref(html, 'canonical');

    const ogTitle = readMetaTag(html, 'property', 'og:title');
    const ogDescription = readMetaTag(html, 'property', 'og:description');
    const ogUrl = readMetaTag(html, 'property', 'og:url');

    const twitterTitle = readMetaTag(html, 'name', 'twitter:title');
    const twitterDescription = readMetaTag(html, 'name', 'twitter:description');
    const twitterImage = readMetaTag(html, 'name', 'twitter:image');

    if (metaTitle && metaTitle !== META.title) {
        errors.push({
            code: 'INDEX_TITLE_DRIFT',
            message: `Homepage title drift: "${metaTitle}" vs "${META.title}"`
        });
    }

    if (metaDescription && metaDescription !== META.description) {
        errors.push({
            code: 'INDEX_DESCRIPTION_DRIFT',
            message: `Homepage description drift`
        });
    }

    if (
        canonicalHref &&
        normalizeUrl(canonicalHref) !== normalizeUrl(META.canonical)
    ) {
        errors.push({
            code: 'INDEX_CANONICAL_DRIFT',
            message: `Homepage canonical drift: "${canonicalHref}" vs "${META.canonical}"`
        });
    }

    if (ogTitle && ogTitle !== OG.title) {
        errors.push({
            code: 'INDEX_OG_TITLE_DRIFT',
            message: `Homepage OG title drift`
        });
    }

    if (ogDescription && ogDescription !== OG.description) {
        errors.push({
            code: 'INDEX_OG_DESCRIPTION_DRIFT',
            message: `Homepage OG description drift`
        });
    }

    if (ogUrl && normalizeUrl(ogUrl) !== normalizeUrl(OG.url)) {
        errors.push({
            code: 'INDEX_OG_URL_DRIFT',
            message: `Homepage OG URL drift`
        });
    }

    if (twitterTitle && twitterTitle !== TWITTER.title) {
        errors.push({
            code: 'INDEX_TWITTER_TITLE_DRIFT',
            message: `Homepage Twitter title drift`
        });
    }

    if (twitterDescription && twitterDescription !== TWITTER.description) {
        errors.push({
            code: 'INDEX_TWITTER_DESCRIPTION_DRIFT',
            message: `Homepage Twitter description drift`
        });
    }

    if (twitterImage && twitterImage !== TWITTER.image) {
        errors.push({
            code: 'INDEX_TWITTER_IMAGE_DRIFT',
            message: `Homepage Twitter image drift`
        });
    }

    return errors;
}

export function validateHomepageContract(): ValidationError[] {
    const errors = validateHomepageContractPure();
    errors.push(...validateHomepageStaticShell());
    return errors;
}