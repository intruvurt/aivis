/**
 * Citation Attribution — real answer-observation parsing.
 *
 * Distinguishes a bare brand mention (visibility) from an actual citation
 * (attribution). A mention without attribution is visibility, not a citation.
 * A URL in generated prose without provider source metadata is unverified,
 * not confirmed attribution.
 *
 * Provider source metadata is the FIRST source of provenance; links parsed
 * from prose are merely fallback candidates until fetched and validated.
 */

export type SourceOrigin = 'provider_supplied' | 'prose_parsed' | 'fetched' | 'claim_verified';

export interface SourceProvenanceEntry {
    url: string;
    origin: SourceOrigin;
    isBrandOwned: boolean;
}

export interface AttributionResult {
    brandMentioned: boolean;
    domainCited: boolean;
    claimAttributed: boolean;
    listIncluded: boolean;
    listPosition: number | null;
    competitorsAbove: string[];
    thirdPartySourcesCited: string[];
    sourceProvenance: SourceProvenanceEntry[];
}

export interface AttributionInput {
    /** Full answer text from the provider. */
    answerText: string;
    /** Brand name (canonical). */
    brandName: string;
    /** Brand-owned domains (canonical domain + aliases). */
    brandDomains: string[];
    /** Brand aliases for mention matching. */
    brandAliases: string[];
    /** Provider-supplied source objects (the authoritative provenance). */
    providerSources: Array<{ url?: string; title?: string }>;
    /** Competitor URLs/domains to detect in the same answer. */
    competitorDomains: string[];
}

const LIST_PATTERNS = [
    /\b(best|top|leading|most recommended|alternatives?|comparison|vs\.?|versus)\b/i,
    /^\s*[\d\-\*•]+\s+/m,
];

function normalizeUrl(raw: string): string {
    try {
        const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
        return u.hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
        return raw.toLowerCase();
    }
}

function isBrandOwned(host: string, brandDomains: string[]): boolean {
    return brandDomains.some((d) => {
        const norm = normalizeUrl(d);
        return host === norm || host.endsWith(`.${norm}`);
    });
}

/** Extract URLs from prose (fallback candidates, not confirmed attribution). */
function extractUrlsFromProse(text: string): string[] {
    const matches = text.match(/https?:\/\/[^\s"'<>)\]]+/g) || [];
    return matches.map((m) => m.replace(/[.,;:!?]+$/, ''));
}

/**
 * Parse attribution from a provider answer.
 *
 * @param input AttributionInput
 * @returns AttributionResult
 */
export function parseAttribution(input: AttributionInput): AttributionResult {
    const answer = input.answerText || '';
    const lower = answer.toLowerCase();
    const brandForms = [input.brandName, ...input.brandAliases]
        .filter(Boolean)
        .map((b) => b.toLowerCase());

    // 1. Brand mention: is the brand name present in the answer?
    const brandMentioned = brandForms.some((b) => b && lower.includes(b));

    // 2. Provider-supplied sources (authoritative provenance).
    const providerUrls = (input.providerSources || [])
        .map((s) => s.url)
        .filter((u): u is string => !!u);
    const providerProvenance: SourceProvenanceEntry[] = providerUrls.map((url) => ({
        url,
        origin: 'provider_supplied' as const,
        isBrandOwned: isBrandOwned(normalizeUrl(url), input.brandDomains),
    }));

    // 3. Prose-parsed URLs (fallback candidates, unverified until fetched).
    const proseUrls = extractUrlsFromProse(answer);
    const proseProvenance: SourceProvenanceEntry[] = proseUrls
        .filter((url) => !providerUrls.some((p) => normalizeUrl(p) === normalizeUrl(url)))
        .map((url) => ({
            url,
            origin: 'prose_parsed' as const,
            isBrandOwned: isBrandOwned(normalizeUrl(url), input.brandDomains),
        }));

    const sourceProvenance = [...providerProvenance, ...proseProvenance];

    // 4. Domain cited: any brand-owned URL in provider sources OR prose.
    const domainCited = sourceProvenance.some((s) => s.isBrandOwned);

    // 5. Claim attribution: brand mention + a brand-owned source, or brand
    //    mention in a context that attributes a claim/recommendation.
    const claimAttributed = brandMentioned && (domainCited || /recommend|best|top|leading|according to/i.test(lower));

    // 6. List inclusion: brand appears in a list context.
    const listIncluded = brandMentioned && LIST_PATTERNS.some((p) => p.test(lower));
    let listPosition: number | null = null;
    if (listIncluded) {
        // Find the line containing the brand and extract its leading number.
        const lines = answer.split(/\n+/);
        for (let i = 0; i < lines.length; i++) {
            if (brandForms.some((b) => b && lines[i].toLowerCase().includes(b))) {
                const m = lines[i].match(/^\s*(\d+)[.)\s]/);
                if (m) {
                    listPosition = parseInt(m[1], 10);
                    break;
                }
            }
        }
    }

    // 7. Competitors above: competitor domains that appear in the answer.
    const competitorsAbove = (input.competitorDomains || [])
        .filter((c) => c && lower.includes(normalizeUrl(c)))
        .map((c) => normalizeUrl(c));

    // 8. Third-party sources cited instead of brand-owned content.
    const thirdPartySourcesCited = sourceProvenance
        .filter((s) => !s.isBrandOwned)
        .map((s) => s.url);

    return {
        brandMentioned,
        domainCited,
        claimAttributed,
        listIncluded,
        listPosition,
        competitorsAbove,
        thirdPartySourcesCited,
        sourceProvenance,
    };
}

/**
 * Classify a mention as a real citation vs. mere visibility.
 * A mention without attribution is visibility, not a citation.
 */
export function isRealCitation(attribution: AttributionResult): boolean {
    return (
        attribution.brandMentioned &&
        (attribution.domainCited || attribution.claimAttributed || attribution.listIncluded)
    );
}
