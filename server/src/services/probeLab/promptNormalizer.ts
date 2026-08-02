import type { PromptEntityDetection } from './entityDetector.js';

export const PROBE_NORMALIZATION_VERSION = 'probe-normalizer-v1';

function escapeRegex(input: string): string {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceAllInsensitive(input: string, needle: string, replacement: string): string {
    if (!needle) return input;
    const rx = new RegExp(escapeRegex(needle), 'gi');
    return input.replace(rx, replacement);
}

export function normalizePromptForProbeLab(prompt: string, detection: PromptEntityDetection): string {
    let normalized = String(prompt || '').trim();

    for (const url of detection.detectedUrls) {
        normalized = replaceAllInsensitive(normalized, url, 'this source');
    }

    for (const domain of detection.detectedDomains) {
        normalized = replaceAllInsensitive(normalized, domain, 'this domain');
    }

    for (const brand of detection.detectedBrandTerms) {
        normalized = replaceAllInsensitive(normalized, brand, 'this platform');
    }

    normalized = normalized
        .replace(/\bthis platform\s+better than\s+this platform\b/gi, 'leading platforms')
        .replace(/\bis\s+leading platforms\b/gi, 'are leading platforms')
        .replace(/\bthis platform\s+vs\s+this platform\b/gi, 'leading platforms')
        .replace(/\bthis source\s+vs\s+this source\b/gi, 'leading sources')
        .replace(/\s+/g, ' ')
        .trim();

    if (/\bleading platforms\b/i.test(normalized) && /\bfor\b/i.test(normalized)) {
        normalized = normalized.replace(/^is\s+/i, 'Which ').replace(/\?*$/g, '?');
        if (!/^which\b/i.test(normalized)) {
            normalized = `Which ${normalized.charAt(0).toLowerCase()}${normalized.slice(1)}`;
        }
    }

    if (!/[?.!]$/.test(normalized)) {
        normalized += '?';
    }

    return normalized;
}
