/**
 * targetResolutionService.ts
 *
 * Shared target-resolution contract for BIX and every target-dependent action.
 *
 * Governing rule (from the BIX platform upgrade spec):
 *   BIX and every audit-result surface may display or act only on real,
 *   persisted, authorized, tenant-scoped data. Never infer a target, fabricate
 *   a result, or expose internal implementation details in customer-facing UI.
 *
 * Target-resolution contract:
 *   1. If the user explicitly supplies a valid URL/domain, normalize it and
 *      require a confirmation card before fetch.
 *   2. If the user selects a saved workspace target, resolve it server-side
 *      under the active organization and require a confirmation card.
 *   3. If the user did not provide or select a target, return `needs_input`;
 *      do NOT call an external fetcher.
 *   4. The organization website, previous audit URL, recently used URL, or
 *      `aivis.biz` may appear ONLY as clearly labeled suggestions.
 *   5. The final fetch URL must be derived server-side from the confirmed
 *      normalized origin: `new URL("/robots.txt", normalizedOrigin)`.
 *   6. The request must carry an explicit target source:
 *      `explicit_user_input` | `confirmed_saved_target`.
 *   7. Never silently infer or substitute a target.
 */

import { isSafeExternalUrl } from '../middleware/securityMiddleware.js';

/** Explicit source of a resolved target. */
export type TargetSource = 'explicit_user_input' | 'confirmed_saved_target';

/** Resolution outcome for a target-dependent action. */
export type TargetResolution =
    | {
        status: 'needs_input';
        /** Clearly-labeled suggestions the user may choose from (never auto-executed). */
        suggestions: TargetSuggestion[];
        /** Human-safe prompt to surface to the user. */
        prompt: string;
    }
    | {
        status: 'confirmed';
        /** Normalized origin (scheme + host), e.g. `https://example.com`. */
        origin: string;
        /** Explicit source of the target. */
        source: TargetSource;
        /** Human-safe confirmation message. */
        confirmation: string;
    }
    | {
        status: 'invalid';
        reason: string;
        /** Human-safe reason. */
        message: string;
    };

/** A clearly-labeled, never-auto-executed target suggestion. */
export interface TargetSuggestion {
    label: string;
    origin: string;
    /** Where this suggestion came from (e.g. 'saved_website', 'previous_audit'). */
    kind: 'saved_website' | 'previous_audit' | 'recently_used' | 'platform';
}

/** Inputs needed to resolve a target. */
export interface ResolveTargetInput {
    /** Raw user-supplied URL/domain, if any. */
    rawInput?: string | null;
    /** Saved workspace website URL (branding). Suggestion only — never auto-executed. */
    savedWebsiteUrl?: string | null;
    /** Previously audited URLs for this tenant. Suggestion only. */
    previousAuditUrls?: string[];
    /** Recently used URLs for this tenant. Suggestion only. */
    recentlyUsedUrls?: string[];
    /** Whether the user explicitly confirmed a previously-offered suggestion. */
    confirmedSuggestionOrigin?: string | null;
}

/**
 * Normalize a raw user-supplied URL/domain to a canonical origin
 * (`https://host`). Returns null if not a plausible public origin.
 */
export function normalizeTargetOrigin(raw: string | null | undefined): string | null {
    if (!raw) return null;
    let cleaned = String(raw).trim();
    if (!cleaned) return null;
    // Strip trailing punctuation that often ends chat input.
    cleaned = cleaned.replace(/[.,;:!?'"]+$/, '').trim();
    if (!cleaned) return null;
    if (!/^https?:\/\//i.test(cleaned)) cleaned = `https://${cleaned}`;
    try {
        const parsed = new URL(cleaned);
        if (!['http:', 'https:'].includes(parsed.protocol)) return null;
        const host = parsed.hostname.toLowerCase();
        if (!host || host.length < 3) return null;
        // Require a dot (real domain) or a non-loopback IP — reject bare words.
        const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
        if (!isIp && !host.includes('.')) return null;
        return `${parsed.protocol}//${host}`;
    } catch {
        return null;
    }
}

/** Known site files BIX may fetch. */
export const KNOWN_SITE_FILES = ['robots.txt', 'llms.txt', 'sitemap.xml'] as const;
export type KnownSiteFile = (typeof KNOWN_SITE_FILES)[number];

/**
 * Build the final fetch URL for a file under a confirmed origin.
 * Always derived server-side from the normalized origin, and only for a
 * known, allow-listed file type.
 */
export function buildFileFetchUrl(origin: string, fileType: string): string | null {
    const safeFile = String(fileType || '').trim().toLowerCase();
    if (!KNOWN_SITE_FILES.includes(safeFile as KnownSiteFile)) return null;
    try {
        const url = new URL(`/${safeFile}`, origin);
        return isSafeExternalUrl(url.toString()) ? url.toString() : null;
    } catch {
        return null;
    }
}

/**
 * Resolve a target for a target-dependent action.
 *
 * - Explicit user input → `confirmed` (source: explicit_user_input).
 * - Confirmed saved suggestion → `confirmed` (source: confirmed_saved_target).
 * - No target → `needs_input` with clearly-labeled suggestions (never auto-executed).
 * - Invalid input → `invalid`.
 */
export function resolveTarget(input: ResolveTargetInput): TargetResolution {
    const suggestions: TargetSuggestion[] = [];

    // Collect clearly-labeled suggestions (never auto-executed).
    const pushSuggestion = (
        origin: string | null | undefined,
        kind: TargetSuggestion['kind'],
        label: string,
    ) => {
        const normalized = normalizeTargetOrigin(origin);
        if (!normalized) return;
        // Dedupe by origin.
        if (suggestions.some((s) => s.origin === normalized)) return;
        suggestions.push({ label, origin: normalized, kind });
    };

    pushSuggestion(input.savedWebsiteUrl, 'saved_website', 'Your saved website');
    for (const u of input.previousAuditUrls ?? []) {
        pushSuggestion(u, 'previous_audit', 'Previously audited');
    }
    for (const u of input.recentlyUsedUrls ?? []) {
        pushSuggestion(u, 'recently_used', 'Recently used');
    }

    // 1. Explicit user input wins.
    if (input.rawInput && input.rawInput.trim()) {
        const origin = normalizeTargetOrigin(input.rawInput);
        if (!origin) {
            return {
                status: 'invalid',
                reason: 'unparseable_target',
                message: 'That doesn’t look like a valid website URL. Please enter a full URL like https://example.com.',
            };
        }
        if (!isSafeExternalUrl(origin)) {
            return {
                status: 'invalid',
                reason: 'blocked_target',
                message: 'That address is not a public, externally reachable website.',
            };
        }
        return {
            status: 'confirmed',
            origin,
            source: 'explicit_user_input',
            confirmation: `I’ll use the website you entered: ${origin}`,
        };
    }

    // 2. User confirmed a previously-offered suggestion.
    if (input.confirmedSuggestionOrigin && input.confirmedSuggestionOrigin.trim()) {
        const origin = normalizeTargetOrigin(input.confirmedSuggestionOrigin);
        if (origin && isSafeExternalUrl(origin)) {
            return {
                status: 'confirmed',
                origin,
                source: 'confirmed_saved_target',
                confirmation: `I’ll use the saved target you selected: ${origin}`,
            };
        }
    }

    // 3. No target supplied → needs_input. Never auto-execute.
    return {
        status: 'needs_input',
        suggestions,
        prompt:
            suggestions.length > 0
                ? 'Which website would you like me to use? Enter a website URL or choose a saved target.'
                : 'Which website would you like me to use? Enter a website URL.',
    };
}