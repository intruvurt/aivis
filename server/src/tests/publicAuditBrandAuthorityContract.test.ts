/**
 * publicAuditBrandAuthorityContract.test.ts
 * ──────────────────────────────────────────────────────────────────────────────
 * Stage 5B regression tests — brand_authority_evidence DTO contract for
 * public audit shares.
 *
 * Tests the pure serialization functions in publicAuditSerialization.ts,
 * which are imported directly (no server bootstrap required).
 *
 * Contract under test:
 *   1. Observer public shares MUST NOT include brand_authority_evidence in the
 *      serialized HTTP response (explicit destructuring removal, no mutation).
 *   2. Non-observer public shares MAY include brand_authority_evidence but with
 *      Category-3 fields (queryUsed, evidenceProvenance, semanticDrift) excluded.
 *   3. The stored audit result object must never be mutated.
 *
 * References:
 *   - buildPublicSharedResult() at server/src/utils/publicAuditSerialization.ts
 *   - toPublicBrandAuthorityEvidence() at server/src/utils/publicAuditSerialization.ts
 *   - PublicBrandAuthorityEvidence DTO at shared/src/types/brandAuthorityEvidence.ts
 */

import { describe, expect, it, beforeEach } from 'vitest';
import {
    buildPublicSharedResult,
    toPublicBrandAuthorityEvidence,
} from '../utils/publicAuditSerialization.js';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const COMPLETE_BRAND_AUTHORITY_EVIDENCE = {
    brandIdentity: {
        brandName: "Acme Corp",
        primaryUrl: "https://acme.example.com",
        nicheVertical: "Enterprise SaaS",
        entityString: "Acme Corp — Enterprise SaaS — workflow automation",
        description: "Acme Corp builds enterprise workflow automation software.",
        primaryDifferentiator: "AI-native process mining built into every plan.",
    },
    legalVerification: {
        legalEntityName: "Acme Corporation Inc.",
        registryLink: "https://opencorporates.com/companies/us/123456",
        foundingDate: "2018-04-15",
        trademarkRegistration: "US TM Reg 5,123,456",
        trademarkClass: "Class 42 Software",
        whoisRegistrationDate: "2017-12-01", // Category 3 — must NOT appear in non-observer
        domainRegistrar: "GoDaddy LLC", // Category 3 — must NOT appear in non-observer
        checklistStatus: {
            whoisChecked: "verified" as const,
            trademarkActive: "verified" as const,
            registryMatches: "verified" as const,
            noConflictingTrademark: "verified" as const,
            registrantConsistent: "verified" as const,
        }, // Category 3 — must NOT appear in non-observer
    },
    entityProfiles: {
        wikidataId: "Q12345678",
        wikipediaArticle: "https://en.wikipedia.org/wiki/Acme_Corp",
        googleKnowledgePanel: "https://knowledge.google.com/entity/acme-corp",
        linkedInUrl: "https://linkedin.com/company/acme-corp",
        crunchbaseUrl: "https://crunchbase.com/organization/acme-corp",
        twitterXUrl: "https://twitter.com/acmecorp",
        additionalSameAsProfiles: ["https://example.com/acme"],
        schemaTypeImplemented: "Organization" as const,
        sameAsArrayStatus: "Complete" as const,
        speakableSchema: "Implemented" as const,
        dateModifiedInJsonLd: "Present" as const,
        checklistStatus: {
            organizationSchema: "verified" as const,
            sameAsPopulated: "verified" as const,
            speakableSchema: "verified" as const,
            webPageSchema: "verified" as const,
            faqPageSchema: "not_checked" as const,
            canonicalTag: "verified" as const,
            openGraphComplete: "verified" as const,
            twitterCardComplete: "partial" as const,
            sameAsProfilesMatch: "verified" as const,
            wikidataVerified: "verified" as const,
        }, // Category 3 — must NOT appear in non-observer
    },
    aiFidelity: {
        queryUsed: "SELECT * FROM proprietary_query_library WHERE brand='Acme'", // Category 4 — must NOT appear
        chatgpt: {
            status: "confirmed" as const,
            returnedDescription: "Acme Corp builds workflow automation software.",
            citedUrl: "https://acme.example.com",
            sourcesCited: ["https://acme.example.com/about"],
        },
        perplexity: {
            status: "partially_confirmed" as const,
            returnedDescription: "Acme Corp — enterprise SaaS for workflow automation.",
            citedUrl: "https://acme.example.com",
            sourcesCited: [],
        },
        gemini: {
            status: "confirmed" as const,
            returnedDescription: "Acme Corp: AI-native workflow automation.",
            citedUrl: "https://acme.example.com",
            sourcesCited: ["https://acme.example.com"],
        },
        auditDate: "2025-11-15T10:00:00Z",
        nextAuditDate: "2026-02-15T10:00:00Z",
        checklistStatus: {
            entityIsolationQuery: "verified" as const,
            disambiguationQuery: "verified" as const,
            directAiQuery: "verified" as const,
            citationSourcesPulled: "verified" as const,
            knowledgeGraphChecked: "verified" as const,
            resultsScreenshotted: "not_checked" as const,
            baselineDocumented: "verified" as const,
        }, // Category 3 — must NOT appear in non-observer
    },
    semanticDrift: {
        // ENTIRE SECTION must be excluded for non-observer
        conflictingEntities: [
            { name: "Acme Ltd (UK)", url: "https://acme.co.uk", niche: "Manufacturing" },
        ],
        driftPattern: "Wrong description" as const,
        reconstructionGap: "AI describes as manufacturing; actual is SaaS",
        sourceOfDrift: ["https://old-wiki-archive.example.com"],
        keywordOverlapIdentified: ["acme workflow", "acme automation"],
        remediationPriority: ["Update Wikipedia", "Claim Knowledge Panel"],
        checklistStatus: {
            conflictingEntitiesDocumented: "verified" as const,
            reconstructionGapDocumented: "verified" as const,
            driftScored: "not_checked" as const,
            perplexitySourcesIdentified: "verified" as const,
            keywordOverlapIdentified: "verified" as const,
            anchorTextChecked: "not_checked" as const,
            schemaConflictsChecked: "not_checked" as const,
            negativeSpaceAuditComplete: "not_checked" as const,
        },
    },
    remediationPriority: ["Fix schema markup", "Update Wikipedia", "Claim Knowledge Panel"],
    scoreSummary: {
        legalSignals: { score: 85, max: 100, status: "verified" as const },
        entityProfiles: { score: 72, max: 100, status: "partial" as const },
        aiCitationStatus: { score: 68, max: 100, status: "partial" as const },
        overallRiskLevel: "Medium" as const,
    },
    evidenceProvenance: {
        // ENTIRE SECTION must be excluded for non-observer
        evidenceId: "prov-abc123",
        retrievalContext: "retrieved via serp-api-2025-11-15",
        citationHash: "sha256:abc123def456",
        visibilityRelevance: 0.847,
    },
};

