/**
 * HOMEPAGE META GENERATOR, locked to homepage.contract.ts
 *
 * Produces meta/OG/Twitter tag values from the contract.
 * Used by Landing.tsx via usePageMeta and by the build-time validator
 * to check index.html alignment.
 */

import { META, OG, TWITTER } from './homepage.contract.js';

export interface HomepageMetaTags {
    title: string;
    description: string;
    keywords: string;
    author: string;
    canonical: string;
    evidence: {
        titleChars: { min: number; max: number; actual: number };
        descriptionChars: { min: number; max: number; actual: number };
    };
    og: {
        type: string;
        siteName: string;
        title: string;
        description: string;
        url: string;
        locale: string;
        imageUrl: string;
        imageType: string;
        imageWidth: number;
        imageHeight: number;
        imageAlt: string;
    };
    twitter: {
        card: string;
        site: string;
        creator: string;
        title: string;
        description: string;
        image: string;
        imageAlt: string;
    };
}

export function generateHomepageMeta(): HomepageMetaTags {
    return {
        title: META.title,
        description: META.description,
        keywords: META.keywords,
        author: META.author,
        canonical: META.canonical,
        evidence: {
            titleChars: {
                min: META.evidence.titleChars.min,
                max: META.evidence.titleChars.max,
                actual: META.title.length,
            },
            descriptionChars: {
                min: META.evidence.descriptionChars.min,
                max: META.evidence.descriptionChars.max,
                actual: META.description.length,
            },
        },
        og: {
            type: OG.type,
            siteName: OG.siteName,
            title: OG.title,
            description: OG.description,
            url: OG.url,
            locale: OG.locale,
            imageUrl: OG.image.url,
            imageType: OG.image.type,
            imageWidth: OG.image.width,
            imageHeight: OG.image.height,
            imageAlt: OG.image.alt,
        },
        twitter: {
            card: TWITTER.card,
            site: TWITTER.site,
            creator: TWITTER.creator,
            title: TWITTER.title,
            description: TWITTER.description,
            image: TWITTER.image,
            imageAlt: TWITTER.imageAlt,
        },
    };
}
