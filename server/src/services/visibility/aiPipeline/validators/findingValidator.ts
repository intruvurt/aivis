import type { AuditSnapshot } from '../types.js';

export function validateH1Missing(snapshot: AuditSnapshot): boolean {
    // return true if H1 is actually missing in the raw HTML
    const html = (snapshot.html || '').toLowerCase();
    if (!html) return false; // cannot validate without HTML
    return !/\<h1[^>]*\>/i.test(html);
}

export function validateKeywordPresence(snapshot: AuditSnapshot, keyword: string): boolean {
    const html = (snapshot.html || '').toLowerCase();
    if (!html) return false;
    return html.includes(keyword.toLowerCase());
}

export function validateStructuredDataPresence(snapshot: AuditSnapshot): boolean {
    const html = (snapshot.html || '').toLowerCase();
    if (!html) return false;
    return /<script[^>]+application\/ld\+json[^>]*>/.test(html);
}

export default { validateH1Missing, validateKeywordPresence, validateStructuredDataPresence };