const MINIMAL_RESULT = {
    visibility_score: 72,
    url: "https://acme.example.com",
    analyzed_at: "2025-11-15T10:00:00Z",
};

const OBSERVER_RESULT_WITH_BAE = {
    ...MINIMAL_RESULT,
    brand_authority_evidence: COMPLETE_BRAND_AUTHORITY_EVIDENCE,
    recommendations: [
        {
            id: "rec-1",
            priority: "high",
            title: "Fix schema markup",
            description: "Add missing @type Organization to homepage JSON-LD",
            impact: "Improves entity recognition",
            difficulty: "medium",
        },
    ],
    evidence_manifest: {
        "ev-1": {
            status: "high",
            title: "Missing schema markup",
            raw_excerpt: "No structured data found on homepage",
        },
    },
};

const NON_OBSERVER_RESULT_WITH_BAE = {
    ...MINIMAL_RESULT,
    brand_authority_evidence: COMPLETE_BRAND_AUTHORITY_EVIDENCE,
    recommendations: [
        {
            id: "rec-1",
            priority: "high",
            title: "Fix schema markup",
            description: "Add missing @type Organization to homepage JSON-LD",
            implementation: "Add JSON-LD script to homepage head",
            impact: "Improves entity recognition",
            difficulty: "medium",
        },
    ],
};

