export type StripePricingMode = "freemium" | "subscription" | "payment" | null;
export type BillingPeriod = "monthly" | "yearly" | "one_time";
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "unknown";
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
    subscription_data?: {
        metadata: Record<string, any>;
    };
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
export declare const WEBHOOK_EVENT_TYPES: {
    readonly CHECKOUT_COMPLETED: "checkout.session.completed";
    readonly SUBSCRIPTION_CREATED: "customer.subscription.created";
    readonly SUBSCRIPTION_UPDATED: "customer.subscription.updated";
    readonly SUBSCRIPTION_DELETED: "customer.subscription.deleted";
    readonly INVOICE_PAID: "invoice.paid";
    readonly PAYMENT_FAILED: "invoice.payment_failed";
};
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[keyof typeof WEBHOOK_EVENT_TYPES];
export interface WebhookEventPayload {
    type: WebhookEventType;
    data: {
        object: Record<string, any>;
    };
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
    type: "customer.subscription.created" | "customer.subscription.updated" | "customer.subscription.deleted";
    data: {
        object: {
            id: string;
            customer: string;
            status: string;
            current_period_start: number;
            current_period_end: number;
            metadata: Record<string, any>;
            items: {
                data: Array<{
                    price: {
                        id: string;
                        lookup_key?: string;
                    };
                }>;
            };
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
declare const _default: {};
export default _default;
export declare const BILLING_FEATURE_REQUIRED_PLAN: {
    readonly fullEvidence: "starter";
    readonly competitorTracking: "starter";
    readonly citationTracking: "signal";
    readonly history: "starter";
    readonly alerts: "starter";
    readonly fixVerification: "alignment";
    readonly apiAccess: "alignment";
    readonly whiteLabel: "agency";
    readonly scheduledRescans: "starter";
    readonly teamWorkspace: "alignment";
    readonly tripleCheck: "alignment";
    readonly autoFixPR: "alignment";
    readonly continuousLedgerRepair: "scorefix";
    readonly ledgerWatchMode: "scorefix";
    readonly evidenceDeltaTracking: "scorefix";
};
export declare const CITATION_PRESET_HOURS: {
    readonly '2x_month': 360;
    readonly '4x_month': 180;
    readonly weekly: 168;
    readonly daily: 24;
    readonly custom: 0;
};
export type CitationPresetHours = keyof typeof CITATION_PRESET_HOURS;
export declare const DATASET_VERTICALS: {
    readonly ai_governance: {
        readonly name: "AI Governance";
        readonly description: "AI-related torts, regulations, insurance acts, and compliance frameworks";
        readonly primarySources: readonly ["justia.com", "law.cornell.edu", "eur-lex.europa.eu"];
        readonly schemaType: "LegalDocument";
    };
    readonly incident_response: {
        readonly name: "Incident Response";
        readonly description: "Annotated telemetry from data breaches and cybersecurity incidents";
        readonly primarySources: readonly ["nvd.nist.gov", "cve.mitre.org", "cisa.gov"];
        readonly schemaType: "SecurityIncident";
    };
    readonly agentic_interaction: {
        readonly name: "Agentic Interaction";
        readonly description: "Logs of human-LLM interaction patterns for trust and verification research";
        readonly primarySources: readonly ["arxiv.org", "dl.acm.org", "openreview.net"];
        readonly schemaType: "InteractionLog";
    };
    readonly citation_remediation: {
        readonly name: "Citation Remediation";
        readonly description: "Validated fixes for structured data, JSON-LD schema, entity clarity, and AI citation probability, seeded from production audit evidence";
        readonly primarySources: readonly ["schema.org", "google.com/search/docs", "aivis.biz"];
        readonly schemaType: "HowTo";
    };
};
export type DatasetVertical = keyof typeof DATASET_VERTICALS;
export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
export declare const LEGACY_FEATURE_MIN_TIER: Readonly<Record<string, CanonicalTier>>;
export declare function getRequiredPlanForBillingFeature(featureKey: string): CanonicalTier | undefined;
