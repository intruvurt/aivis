/**
 * HOMEPAGE VALIDATION ENGINE, drift detection
 *
 * Validates internal consistency of the homepage contract and cross-checks
 * that schema output and meta output agree with the contract.
 *
 * Returns an array of error strings. Empty array = valid.
 * Used by:
 *   1. Vite buildStart plugin (hard build stop)
 *   2. HomepageGuard dev-time component
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    BRAND,
    SCORING_CATEGORIES,
    META,
    OG,
    TWITTER,
    HERO,
    getTierSnapshot,
} from './homepage.contract';
import { generateHomepageMeta } from './homepage.meta';
// Inlined from shared/types to avoid cross-package import during vite config bundling.
const META_TAG_CHAR_REQUIREMENTS = {
    title: { min: 52, max: 58 },
    description: { min: 155, max: 160 },
} as const;

export interface ValidationError {
    code: string;
    message: string;
}

export function validateHomepageContract(): ValidationError[] {
    const errors: ValidationError[] = [];

    /* ── 1. Scoring weights must sum to exactly 100 ───────────────────────── */
    const weightSum = SCORING_CATEGORIES.reduce((s, c) => s + c.weight, 0);
    if (weightSum !== 100) {
        errors.push({
            code: 'WEIGHT_SUM',
            message: `Scoring category weights sum to ${weightSum}, expected 100`,
        });
    }

    /* ── 2b. Meta title must stay inside the published length window ─────── */
    if (
        META.title.length < META_TAG_CHAR_REQUIREMENTS.title.min ||
        META.title.length > META_TAG_CHAR_REQUIREMENTS.title.max
    ) {
        errors.push({
            code: 'META_TITLE_LENGTH',
            message: `Meta title length ${META.title.length} is outside the required ${META_TAG_CHAR_REQUIREMENTS.title.min}-${META_TAG_CHAR_REQUIREMENTS.title.max} chars`,
        });
    }

    /* ── 2c. Meta description must stay inside the published length window */
    if (META.description.length < META_TAG_CHAR_REQUIREMENTS.description.min || META.description.length > META_TAG_CHAR_REQUIREMENTS.description.max) {
        errors.push({
            code: 'META_DESCRIPTION_LENGTH',
            message: `Meta description length ${META.description.length} is outside the required ${META_TAG_CHAR_REQUIREMENTS.description.min}-${META_TAG_CHAR_REQUIREMENTS.description.max} chars`,
        });
    }

    /* ── 3. Brand name must appear in meta/OG/Twitter copy ────────────────── */
    const brandMentioned = [META.title, META.description, OG.title, OG.description, TWITTER.title, TWITTER.description]
        .some((value) => value.includes('AiVIS'));
    if (!brandMentioned) {
        errors.push({
            code: 'META_BRAND_MISSING',
            message: 'Homepage social/meta copy must mention AiVIS at least once',
        });
    }

    /* ── 4. Hero headline must contain brand + product ────────────────────── */
    const heroContainsBrand = HERO.headline.some((line) =>
        String(line).toLowerCase().includes(BRAND.name.toLowerCase()),
    );
    if (!heroContainsBrand) {
        errors.push({
            code: 'HERO_BRAND',
            message: `Hero headline missing brand name: ${BRAND.name}`,
        });
    }
    const heroContainsProduct = HERO.headline.some((line) =>
        String(line).toLowerCase().includes(BRAND.product.toLowerCase()),
    );
    if (!heroContainsProduct) {
        errors.push({
            code: 'HERO_PRODUCT',
            message: `Hero headline missing product name: ${BRAND.product}`,
        });
    }

    /* ── 5. Pricing must resolve without errors ───────────────────────────── */
    try {
        const tiers = getTierSnapshot();
        if (tiers.observer.price !== 0) {
            errors.push({
                code: 'OBSERVER_NOT_FREE',
                message: `Observer tier price is ${tiers.observer.price}, expected 0`,
            });
        }
        if (tiers.scorefix.price <= 0) {
            errors.push({
                code: 'SCOREFIX_PRICE',
                message: `Score Fix price is ${tiers.scorefix.price}, expected > 0`,
            });
        }
    } catch (e) {
        errors.push({
            code: 'PRICING_RESOLVE',
            message: `Failed to resolve tier pricing: ${e instanceof Error ? e.message : String(e)}`,
        });
    }

    /* ── 6. Meta generator must produce contract-consistent output ────────── */
    const meta = generateHomepageMeta();
    if (meta.title !== META.title) {
        errors.push({
            code: 'META_GEN_TITLE',
            message: `Meta generator title drift: "${meta.title}" vs contract "${META.title}"`,
        });
    }
    if (meta.evidence.titleChars.actual !== META.title.length) {
        errors.push({
            code: 'META_TITLE_EVIDENCE_DRIFT',
            message: `Title evidence drift: ${meta.evidence.titleChars.actual} vs ${META.title.length}`,
        });
    }
    if (meta.evidence.descriptionChars.actual !== META.description.length) {
        errors.push({
            code: 'META_DESCRIPTION_EVIDENCE_DRIFT',
            message: `Description evidence drift: ${meta.evidence.descriptionChars.actual} vs ${META.description.length}`,
        });
    }
    if (meta.og.title !== OG.title) {
        errors.push({
            code: 'META_GEN_OG_TITLE',
            message: `Meta generator OG title drift`,
        });
    }
    if (meta.twitter.title !== TWITTER.title) {
        errors.push({
            code: 'META_GEN_TWITTER_TITLE',
            message: `Meta generator Twitter title drift`,
        });
    }

    /* ── 7. OG image dimensions must be valid ────────────────────────────── */
    if (OG.image.width < 200 || OG.image.height < 200) {
        errors.push({
            code: 'OG_IMAGE_SIZE',
            message: `OG image dimensions ${OG.image.width}x${OG.image.height} too small (min 200x200)`,
        });
    }

    /* ── 8. Canonical URL must use HTTPS ─────────────────────────────────── */
    if (!META.canonical.startsWith('https://')) {
        errors.push({
            code: 'CANONICAL_HTTPS',
            message: `Canonical URL must use HTTPS: ${META.canonical}`,
        });
    }

    const staticShellErrors = validateHomepageStaticShell();
    errors.push(...staticShellErrors);
    return errors;
}

