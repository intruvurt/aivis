/**
 * PublicBrandAuthorityEvidence — DTO for non-observer public audit shares.
 *
 * Wire-safety classification applied per field:
 *   Category 1 — Publicly safe factual information
 *   Category 2 — Publicly shareable analytical output
 *   Category 3 — Internal implementation / security / integrity metadata  ← EXCLUDED
 *   Category 4 — Proprietary methodology                                  ← EXCLUDED
 *   Category 5 — Product-tier data allowed for non-observer tiers
 *
 * Excluded fields:
 *   - legalVerification.whoisRegistrationDate   (Category 3: infra metadata)
 *   - legalVerification.domainRegistrar          (Category 3: infra metadata)
 *   - legalVerification.checklistStatus          (Category 3: internal assessment)
 *   - entityProfiles.checklistStatus             (Category 3: internal assessment)
 *   - aiFidelity.queryUsed                        (Category 4: proprietary methodology)
 *   - aiFidelity.checklistStatus                  (Category 3: internal checklist)
 *   - semanticDrift (all fields)                  (Category 3: internal analysis)
 *   - evidenceProvenance (all fields)              (Category 3: audit integrity metadata)
 */
export interface PublicBrandAuthorityEvidence {
    // ── Category 1: Publicly safe factual information ──────────────────────
    brandIdentity: {
        brandName: string;
        primaryUrl: string;
        nicheVertical: string;
        entityString: string;
        description: string;
        primaryDifferentiator: string;
    };

    legalVerification: {
        legalEntityName?: string;
        registryLink?: string;
        foundingDate?: string;
        trademarkRegistration?: string;
        trademarkClass?: string;
        // EXCLUDED: whoisRegistrationDate, domainRegistrar, checklistStatus
    };

    entityProfiles: {
        wikidataId?: string;
        wikipediaArticle?: string;
        googleKnowledgePanel?: string;
        linkedInUrl?: string;
        crunchbaseUrl?: string;
        twitterXUrl?: string;
        additionalSameAsProfiles?: string[];
        schemaTypeImplemented?: 'Organization' | 'SoftwareApplication' | 'WebPage' | 'not_implemented';
        sameAsArrayStatus?: 'Complete' | 'Partial' | 'Missing';
        speakableSchema?: 'Implemented' | 'Missing';
        dateModifiedInJsonLd?: 'Present' | 'Missing';
        // EXCLUDED: checklistStatus
    };

    // ── Category 2: Publicly shareable analytical output ──────────────────
    aiFidelity: {
        chatgpt: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        perplexity: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        gemini: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        auditDate?: string;
        nextAuditDate?: string;
        // EXCLUDED: queryUsed (Category 4: proprietary methodology)
        // EXCLUDED: checklistStatus
    };

    /** Category 5: Product-tier data — non-observer only */
    remediationPriority?: string[];

    /** Category 2: Publicly shareable score summary */
    scoreSummary: {
        legalSignals: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        entityProfiles: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        aiCitationStatus: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        overallRiskLevel: 'High' | 'Medium' | 'Low';
    };
    // EXCLUDED: evidenceProvenance (all fields — Category 3)
    // EXCLUDED: semanticDrift (all fields — Category 3)
}

/**
 * Ties one brand's attribution verdict to one exact prompt observation (scan_queries row).
 * Absent, ambiguous or mismatched links mean "unresolved", never "misattributed".
 */
export interface PromptAttributionLink {
    scanQueryId: string;
    auditId: string;
    brandId: string;
    tenantId: string;
    attributionStatus: 'verified' | 'misattributed' | 'unresolved';
    evidenceHash: string;
}

export interface BrandAuthorityEvidenceRecord {
    auditId: string;
    targetUrl: string;
    auditDate: string;
    promptAttributions?: PromptAttributionLink[];
    auditorName?: string;
    nextReviewDate?: string;

    // Section 1: Brand identity (canonical entity truth)
    brandIdentity: {
        brandName: string;
        primaryUrl: string;
        nicheVertical: string;
        entityString: string; // brand + niche + differentiator
        description: string; // 1-sentence canonical definition
        primaryDifferentiator: string;
    };

    // Section 2: Legal & registry verification (externally verifiable)
    legalVerification: {
        legalEntityName: string;
        registryLink?: string;
        foundingDate?: string; // YYYY-MM-DD
        trademarkRegistration?: string; // number + link
        trademarkClass?: string; // Nice classification
        whoisRegistrationDate?: string;
        domainRegistrar?: string;
        checklistStatus: {
            whoisChecked: 'verified' | 'not_checked' | 'discrepancy';
            trademarkActive: 'verified' | 'not_checked' | 'absent';
            registryMatches: 'verified' | 'not_checked' | 'discrepancy';
            noConflictingTrademark: 'verified' | 'not_checked' | 'conflict_found';
            registrantConsistent: 'verified' | 'not_checked' | 'discrepancy';
        };
    };

