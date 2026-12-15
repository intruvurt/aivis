/* Billing and Stripe-related domain types shared across server and client */

export type StripePricingMode = "freemium" | "subscription" | "payment" | null;

export type BillingPeriod = "monthly" | "yearly" | "one_time";

export type SubscriptionStatus =
    | "active"
    | "trialing"
    | "past_due"
    | "canceled"
    | "unknown";

export interface StripeTierConfig {
    name: string;
    mode: StripePricingMode;
    priceId: string | undefined;
    yearlyPriceId?: string | undefined;
    lookupKey: string | null;
    amountCents: number;
    yearlyAmountCents?: number;
    metadata: Record<string, any>;
}

export interface TierLimitsResult {
    auditsPerMonth: number;
    projectsMax: number;
}

export type LineItem = {
    price: string;
    quantity: number;
};

export interface CheckoutSessionOptions {
    payment_method_types: string[];
    mode: StripePricingMode;
    line_items: LineItem[];
    success_url: string;
    cancel_url: string;
    metadata: Record<string, any>;
    customer_email?: string;
    allow_promotion_codes?: boolean;
    subscription_data?: { metadata: Record<string, any> };
}

export interface CheckoutRequest {
    tierKey: string;
    userId?: string;
    customerEmail?: string;
    successUrl?: string;
    cancelUrl?: string;
    billingPeriod?: BillingPeriod;
}

export interface MetadataHashResult {
    metadata_hash: string;
    user_id?: string;
    tier: string;
    billing: string;
    [key: string]: any;
}

export const WEBHOOK_EVENT_TYPES = {
    CHECKOUT_COMPLETED: "checkout.session.completed",
    SUBSCRIPTION_CREATED: "customer.subscription.created",
    SUBSCRIPTION_UPDATED: "customer.subscription.updated",
    SUBSCRIPTION_DELETED: "customer.subscription.deleted",
    INVOICE_PAID: "invoice.paid",
    PAYMENT_FAILED: "invoice.payment_failed",
} as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[keyof typeof WEBHOOK_EVENT_TYPES];

export interface WebhookEventPayload {
    type: WebhookEventType;
    data: { object: Record<string, any> };
    timestamp: number;
}

export interface CheckoutSessionCompletedPayload extends WebhookEventPayload {
    type: "checkout.session.completed";
    data: {
        object: {
            id: string;
            customer_email?: string;
            customer?: string;
            metadata: Record<string, any>;
            subscription?: string;
            payment_intent?: string;
            status: string;
        };
    };
}

export interface SubscriptionEventPayload extends WebhookEventPayload {
    type:
    | "customer.subscription.created"
    | "customer.subscription.updated"
    | "customer.subscription.deleted";
    data: {
        object: {
            id: string;
            customer: string;
            status: string;
            current_period_start: number;
            current_period_end: number;
            metadata: Record<string, any>;
            items: { data: Array<{ price: { id: string; lookup_key?: string } }> };
        };
    };
}

export interface InvoiceEventPayload extends WebhookEventPayload {
    type: "invoice.paid" | "invoice.payment_failed";
    data: {
        object: {
            id: string;
            customer: string;
            subscription?: string;
            status: string;
            paid: boolean;
            amount_paid: number;
            metadata: Record<string, any>;
        };
    };
}

export default {};

// Runtime mapping of billing features to the minimum required plan.
// These values are conservative defaults and can be adjusted in source.
export const BILLING_FEATURE_REQUIRED_PLAN = {
    fullEvidence: 'starter',
    competitorTracking: 'starter',
    citationTracking: 'signal',
    history: 'starter',
    alerts: 'starter',
    fixVerification: 'alignment',
    apiAccess: 'alignment',
    whiteLabel: 'agency',
    scheduledRescans: 'starter',
    teamWorkspace: 'alignment',
    tripleCheck: 'alignment',
    autoFixPR: 'alignment',
    continuousLedgerRepair: 'scorefix',
    ledgerWatchMode: 'scorefix',
    evidenceDeltaTracking: 'scorefix',
} as const;

// Citation schedule preset intervals (hours)
export const CITATION_PRESET_HOURS = {
    '2x_month': 360,
    '4x_month': 180,
    weekly: 168,
    daily: 24,
    custom: 0,
} as const;

export type CitationPresetHours = keyof typeof CITATION_PRESET_HOURS;

// Dataset vertical definitions
export const DATASET_VERTICALS = {
    ai_governance: {
        name: 'AI Governance',
        description:
            'AI-related torts, regulations, insurance acts, and compliance frameworks',
        primarySources: ['justia.com', 'law.cornell.edu', 'eur-lex.europa.eu'],
        schemaType: 'LegalDocument',
    },
    incident_response: {
        name: 'Incident Response',
        description:
            'Annotated telemetry from data breaches and cybersecurity incidents',
        primarySources: ['nvd.nist.gov', 'cve.mitre.org', 'cisa.gov'],
        schemaType: 'SecurityIncident',
    },
    agentic_interaction: {
        name: 'Agentic Interaction',
        description:
            'Logs of human-LLM interaction patterns for trust and verification research',
        primarySources: ['arxiv.org', 'dl.acm.org', 'openreview.net'],
        schemaType: 'InteractionLog',
    },
    citation_remediation: {
        name: 'Citation Remediation',
        description:
            'Validated fixes for structured data, JSON-LD schema, entity clarity, and AI citation probability, seeded from production audit evidence',
        primarySources: ['schema.org', 'google.com/search/docs', 'aivis.biz'],
        schemaType: 'HowTo',
    },
} as const;

export type DatasetVertical = keyof typeof DATASET_VERTICALS;

// ── Canonical tier + billing feature gate (runtime) ─────────────────────────
// Mirrors the type-only `getRequiredPlanForBillingFeature` in
// `shared/types/plans.ts` so server runtime code importing from
// `@aivis/shared-types/server` resolves a real JS export at runtime (the
// types barrel only emits .d.ts, not .js). Keep this mapping in sync with
// `LEGACY_FEATURE_MIN_TIER` in `shared/types/plans.ts`.

export type CanonicalTier =
    | 'observer'
    | 'starter'
    | 'alignment'
    | 'signal'
    | 'agency'
    | 'scorefix';

export const LEGACY_FEATURE_MIN_TIER: Readonly<Record<string, CanonicalTier>> = {
    dimensionScores: 'observer',
    citeLedgerScore: 'observer',
    bragEvidenceIds: 'starter',
    competitorAnalysis: 'alignment',
    priorityFixPacks: 'alignment',
    fixRecommendations: 'starter',
    multiModelValidation: 'agency',
    githubPrGeneration: 'agency',
    competitorRetrievalAnalysis: 'alignment',
    historicalScoreTracking: 'alignment',
    tripleCheckConsensus: 'signal',
    tripleCheckPipeline: 'signal',
    multiModelConsensus: 'signal',
    whiteLabelReports: 'agency',
    apiAccess: 'alignment',
    singleUrlDeepAudit: 'scorefix',
    githubAutofixPr: 'scorefix',
    schemaPatchFiles: 'scorefix',
    reAuditIncluded: 'scorefix',
    priorityRankedFindings: 'starter',
};

export function getRequiredPlanForBillingFeature(
    featureKey: string,
): CanonicalTier | undefined {
    return LEGACY_FEATURE_MIN_TIER[featureKey];
}
