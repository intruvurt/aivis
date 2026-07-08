/**
 * HOMEPAGE VALIDATION ENGINE (SAFE FOR VITE BUNDLING)
 */

import {
    BRAND,
    SCORING_CATEGORIES,
    META,
    OG,
    TWITTER,
    HERO,
    getTierSnapshot,
} from './homepage.contract.js';

import { generateHomepageMeta } from './homepage.meta.js';

export interface ValidationError {
    code: string;
    message: string;
}

/* ────────────────────────────────────────────────────────────── */
/* Pure validation (no Node APIs at module scope)               */
/* ────────────────────────────────────────────────────────────── */

const META_TAG_CHAR_REQUIREMENTS = {
    title: { min: 52, max: 58 },
    description: { min: 155, max: 160 },
} as const;

export function validateHomepageContract(): ValidationError[] {
    const errors: ValidationError[] = [];

    /* 1. Weights must sum to 100 */
    const weightSum = SCORING_CATEGORIES.reduce((s, c) => s + c.weight, 0);
    if (weightSum !== 100) {
        errors.push({
            code: 'WEIGHT_SUM',
            message: `Scoring category weights sum to ${weightSum}, expected 100`,
        });
    }

    /* 2. Meta constraints */
    if (
        META.title.length < META_TAG_CHAR_REQUIREMENTS.title.min ||
        META.title.length > META_TAG_CHAR_REQUIREMENTS.title.max
    ) {
        errors.push({
            code: 'META_TITLE_LENGTH',
            message: `Meta title length ${META.title.length} invalid`,
        });
    }

    if (
        META.description.length < META_TAG_CHAR_REQUIREMENTS.description.min ||
        META.description.length > META_TAG_CHAR_REQUIREMENTS.description.max
    ) {
        errors.push({
            code: 'META_DESCRIPTION_LENGTH',
            message: `Meta description length ${META.description.length} invalid`,
        });
    }

    /* 3. Brand presence */
    const brandMentioned = [
        META.title,
        META.description,
        OG.title,
        OG.description,
        TWITTER.title,
        TWITTER.description,
    ].some(v => v.includes('AiVIS'));

    if (!brandMentioned) {
        errors.push({
            code: 'META_BRAND_MISSING',
            message: 'Homepage must mention AiVIS',
        });
    }

    /* 4. Hero validation */
    const heroBrand = HERO.headline.some(line =>
        String(line).toLowerCase().includes(BRAND.name.toLowerCase()),
    );

    if (!heroBrand) {
        errors.push({
            code: 'HERO_BRAND',
            message: `Hero missing brand ${BRAND.name}`,
        });
    }

    const heroProduct = HERO.headline.some(line =>
        String(line).toLowerCase().includes(BRAND.product.toLowerCase()),
    );

    if (!heroProduct) {
        errors.push({
            code: 'HERO_PRODUCT',
            message: `Hero missing product ${BRAND.product}`,
        });
    }

    /* 5. Pricing */
    try {
        const tiers = getTierSnapshot();

        if (tiers.observer.price !== 0) {
            errors.push({
                code: 'OBSERVER_NOT_FREE',
                message: 'Observer tier must be free',
            });
        }

        if (tiers.scorefix.price <= 0) {
            errors.push({
                code: 'SCOREFIX_PRICE',
                message: 'ScoreFix must have valid price',
            });
        }
    } catch (e) {
        errors.push({
            code: 'PRICING_RESOLVE',
            message: `Pricing error: ${e instanceof Error ? e.message : String(e)}`,
        });
    }

    /* 6. Meta generator consistency */
    const meta = generateHomepageMeta();

    if (meta.title !== META.title) {
        errors.push({
            code: 'META_GEN_TITLE',
            message: 'Meta generator title drift',
        });
    }

    if (meta.og.title !== OG.title) {
        errors.push({
            code: 'META_GEN_OG_TITLE',
            message: 'OG title drift',
        });
    }

    if (meta.twitter.title !== TWITTER.title) {
        errors.push({
            code: 'META_GEN_TWITTER_TITLE',
            message: 'Twitter title drift',
        });
    }

    /* 7. OG image size */
    if (OG.image.width < 200 || OG.image.height < 200) {
        errors.push({
            code: 'OG_IMAGE_SIZE',
            message: 'OG image too small',
        });
    }

    /* 8. HTTPS canonical */
    if (!META.canonical.startsWith('https://')) {
        errors.push({
            code: 'CANONICAL_HTTPS',
            message: 'Canonical must use HTTPS',
        });
    }

    return errors;
}

/* ────────────────────────────────────────────────────────────── */
/* STATIC SHELL VALIDATION (NODE ONLY, LAZY LOADED)             */
/* ────────────────────────────────────────────────────────────── */

async function loadFs() {
    return await import('node:fs');
}

async function loadPath() {
    return await import('node:path');
}

async function loadFileURLToPath() {
    return await import('node:url');
}

export async function validateHomepageStaticShell(): Promise<ValidationError[]> {
    const errors: ValidationError[] = [];

    const fs = await loadFs();
    const path = await loadPath();
    const { fileURLToPath } = await loadFileURLToPath();

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const INDEX_HTML_PATH = path.resolve(currentDir, '..', '..', 'index.html');

    if (!fs.existsSync(INDEX_HTML_PATH)) {
        errors.push({
            code: 'INDEX_HTML_MISSING',
            message: `Missing index.html at ${INDEX_HTML_PATH}`,
        });
        return errors;
    }

    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

    const metaTitle = html.match(/<title>([^<]*)<\/title>/i)?.[1] || null;

    if (metaTitle && metaTitle !== META.title) {
        errors.push({
            code: 'INDEX_TITLE_DRIFT',
            message: 'Title drift detected',
        });
    }

    return errors;
}