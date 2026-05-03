import { load } from 'cheerio';

const NOISE_SELECTORS = [
    'script',
    'style',
    'noscript',
    'svg',
    'iframe',
    'template',
    'nav',
    'header',
    'footer',
    'aside',
    '[role="navigation"]',
    '[aria-hidden="true"]',
    '.nav',
    '.navbar',
    '.menu',
    '.footer',
    '.sidebar',
    '.ads',
    '.advertisement',
];

const PRIMARY_CONTENT_SELECTORS = ['main', 'article', '[role="main"]'];

export function sanitizeHtmlForAi(rawHtml: string): string {
    if (!rawHtml || !rawHtml.trim()) {
        return '';
    }

    const $ = load(rawHtml);

    for (const selector of NOISE_SELECTORS) {
        $(selector).remove();
    }

    const primaryNode = PRIMARY_CONTENT_SELECTORS.map((selector) => $(selector).first()).find((node) => node.length > 0);

    const root = primaryNode ?? $('body').first();
    const sanitized = root.length > 0 ? root.html() ?? '' : $.root().html() ?? '';

    return sanitized
        .replace(/\s{2,}/g, ' ')
        .replace(/>\s+</g, '><')
        .trim();
}
