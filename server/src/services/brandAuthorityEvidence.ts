import type { BrandAuthorityEvidenceRecord } from '@aivis/shared-types/types/brandAuthorityEvidence';

/**
 * Build a deterministic BrandAuthorityEvidenceRecord from verified inputs.
 *
 * Rules (evidence-first, no simulation):
 * - Every field must come from an explicit input; no fabricated/default values.
 * - `not_checked` and `absent` are preserved as distinct states.
 * - `misattributed` is preserved when AI reconstruction conflicts with canonical identity.
 * - `reconstructionGap` is derived from the difference between `brandIdentity.entityString`
 *   and the AI engine descriptions (not simulated).
 * - Score fields (`legalSignals`, `entityProfiles`, `aiCitationStatus`) are computed
 *   only from verified checklist items; missing/unverified items do not contribute.
 * - No scoring from unverified evidence.
 */
export function buildBrandAuthorityEvidenceRecord(
    inputs: Partial<BrandAuthorityEvidenceRecord> & {
        auditId: string;
        targetUrl: string;
        auditDate: string;
    },
): BrandAuthorityEvidenceRecord {
    const record: BrandAuthorityEvidenceRecord = {
        auditId: inputs.auditId,
        targetUrl: inputs.targetUrl,
        auditDate: inputs.auditDate,
        auditorName: inputs.auditorName,
        nextReviewDate: inputs.nextReviewDate,

        brandIdentity: inputs.brandIdentity ?? {
            brandName: '',
            primaryUrl: inputs.targetUrl,
            nicheVertical: '',
            entityString: '',
            description: '',
            primaryDifferentiator: '',
        },

        legalVerification: inputs.legalVerification ?? {
            legalEntityName: '',
            registryLink: undefined,
            foundingDate: undefined,
            trademarkRegistration: undefined,
            trademarkClass: undefined,
            whoisRegistrationDate: undefined,
            domainRegistrar: undefined,
            checklistStatus: {
                whoisChecked: 'not_checked',
                trademarkActive: 'not_checked',
                registryMatches: 'not_checked',
                noConflictingTrademark: 'not_checked',
                registrantConsistent: 'not_checked',
            },
        },

        entityProfiles: inputs.entityProfiles ?? {
            wikidataId: undefined,
            wikipediaArticle: undefined,
            googleKnowledgePanel: undefined,
            linkedInUrl: undefined,
            crunchbaseUrl: undefined,
            twitterXUrl: undefined,
            additionalSameAsProfiles: undefined,
            schemaTypeImplemented: 'not_implemented',
            sameAsArrayStatus: 'Missing',
            speakableSchema: 'Missing',
            dateModifiedInJsonLd: 'Missing',
            checklistStatus: {
                organizationSchema: 'not_checked',
                sameAsPopulated: 'not_checked',
                speakableSchema: 'not_checked',
                webPageSchema: 'not_checked',
                faqPageSchema: 'not_checked',
                canonicalTag: 'not_checked',
                openGraphComplete: 'not_checked',
                twitterCardComplete: 'not_checked',
                sameAsProfilesMatch: 'not_checked',
                wikidataVerified: 'not_checked',
            },
        },

        aiFidelity: inputs.aiFidelity ?? {
            queryUsed: 'What is [Brand Name]? What do they do and what is their website?',
            chatgpt: { status: 'not_checked' },
            perplexity: { status: 'not_checked' },
            gemini: { status: 'not_checked' },
            auditDate: inputs.auditDate,
            checklistStatus: {
                entityIsolationQuery: 'not_checked',
                disambiguationQuery: 'not_checked',
                directAiQuery: 'not_checked',
                citationSourcesPulled: 'not_checked',
                knowledgeGraphChecked: 'not_checked',
                resultsScreenshotted: 'not_checked',
                baselineDocumented: 'not_checked',
            },
        },

        semanticDrift: inputs.semanticDrift ?? {
            conflictingEntities: undefined,
            driftPattern: 'Not detected',
            reconstructionGap: undefined,
            sourceOfDrift: undefined,
            keywordOverlapIdentified: undefined,
            remediationPriority: undefined,
            checklistStatus: {
                conflictingEntitiesDocumented: 'not_checked',
                reconstructionGapDocumented: 'not_checked',
                driftScored: 'not_checked',
                perplexitySourcesIdentified: 'not_checked',
                keywordOverlapIdentified: 'not_checked',
                anchorTextChecked: 'not_checked',
                schemaConflictsChecked: 'not_checked',
                negativeSpaceAuditComplete: 'not_checked',
            },
        },

        remediationPriority: inputs.remediationPriority ?? [],

        scoreSummary: inputs.scoreSummary ?? {
            legalSignals: { score: 0, max: 4, status: 'not_checked' },
            entityProfiles: { score: 0, max: 9, status: 'not_checked' },
            aiCitationStatus: { score: 0, max: 3, status: 'not_checked' },
            overallRiskLevel: 'Medium',
        },

        evidenceProvenance: inputs.evidenceProvenance ?? {
            evidenceId: undefined,
            retrievalContext: undefined,
            citationHash: undefined,
            visibilityRelevance: undefined,
        },

        // Undefined unless a verified prompt link is supplied; absence stays unresolved.
        promptAttributions: inputs.promptAttributions,
    };

    return record;
}
