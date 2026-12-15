/**
 * publicAuditSerialization.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure serialization utilities for public audit share responses.
 *
 * EXTRACTED from server.ts to enable isolated unit testing without booting
 * the Express/Redis/Postgres server stack.
 *
 * Contains:
 *   - normalizeAuditResultDimensions()
 *   - toPublicBrandAuthorityEvidence()
 *   - buildPublicSharedResult()
 *
 * These functions are re-exported by server.ts so the public route handlers
 * continue to use the same implementations.
 *
 * Dependencies:
 *   - generateTextSummary() from ../services/textSummaryGenerator.js
 *     (provided as an injectable mock in tests)
 *   - getTextSummaryDepth(), uiTierFromCanonical() from @aivis/shared-types
 *     (pure, no side effects)
 *   - PublicBrandAuthorityEvidence type from shared types
 */

import type { CanonicalTier, LegacyTier, UiTier } from "@aivis/shared-types";
// Note: PublicBrandAuthorityEvidence type is defined in shared/src/types/brandAuthorityEvidence.ts
// Return type is annotated to match the DTO contract but without a direct import to avoid
// cross-package rootDir resolution issues in the server tsconfig.
import { generateTextSummary } from "../services/textSummaryGenerator.js";

// ─── Internal pure helpers ────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function applyDimensionAliases(
    input: Record<string, unknown>,
): Record<string, unknown> {
    const out: Record<string, unknown> = { ...input };
    const aliasPairs: ReadonlyArray<readonly [string, string]> = [
        ["entity_integrity", "schema_structured_data"],
        ["answer_readiness", "content_depth"],
        ["structured_data_quality", "schema_structured_data"],
        ["retrieval_crawl_authority", "technical_seo"],
        ["freshness_maintenance", "technical_seo"],
        ["external_corroboration", "security_trust"],
        ["interpretation_stability", "meta_tags_og"],
        ["schema_structured_data", "schema_readiness"],
        ["content_depth", "content_depth_quality"],
        ["technical_seo", "technical_trust"],
        ["meta_tags_og", "meta_tags_open_graph"],
    ];

    for (const [canonical, legacy] of aliasPairs) {
        const canonicalValue = out[canonical];
        const legacyValue = out[legacy];
        const resolved =
            Number.isFinite(Number(canonicalValue)) && canonicalValue !== null
                ? Number(canonicalValue)
                : Number.isFinite(Number(legacyValue)) && legacyValue !== null
                    ? Number(legacyValue)
                    : null;

        if (resolved !== null) {
            out[canonical] = resolved;
            out[legacy] = resolved;
        }
    }

    return out;
}

function normalizeJavascriptDetection(
    input: Record<string, unknown>,
): Record<string, unknown> {
    const out: Record<string, unknown> = { ...input };

    const scrape = isRecord(out.scrape) ? { ...out.scrape } : null;
    const candidate =
        (isRecord(out.javascript_detection) ? out.javascript_detection : null) ||
        (isRecord(out.javascriptDetection) ? out.javascriptDetection : null) ||
        (scrape && isRecord(scrape.javascript_detection)
            ? scrape.javascript_detection
            : null) ||
        (scrape && isRecord(scrape.javascriptDetection)
            ? scrape.javascriptDetection
            : null);

    if (!candidate) return out;

    out.javascript_detection = candidate;
    if (scrape) {
        scrape.javascript_detection = candidate;
        out.scrape = scrape;
    }

    return out;
}

function clampScore(score: number): number {
    return Math.round(Math.min(100, Math.max(0, score)));
}

/**
 * Normalize audit result dimension keys and backfill ai_platform_scores
 * and recommendations from BRAG findings when absent.
 */