// ─── Observer Tests ───────────────────────────────────────────────────────────

describe("Observer public share", () => {
    let result: ReturnType<typeof buildPublicSharedResult>;

    beforeEach(() => {
        result = buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "observer");
    });

    it("does NOT include brand_authority_evidence in serialized result", () => {
        const hasOwn = Object.prototype.hasOwnProperty.call(result.result, "brand_authority_evidence");
        expect(hasOwn).toBe(false);
    });

    it("does NOT contain private data under another field name", () => {
        const resultStr = JSON.stringify(result.result);
        expect(resultStr).not.toContain("whoisRegistrationDate");
        expect(resultStr).not.toContain("domainRegistrar");
        expect(resultStr).not.toContain("checklistStatus");
        expect(resultStr).not.toContain("queryUsed");
        expect(resultStr).not.toContain("semanticDrift");
        expect(resultStr).not.toContain("evidenceProvenance");
        expect(resultStr).not.toContain("GoDaddy LLC");
        expect(resultStr).not.toContain("proprietary_query_library");
        expect(resultStr).not.toContain("sha256:abc123def456");
    });

    it("does NOT mutate the original input", () => {
        const original = JSON.stringify(OBSERVER_RESULT_WITH_BAE);
        buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "observer");
        expect(JSON.stringify(OBSERVER_RESULT_WITH_BAE)).toBe(original);
    });

    it("does NOT include collected evidence records (paid-tier proof panels)", () => {
        const withRecords = {
            ...OBSERVER_RESULT_WITH_BAE,
            evidence_records: [{ evidence_id: "ev_h1", key: "headings", value: { h1: ["Hi"] } }],
        };
        const shared = buildPublicSharedResult(withRecords, "observer");
        expect((shared.result as Record<string, unknown>).evidence_records).toBeUndefined();
        const paid = buildPublicSharedResult(withRecords, "alignment");
        expect((paid.result as Record<string, unknown>).evidence_records).toHaveLength(1);
    });

    it("returns redacted: true for observer tier", () => {
        expect(result.redacted).toBe(true);
    });

    it("returns a redaction_note for observer tier", () => {
        expect(result.redaction_note).toBeTruthy();
    });

    it("still includes visibility_score and url", () => {
        expect(result.result).toHaveProperty("visibility_score", 72);
        expect(result.result).toHaveProperty("url", "https://acme.example.com");
    });

    it("redacts recommendations to top 3 with redacted implementation", () => {
        const recs = result.result.recommendations as any[];
        expect(recs).toHaveLength(1);
        expect(recs[0].implementation).toContain("Redacted");
    });
});

// ─── Non-observer Tests ──────────────────────────────────────────────────────