    // Section 3: Structured data & entity profiles (machine-readable identity)
    entityProfiles: {
        wikidataId?: string; // Q-number
        wikipediaArticle?: string; // URL or 'not_present'
        googleKnowledgePanel?: string; // URL or 'claimed' | 'unclaimed' | 'absent'
        linkedInUrl?: string;
        crunchbaseUrl?: string;
        twitterXUrl?: string;
        additionalSameAsProfiles?: string[];
        schemaTypeImplemented?: 'Organization' | 'SoftwareApplication' | 'WebPage' | 'not_implemented';
        sameAsArrayStatus?: 'Complete' | 'Partial' | 'Missing';
        speakableSchema?: 'Implemented' | 'Missing';
        dateModifiedInJsonLd?: 'Present' | 'Missing';
        checklistStatus: {
            organizationSchema: 'verified' | 'not_checked' | 'missing';
            sameAsPopulated: 'verified' | 'not_checked' | 'partial' | 'missing';
            speakableSchema: 'verified' | 'not_checked' | 'missing';
            webPageSchema: 'verified' | 'not_checked' | 'missing';
            faqPageSchema: 'verified' | 'not_checked' | 'missing';
            canonicalTag: 'verified' | 'not_checked' | 'missing';
            openGraphComplete: 'verified' | 'not_checked' | 'partial' | 'missing';
            twitterCardComplete: 'verified' | 'not_checked' | 'partial' | 'missing';
            sameAsProfilesMatch: 'verified' | 'not_checked' | 'partial' | 'missing';
            wikidataVerified: 'verified' | 'not_checked' | 'missing';
        };
    };

    // Section 4: AI engine citation fidelity (what each engine reconstructs)
    aiFidelity: {
        queryUsed: string;
        chatgpt: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        perplexity: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        gemini: {
            status: 'confirmed' | 'partially_confirmed' | 'misattributed' | 'absent' | 'not_checked';
            returnedDescription?: string;
            citedUrl?: string;
            sourcesCited?: string[];
        };
        auditDate: string;
        nextAuditDate?: string;
        checklistStatus: {
            entityIsolationQuery: 'verified' | 'not_checked';
            disambiguationQuery: 'verified' | 'not_checked';
            directAiQuery: 'verified' | 'not_checked';
            citationSourcesPulled: 'verified' | 'not_checked';
            knowledgeGraphChecked: 'verified' | 'not_checked';
            resultsScreenshotted: 'verified' | 'not_checked';
            baselineDocumented: 'verified' | 'not_checked';
        };
    };

    // Section 5: Semantic drift & disambiguation analysis
    semanticDrift: {
        conflictingEntities?: Array<{ name: string; url: string; niche: string }>;
        driftPattern?: 'Wrong description' | 'Wrong URL' | 'Merged identities' | 'Niche misattribution' | 'Not detected';
        reconstructionGap?: string; // canonical vs AI reconstruction, verbatim
        sourceOfDrift?: string[]; // URLs injecting incorrect signals
        keywordOverlapIdentified?: string[];
        remediationPriority?: string[]; // ordered by citation impact
        checklistStatus: {
            conflictingEntitiesDocumented: 'verified' | 'not_checked';
            reconstructionGapDocumented: 'verified' | 'not_checked';
            driftScored: 'verified' | 'not_checked';
            perplexitySourcesIdentified: 'verified' | 'not_checked';
            keywordOverlapIdentified: 'verified' | 'not_checked';
            anchorTextChecked: 'verified' | 'not_checked';
            schemaConflictsChecked: 'verified' | 'not_checked';
            negativeSpaceAuditComplete: 'verified' | 'not_checked';
        };
    };

    // Section 6: Remediation priority order (evidence-tied actions)
    remediationPriority: string[]; // ordered list of fix actions

    // Section 7: Citation fidelity score summary (evidence-derived, not simulated)
    scoreSummary: {
        legalSignals: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        entityProfiles: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        aiCitationStatus: { score: number; max: number; status: 'verified' | 'partial' | 'missing' | 'not_checked' };
        overallRiskLevel: 'High' | 'Medium' | 'Low';
    };

    // Evidence provenance (required for audit integrity)
    evidenceProvenance: {
        evidenceId?: string;
        retrievalContext?: string;
        citationHash?: string;
        visibilityRelevance?: number;
    };
}