const INDEX_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'index.html');

function readMetaTag(html: string, attrName: string, attrValue: string): string | null {
    const regex = new RegExp(`<meta\\s+${attrName}="${attrValue}"\\s+content="([^"]*)"\\s*\/?>`, 'i');
    const match = html.match(regex);
    return match ? match[1] : null;
}

function readLinkHref(html: string, relValue: string): string | null {
    const regex = new RegExp(`<link\\s+rel="${relValue}"\\s+href="([^"]*)"\\s*\/?>`, 'i');
    const match = html.match(regex);
    return match ? match[1] : null;
}

function validateHomepageStaticShell(): ValidationError[] {
    const errors: ValidationError[] = [];
    if (!fs.existsSync(INDEX_HTML_PATH)) {
        errors.push({ code: 'INDEX_HTML_MISSING', message: `Homepage static shell not found at ${INDEX_HTML_PATH}` });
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
        errors.push({ code: 'INDEX_TITLE_DRIFT', message: `Homepage title in index.html drifted from contract: "${metaTitle}" vs "${META.title}"` });
    }
    if (metaDescription && metaDescription !== META.description) {
        errors.push({ code: 'INDEX_DESCRIPTION_DRIFT', message: `Homepage description in index.html drifted from contract.` });
    }
    if (canonicalHref && canonicalHref !== META.canonical) {
        errors.push({ code: 'INDEX_CANONICAL_DRIFT', message: `Homepage canonical in index.html drifted from contract: "${canonicalHref}" vs "${META.canonical}"` });
    }
    if (ogTitle && ogTitle !== OG.title) {
        errors.push({ code: 'INDEX_OG_TITLE_DRIFT', message: `Homepage OG title in index.html drifted from contract.` });
    }
    if (ogDescription && ogDescription !== OG.description) {
        errors.push({ code: 'INDEX_OG_DESCRIPTION_DRIFT', message: `Homepage OG description in index.html drifted from contract.` });
    }
    if (ogUrl && ogUrl !== OG.url) {
        errors.push({ code: 'INDEX_OG_URL_DRIFT', message: `Homepage OG URL in index.html drifted from contract.` });
    }
    if (twitterTitle && twitterTitle !== TWITTER.title) {
        errors.push({ code: 'INDEX_TWITTER_TITLE_DRIFT', message: `Homepage Twitter title in index.html drifted from contract.` });
    }
    if (twitterDescription && twitterDescription !== TWITTER.description) {
        errors.push({ code: 'INDEX_TWITTER_DESCRIPTION_DRIFT', message: `Homepage Twitter description in index.html drifted from contract.` });
    }
    if (twitterImage && twitterImage !== TWITTER.image) {
        errors.push({ code: 'INDEX_TWITTER_IMAGE_DRIFT', message: `Homepage Twitter image in index.html drifted from contract.` });
    }

    return errors;
}