describe("Non-observer public share (alignment tier)", () => {
    let result: ReturnType<typeof buildPublicSharedResult>;

    beforeEach(() => {
        result = buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "alignment");
    });

    it("includes brand_authority_evidence in serialized result", () => {
        const hasOwn = Object.prototype.hasOwnProperty.call(result.result, "brand_authority_evidence");
        expect(hasOwn).toBe(true);
    });

    it("returns redacted: false for non-observer tier", () => {
        expect(result.redacted).toBe(false);
    });

    it("returns null redaction_note for non-observer tier", () => {
        expect(result.redaction_note).toBeNull();
    });

    // ─── Category-3 field exclusions ────────────────────────────────────────

    it("EXCLUDES legalVerification.whoisRegistrationDate", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.legalVerification).not.toHaveProperty("whoisRegistrationDate");
    });

    it("EXCLUDES legalVerification.domainRegistrar", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.legalVerification).not.toHaveProperty("domainRegistrar");
    });

    it("EXCLUDES legalVerification.checklistStatus", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.legalVerification).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES entityProfiles.checklistStatus", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.entityProfiles).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES aiFidelity.queryUsed", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.aiFidelity).not.toHaveProperty("queryUsed");
        const resultStr = JSON.stringify(result.result);
        expect(resultStr).not.toContain("proprietary_query_library");
    });

    it("EXCLUDES aiFidelity.checklistStatus", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.aiFidelity).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES semanticDrift (entire section)", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae).not.toHaveProperty("semanticDrift");
        const resultStr = JSON.stringify(result.result);
        expect(resultStr).not.toContain("driftPattern");
        expect(resultStr).not.toContain("reconstructionGap");
        expect(resultStr).not.toContain("Wrong description");
    });

    it("EXCLUDES evidenceProvenance (entire section)", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae).not.toHaveProperty("evidenceProvenance");
        const resultStr = JSON.stringify(result.result);
        expect(resultStr).not.toContain("sha256:abc123def456");
        expect(resultStr).not.toContain("retrievalContext");
    });

    // ─── Approved fields present ────────────────────────────────────────────

    it("INCLUDES brandIdentity fields", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.brandIdentity?.brandName).toBe("Acme Corp");
        expect(bae?.brandIdentity?.primaryUrl).toBe("https://acme.example.com");
        expect(bae?.brandIdentity?.nicheVertical).toBe("Enterprise SaaS");
        expect(bae?.brandIdentity?.entityString).toBe("Acme Corp — Enterprise SaaS — workflow automation");
        expect(bae?.brandIdentity?.description).toBe("Acme Corp builds enterprise workflow automation software.");
        expect(bae?.brandIdentity?.primaryDifferentiator).toBe("AI-native process mining built into every plan.");
    });

    it("INCLUDES legalVerification.Category1 fields", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.legalVerification?.legalEntityName).toBe("Acme Corporation Inc.");
        expect(bae?.legalVerification?.registryLink).toBe("https://opencorporates.com/companies/us/123456");
        expect(bae?.legalVerification?.foundingDate).toBe("2018-04-15");
        expect(bae?.legalVerification?.trademarkRegistration).toBe("US TM Reg 5,123,456");
        expect(bae?.legalVerification?.trademarkClass).toBe("Class 42 Software");
    });

    it("INCLUDES entityProfiles without checklistStatus", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.entityProfiles?.wikidataId).toBe("Q12345678");
        expect(bae?.entityProfiles?.wikipediaArticle).toBe("https://en.wikipedia.org/wiki/Acme_Corp");
        expect(bae?.entityProfiles?.schemaTypeImplemented).toBe("Organization");
    });

    it("INCLUDES aiFidelity status fields without queryUsed or checklistStatus", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.aiFidelity?.chatgpt?.status).toBe("confirmed");
        expect(bae?.aiFidelity?.perplexity?.status).toBe("partially_confirmed");
        expect(bae?.aiFidelity?.gemini?.status).toBe("confirmed");
        expect(bae?.aiFidelity?.auditDate).toBe("2025-11-15T10:00:00Z");
        expect(bae?.aiFidelity?.nextAuditDate).toBe("2026-02-15T10:00:00Z");
    });

    it("INCLUDES remediationPriority", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.remediationPriority).toEqual([
            "Fix schema markup",
            "Update Wikipedia",
            "Claim Knowledge Panel",
        ]);
    });

    it("INCLUDES scoreSummary", () => {
        const bae = (result.result as any).brand_authority_evidence;
        expect(bae?.scoreSummary?.legalSignals?.score).toBe(85);
        expect(bae?.scoreSummary?.overallRiskLevel).toBe("Medium");
    });

    it("does NOT mutate the original input", () => {
        const original = JSON.stringify(NON_OBSERVER_RESULT_WITH_BAE);
        buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "alignment");
        expect(JSON.stringify(NON_OBSERVER_RESULT_WITH_BAE)).toBe(original);
    });
});

// ─── toPublicBrandAuthorityEvidence Mapper Tests ──────────────────────────────