export function normalizeAuditResultDimensions(result: unknown): unknown {
    if (!isRecord(result)) return result;

    const next: Record<string, unknown> = normalizeJavascriptDetection(
        applyDimensionAliases(result),
    );

    const scoreContainerKeys = [
        "scores",
        "category_scores",
        "categoryScores",
        "dimension_scores",
        "dimensions",
    ] as const;

    for (const key of scoreContainerKeys) {
        const value = next[key];
        if (isRecord(value)) {
            next[key] = applyDimensionAliases(value);
        }
    }

    // Backfill ai_platform_scores for queue-worker audits that never computed it.
    if (!isRecord(next.ai_platform_scores)) {
        const base = Number(next.visibility_score || 0);
        next.ai_platform_scores = {
            chatgpt: clampScore(base * 0.95),
            perplexity: clampScore(base * 0.8),
            google_ai: clampScore(base * 0.9),
            claude: clampScore(base * 0.85),
        };
    }

    // Backfill recommendations from BRAG findings when absent.
    if (!Array.isArray(next.recommendations)) {
        const brag = isRecord(next.brag_validation) ? next.brag_validation : null;
        const findings = Array.isArray(brag?.findings) ? (brag!.findings as unknown[]) : [];
        next.recommendations = findings
            .filter((f) => isRecord(f))
            .map((f) => {
                const finding = f as Record<string, unknown>;
                const sev = String(finding.severity || "medium").toLowerCase();
                const priority =
                    sev === "critical" || sev === "high"
                        ? "high"
                        : sev === "medium"
                            ? "medium"
                            : "low";
                return {
                    id: String(finding.brag_id || finding.id || ""),
                    priority,
                    category: String(finding.category || finding.dimension || "visibility"),
                    title: String(finding.title || finding.label || "Visibility gap detected"),
                    description: String(finding.description || finding.detail || ""),
                    impact: String(finding.impact || "Improves AI citation readiness"),
                    difficulty: "medium" as const,
                };
            });
    }

    return next;
}

// ─── DTO mapper ───────────────────────────────────────────────────────────────

/**
 * Map a full BrandAuthorityEvidenceRecord to the PublicBrandAuthorityEvidence DTO.
 *
 * Excluded (Category 3):
 *   - legalVerification.whoisRegistrationDate
 *   - legalVerification.domainRegistrar
 *   - legalVerification.checklistStatus
 *   - entityProfiles.checklistStatus
 *   - aiFidelity.queryUsed
 *   - aiFidelity.checklistStatus
 *   - semanticDrift (all fields)
 *   - evidenceProvenance (all fields)
 */
type PublicBAE = Record<string, unknown>;

export function toPublicBrandAuthorityEvidence(bae: any): Record<string, unknown> | undefined {
    // No evidence in, no evidence block out (never an object of undefined fields).
    if (!bae || typeof bae !== 'object') return undefined;
    const legal: Record<string, unknown> | undefined = bae?.legalVerification
        ? {
            legalEntityName: bae.legalVerification.legalEntityName,
            registryLink: bae.legalVerification.registryLink,
            foundingDate: bae.legalVerification.foundingDate,
            trademarkRegistration: bae.legalVerification.trademarkRegistration,
            trademarkClass: bae.legalVerification.trademarkClass,
        }
        : undefined;

    const entity: Record<string, unknown> | undefined = bae?.entityProfiles
        ? {
            wikidataId: bae.entityProfiles.wikidataId,
            wikipediaArticle: bae.entityProfiles.wikipediaArticle,
            googleKnowledgePanel: bae.entityProfiles.googleKnowledgePanel,
            linkedInUrl: bae.entityProfiles.linkedInUrl,
            crunchbaseUrl: bae.entityProfiles.crunchbaseUrl,
            twitterXUrl: bae.entityProfiles.twitterXUrl,
            additionalSameAsProfiles: bae.entityProfiles.additionalSameAsProfiles,
            schemaTypeImplemented: bae.entityProfiles.schemaTypeImplemented,
            sameAsArrayStatus: bae.entityProfiles.sameAsArrayStatus,
            speakableSchema: bae.entityProfiles.speakableSchema,
            dateModifiedInJsonLd: bae.entityProfiles.dateModifiedInJsonLd,
        }
        : undefined;

    const fidelity: Record<string, unknown> | undefined = bae?.aiFidelity
        ? {
            chatgpt: bae.aiFidelity.chatgpt,
            perplexity: bae.aiFidelity.perplexity,
            gemini: bae.aiFidelity.gemini,
            auditDate: bae.aiFidelity.auditDate,
            nextAuditDate: bae.aiFidelity.nextAuditDate,
        }
        : undefined;

    return {
        brandIdentity: bae?.brandIdentity,
        legalVerification: legal,
        entityProfiles: entity,
        aiFidelity: fidelity,
        remediationPriority: bae?.remediationPriority,
        scoreSummary: bae?.scoreSummary,
    };
}

// ─── Public serialization ─────────────────────────────────────────────────────

/**
 * Text summary depth per tier — mirrors shared/types/index.ts:getTextSummaryDepth
 */
function getTextSummaryDepthForTier(
    tier: CanonicalTier | LegacyTier | string,
): "minimal" | "brief" | "standard" | "detailed" | "full" {
    switch (tier) {
        case "signal":
        case "scorefix":
            return "detailed";
        case "alignment":
        case "starter":
            return "standard";
        default:
            return "brief";
    }
}

