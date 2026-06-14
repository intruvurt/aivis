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

    return errors;
}