describe("toPublicBrandAuthorityEvidence", () => {
    it("maps a complete BAE record to the public DTO shape", () => {
        const publicDto = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(publicDto.brandIdentity?.brandName).toBe("Acme Corp");
        expect(publicDto.legalVerification?.legalEntityName).toBe("Acme Corporation Inc.");
        expect(publicDto.scoreSummary?.overallRiskLevel).toBe("Medium");
    });

    it("returns undefined for missing input", () => {
        const result = toPublicBrandAuthorityEvidence(null);
        expect(result).toBeUndefined();
    });

    it("returns partial result for partial input", () => {
        const partial = { brandIdentity: { brandName: "Partial Corp" } };
        const result = toPublicBrandAuthorityEvidence(partial);
        expect(result.brandIdentity?.brandName).toBe("Partial Corp");
        expect(result.legalVerification).toBeUndefined();
    });

    it("EXCLUDES whoisRegistrationDate", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.legalVerification).not.toHaveProperty("whoisRegistrationDate");
    });

    it("EXCLUDES domainRegistrar", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.legalVerification).not.toHaveProperty("domainRegistrar");
    });

    it("EXCLUDES checklistStatus in legalVerification", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.legalVerification).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES checklistStatus in entityProfiles", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.entityProfiles).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES queryUsed in aiFidelity", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.aiFidelity).not.toHaveProperty("queryUsed");
    });

    it("EXCLUDES checklistStatus in aiFidelity", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result.aiFidelity).not.toHaveProperty("checklistStatus");
    });

    it("EXCLUDES semanticDrift", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result).not.toHaveProperty("semanticDrift");
    });

    it("EXCLUDES evidenceProvenance", () => {
        const result = toPublicBrandAuthorityEvidence(COMPLETE_BRAND_AUTHORITY_EVIDENCE);
        expect(result).not.toHaveProperty("evidenceProvenance");
    });
});

// ─── Immutability Tests ───────────────────────────────────────────────────────

describe("Immutability of input objects", () => {
    it("observer: does not mutate the source result object", () => {
        const original = structuredClone(OBSERVER_RESULT_WITH_BAE);
        buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "observer");
        expect(OBSERVER_RESULT_WITH_BAE).toEqual(original);
    });

    it("observer: does not mutate the nested brand_authority_evidence object", () => {
        const originalBae = structuredClone(OBSERVER_RESULT_WITH_BAE.brand_authority_evidence);
        buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "observer");
        expect(OBSERVER_RESULT_WITH_BAE.brand_authority_evidence).toEqual(originalBae);
    });

    it("non-observer: does not mutate the source result object", () => {
        const original = structuredClone(NON_OBSERVER_RESULT_WITH_BAE);
        buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "alignment");
        expect(NON_OBSERVER_RESULT_WITH_BAE).toEqual(original);
    });

    it("non-observer: does not mutate the nested brand_authority_evidence object", () => {
        const originalBae = structuredClone(NON_OBSERVER_RESULT_WITH_BAE.brand_authority_evidence);
        buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "alignment");
        expect(NON_OBSERVER_RESULT_WITH_BAE.brand_authority_evidence).toEqual(originalBae);
    });
});

// ─── Tier Handling ───────────────────────────────────────────────────────────

describe("Tier handling", () => {
    it("handles 'starter' tier as non-observer", () => {
        const result = buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "starter");
        expect(result.redacted).toBe(false);
        expect(result.result).toHaveProperty("brand_authority_evidence");
    });

    it("handles 'signal' tier as non-observer", () => {
        const result = buildPublicSharedResult(NON_OBSERVER_RESULT_WITH_BAE, "signal");
        expect(result.redacted).toBe(false);
        expect(result.result).toHaveProperty("brand_authority_evidence");
    });

    it("handles 'observer' tier explicitly", () => {
        const result = buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "observer");
        expect(result.redacted).toBe(true);
        const hasOwn = Object.prototype.hasOwnProperty.call(result.result, "brand_authority_evidence");
        expect(hasOwn).toBe(false);
    });

    it("handles unknown tier as observer (safe default)", () => {
        const result = buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "not_a_real_tier" as any);
        expect(result.redacted).toBe(true);
    });

    it("handles missing tier as observer (safe default)", () => {
        const result = buildPublicSharedResult(OBSERVER_RESULT_WITH_BAE, "" as any);
        expect(result.redacted).toBe(true);
    });
});
