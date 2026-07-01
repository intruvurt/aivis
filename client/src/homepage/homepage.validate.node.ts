import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import {
    BRAND,
    META,
    OG,
    TWITTER,
} from './homepage.contract';
import { validateHomepageContract as validateHomepageContractPure, ValidationError } from './homepage.validate';

const INDEX_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'index.html');

function readMetaTag(html: string, attrName: string, attrValue: string): string | null {
    const regex = new RegExp(`<meta\\s+${attrName}="${attrValue}"\\s+content="([^"]*)"\\s*\/?>>`, 'i');
    const match = html.match(regex);
    return match ? match[1] : null;
}

function readLinkHref(html: string, relValue: string): string | null {
    const regex = new RegExp(`<link\\s+rel="${relValue}"\\s+href="([^"]*)"\\s*\/?>>`, 'i');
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

export function validateHomepageContract(): ValidationError[] {
    const errors = validateHomepageContractPure();
    errors.push(...validateHomepageStaticShell());
    return errors;
}