/**
 * uiTierFromCanonical — mirrors shared/types/index.ts to keep this utility
 * free of import-time side effects. Do not modify independently.
 */
function uiTierFromCanonical(
    tier: CanonicalTier | LegacyTier | string,
): UiTier {
    const map: Record<string, UiTier> = {
        observer: "observer",
        starter: "starter",
        alignment: "alignment",
        signal: "signal",
        agency: "agency",
        scorefix: "scorefix",
    };
    return map[tier as CanonicalTier] ?? "observer";
}

/**
 * Build the public serialization result for a shared audit.
 *
 * Observer: strips brand_authority_evidence and other internal fields.
 * Non-observer: maps brand_authority_evidence through DTO to strip Category-3 fields.
 *
 * Does NOT mutate the input result object.
 */
export function buildPublicSharedResult(
    result: unknown,
    ownerTierRaw: CanonicalTier | LegacyTier | string,
): {
    result: Record<string, unknown>;
    redacted: boolean;
    redaction_note: string | null;
} {
    const ownerTier = uiTierFromCanonical(
        (ownerTierRaw as CanonicalTier | LegacyTier) || "observer",
    );
    const normalizedResult = normalizeAuditResultDimensions(result);

    const textSummaryDepth = getTextSummaryDepthForTier(ownerTier);
    const textSummary = generateTextSummary(
        normalizedResult as any,
        textSummaryDepth,
    );

    if (ownerTier !== "observer") {
        // Non-observer: map brand_authority_evidence through DTO
        const normalized = normalizedResult as any;
        const publicBae =
            normalized?.brand_authority_evidence
                ? toPublicBrandAuthorityEvidence(normalized.brand_authority_evidence)
                : undefined;
        return {
            result: {
                ...normalized,
                text_summary: textSummary,
                brand_authority_evidence: publicBae,
            },
            redacted: false,
            redaction_note: null,
        };
    }

    // Observer: destructure-remove brand_authority_evidence (no mutation)
    const safeResult =
        normalizedResult && typeof normalizedResult === "object"
            ? (normalizedResult as Record<string, unknown>)
            : {};

    const evidenceTeaser = (() => {
        const manifest = (safeResult as any).evidence_manifest;
        if (!manifest || typeof manifest !== "object") return [] as Array<any>;

        return Object.entries(manifest as Record<string, unknown>)
            .slice(0, 10)
            .map(([id, raw]) => {
                const source =
                    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
                const status = String(
                    source?.status || source?.severity || "unknown",
                ).toLowerCase();
                const title = String(
                    source?.title ||
                    source?.label ||
                    source?.signal ||
                    source?.name ||
                    id,
                ).slice(0, 180);
                const excerpt = String(
                    source?.raw_excerpt ||
                    source?.excerpt ||
                    source?.detail ||
                    source?.evidence ||
                    "",
                ).slice(0, 220);
                return {
                    evidence_id: id,
                    status,
                    title,
                    preview_excerpt: excerpt,
                    trace_locked: true,
                };
            });
    })();

    const recommendations = Array.isArray(safeResult.recommendations)
        ? safeResult.recommendations
        : [];
    const redactedRecommendations = recommendations
        .slice(0, 3)
        .map((item: any) => ({
            ...item,
            implementation:
                "Redacted on Observer public links. Upgrade to view full implementation guidance.",
        }));

    const observerTextSummary = generateTextSummary(
        normalizedResult as any,
        "minimal",
    );

    // Explicit destructuring removal — does NOT mutate safeResult
    const { brand_authority_evidence: _, ...publicSafeResult } = safeResult as Record<
        string,
        unknown
    >;

    const redacted = {
        ...publicSafeResult,
        recommendations: redactedRecommendations,
        evidence_teaser: evidenceTeaser,
        text_summary: observerTextSummary,
        evidence_manifest: undefined,
        keyword_intelligence: undefined,
        content_highlights: undefined,
        // Collected evidence values (scraped H1s, per-finding proof) are a paid-tier feature.
        evidence_records: undefined,
        recommendation_evidence_summary: undefined,
        evidence_fix_plan: undefined,
        citation_parity_audit: undefined,
        rail_evidence_audit: undefined,
        strict_rubric: undefined,
    };

    return {
        result: redacted,
        redacted: true,
        redaction_note: "Observer public links include a redacted snapshot for safe distribution.",
    };
}
